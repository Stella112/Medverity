// The three rules. Pure functions: same inputs, same outputs. No model is involved.
import { fisherOneSided, jaccard } from './stats.ts';

export type Hypothesis = 'resistance' | 'quality' | 'storage';
export type State = 'supported' | 'weakened' | 'open' | 'cannot_separate';

export interface Line {
  text: string;
  evidenceId: string | null;
}

export interface Result {
  hypothesis: Hypothesis;
  state: State;
  reason: string;
  evidenceIds: string[];
  metrics: Record<string, unknown>;
  facilities: string[]; // where the support is, for the overlap check
  lines: { for: Line[]; against: Line[]; missing: Line[] };
}

export interface Thresholds {
  min_results: number;
  resistance_rise: number;
  resistance_flat: number;
  fisher_p: number;
  quality_top_share: number;
  quality_spread_share: number;
  coverage_min: number;
  coverage_good: number;
  jaccard_overlap: number;
}

const EPS = 1e-9;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const num = (x: number) => x.toLocaleString('en-GB', { maximumFractionDigits: 1 });
const unique = (xs: string[]) => [...new Set(xs)].sort();
const empty = () => ({ for: [] as Line[], against: [] as Line[], missing: [] as Line[] });

/** A state other than open must rest on evidence. */
function settle(result: Result): Result {
  if (result.state !== 'open' && result.evidenceIds.length === 0) {
    return { ...result, state: 'open', reason: 'No evidence record to rest a judgement on.', facilities: [] };
  }
  return result;
}

export interface LabRow {
  facilityId: string;
  result: 'S' | 'I' | 'R';
  evidenceId: string;
}

/** `exactP` is the database's exact test; without it (unit tests) the same test runs here. */
export function resistanceRule(window: LabRow[], baseline: LabRow[], t: Thresholds, failures: FailureRow[] = [], exactP?: number): Result {
  const ns = (rows: LabRow[]) => rows.filter((r) => r.result !== 'S').length;
  const lines = empty();
  const ids = unique([...window, ...baseline].map((r) => r.evidenceId));
  const base: Result = {
    hypothesis: 'resistance',
    state: 'open',
    reason: '',
    evidenceIds: ids,
    metrics: { n_window: window.length, n_baseline: baseline.length },
    facilities: [],
    lines,
  };

  const tooFew = window.length < t.min_results ? window.length : baseline.length < t.min_results ? baseline.length : null;
  if (tooFew !== null) {
    const which = window.length < t.min_results ? '' : 'baseline ';
    base.reason = `Too few ${which}lab results to judge (n = ${tooFew}; need ${t.min_results}).`;
    lines.missing.push({ text: base.reason, evidenceId: null });
    return base;
  }

  const shareW = ns(window) / window.length;
  const shareB = ns(baseline) / baseline.length;
  const p = exactP ?? fisherOneSided(ns(window), window.length - ns(window), ns(baseline), baseline.length - ns(baseline));
  Object.assign(base.metrics, {
    ns_window: ns(window),
    ns_baseline: ns(baseline),
    ns_share_window: shareW,
    ns_share_baseline: shareB,
    fisher_p: p,
  });
  const summary = `Non-susceptible: ${pct(shareW)} of ${window.length} in the window against ${pct(shareB)} of ${baseline.length} before. Screening signal, not proof.`;
  const firstId = window[0]!.evidenceId;

  if (shareW - shareB >= t.resistance_rise - EPS && p < t.fisher_p) {
    lines.for.push({ text: summary, evidenceId: firstId });
    const facilities = unique(window.filter((r) => r.result !== 'S').map((r) => r.facilityId));
    return { ...base, state: 'supported', reason: summary, facilities };
  }
  // Failures that follow one batch across different organisms argue against resistance.
  const cluster = oneBatchAcrossOrganisms(failures, t);
  const flat = shareW <= shareB + t.resistance_flat + EPS;
  if (flat || cluster) {
    const reason = [
      flat ? 'The share of non-susceptible results has not risen.' : null,
      cluster ? `Failures follow batch ${cluster.batch} across ${cluster.organisms} different organisms.` : null,
      summary,
    ]
      .filter(Boolean)
      .join(' ');
    lines.against.push({ text: reason, evidenceId: firstId });
    return settle({ ...base, state: 'weakened', reason });
  }
  lines.for.push({ text: summary, evidenceId: firstId });
  return { ...base, reason: `A change too small or too uncertain to judge. ${summary}` };
}

