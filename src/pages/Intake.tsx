import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { LabBookReading, PackReading, TempChartReading } from '../ai/schemas.ts';
import Field, { type Choice } from '../components/Field.tsx';
import { ErrorState, Loading, Page, SyntheticTag } from '../components/ui.tsx';
import { api, useFetch } from '../lib/api.ts';
import { downscale, sha256, toBase64 } from '../lib/downscale.ts';
import { PEOPLE, loadIdentity, switchIdentity } from '../lib/role.ts';

const KINDS = [
  { id: 'lab_book_photo', label: 'Lab book page', role: 'lab', sample: '/samples/lab-book.png' },
  { id: 'pack_photo', label: 'Medicine pack', role: 'pharmacist', sample: '/samples/pack.png' },
  { id: 'temp_chart_photo', label: 'Temperature chart', role: 'storage', sample: '/samples/temp-chart.png' },
  { id: 'logger_csv', label: 'Logger CSV', role: 'storage', sample: '/samples/logger.csv' },
] as const;
type Kind = (typeof KINDS)[number]['id'];

interface Reader { model: string; data: unknown; error: string | null; source: string }
type NameMap = Record<string, { id: string | null }>;
interface ReadResponse {
  evidenceId: string;
  kind: Kind;
  readers: Reader[];
  agreement: Record<string, boolean>;
  matches: { organism: NameMap; antibiotic: NameMap; product: NameMap } | null;
  alreadyConfirmed: boolean;
}
interface Named { id: string; name: string }
interface Refs { facilities: Named[]; organisms: Named[]; antibiotics: Named[]; products: Named[] }
type Form = Record<string, string>;

const SOURCE: Record<string, string> = {
  live: 'Read just now',
  cache: 'Stored result from an earlier reading of this image',
  preextracted: 'Pre-extracted sample result',
  'code parser': 'Parsed by code, not by a model',
  none: 'No result',
};

const fullDate = (v: string | null, end: boolean) => {
  if (!v) return '';
  if (/^\d{4}-\d{2}$/.test(v)) {
    const [y, m] = v.split('-').map(Number) as [number, number];
    return end ? new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) : `${v}-01`;
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
};

/** The value each reader offers for a form key. */
function offer(result: ReadResponse, reader: number, key: string): Choice | null {
  const data = result.readers[reader]?.data;
  if (!data) return null;
  const choice = (raw: string | number | null | undefined, value?: string | null): Choice | null =>
    raw === null || raw === undefined || raw === '' ? null : { label: String(raw), value: value ?? String(raw) };

  if (result.kind === 'lab_book_photo') {
    const [, i, field] = key.split('.') as [string, string, 'date' | 'organism' | 'antibiotic' | 'result'];
    const raw = (data as LabBookReading).rows[Number(i)]?.[field] ?? null;
    if (field === 'organism' || field === 'antibiotic') {
      return choice(raw, raw ? (result.matches?.[field][raw]?.id ?? '') : '');
    }
    return choice(raw);
  }
  if (result.kind === 'pack_photo') {
    const pack = data as PackReading;
    const raw = pack[key as keyof PackReading];
    if (key === 'product_name') return choice(raw, raw ? (result.matches?.product[raw]?.id ?? '') : '');
    if (key === 'mfg_date' || key === 'expiry_date') return choice(raw, fullDate(raw, key === 'expiry_date'));
    return choice(raw);
  }
  const [, i, field] = key.split('.') as [string, string, 'timestamp' | 'temp_c'];
  return choice((data as TempChartReading).readings[Number(i)]?.[field]);
}

const rowCount = (r: ReadResponse) =>
  Math.max(...r.readers.map((x) => (x.data as { rows?: unknown[]; readings?: unknown[] } | null)?.[r.kind === 'lab_book_photo' ? 'rows' : 'readings']?.length ?? 0));

function formKeys(result: ReadResponse): string[] {
  if (result.kind === 'pack_photo') return ['product_name', 'batch_number', 'mfg_date', 'expiry_date', 'registration_number'];
  const prefix = result.kind === 'lab_book_photo' ? 'rows' : 'readings';
  const fields = result.kind === 'lab_book_photo' ? ['date', 'organism', 'antibiotic', 'result'] : ['timestamp', 'temp_c'];
  return Array.from({ length: rowCount(result) }, (_, i) => fields.map((f) => `${prefix}.${i}.${f}`)).flat();
}

/** Agreeing fields are pre-filled. Batch numbers never are. A code-parsed CSV is pre-filled in full. */
function initialForm(result: ReadResponse): Form {
  return Object.fromEntries(
    formKeys(result).map((key) => {
      const usable = result.kind === 'logger_csv' || (result.agreement[key] && key !== 'batch_number');
      return [key, usable ? (offer(result, 0, key)?.value ?? '') : ''];
    }),
  );
}

