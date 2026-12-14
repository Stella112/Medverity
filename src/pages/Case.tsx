import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import CloseLoop from '../components/CloseLoop.tsx';
import Report from '../components/Report.tsx';
import StateChip, { HYPOTHESIS } from '../components/StateChip.tsx';
import { Empty, ErrorState, Loading, Page, SyntheticTag } from '../components/ui.tsx';
import { api, useFetch } from '../lib/api.ts';
import { date, title } from '../lib/format.ts';
import { loadIdentity } from '../lib/role.ts';
import type { CaseData, Hypothesis, Line } from '../lib/types.ts';

type Drafted = { text: string; evidence_ids: string[] };

const button = 'rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium disabled:opacity-50';

function Lines({ heading, lines }: { heading: string; lines: Line[] }) {
  const shown = lines.slice(0, 4);
  return (
    <div>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{heading}</h4>
      {lines.length === 0 ? (
        <p className="text-sm text-slate-500">Nothing.</p>
      ) : (
        <ul className="list-disc pl-4 text-sm">
          {shown.map((l, i) => (
            <li key={i}>
              {l.evidenceId ? (
                <a className="text-teal-800 underline" href={`#ev-${l.evidenceId}`}>
                  {l.text}
                </a>
              ) : (
                l.text
              )}
            </li>
          ))}
          {lines.length > shown.length && <li className="text-slate-500">and {lines.length - shown.length} more</li>}
        </ul>
      )}
    </div>
  );
}