export interface FailureRow {
  facilityId: string;
  batchNumber: string | null;
  evidenceId: string;
  organismId?: string | null;
}

/** The batch holding most failures, at two or more sites, with two or more organisms named. */
function oneBatchAcrossOrganisms(failures: FailureRow[], t: Thresholds) {
  const known = failures.filter((f) => f.batchNumber !== null);
  const counts = new Map<string, FailureRow[]>();
  for (const f of known) counts.set(f.batchNumber!, [...(counts.get(f.batchNumber!) ?? []), f]);
  const [batch, rows] = [...counts].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0] ?? [null, [] as FailureRow[]];
  if (!batch || rows.length / known.length < t.quality_top_share - EPS) return null;
  const organisms = unique(rows.flatMap((r) => (r.organismId ? [r.organismId] : []))).length;
  return unique(rows.map((r) => r.facilityId)).length >= 2 && organisms >= 2 ? { batch, organisms } : null;
}
export interface BatchSignal {
  batchNumber: string;
  alert: boolean;
  alertSynthetic: boolean;
  inconsistent: boolean;
  /** The confirmed pack record that showed the inconsistency. */
  packEvidenceId?: string | null;
  unitsDispensed: number | null;
  evidenceId: string | null;
  /** Facilities that dispensed this batch and reported no failure on it. */
  quietSites?: number;
}

export interface BatchCount {
  batchNumber: string;
  failures: number;
  facilities: number;
  per1000: number | null;
}

export function qualityRule(failures: FailureRow[], batches: BatchSignal[], t: Thresholds, counted?: BatchCount[]): Result {
  const lines = empty();
  const known = failures.filter((f): f is FailureRow & { batchNumber: string } => f.batchNumber !== null);
  const counts = new Map<string, number>();
  for (const f of known) counts.set(f.batchNumber, (counts.get(f.batchNumber) ?? 0) + 1);
  for (const c of counted ?? []) counts.set(c.batchNumber, c.failures);
  const [top, topCount] = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? [null, 0];
  const share = known.length ? topCount / known.length : 0;
  const onTop = known.filter((f) => f.batchNumber === top);
  const inDatabase = counted?.find((c) => c.batchNumber === top);
  const spread = inDatabase?.facilities ?? unique(onTop.map((f) => f.facilityId)).length;
  const alerted = batches.filter((b) => b.alert);
  const flagged = batches.filter((b) => b.inconsistent);
  const topBatch = batches.find((b) => b.batchNumber === top);
  const units = topBatch?.unitsDispensed ?? null;
  // No percentage or rate is built on fewer than min_results reports; counts are shown instead.
  const small = known.length < t.min_results;
  const rate = !units
    ? 'No rate: dispensing counts missing.'
    : small
      ? `No rate: fewer than ${t.min_results} reports.`
      : `${num(inDatabase?.per1000 ?? (topCount * 1000) / units)} failures per 1,000 units dispensed`;
  const portion = small ? `${topCount} of ${known.length}` : pct(share);
  const metrics = {
    small,
    known_batch: known.length,
    batches: counts.size,
    top_batch: top,
    top_batch_count: topCount,
    top_batch_share: share,
    top_batch_facilities: spread,
    rate,
  };

  for (const f of onTop) lines.for.push({ text: `Failure reported on batch ${top}`, evidenceId: f.evidenceId });
  for (const f of known.filter((x) => x.batchNumber !== top)) {
    lines.against.push({ text: `Failure reported on a different batch, ${f.batchNumber}`, evidenceId: f.evidenceId });
  }
  for (const b of alerted) {
    const kind = b.alertSynthetic ? 'a synthetic demo alert' : 'a regulator alert';
    lines.for.push({ text: `Batch ${b.batchNumber} is on ${kind}`, evidenceId: null });
  }
  for (const b of flagged) lines.for.push({ text: `Pack details of batch ${b.batchNumber} are inconsistent`, evidenceId: b.packEvidenceId ?? null });
  if (failures.length > known.length) {
    lines.missing.push({ text: `${failures.length - known.length} failure report(s) without a batch number`, evidenceId: null });
  }
  lines.missing.push({ text: 'No assay or dissolution result on file', evidenceId: null });

  const result: Result = {
    hypothesis: 'quality',
    state: 'open',
    reason: '',
    metrics,
    lines,
    facilities: [],
    evidenceIds: unique([...failures.map((f) => f.evidenceId), ...batches.flatMap((b) => (b.evidenceId ? [b.evidenceId] : []))]),
  };

  const reasons: string[] = [];
  if (top && share >= t.quality_top_share - EPS && spread >= 2) {
    reasons.push(`${portion} failures with a known batch are on ${top}, at ${spread} facilities.`);
  }
  if (alerted.length) reasons.push(`Batch ${alerted.map((b) => b.batchNumber).join(', ')} matches an alert.`);
  if (flagged.length) reasons.push(`Pack details of batch ${flagged.map((b) => b.batchNumber).join(', ')} are inconsistent.`);
  if (reasons.length) {
    const marked = [...alerted, ...flagged].map((b) => b.batchNumber);
    const facilities = unique([...onTop, ...known.filter((f) => marked.includes(f.batchNumber))].map((f) => f.facilityId));
    return settle({ ...result, state: 'supported', reason: reasons.join(' '), facilities });
  }
  if (known.length >= 5 && counts.size >= 3 && share < t.quality_spread_share) {
    if (batches.every((b) => !b.unitsDispensed)) return { ...result, reason: 'No dispensing counts for the batch.' };
    const reason = `Failures are spread over ${counts.size} batches; the largest holds ${portion}.`;
    return settle({ ...result, state: 'weakened', reason });
  }
  // The same batch was used elsewhere without trouble.
  const quiet = topBatch?.quietSites ?? 0;
  if (known.length >= 3 && share >= t.quality_top_share - EPS && spread === 1 && quiet > 0) {
    const reason = `Failures on ${top} are at one facility only; ${quiet} other(s) dispensed it and reported none.`;
    return settle({ ...result, state: 'weakened', reason });
  }
  return {
    ...result,
    reason:
      known.length < 3
        ? 'Fewer than 3 failures have a known batch.'
        : 'No batch stands out clearly, and the spread is not wide enough to set quality aside.',
  };
}

