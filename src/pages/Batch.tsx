import { Link, useParams } from 'react-router-dom';
import { Empty, ErrorState, Loading, Page, SyntheticTag } from '../components/ui.tsx';
import { useFetch } from '../lib/api.ts';
import { date, number, title } from '../lib/format.ts';

interface Data {
  batch: {
    batch_number: string;
    product: string;
    min_c: number;
    max_c: number;
    mfg_date: string | null;
    expiry_date: string | null;
    registration_number: string | null;
    manufacturer: string | null;
    expiry_not_after_mfg: boolean;
    registration_bad: boolean;
    confirmed_inconsistency: boolean;
    is_synthetic: boolean;
  };
  alerts: { finding: string; publish_date: string; source_url: string; is_synthetic: boolean }[];
  reports: { id: string; type: string; status: string; week: string; facility: string }[];
  dispensing: { week: string; units: number }[];
  storage: { name: string; readings: number; hours_above: number; hours_below: number; lowest: number | null; highest: number | null }[];
  timeline: { day: string; what: string }[];
}

const box = 'rounded-lg border border-slate-200 p-4';

function Bars({ rows }: { rows: Data['dispensing'] }) {
  const max = Math.max(1, ...rows.map((r) => r.units));
  const width = Math.max(280, rows.length * 36);
  return (
    <div className="mt-2 overflow-x-auto">
      <svg width={width} height="140" role="img" aria-label={`Units dispensed per week: ${rows.map((r) => `${date(r.week)} ${r.units}`).join(', ')}`}>
        {rows.map((r, i) => {
          const h = Math.round((r.units / max) * 100);
          return (
            <g key={r.week} transform={`translate(${i * 36}, 0)`}>
              <rect x="6" y={116 - h} width="24" height={h} className="fill-teal-700" />
              <text x="18" y={110 - h} textAnchor="middle" className="fill-slate-700 text-[10px]">
                {r.units}
              </text>
              <text x="18" y="132" textAnchor="middle" className="fill-slate-500 text-[9px]">
                {r.week.slice(5)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function Batch() {
  const { id } = useParams();
  const { data, error, reload } = useFetch<Data>(`/api/batches/${id}`);
  if (error) return <ErrorState message={error} onRetry={() => void reload()} />;
  if (!data) return <Loading label="Loading the batch" />;
  const b = data.batch;
  const checks = [
    { label: 'Expiry date is after manufacturing date', ok: !b.expiry_not_after_mfg, known: !!(b.mfg_date && b.expiry_date) },
    { label: 'Registration number has the expected format', ok: !b.registration_bad, known: !!b.registration_number },
    { label: 'No inconsistency recorded at confirmation', ok: !b.confirmed_inconsistency, known: true },
  ];

  return (
    <Page title={`Batch ${b.batch_number}`} intro={`${b.product} · batch passport`}>
      {b.is_synthetic && <SyntheticTag />}

      {data.alerts.map((a, i) => (
        <div key={i} role="alert" className="rounded-lg border-2 border-amber-500 bg-amber-50 p-4">
          <p className="font-semibold">This batch is on an alert</p>
          <p className="text-sm">{a.finding}</p>
          <p className="mt-1 text-sm">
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

      <section className={box}>
        <h2 className="font-semibold">Pack checks</h2>
        <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-slate-500">Manufacturer</dt>
            <dd>{b.manufacturer ?? 'unknown'}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Manufactured</dt>
            <dd>{date(b.mfg_date)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Expires</dt>
            <dd>{date(b.expiry_date)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Registration</dt>
            <dd>{b.registration_number ?? 'unknown'}</dd>
          </div>
        </dl>
        <ul className="mt-2 text-sm">
          {checks.map((c) => (
            <li key={c.label}>
              <strong>{!c.known ? 'Not checked' : c.ok ? 'Passes' : 'Does not pass'}:</strong> {c.label}
            </li>
          ))}
        </ul>
      </section>

      <section className={box}>
        <h2 className="font-semibold">Reports on this batch ({data.reports.length})</h2>
        {data.reports.length === 0 ? (
          <p className="mt-1 text-sm text-slate-600">None.</p>
        ) : (
          <ul className="mt-1 list-disc pl-5 text-sm">
            {data.reports.map((r) => (
              <li key={r.id}>
                {title(r.type)} at {r.facility}, week of {date(r.week)} ({r.status})
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={box}>
        <h2 className="font-semibold">Units dispensed per week</h2>
        {data.dispensing.length === 0 ? <Empty>No dispensing counts for this batch.</Empty> : <Bars rows={data.dispensing} />}
      </section>

      <section className={box}>
        <h2 className="font-semibold">Storage history where it was held</h2>
        <p className="text-sm text-slate-600">
          Limits for this product: {number(b.min_c)} to {number(b.max_c)} °C.
        </p>
        {data.storage.length === 0 ? (
          <Empty>No sites on record.</Empty>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {data.storage.map((s) => (
              <li key={s.name} className="py-2">
                <span className="font-medium">{s.name}</span>:{' '}
                {s.readings === 0
                  ? 'no temperature record.'
                  : `${number(s.readings)} readings, ${s.lowest} to ${s.highest} °C, ${number(s.hours_above)} h above and ${number(s.hours_below)} h below.`}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={box}>
        <h2 className="font-semibold">Timeline</h2>
        <ol className="mt-2 space-y-1 text-sm">
          {data.timeline.map((t, i) => (
            <li key={i}>
              <span className="inline-block w-28 text-slate-500">{date(t.day)}</span>
              {t.what}
            </li>
          ))}
        </ol>
      </section>

      <Link className="text-teal-800 underline" to={`/check?p=${encodeURIComponent(b.product)}&b=${encodeURIComponent(b.batch_number)}`}>
        Open the public check for this batch
      </Link>
    </Page>
  );
}
