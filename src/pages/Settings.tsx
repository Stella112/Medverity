import { useState } from 'react';
import { ErrorState, Loading, Page } from '../components/ui.tsx';
import { api, useFetch } from '../lib/api.ts';
import { loadIdentity } from '../lib/role.ts';

interface Data {
  settings: { key: string; value: string | number }[];
  editable: boolean;
}

// Plain names for the database keys, grouped by what they control.
const GROUPS: [string, [string, string][]][] = [
  ['Opening a case', [
    ['case_multi_count', 'Failure reports needed, across facilities'],
    ['case_multi_facilities', 'Facilities those reports must come from'],
    ['case_single_count', 'Failure reports needed at one facility'],
    ['window_weeks', 'Weeks a case looks at'],
    ['baseline_weeks', 'Earlier weeks used for comparison'],
  ]],
  ['Weighing the evidence', [
    ['min_results', 'Fewest results before a percentage is shown'],
    ['resistance_rise', 'Rise in resistant share that supports resistance'],
    ['resistance_flat', 'Rise small enough to weaken resistance'],
    ['fisher_p', 'Exact test cut-off'],
    ['quality_top_share', 'Share of failures on one batch that supports poor quality'],
    ['quality_spread_share', 'Largest batch share that counts as spread out'],
    ['coverage_min', 'Least temperature log coverage to judge storage'],
    ['coverage_good', 'Log coverage needed to rule storage out'],
    ['jaccard_overlap', 'Site overlap at which two causes cannot be separated'],
  ]],
  ['AI use', [
    ['model_reader_a', 'First reader'],
    ['model_reader_b', 'Second reader'],
    ['model_text', 'Text drafting'],
    ['ai_visitor_daily_cap', 'Calls per visitor per day'],
    ['ai_global_daily_cap', 'Calls in total per day'],
    ['ai_max_tokens', 'Longest reply, in tokens'],
  ]],
];

export default function Settings() {
  const { data, error, reload } = useFetch<Data>('/api/settings');
  const investigator = loadIdentity().role === 'investigator';
  const [passcode, setPasscode] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string>();

  async function save(key: string) {
    setMessage(undefined);
    try {
      await api('/api/settings', { method: 'POST', body: JSON.stringify({ passcode, key, value: edits[key] }) });
      setMessage(`Saved ${key}.`);
      await reload();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not save.');
    }
  }

  const editable = !!data?.editable && investigator;
  return (
    <Page title="Settings" intro="The limits the rules use. Changing one needs no new release.">
      {error && <ErrorState message={error} onRetry={() => void reload()} />}
      {!data && !error && <Loading />}
      {data && !editable && (
        <p className="text-sm text-slate-600">
          {data.editable ? 'Only an investigator can change settings.' : 'Read-only: no admin passcode is set on this site.'}
        </p>
      )}
      {editable && (
        <label className="block max-w-xs text-sm">
          Admin passcode
          <input
            type="password"
            autoComplete="off"
            className="w-full rounded-md border border-slate-300 px-2 py-1.5"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
          />
        </label>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {data &&
        (() => {
          const named = new Set(GROUPS.flatMap(([, keys]) => keys.map(([k]) => k)));
          const rest = data.settings.filter((s) => !named.has(s.key)).map((s): [string, string] => [s.key, s.key]);
          return [...GROUPS, ...(rest.length ? [['Other', rest] as (typeof GROUPS)[number]] : [])].map(([heading, keys]) => (
            <section key={heading} className="rounded-lg border border-slate-200 p-4">
              <h2 className="font-semibold">{heading}</h2>
              <ul className="mt-2 divide-y divide-slate-100">
                {keys.map(([key, label]) => {
                  const s = data.settings.find((x) => x.key === key);
                  if (!s) return null;
                  return (
                    <li key={key} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span>{label}</span>
                      {editable ? (
                        <span className="flex gap-2">
                          <input
                            aria-label={label}
                            className="w-48 rounded-md border border-slate-300 px-2 py-1"
                            value={edits[key] ?? String(s.value)}
                            onChange={(e) => setEdits({ ...edits, [key]: e.target.value })}
                          />
                          <button
                            type="button"
                            className="rounded-md border border-slate-300 px-3 py-1 font-medium disabled:opacity-50"
                            disabled={!passcode || !(key in edits)}
                            onClick={() => void save(key)}
                          >
                            Save
                          </button>
                        </span>
                      ) : (
                        <span className="font-medium">{String(s.value)}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ));
        })()}
    </Page>
  );
}
