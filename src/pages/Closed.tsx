// Public feed of closed cases an investigator has approved, in fixed wording.
import { Empty, ErrorState, Loading, Page, SyntheticTag } from '../components/ui.tsx';
import { useFetch } from '../lib/api.ts';
import { date } from '../lib/format.ts';

interface Data {
  cases: { product: string; note: string; published: string; is_synthetic: boolean }[];
}

export default function Closed() {
  const { data, error, reload } = useFetch<Data>('/api/closed');
  return (
    <Page title="Closed cases" intro="Investigations that were closed and approved for publication. No sign-up.">
      {error && <ErrorState message={error} onRetry={() => void reload()} />}
      {!data && !error && <Loading label="Loading closed cases" />}
      {data && data.cases.length === 0 && <Empty>No closed case has been published yet. An investigator publishes one from the case's Close the loop tab.</Empty>}
      <ul className="space-y-2">
        {data?.cases.map((c, i) => (
          <li key={i} className="space-y-1 rounded-lg border border-slate-200 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">{c.product}</h2>
              {c.is_synthetic && <SyntheticTag />}
            </div>
            <p className="text-sm">{c.note}</p>
            <p className="text-sm text-slate-500">Published {date(c.published)}</p>
          </li>
        ))}
      </ul>
    </Page>
  );
}
