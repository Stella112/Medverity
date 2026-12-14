import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import StateChip, { HYPOTHESIS } from '../components/StateChip.tsx';
import { ErrorState, Loading, Page, SyntheticTag } from '../components/ui.tsx';
import { useFetch } from '../lib/api.ts';
import { date, title } from '../lib/format.ts';
import { loadIdentity } from '../lib/role.ts';

interface Data {
  cases: { id: string; product: string; owner: string; status: string; age_days: number; states: { hypothesis: string; state: string }[] | null; failures: number; is_synthetic: boolean }[];
  overdue: { case_id: string; facility: string; batch_number: string; due_date: string; is_synthetic: boolean }[];
  followups: { id: string; patient_code: string; due_date: string; is_synthetic: boolean }[];
  handovers: { id: string; label: string; from_name: string; to_name: string; mine: boolean; is_synthetic: boolean }[];
  pending: { id: string; kind: string; created_at: string; is_synthetic: boolean }[];
}

const link = 'text-teal-800 underline';

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

function Tile({ label, count, warn }: { label: string; count: number; warn?: boolean }) {
  return (
    <div className={`rounded-lg border p-3 ${warn && count > 0 ? 'border-amber-300' : 'border-slate-200'}`}>
      <p className={`text-2xl font-semibold ${warn && count > 0 ? 'text-amber-700' : ''}`}>{count}</p>
      <p className="text-xs text-slate-600">{label}</p>
    </div>
  );
}

function Panel({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section aria-label={heading} className="rounded-lg border border-slate-200 p-4">
      <h2 className="text-sm font-semibold">{heading}</h2>
      <ul className="mt-2 space-y-2 text-sm">{children}</ul>
    </section>
  );
}

/** Supported causes lead; otherwise say there is none yet. */
function Leading({ states }: { states: Data['cases'][number]['states'] }) {
  const leading = (states ?? []).filter((s) => s.state === 'supported' || s.state === 'cannot_separate');
  if (leading.length === 0) return <StateChip state="open" prefix="No leading cause yet" />;
  return (
    <>
      {leading.map((s) => (
        <StateChip key={s.hypothesis} state={s.state} prefix={HYPOTHESIS[s.hypothesis]} />
      ))}
    </>
  );
}

export default function Queue({ onTour }: { onTour?: () => void }) {
  const { data, error, loading, reload } = useFetch<Data>('/api/queue');
  const [banner, setBanner] = useState(() => localStorage.getItem('medverity.banner') !== 'closed');

  const onTourClick = onTour && (
    <button type="button" onClick={onTour} className="w-full rounded-md bg-teal-700 px-5 py-3.5 font-semibold text-white">
      Take the 60-second tour
    </button>
  );

  return (
    <Page title="Morning queue" intro={`${greeting()}, ${loadIdentity().user}. Here is what needs attention today.`}>
      <div className="space-y-3">
        {onTourClick}
        {banner && (
          <p className="text-sm text-slate-600">
            When a medicine stops working, this desk finds which cause the evidence supports and tracks what is done about it.{' '}
            <button
              type="button"
              className="underline"
              onClick={() => {
                localStorage.setItem('medverity.banner', 'closed');
                setBanner(false);
              }}
            >
              Hide
            </button>
          </p>
        )}
      </div>

      {loading && <Loading label="Loading the queue" />}
      {error && <ErrorState message={error} onRetry={() => void reload()} />}
      {data && (
        <div className="space-y-4">
          {/* Unaccepted handovers stay at the top until someone takes them. */}
          {data.handovers.length > 0 && (
            <section aria-label="Unaccepted handovers" className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-amber-400 bg-amber-50 px-4 py-3 text-sm">
              <h2 className="font-semibold">
                {data.handovers.length} {data.handovers.length === 1 ? 'handover' : 'handovers'} not accepted · <span className="text-amber-800">Overdue</span>
              </h2>
              <p className="flex-1 basis-64 text-slate-700">
                From {[...new Set(data.handovers.map((h) => h.from_name))].join(', ')} to{' '}
                {[...new Set(data.handovers.map((h) => (h.mine ? 'you' : h.to_name)))].join(', ')}
              </p>
              <Link to="/handover" className={`font-medium ${link}`}>
                Open handover
              </Link>
            </section>
          )}

          {data.overdue.length > 0 && (
            <section aria-label="Overdue recall acknowledgements" className="rounded-lg border border-amber-400 bg-amber-50 px-4 py-3 text-sm">
              <h2 className="font-semibold">
                {data.overdue.length} recall {data.overdue.length === 1 ? 'confirmation' : 'confirmations'} <span className="text-amber-800">overdue</span>
              </h2>
              <ul className="mt-1 space-y-1">
                {data.overdue.map((o) => (
                  <li key={`${o.case_id}${o.facility}`}>
                    <Link to={`/case/${o.case_id}?tab=loop`} className={link}>
                      {o.facility}
                    </Link>
                    <span className="text-slate-700">
                      : batch {o.batch_number}, due {date(o.due_date)}
                    </span>{' '}
                    {o.is_synthetic && <SyntheticTag />}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile label="Open cases" count={data.cases.length} />
            <Tile label="Overdue recall confirmations" count={data.overdue.length} warn />
            <Tile label="My follow-up tasks" count={data.followups.length} />
            <Tile label="Readings to confirm" count={data.pending.length} />
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-3">
            <section aria-label="Open cases" className={`space-y-3 ${data.followups.length + data.pending.length > 0 ? 'lg:col-span-2' : 'lg:col-span-3'}`}>
              <h2 className="font-semibold">Open cases</h2>
              {data.cases.length === 0 && <p className="text-sm text-slate-600">No open cases.</p>}
              <ul className="space-y-3">
                {data.cases.map((c) => (
                  <li key={c.id} className="relative rounded-lg border border-slate-200 p-4 hover:border-teal-600">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      {/* The link covers the whole card. */}
                      <Link to={`/case/${c.id}`} className="font-semibold after:absolute after:inset-0">
                        {c.product}
                      </Link>
                      <div className="flex flex-wrap gap-2">
                        <Leading states={c.states} />
                      </div>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">
                      {c.age_days <= 0 ? 'Opened today' : `${c.age_days} days open`}
                      {c.failures > 0 && ` · ${c.failures} failure reports`} · {c.owner}
                    </p>
                    {c.is_synthetic && <SyntheticTag />}
                  </li>
                ))}
              </ul>
            </section>

            <div className="space-y-3">
              {data.followups.length > 0 && (
                <Panel heading="My follow-up tasks">
                  {data.followups.slice(0, 5).map((f) => (
                    <li key={f.id}>
                      <Link to="/followup" className={link}>
                        {f.patient_code}
                      </Link>
                      <span className="text-slate-600">, due {date(f.due_date)} </span>
                      {f.is_synthetic && <SyntheticTag />}
                    </li>
                  ))}
                </Panel>
              )}
              {data.pending.length > 0 && (
                <Panel heading="Readings to confirm">
                  {data.pending.map((p) => (
                    <li key={p.id}>
                      <Link to="/intake" className={link}>
                        {title(p.kind)} read {date(p.created_at)}
                      </Link>{' '}
                      {p.is_synthetic && <SyntheticTag />}
                    </li>
                  ))}
                </Panel>
              )}
            </div>
          </div>
        </div>
      )}
    </Page>
  );
}