export interface SiteStorage {
  facilityId: string;
  name: string;
  affects: string; // the case facility this log speaks for (itself, or the one it supplies)
  coveredHours: number;
  totalHours: number;
  hoursAbove: number;
  hoursBelow: number;
  froze: boolean;
  evidenceIds: string[];
}
export interface Limits {
  freezeSensitive: boolean;
  heatBudgetHours: number | null;
}

export function storageRule(sites: SiteStorage[], limits: Limits, t: Thresholds): Result {
  const lines = empty();
  const coverage = (s: SiteStorage) => (s.totalHours > 0 ? Math.min(1, s.coveredHours / s.totalHours) : 0);
  const minCoverage = sites.length ? Math.min(...sites.map(coverage)) : 0;
  const hot = (s: SiteStorage) => limits.heatBudgetHours !== null && s.hoursAbove > limits.heatBudgetHours;
  const frozen = (s: SiteStorage) => limits.freezeSensitive && s.froze;
  const breached = sites.filter((s) => hot(s) || frozen(s));
  const excursions = sites.filter((s) => s.hoursAbove > 0 || s.hoursBelow > 0);
  const metrics = {
    min_coverage: minCoverage,
    hours_above: sites.reduce((n, s) => n + s.hoursAbove, 0),
    hours_below: sites.reduce((n, s) => n + s.hoursBelow, 0),
    sites: sites.map((s) => ({ name: s.name, coverage: coverage(s), hours_above: s.hoursAbove, hours_below: s.hoursBelow })),
  };
  for (const s of sites) {
    const id = s.evidenceIds[0] ?? null;
    if (s.hoursAbove > 0 || s.hoursBelow > 0) {
      lines.for.push({ text: `${s.name}: ${num(s.hoursAbove)} h above and ${num(s.hoursBelow)} h below the limits`, evidenceId: id });
    } else if (coverage(s) >= t.coverage_good) {
      lines.against.push({ text: `${s.name}: no excursion, log covers ${pct(coverage(s))}`, evidenceId: id });
    }
    if (coverage(s) < t.coverage_good) {
      lines.missing.push({ text: `${s.name}: log covers only ${pct(coverage(s))} of the period`, evidenceId: id });
    }
  }
  const result: Result = {
    hypothesis: 'storage',
    state: 'open',
    reason: '',
    metrics,
    lines,
    facilities: [],
    evidenceIds: unique(sites.flatMap((s) => s.evidenceIds)),
  };

  if (breached.length) {
    const what = breached
      .map((s) => (frozen(s) ? `${s.name} reached 0 °C or below` : `${s.name} exceeded the heat budget`))
      .join('; ');
    return settle({
      ...result,
      state: 'supported',
      reason: `${what}. This product is sensitive to it.`,
      facilities: unique(breached.map((s) => s.affects)),
      evidenceIds: unique(breached.flatMap((s) => s.evidenceIds)),
    });
  }
  if (sites.length === 0 || minCoverage < t.coverage_min) return { ...result, reason: 'No reliable temperature record.' };
  if (limits.heatBudgetHours === null && sites.some((s) => s.hoursAbove > 0)) {
    return { ...result, reason: 'Stability budget unknown: ask the manufacturer.' };
  }
  if (minCoverage >= t.coverage_good && excursions.length === 0) {
    return settle({ ...result, state: 'weakened', reason: `No excursion, and every log covers at least ${pct(minCoverage)} of the period.` });
  }
  return {
    ...result,
    reason: excursions.length ? 'An excursion is on record but does not by itself meet the rule.' : 'The temperature record has gaps.',
  };
}