export default function Intake() {
  const identity = loadIdentity();
  const refs = useFetch<Refs>('/api/intake/refs');
  // The kind lives in the address so that switching role keeps it.
  const [params, setParams] = useSearchParams();
  const kind: Kind = KINDS.find((k) => k.id === params.get('kind'))?.id ?? 'lab_book_photo';
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<ReadResponse>();
  const [form, setForm] = useState<Form>({});
  const [skipped, setSkipped] = useState<number[]>([]);
  const [facility, setFacility] = useState('');
  const [preview, setPreview] = useState<string>();
  const [done, setDone] = useState<{ saved: number; batchId: string | null; excursions?: number | null }>();

  const info = KINDS.find((k) => k.id === kind)!;
  const allowed = identity.role === info.role;
  const person = PEOPLE.find((p) => p.role === info.role)!;

  function reset() {
    setResult(undefined);
    setDone(undefined);
    setError(undefined);
    setSkipped([]);
    setFacility('');
    setPreview(undefined);
  }

  async function send(file: File, isSample: boolean) {
    reset();
    try {
      let body: Record<string, string>;
      if (kind === 'logger_csv') {
        body = { kind, text: await file.text() };
      } else {
        setBusy('Preparing the image');
        // Samples are sent byte for byte, so their hash is stable.
        const blob: Blob = isSample ? file : await downscale(file);
        if (blob.size > 4_000_000) throw new Error('That image is too large. Use one under 4 MB.');
        setPreview(URL.createObjectURL(blob));
        body = { kind, mime: blob.type, data: await toBase64(blob), hash: await sha256(blob) };
      }
      setBusy(kind === 'logger_csv' ? 'Parsing the file' : 'Reading with two independent AI models via Netlify AI Gateway');
      const response = await api<ReadResponse>('/api/intake/read', { method: 'POST', body: JSON.stringify(body) });
      setResult(response);
      setForm(initialForm(response));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read that file.');
    } finally {
      setBusy(undefined);
    }
  }

  async function useSample() {
    const response = await fetch(info.sample);
    const blob = await response.blob();
    await send(new File([blob], info.sample.split('/').pop()!, { type: blob.type }), true);
  }

  const indexes = result && result.kind !== 'pack_photo' ? Array.from({ length: rowCount(result) }, (_, i) => i).filter((i) => !skipped.includes(i)) : [];

  async function confirm() {
    if (!result) return;
    setBusy('Saving');
    setError(undefined);
    const v = (key: string) => form[key] ?? '';
    const body =
      result.kind === 'lab_book_photo'
        ? { kind: result.kind, evidenceId: result.evidenceId, facilityId: facility, rows: indexes.map((i) => ({ date: v(`rows.${i}.date`), organismId: v(`rows.${i}.organism`), antibioticId: v(`rows.${i}.antibiotic`), result: v(`rows.${i}.result`).toUpperCase() })) }
        : result.kind === 'pack_photo'
          ? { kind: result.kind, evidenceId: result.evidenceId, productId: v('product_name'), batchNumber: v('batch_number'), mfgDate: v('mfg_date') || null, expiryDate: v('expiry_date') || null, registrationNumber: v('registration_number') || null }
          : { kind: result.kind, evidenceId: result.evidenceId, facilityId: facility, readings: indexes.filter((i) => v(`readings.${i}.temp_c`) !== '').map((i) => ({ timestamp: v(`readings.${i}.timestamp`).slice(0, 16), temp_c: Number(v(`readings.${i}.temp_c`)) })) };
    try {
      setDone(await api('/api/intake/confirm', { method: 'POST', body: JSON.stringify(body) }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(undefined);
    }
  }

  const field = (key: string, label: string, extra: Partial<Parameters<typeof Field>[0]> = {}) => (
    <Field
      label={label}
      value={form[key] ?? ''}
      onChange={(next) => setForm((f) => ({ ...f, [key]: next }))}
      agreed={result!.kind === 'logger_csv' || (key !== 'batch_number' && !!result!.agreement[key])}
      a={offer(result!, 0, key)}
      b={offer(result!, 1, key)}
      {...extra}
    />
  );

  return (
    <Page title="Evidence intake" intro="Two AI models read the record. Nothing counts until a person checks it and presses Confirm. Agreement between the models is not proof: compare each field with the image.">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Kind of record">
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            aria-pressed={kind === k.id}
            onClick={() => {
              setParams({ kind: k.id }, { replace: true });
              reset();
            }}
            className={`rounded-md border px-3 py-1.5 text-sm font-medium ${kind === k.id ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300'}`}
          >
            {k.label}
          </button>
        ))}
      </div>

      {!allowed ? (
        <div className="rounded-lg border border-slate-300 p-4">
          <p>This record is confirmed by the {person.label.toLowerCase()} role.</p>
          <button type="button" className="mt-2 rounded-md bg-teal-700 px-3 py-1.5 text-sm font-medium text-white" onClick={() => switchIdentity({ role: person.role, user: person.names[0] })}>
            Switch to {person.names[0]}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={!!busy} onClick={() => void useSample()} className="rounded-md bg-teal-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
            Use a sample
          </button>
          <label className="text-sm">
            <span className="mr-2 text-slate-600">or upload</span>
            <input
              type="file"
              disabled={!!busy}
              accept={kind === 'logger_csv' ? '.csv,text/csv' : 'image/png,image/jpeg'}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void send(file, false);
              }}
            />
          </label>
          <SyntheticTag />
        </div>
      )}

      <p className="text-sm text-slate-600">
        Upload made-up records only, never real patient information. Images are sent to AI models through Netlify AI Gateway.
      </p>

      {busy && <Loading label={busy} />}
      {error && <ErrorState message={error} />}
      {refs.error && <ErrorState message={refs.error} onRetry={() => void refs.reload()} />}

      {done && (
        <div role="status" className="rounded-lg border border-teal-600 bg-teal-50 p-4">
          <p className="font-medium">Confirmed. {done.saved.toLocaleString('en-GB')} new record(s) saved.</p>
          {done.excursions != null && (
            <p className="text-sm">
              {done.excursions === 0
                ? 'No reading is outside the limits of a medicine held at this site.'
                : `Excursion detected: ${done.excursions} reading(s) outside the limits of a medicine held at this site.`}
            </p>
          )}
          {done.batchId && (
            <Link className="text-teal-700 underline" to={`/batch/${done.batchId}`}>
              Open the batch passport
            </Link>
          )}
        </div>
      )}

      {result && !done && refs.data && (
        <div className="space-y-4">
          {result.alreadyConfirmed && <ErrorState message="This same image was already confirmed, so it cannot be saved again. Reset the demo to try it from the start." />}
          <ul className="grid gap-2 text-sm sm:grid-cols-2">
            {result.readers.map((r, i) => (
              <li key={i} className="rounded-md border border-slate-200 p-3">
                <p className="font-medium">
                  {result.kind === 'logger_csv' ? 'Code parser' : `Reader ${i === 0 ? 'A' : 'B'}: ${r.model}`}
                </p>
                <p className="text-slate-600">{r.error ?? SOURCE[r.source]}</p>
              </li>
            ))}
          </ul>
          {preview && <img src={preview} alt="The record being checked" className="max-h-96 rounded-lg border border-slate-200" />}

          {result.kind === 'pack_photo' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {field('product_name', 'Product', { options: refs.data.products })}
              {field('batch_number', 'Batch number (type it or pick a reading)')}
              {field('mfg_date', 'Manufacture date', { type: 'date' })}
              {field('expiry_date', 'Expiry date', { type: 'date' })}
              {field('registration_number', 'Registration number')}
            </div>
          ) : (
            <>
              <label className="block max-w-md text-sm font-medium">
                Facility
                <select className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5" value={facility} onChange={(e) => setFacility(e.target.value)}>
                  <option value="">Choose the facility…</option>
                  {refs.data.facilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              {indexes.map((i) => (
                <fieldset key={i} className="rounded-lg border border-slate-200 p-3">
                  <legend className="px-1 text-sm font-medium">Row {i + 1}</legend>
                  <div className={`grid gap-3 sm:grid-cols-2 ${result.kind === 'lab_book_photo' ? 'lg:grid-cols-4' : ''}`}>
                    {result.kind === 'lab_book_photo' ? (
                      <>
                        {field(`rows.${i}.date`, 'Date', { type: 'date' })}
                        {field(`rows.${i}.organism`, 'Organism', { options: refs.data!.organisms })}
                        {field(`rows.${i}.antibiotic`, 'Antibiotic', { options: refs.data!.antibiotics })}
                        {field(`rows.${i}.result`, 'Result', { options: ['S', 'I', 'R'].map((x) => ({ id: x, name: x })) })}
                      </>
                    ) : (
                      <>
                        {field(`readings.${i}.timestamp`, 'Time', { type: 'datetime-local' })}
                        {field(`readings.${i}.temp_c`, 'Temperature °C', { type: 'number' })}
                      </>
                    )}
                  </div>
                  <button type="button" className="mt-2 text-xs text-slate-600 underline" onClick={() => setSkipped((s) => [...s, i])}>
                    Leave this row out
                  </button>
                </fieldset>
              ))}
            </>
          )}
          <button type="button" disabled={!!busy || result.alreadyConfirmed || !allowed} onClick={() => void confirm()} className="rounded-md bg-teal-700 px-4 py-2 font-medium text-white disabled:opacity-50">
            Confirm
          </button>
        </div>
      )}
    </Page>
  );
}