function Metrics({ h }: { h: Hypothesis }) {
  const m = h.metrics;
  const pct = (v: unknown) => `${Math.round(Number(v) * 100)}%`;
  const items: [string, string][] =
    h.hypothesis === 'resistance'
      ? [
          ['Results in window', String(m.n_window)],
          ['Results before', String(m.n_baseline)],
          ...(m.ns_share_window === undefined
            ? []
            : ([
                ['Non-susceptible now', pct(m.ns_share_window)],
                ['Non-susceptible before', pct(m.ns_share_baseline)],
                ['Fisher p (one-sided)', Number(m.fisher_p).toPrecision(2)],
              ] as [string, string][])),
        ]
      : h.hypothesis === 'quality'
        ? [
            ['Failures with a batch', String(m.known_batch)],
            [
              'Most common batch',
              m.top_batch
                ? `${String(m.top_batch)} (${m.small ? `${String(m.top_batch_count)} of ${String(m.known_batch)}` : pct(m.top_batch_share)})`
                : 'none',
            ],
            ['Rate', String(m.rate)],
          ]
        : [
            ['Lowest log coverage', pct(m.min_coverage)],
            ['Hours above limit', String(m.hours_above)],
            ['Hours below limit', String(m.hours_below)],
          ];
  return (
    <dl className="grid grid-cols-2 gap-x-3 text-sm">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt className="text-slate-500">{k}</dt>
          <dd className="font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Summary({ caseId, onDraft }: { caseId: string; onDraft: (s: Drafted[]) => void }) {
  const [state, setState] = useState<{ busy?: boolean; error?: string; sentences?: { text: string; evidence_ids: string[] }[]; dropped?: number }>({});
  async function draft() {
    setState({ busy: true });
    try {
      const out = await api<{ sentences: Drafted[]; dropped: number }>(`/api/cases/${caseId}/summary`, { method: 'POST', body: '{}' });
      setState(out);
      onDraft(out.sentences);
    } catch (e) {
      setState({ error: e instanceof Error ? e.message : 'Could not draft the summary.' });
    }
  }
  return (
    <section className="rounded-lg border border-slate-200 p-4">
      <h2 className="font-semibold">Case summary</h2>
      {!state.sentences && (
        <button type="button" className={`${button} mt-2`} disabled={state.busy} onClick={() => void draft()}>
          {state.busy ? 'Drafting…' : 'Draft a summary with AI'}
        </button>
      )}
      {state.error && <ErrorState message={state.error} />}
      {state.sentences && (
        <>
          <p className="mt-1 text-xs font-semibold text-amber-800">AI-drafted from evidence. Check before use.</p>
          {state.sentences.length === 0 ? (
            <Empty>No sentence passed the checks. Use the findings below.</Empty>
          ) : (
            <p className="mt-2 text-sm">
              {state.sentences.map((s, i) => (
                <span key={i}>
                  {s.text}{' '}
                  <a className="text-xs text-teal-800 underline" href={`#ev-${s.evidence_ids[0]}`}>
                    [evidence]
                  </a>{' '}
                </span>
              ))}
            </p>
          )}
          {!!state.dropped && <p className="mt-1 text-xs text-slate-500">{state.dropped} sentence(s) dropped by the checks.</p>}
        </>
      )}
    </section>
  );
}

export default function Case() {
  const { id } = useParams();
  const [drafted, setDrafted] = useState<Drafted[]>([]);
  const { data, error, loading, reload } = useFetch<CaseData>(`/api/cases/${id}`);
  const [params, setParams] = useSearchParams();
  const [rerunning, setRerunning] = useState(false);
  const [rerunError, setRerunError] = useState<string>();
  const tab = params.get('tab') === 'loop' ? 'loop' : 'desk';
  const identity = loadIdentity();

  async function rerun() {
    setRerunning(true);
    setRerunError(undefined);
    try {
      await api(`/api/cases/${id}/rerun`, { method: 'POST', body: '{}' });
      await reload();
    } catch (e) {
      setRerunError(e instanceof Error ? e.message : 'Rerun failed.');
    } finally {
      setRerunning(false);
    }
  }

  if (error) return <ErrorState message={error} onRetry={() => void reload()} />;
  if (!data) return <Loading label="Loading the case" />;
  const c = data.case;
  const ruledOut = data.hypotheses.filter((h) => h.state === 'weakened');

  return (
    <>
      <div className="print:hidden">
        <Page title={c.product} intro={`Differential desk · ${date(c.window_start)} to ${date(c.window_end)} · ${c.owner} · ${title(c.status)}`}>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
            {c.is_synthetic && <SyntheticTag />}
            <details>
              <summary className="cursor-pointer">
                {data.facilities.length} {data.facilities.length === 1 ? 'facility' : 'facilities'}
              </summary>
              <span>{data.facilities.map((f) => f.name).join(' · ')}</span>
            </details>
          </div>

          <div role="tablist" className="flex gap-2 border-b border-slate-200">
            {(['desk', 'loop'] as const).map((t) => (
              <button
                key={t}
                role="tab"
                type="button"
                aria-selected={tab === t}
                onClick={() => setParams(t === 'loop' ? { tab: 'loop' } : {}, { replace: true })}
                className={`border-b-2 px-3 py-2 text-sm font-medium ${tab === t ? 'border-teal-700 text-teal-700' : 'border-transparent text-slate-600'}`}
              >
                {t === 'desk' ? 'Evidence' : `Close the loop${data.actions.length ? ` (${data.blockers.length} to go)` : ''}`}
              </button>
            ))}
            {loading && <Loading label="Refreshing" />}
          </div>

          {tab === 'loop' ? (
            <CloseLoop data={data} reload={reload} />
          ) : (
            <>
              <section className="rounded-lg border-2 border-teal-700 p-4">
                <h2 className="text-sm font-semibold text-teal-800">Next best test</h2>
                <p className="mt-1 text-lg font-medium">{data.nextTest}</p>
              </section>

              <div className="grid items-start gap-4 lg:grid-cols-3">
                {!c.is_antibiotic && (
                  <section className="rounded-lg border border-dashed border-slate-300 p-4">
                    <h3 className="font-semibold">Resistance</h3>
                    <p className="mt-2 text-sm text-slate-600">Not applicable: this product is not an antimicrobial.</p>
                  </section>
                )}
                {data.hypotheses.map((h) => (
                  <section key={h.hypothesis} className="space-y-3 rounded-lg border border-slate-200 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold">{HYPOTHESIS[h.hypothesis]}</h3>
                      <StateChip state={h.state} />
                    </div>
                    <p className="text-sm">{h.reason}</p>
                    {h.hypothesis === 'quality' &&
                      data.batches
                        .filter((b) => b.batch_number === h.metrics.top_batch)
                        .map((b) => (
                          <Link key={b.id} className="block text-sm text-teal-800 underline" to={`/batch/${b.id}`}>
                            Open the passport for {b.batch_number}
                          </Link>
                        ))}
                    <details open={h.state === 'supported' || h.state === 'cannot_separate'}>
                      <summary className="cursor-pointer text-sm font-medium text-teal-800">Numbers and evidence</summary>
                      <div className="mt-2 space-y-3">
                        <Metrics h={h} />
                        <Lines heading="Evidence for" lines={h.metrics.lines.for} />
                        <Lines heading="Against" lines={h.metrics.lines.against} />
                        <Lines heading="Missing" lines={h.metrics.lines.missing} />
                      </div>
                    </details>
                  </section>
                ))}
              </div>

              <p className="text-sm text-slate-600">
                These are screening signals from fixed rules, not confirmed causes. The thresholds and heat budgets are demo values that have not
                been clinically validated.
                {c.antimalarial &&
                  ' The malaria results are illustrative: real antimalarial resistance is assessed with efficacy studies and molecular markers, not routine susceptibility tests.'}
              </p>

              <section className="rounded-lg border border-slate-200 p-4">
                <h2 className="font-semibold">Ruled out for now, and why</h2>
                {ruledOut.length === 0 ? (
                  <p className="mt-1 text-sm text-slate-600">Nothing has been set aside yet.</p>
                ) : (
                  <ul className="mt-1 list-disc pl-5 text-sm">
                    {ruledOut.map((h) => (
                      <li key={h.hypothesis}>
                        <strong>{HYPOTHESIS[h.hypothesis]}:</strong> {h.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <Summary caseId={c.id} onDraft={setDrafted} />

              <section>
                <h2 className="font-semibold">Evidence records ({data.evidence.length})</h2>
                <ul className="mt-2 max-h-96 space-y-1 overflow-y-auto" tabIndex={0} aria-label="Evidence records">
                  {data.evidence.map((e) => (
                    <li key={e.id} id={`ev-${e.id}`} className="rounded border border-slate-200 p-2 text-sm target:border-teal-700 target:bg-teal-50">
                      <span className="font-medium">{title(e.kind)}</span> · {e.facility} · confirmed by {e.confirmed_by ?? 'nobody yet'} on{' '}
                      {date(e.confirmed_at)}
                      {typeof e.confirmed_fields?.batchNumber === 'string' && ` · batch ${e.confirmed_fields.batchNumber}`}
                      {typeof e.confirmed_fields?.batch_number === 'string' && ` · batch ${e.confirmed_fields.batch_number}`}
                      {e.is_synthetic && <span className="ml-2"><SyntheticTag /></span>}
                    </li>
                  ))}
                </ul>
              </section>

              {identity.role === 'investigator' && (
                <button type="button" className={button} disabled={rerunning} onClick={() => void rerun()}>
                  {rerunning ? 'Running…' : 'Rerun engine'}
                </button>
              )}
              {rerunError && <ErrorState message={rerunError} />}
            </>
          )}
        </Page>
      </div>
      <Report data={data} summary={drafted} />
    </>
  );
}
