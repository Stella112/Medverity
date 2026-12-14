// File a suspected treatment failure or quality complaint. No patient data and no free text.
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Empty, ErrorState, Loading, Page, SyntheticTag } from '../components/ui.tsx';
import { api, useFetch } from '../lib/api.ts';
import { date, title } from '../lib/format.ts';
import { loadIdentity, switchIdentity } from '../lib/role.ts';

interface Named {
  id: string;
  name: string;
}
interface Data {
  facilities: Named[];
  products: (Named & { is_antibiotic: boolean })[];
  organisms: Named[];
  reports: {
    id: string;
    type: string;
    week: string;
    facility: string;
    product: string;
    batch_number: string | null;
    organism: string | null;
    reporter: string;
    public_approved: boolean;
    is_synthetic: boolean;
  }[];
}

const input = 'w-full rounded-md border border-slate-300 bg-white px-2 py-2';
const today = () => new Date().toISOString().slice(0, 10);
const empty = () => ({ type: 'treatment_failure', facilityId: '', productId: '', batch: '', organismId: '', date: today() });

export default function ReportFailure() {
  const { data, error, reload } = useFetch<Data>('/api/reports');
  const { role } = loadIdentity();
  const canFile = role === 'pharmacist' || role === 'clinician';
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const [sent, setSent] = useState<{ caseId: string | null }>();

  const set = (key: keyof ReturnType<typeof empty>) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const product = data?.products.find((p) => p.id === form.productId);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy('file');
    setFailed(undefined);
    setSent(undefined);
    try {
      const out = await api<{ caseId: string | null }>('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          type: form.type,
          facilityId: form.facilityId,
          productId: form.productId,
          batchNumber: form.batch.trim() || null,
          organismId: product?.is_antibiotic && form.organismId ? form.organismId : null,
          date: form.date,
        }),
      });
      setSent(out);
      setForm(empty());
      await reload();
    } catch (err) {
      setFailed(err instanceof Error ? err.message : 'The report could not be saved.');
    } finally {
      setBusy(undefined);
    }
  }

  async function approve(id: string) {
    setBusy(id);
    setFailed(undefined);
    try {
      await api(`/api/reports/${id}/approve`, { method: 'POST', body: '{}' });
      await reload();
    } catch (err) {
      setFailed(err instanceof Error ? err.message : 'That did not work.');
    } finally {
      setBusy(undefined);
    }
  }

  const select = (key: 'facilityId' | 'productId' | 'organismId', label: string, options: Named[], required = true) => (
    <label className="text-sm">
      {label}
      <select className={input} required={required} value={form[key]} onChange={set(key)}>
        <option value="">{required ? 'Choose…' : 'Not known'}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Page title="Report a suspected failure" intro="A medicine that did not work as expected, or a pack that looks wrong. No patient details.">
      {!canFile && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 p-4 text-sm">
          Pharmacists and clinicians file reports.{' '}
          <button type="button" className="font-medium text-teal-800 underline" onClick={() => switchIdentity({ role: 'pharmacist', user: 'Demo Pharmacist A' })}>
            Switch to Demo Pharmacist A
          </button>
        </div>
      )}
      {error && <ErrorState message={error} onRetry={() => void reload()} />}
      {!data && !error && <Loading label="Loading the form" />}
      {sent && (
        <p role="status" className="rounded-lg border border-teal-600 bg-teal-50 p-3 text-sm">
          Report saved.{' '}
          {sent.caseId ? (
            <Link className="underline" to={`/case/${sent.caseId}`}>
              It is part of an open case.
            </Link>
          ) : (
            'No case yet: a case opens once enough failures are reported for one medicine.'
          )}
        </p>
      )}
      {failed && <ErrorState message={failed} />}

      {data && canFile && (
        <form onSubmit={(e) => void submit(e)} className="space-y-3 rounded-lg border border-slate-200 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              What happened
              <select className={input} value={form.type} onChange={set('type')}>
                <option value="treatment_failure">Treatment failure</option>
                <option value="quality_complaint">Quality complaint</option>
              </select>
            </label>
            {select('facilityId', 'Facility', data.facilities)}
            {select('productId', 'Medicine', data.products)}
            <label className="text-sm">
              Batch number (leave empty if not known)
              <input className={input} value={form.batch} onChange={set('batch')} maxLength={40} pattern="[A-Za-z0-9\/\-]{2,40}" />
            </label>
            {product?.is_antibiotic && select('organismId', 'Organism isolated (optional)', data.organisms, false)}
            <label className="text-sm">
              Date
              <input className={input} type="date" required max={today()} value={form.date} onChange={set('date')} />
            </label>
          </div>
          <button type="submit" className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={busy === 'file'}>
            {busy === 'file' ? 'Saving…' : 'Send report'}
          </button>
        </form>
      )}

      {data && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Recent reports</h2>
          <p className="text-sm text-slate-600">A report stays private until an investigator approves it for the public check.</p>
          {data.reports.length === 0 && <Empty>No reports yet.</Empty>}
          <ul className="space-y-2">
            {data.reports.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm">
                <span>
                  {title(r.type)}: {r.product}
                  {r.batch_number && `, batch ${r.batch_number}`} at {r.facility}, week of {date(r.week)}
                  {r.organism && ` (${r.organism})`} <span className="text-slate-500">by {r.reporter}</span> {r.is_synthetic && <SyntheticTag />}
                </span>
                {r.public_approved ? (
                  <span className="text-teal-800">Approved for the public check</span>
                ) : (
                  role === 'investigator' &&
                  r.batch_number && (
                    <button
                      type="button"
                      className="rounded-md border border-slate-300 px-3 py-1.5 font-medium disabled:opacity-50"
                      disabled={busy === r.id}
                      onClick={() => void approve(r.id)}
                    >
                      Approve for public check
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}
