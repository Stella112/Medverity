// The printable evidence report. Hidden on screen; window.print() shows only this.
import { date, title } from '../lib/format.ts';
import type { CaseData } from '../lib/types.ts';
import { HYPOTHESIS } from './StateChip.tsx';

export default function Report({ data, summary }: { data: CaseData; summary: { text: string; evidence_ids: string[] }[] }) {
  const c = data.case;
  const ref = (ids: string[]) => {
    const found = ids.map((id) => data.evidence.findIndex((e) => e.id === id) + 1).filter((n) => n > 0);
    return found.length ? `[${found.map((n) => `E${n}`).join(', ')}]` : '';
  };
  return (
    <article className="hidden text-sm print:block">
      <h1 className="text-xl font-bold">Medverity evidence report: {c.product}</h1>
      <p>
        {c.is_synthetic && 'Synthetic demo data. '}Window {date(c.window_start)} to {date(c.window_end)}. Status: {title(c.status)}. Owner:{' '}
        {c.owner}.
      </p>
      <p>Facilities: {data.facilities.map((f) => f.name).join('; ')}</p>
      <h2 className="mt-3 font-bold">Findings</h2>
      <ul>
        {data.hypotheses.map((h) => (
          <li key={h.hypothesis}>
            <strong>
              {HYPOTHESIS[h.hypothesis]}: {title(h.state)}.
            </strong>{' '}
            {h.reason} {ref(h.evidence_ids)}
          </li>
        ))}
        {!c.is_antibiotic && <li>Resistance: not applicable.</li>}
      </ul>
      {summary.length > 0 && (
        <>
          <h2 className="mt-3 font-bold">Summary (AI-drafted from evidence, check before use)</h2>
          <p>
            {summary.map((s, i) => (
              <span key={i}>
                {s.text} {ref(s.evidence_ids)}{' '}
              </span>
            ))}
          </p>
        </>
      )}
      <p className="mt-2">
        <strong>Next best test:</strong> {data.nextTest}
      </p>
      <h2 className="mt-3 font-bold">Actions</h2>
      <ul>
        {data.actions.map((a) => (
          <li key={a.id}>
            {title(a.type)} {a.batch_number}: {a.owner}, due {date(a.due_date)}, {a.status === 'done' ? 'done' : 'open'}.
            {a.type === 'recall' && ` Acknowledged by ${data.acks.filter((x) => x.action_id === a.id).length} of ${a.facilities?.length ?? 0}.`}
          </li>
        ))}
      </ul>
      <h2 className="mt-3 font-bold">Open before closing</h2>
      <ul>
        {data.blockers.length === 0 ? <li>Nothing.</li> : data.blockers.map((b, i) => <li key={i}>{b.detail}</li>)}
      </ul>
      <h2 className="mt-3 font-bold">Evidence records</h2>
      <ul>
        {data.evidence.map((e, i) => (
          <li key={e.id}>
            E{i + 1}: {title(e.kind)}, {e.facility}, confirmed by {e.confirmed_by ?? 'nobody yet'} on {date(e.confirmed_at)} ({e.id})
          </li>
        ))}
      </ul>
      <h2 className="mt-3 font-bold">Audit trail (times in UTC)</h2>
      <ul>
        {data.history.map((h, i) => (
          <li key={i}>
            {h.at}: {title(h.action)}, {h.actor}
          </li>
        ))}
      </ul>
      <p className="mt-4">These are screening findings from fixed rules, not a verdict on any medicine.</p>
    </article>
  );
}
