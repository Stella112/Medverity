import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Empty, ErrorState, Loading, Page, SyntheticTag } from '../components/ui.tsx';
import { api, useFetch } from '../lib/api.ts';
import { date, title } from '../lib/format.ts';
import { loadIdentity, switchIdentity } from '../lib/role.ts';

interface Task {
  id: string;
  patient_code: string;
  type: string;
  status: string;
  outcome: string | null;
  due_date: string;
  facility: string;
  product: string;
  batch_number: string | null;
  case_id: string;
  is_synthetic: boolean;
}

const OUTCOMES = [
  ['reviewed_no_change', 'Reviewed, no change'],
  ['treatment_changed_by_clinician', 'Treatment changed by clinician'],
  ['unreachable', 'Unreachable'],
  ['no_action_needed', 'No action needed'],
  ['referred_for_testing', 'Referred for testing'],
] as const;

export default function Followup() {
  const { data, error, reload } = useFetch<{ tasks: Task[] }>('/api/followups');
  const { role } = loadIdentity();
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string>();
  const [failed, setFailed] = useState<string>();

  async function save(id: string) {
    setBusy(id);
    setFailed(undefined);
    try {
      await api(`/api/followups/${id}`, { method: 'POST', body: JSON.stringify({ outcome: picked[id] }) });
      await reload();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Page title="Patient follow-up" intro="Your review tasks, open ones first and soonest due at the top. Patients appear only as codes.">
      {role !== 'clinician' && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 p-4 text-sm">
          Follow-up tasks belong to clinicians.{' '}
          <button type="button" className="font-medium text-teal-800 underline" onClick={() => switchIdentity({ role: 'clinician', user: 'Demo Clinician A' })}>
            Switch to Demo Clinician A
          </button>
        </div>
      )}
      {error && <ErrorState message={error} onRetry={() => void reload()} />}
      {failed && <ErrorState message={failed} />}
      {!data && !error && <Loading label="Loading tasks" />}
      {data && data.tasks.length === 0 && <Empty>No tasks are assigned to you.</Empty>}
      <ul className="space-y-2">
        {data?.tasks.map((t) => (
          <li key={t.id} className="rounded-lg border border-slate-200 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">
                {t.patient_code} · {title(t.type)}
              </p>
              {t.is_synthetic && <SyntheticTag />}
            </div>
            <p className="text-sm text-slate-600">
              {t.facility} ·{' '}
              <Link className="text-teal-800 underline" to={`/case/${t.case_id}`}>
                {t.product}
              </Link>
              {t.batch_number && ` · batch ${t.batch_number}`} · due {date(t.due_date)}
            </p>
            {t.status === 'done' ? (
              <p className="mt-1 text-sm text-teal-800">Done: {OUTCOMES.find(([v]) => v === t.outcome)?.[1]}</p>
            ) : (
              role === 'clinician' && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`Outcome for ${t.patient_code}`}
                    className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
                    value={picked[t.id] ?? ''}
                    onChange={(e) => setPicked({ ...picked, [t.id]: e.target.value })}
                  >
                    <option value="">Choose an outcome…</option>
                    {OUTCOMES.map(([v, label]) => (
                      <option key={v} value={v}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="rounded-md bg-teal-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
                    disabled={!picked[t.id] || busy === t.id}
                    onClick={() => void save(t.id)}
                  >
                    {busy === t.id ? 'Saving…' : 'Mark done'}
                  </button>
                </div>
              )
            )}
          </li>
        ))}
      </ul>
    </Page>
  );
}