/** Two supported causes at the same sites cannot be told apart yet. */
export function separate(results: Result[], t: Thresholds): Result[] {
  const supported = results.filter((r) => r.state === 'supported');
  const blurred = new Map<Hypothesis, Hypothesis[]>();
  for (const a of supported) {
    for (const b of supported) {
      if (a !== b && jaccard(a.facilities, b.facilities) >= t.jaccard_overlap - EPS) {
        blurred.set(a.hypothesis, [...(blurred.get(a.hypothesis) ?? []), b.hypothesis]);
      }
    }
  }
  return results.map((r) => {
    const others = blurred.get(r.hypothesis);
    if (!others) return r;
    const names = [r.hypothesis, ...others].sort().join(' and ');
    return { ...r, state: 'cannot_separate', reason: `Evidence supports both ${names} at the same sites; run the next test to tell them apart.` };
  });
}

export interface Summary {
  hypothesis: Hypothesis;
  state: State;
  metrics: Record<string, unknown>;
}

/** A fixed lookup, cheapest first. */
export function nextTest(results: Summary[], minResults: number): string {
  const get = (h: Hypothesis) => results.find((r) => r.hypothesis === h);
  const is = (h: Hypothesis, s: State) => get(h)?.state === s;
  const batch = (get('quality')?.metrics.top_batch as string | null | undefined) ?? 'the suspect batch';
  const assay = `Send samples of batch ${batch} for assay and dissolution testing.`;
  const logger = "Request the supplier's or distributor's logger file.";

  if (is('resistance', 'cannot_separate') && is('quality', 'cannot_separate')) {
    return 'Test isolates from patients on a different batch of the same drug.';
  }
  if (is('storage', 'cannot_separate') && is('quality', 'cannot_separate')) {
    return 'Assay samples of the same batch stored at a site with a clean log.';
  }
  if (is('quality', 'supported') || is('quality', 'cannot_separate')) return assay;
  if (is('storage', 'supported') || is('storage', 'cannot_separate')) return logger;
  if (is('resistance', 'supported') || is('resistance', 'cannot_separate')) {
    return 'Test further isolates at the case facilities to confirm the rise.';
  }
  if (is('resistance', 'open')) {
    const have = Number(get('resistance')!.metrics.n_window ?? 0);
    return have < minResults
      ? `Test more isolates at the case facilities (${minResults - have} more needed to reach ${minResults}).`
      : 'Test more isolates at the case facilities.';
  }
  if (is('storage', 'open')) return logger;
  if (is('quality', 'open')) return assay;
  return 'Review clinical factors locally; no medicine-level signal found.';
}
