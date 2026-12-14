import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import StateChip, { HYPOTHESIS } from '../components/StateChip.tsx';
import { Empty, ErrorState, Loading, Page, SyntheticTag } from '../components/ui.tsx';
import { useFetch } from '../lib/api.ts';
import { date, title } from '../lib/format.ts';

interface Data {
  cases: { id: string; product: string; owner: string; status: string; age_days: number; states: { hypothesis: string; state: string }[] | null; is_synthetic: boolean }[];
  overdue: { case_id: string; facility: string; batch_number: string; due_date: string; is_synthetic: boolean }[];
  followups: { id: string; patient_code: string; due_date: string; is_synthetic: boolean }[];
  handovers: { id: string; item_type: string; from_name: string; is_synthetic: boolean }[];
  pending: { id: string; kind: string; created_at: string; is_synthetic: boolean }[];
}

const card = 'flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3';

function Block({ heading, count, children, empty }: { heading: string; count: number; children: ReactNode; empty: string }) {
  return (
    <section aria-label={heading} className="space-y-2">
      <h2 className="text-lg font-semibold">
        {heading} <span className="text-slate-500">({count})</span>
      </h2>
      {count === 0 ? <Empty>{empty}</Empty> : children}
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

  return (
    <Page title="Morning queue">
      {banner && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 p-4">
          <p className="font-medium">What is this?</p>
          <p className="mt-1 text-sm text-slate-700">
            A medicine safety investigation desk. When patients stop responding to a medicine, it joins lab results, batch records and
            temperature logs to see which cause the evidence supports, then tracks recalls, patient reviews and handovers until the case
            can close. Everything here is synthetic.
          </p>
          <div className="mt-3 flex gap-2">
            {onTour && (
              <button type="button" onClick={onTour} className="rounded-md bg-teal-700 px-3 py-1.5 text-sm font-medium text-white">
                Take the 60-second tour
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                localStorage.setItem('medverity.banner', 'closed');
                setBanner(false);
              }}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            >
              Hide
            </button>
          </div>
        </div>
      )}

      {loading && <Loading label="Loading the queue" />}
      {error && <ErrorState message={error} onRetry={() => void reload()} />}
      {data && (
        <div className="space-y-8">
          <Block heading="Open cases" count={data.cases.length} empty="No open cases.">
            <ul className="space-y-2">
              {data.cases.map((c) => (
                <li key={c.id} className={card}>
                  <div>
                    <Link to={`/case/${c.id}`} className="font-medium text-teal-800 underline">
                      {c.product}
                    </Link>
                    <p className="text-sm text-slate-600">
                      {c.age_days <= 0 ? 'Opened today' : `Open ${c.age_days} day(s)`} · {c.owner} · {title(c.status)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Leading states={c.states} />
                    {c.is_synthetic && <SyntheticTag />}
                  </div>
                </li>
              ))}
            </ul>
          </Block>

          <Block heading="Overdue recall acknowledgements" count={data.overdue.length} empty="No recall acknowledgement is overdue.">
            <ul className="space-y-2">
              {data.overdue.map((o) => (
                <li key={`${o.case_id}${o.facility}`} className={card}>
                  <Link to={`/case/${o.case_id}?tab=loop`} className="text-teal-800 underline">
                    {o.facility}: batch {o.batch_number}, due {date(o.due_date)}
                  </Link>
                  {o.is_synthetic && <SyntheticTag />}
                </li>
              ))}
            </ul>
          </Block>

          <Block heading="My follow-up tasks" count={data.followups.length} empty="No follow-up tasks are assigned to you. Clinicians see theirs here.">
            <ul className="space-y-2">
              {data.followups.slice(0, 5).map((f) => (
                <li key={f.id} className={card}>
                  <Link to="/followup" className="text-teal-800 underline">
                    {f.patient_code}, due {date(f.due_date)}
                  </Link>
                  {f.is_synthetic && <SyntheticTag />}
                </li>
              ))}
            </ul>
          </Block>

          <Block heading="Handover items waiting for me" count={data.handovers.length} empty="Nothing is waiting for you to accept.">
            <Link to="/handover" className="text-teal-800 underline">
              Review {data.handovers.length} item(s) from {data.handovers[0]?.from_name}
            </Link>
          </Block>

          <Block heading="Evidence awaiting confirmation" count={data.pending.length} empty="No reading is waiting to be confirmed.">
            <ul className="space-y-2">
              {data.pending.map((p) => (
                <li key={p.id} className={card}>
                  <Link to="/intake" className="text-teal-800 underline">
                    {title(p.kind)} read {date(p.created_at)}
                  </Link>
                  {p.is_synthetic && <SyntheticTag />}
                </li>
              ))}
            </ul>
          </Block>
        </div>
      )}
    </Page>
  );
}
