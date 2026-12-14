// Public batch check: no sign-in, no role. Never states that a medicine is all right.
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { PackReading } from '../ai/schemas.ts';
import { ErrorState, Loading, Page, SyntheticTag } from '../components/ui.tsx';
import { api, useFetch } from '../lib/api.ts';
import { downscale, sha256, toBase64 } from '../lib/downscale.ts';
import { date } from '../lib/format.ts';

const DISCLAIMER = 'Not on any alert we hold. This does not mean the medicine is safe.';

interface Data {
  products: string[];
  result?: 'on_alert' | 'details_wrong' | 'not_listed';
  alerts?: { finding: string; publish_date: string; source_url: string; is_synthetic: boolean }[];
  issues?: string[];
  reports?: number;
}

const input = 'w-full rounded-md border border-slate-300 bg-white px-2 py-2';
const button = 'rounded-md border border-slate-300 px-3 py-2 text-sm font-medium disabled:opacity-50';

const day = (v: string | null) => {
  if (!v) return '';
  if (/^\d{4}-\d{2}$/.test(v)) return `${v}-01`;
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
};

export default function Check() {
  const [params, setParams] = useSearchParams();
  const asked = {
    p: params.get('p') ?? '',
    b: params.get('b') ?? '',
    m: params.get('m') ?? '',
    e: params.get('e') ?? '',
    r: params.get('r') ?? '',
  };
  const query = new URLSearchParams(Object.entries(asked).filter(([, v]) => v)).toString();
  const { data, error, loading, reload } = useFetch<Data>(`/api/check${query ? `?${query}` : ''}`);
  const [form, setForm] = useState(asked);
  const [reading, setReading] = useState<{ busy?: boolean; error?: string; note?: string; batch?: string | null }>({});
  const [copied, setCopied] = useState<string>();

  async function read(file: Blob, isSample: boolean) {
    setReading({ busy: true });
    try {
      const blob = isSample ? file : await downscale(file as File);
      const out = await api<{ reading: PackReading; model: string; source: string }>('/api/check/read', {
        method: 'POST',
        body: JSON.stringify({ mime: blob.type, data: await toBase64(blob), hash: await sha256(blob) }),
      });
      const r = out.reading;
      setForm({
        p: r.product_name ?? '',
        b: '',
        m: day(r.mfg_date),
        e: day(r.expiry_date),
        r: r.registration_number ?? '',
      });
      const from = out.source === 'preextracted' ? ' (pre-extracted sample result)' : '';
      setReading({ note: `Read by ${out.model}${from}. Type the batch number, check every field against the pack, then press Check.`, batch: r.batch_number });
    } catch (e) {
      setReading({ error: e instanceof Error ? e.message : 'The photo could not be read.' });
    }
  }

  async function sample() {
    const response = await fetch('/samples/pack.png');
    await read(await response.blob(), true);
  }

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void read(file, false);
    e.target.value = '';
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    setCopied(undefined);
    setParams(Object.fromEntries(Object.entries(form).filter(([, v]) => v.trim())));
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied('Link copied.');
    } catch {
      setCopied(window.location.href);
    }
  }

  const field = (key: keyof typeof form, label: string, extra: { required?: boolean; list?: string; type?: string } = {}) => (
    <label className="text-sm">
      {label}
      <input className={input} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...extra} />
    </label>
  );

  return (
    <Page title="Public batch check" intro="Is this batch on an alert we hold? No sign-up.">
      {/* A real regulator alert must not sit under the demo label. */}
      {!data?.alerts?.some((a) => !a.is_synthetic) && <SyntheticTag />}
      <form onSubmit={submit} className="space-y-3 rounded-lg border border-slate-200 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <label className={`${button} cursor-pointer focus-within:outline-2`}>
            Photograph the pack
            <input type="file" accept="image/png,image/jpeg" capture="environment" className="sr-only" onChange={pick} />
          </label>
          <button type="button" className={button} disabled={reading.busy} onClick={() => void sample()}>
            Use the sample pack
          </button>
          {reading.busy && <Loading label="Reading the pack" />}
        </div>
        <p className="text-xs text-slate-500">A pack photo is sent to an AI model through Netlify AI Gateway to be read.</p>
        {reading.note && (
          <p role="status" className="text-sm text-teal-800">
            {reading.note}
          </p>
        )}
        {reading.batch && !form.b && (
          <p className="text-sm">
            The reader saw batch <strong className="font-mono">{reading.batch}</strong>.{' '}
            <button type="button" className="text-teal-800 underline" onClick={() => setForm({ ...form, b: reading.batch! })}>
              It matches my pack, use it
            </button>
          </p>
        )}
        {reading.error && <ErrorState message={reading.error} />}
        <div className="grid gap-3 sm:grid-cols-2">
          {field('p', 'Medicine name', { required: true, list: 'products' })}
          {field('b', 'Batch number', { required: true })}
          {field('m', 'Manufacturing date (optional)', { type: 'date' })}
          {field('e', 'Expiry date (optional)', { type: 'date' })}
          {field('r', 'Registration number (optional)')}
        </div>
        <datalist id="products">
          {data?.products.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        <button type="submit" className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white">
          Check
        </button>
      </form>

      {loading && query && <Loading label="Checking" />}
      {error && <ErrorState message={error} onRetry={() => void reload()} />}

      {!loading && data?.result && (
        <section
          aria-live="polite"
          className={`rounded-lg border-2 p-4 ${data.result === 'not_listed' ? 'border-slate-300' : 'border-amber-500 bg-amber-50'}`}
        >
          <p className="text-sm text-slate-600">
            {asked.p} · batch {asked.b}
          </p>
          {data.result === 'on_alert' && (
            <>
              <h2 className="text-lg font-semibold">On an alert</h2>
              {data.alerts!.map((a, i) => (
                <div key={i} className="mt-2 text-sm">
                  <p>{a.finding}</p>
                  <p>
                    Published {date(a.publish_date)} ·{' '}
                    {a.is_synthetic ? (
                      <strong>Synthetic demo alert</strong>
                    ) : (
                      <a className="text-teal-800 underline" href={a.source_url} rel="noreferrer" target="_blank">
                        Regulator source
                      </a>
                    )}
                  </p>
                </div>
              ))}
              <p className="mt-2 text-sm">Keep the pack and speak to the pharmacist who supplied it.</p>
            </>
          )}
          {data.result === 'details_wrong' && <h2 className="text-lg font-semibold">The details look wrong</h2>}
          {data.result === 'not_listed' && <h2 className="text-lg font-semibold">{DISCLAIMER}</h2>}
          {data.issues!.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-sm">
              {data.issues!.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          )}
          {data.result === 'details_wrong' && <p className="mt-2 text-sm">Show the pack to a pharmacist. {DISCLAIMER}</p>}
          {!!data.reports && (
            <p className="mt-2 text-sm">
              {data.reports} report(s) on this batch were approved for publication. They are not a regulator finding.
            </p>
          )}
          <button type="button" className={`${button} mt-3 bg-white`} onClick={() => void copy()}>
            Copy link to this result
          </button>
          {copied && (
            <p role="status" className="mt-1 break-all text-sm">
              {copied}
            </p>
          )}
        </section>
      )}
    </Page>
  );
}
