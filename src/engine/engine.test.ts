import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  nextTest,
  qualityRule,
  resistanceRule,
  separate,
  storageRule,
  type BatchSignal,
  type FailureRow,
  type LabRow,
  type SiteStorage,
  type Thresholds,
} from './rules.ts';
import { fisherOneSided, jaccard } from './stats.ts';
import { checkSentences, templatise } from './summary.ts';

const t: Thresholds = {
  min_results: 30,
  resistance_rise: 0.15,
  resistance_flat: 0.05,
  fisher_p: 0.05,
  quality_top_share: 0.6,
  quality_spread_share: 0.3,
  coverage_min: 0.5,
  coverage_good: 0.9,
  jaccard_overlap: 0.8,
};

const lab = (n: number, ns: number): LabRow[] =>
  Array.from({ length: n }, (_, i) => ({ facilityId: 'f1', result: i < ns ? 'R' : 'S', evidenceId: 'e1' }));
const failure = (batch: string | null, facility = 'f1', i = 0): FailureRow => ({
  facilityId: facility,
  batchNumber: batch,
  evidenceId: `r${batch}${facility}${i}`,
});
const batch = (n: string, extra: Partial<BatchSignal> = {}): BatchSignal => ({
  batchNumber: n,
  alert: false,
  alertSynthetic: false,
  inconsistent: false,
  unitsDispensed: null,
  evidenceId: 'b1',
  ...extra,
});
const site = (extra: Partial<SiteStorage> = {}): SiteStorage => ({
  facilityId: 'f1',
  name: 'Site',
  affects: 'f1',
  coveredHours: 100,
  totalHours: 100,
  hoursAbove: 0,
  hoursBelow: 0,
  froze: false,
  evidenceIds: ['s1'],
  ...extra,
});
const room = { freezeSensitive: false, heatBudgetHours: null };
const vaccine = { freezeSensitive: true, heatBudgetHours: 72 };

describe('statistics', () => {
  it('matches the tea-tasting value and handles extremes', () => {
    expect(fisherOneSided(3, 1, 1, 3)).toBeCloseTo(0.2429, 4);
    expect(fisherOneSided(4, 0, 0, 4)).toBeCloseTo(1 / 70, 6);
    expect(fisherOneSided(0, 4, 4, 0)).toBeCloseTo(1, 6);
  });
  it('computes Jaccard overlap', () => {
    expect(jaccard(['a', 'b'], ['a', 'b'])).toBe(1);
    expect(jaccard(['a', 'b', 'c', 'd'], ['a', 'b', 'c', 'd', 'e'])).toBe(0.8);
    expect(jaccard([], [])).toBe(0);
  });
});

describe('resistance rule', () => {
  it('is open below 30 results, with no percentage', () => {
    const r = resistanceRule(lab(29, 29), lab(80, 4), t);
    expect(r.state).toBe('open');
    expect(r.reason).toBe('Too few lab results to judge (n = 29; need 30).');
  });
  it('is open when the baseline is too small', () => {
    expect(resistanceRule(lab(40, 20), lab(10, 1), t).state).toBe('open');
  });
  it('is weakened when failures follow one batch across organisms', () => {
    const rows = [
      { ...failure('A', 'f1', 1), organismId: 'o1' },
      { ...failure('A', 'f2', 2), organismId: 'o2' },
    ];
    expect(resistanceRule(lab(100, 21), lab(100, 15), t, rows).state).toBe('weakened');
    expect(resistanceRule(lab(40, 20), lab(80, 12), t, rows).state).toBe('supported');
  });
  it('needs both a 15 point rise and p below 0.05', () => {
    expect(resistanceRule(lab(40, 20), lab(80, 12), t).state).toBe('supported');
    expect(resistanceRule(lab(30, 9), lab(30, 4), t).state).toBe('open'); // rise of 17 points, p about 0.1
  });
  it('is weakened up to 5 points above baseline and open just past it', () => {
    expect(resistanceRule(lab(100, 20), lab(100, 15), t).state).toBe('weakened');
    expect(resistanceRule(lab(100, 21), lab(100, 15), t).state).toBe('open');
  });
});

describe('quality rule', () => {
  it('is supported at 60% on one batch across two facilities', () => {
    const rows = [failure('A', 'f1', 1), failure('A', 'f2', 2), failure('A', 'f1', 3), failure('B'), failure('C')];
    expect(qualityRule(rows, [batch('A'), batch('B'), batch('C')], t).state).toBe('supported');
  });
  it('is not supported when the batch is at one facility only', () => {
    const rows = [failure('A', 'f1', 1), failure('A', 'f1', 2), failure('A', 'f1', 3)];
    expect(qualityRule(rows, [batch('A')], t).state).toBe('open');
  });
  it('is supported by an alert or a bad pack', () => {
    expect(qualityRule([failure('A')], [batch('A', { alert: true })], t).state).toBe('supported');
    expect(qualityRule([failure('A')], [batch('A', { inconsistent: true })], t).state).toBe('supported');
  });
  it('is weakened when failures spread widely, open below three known batches', () => {
    const rows = ['A', 'B', 'C', 'D'].flatMap((b) => [failure(b, 'f1', 1), failure(b, 'f2', 2)]);
    expect(qualityRule(rows, [batch('A', { unitsDispensed: 100 })], t).state).toBe('weakened');
    expect(qualityRule(rows, [batch('A')], t).reason).toBe('No dispensing counts for the batch.');
    expect(qualityRule([failure('A'), failure('B'), failure(null)], [], t).state).toBe('open');
  });
  it('is weakened when one site has every failure and others used the batch without any', () => {
    const rows = [1, 2, 3].map((i) => failure('A', 'f1', i));
    expect(qualityRule(rows, [batch('A', { quietSites: 2 })], t).state).toBe('weakened');
  });
  it('shows no percentage or rate below 30 reports', () => {
    const few = [1, 2, 3].map((i) => failure('A', `f${i}`, i));
    const small = qualityRule(few, [batch('A', { unitsDispensed: 500 })], t);
    expect(small.reason).toBe('3 of 3 failures with a known batch are on A, at 3 facilities.');
    expect(small.metrics.rate).toBe('No rate: fewer than 30 reports.');
  });
  it('shows a rate only with dispensing counts', () => {
    const many = Array.from({ length: 30 }, (_, i) => failure('A', 'f1', i));
    expect(qualityRule(many, [batch('A', { unitsDispensed: 15000 })], t).metrics.rate).toBe('2 failures per 1,000 units dispensed');
    expect(qualityRule([failure('A')], [batch('A')], t).metrics.rate).toBe('No rate: dispensing counts missing.');
  });
});

describe('storage rule', () => {
  it('is open below half coverage', () => {
    expect(storageRule([site({ coveredHours: 49 })], room, t).reason).toBe('No reliable temperature record.');
  });
  it('needs every site at 90% and no excursion to be weakened', () => {
    expect(storageRule([site({ coveredHours: 90 })], room, t).state).toBe('weakened');
    expect(storageRule([site(), site({ coveredHours: 89 })], room, t).state).toBe('open');
  });
  it('asks the manufacturer when the heat budget is unknown', () => {
    expect(storageRule([site({ hoursAbove: 5 })], room, t).reason).toContain('Stability budget unknown');
  });
  it('is supported past the heat budget, or on freezing a sensitive product', () => {
    expect(storageRule([site({ hoursAbove: 72 })], vaccine, t).state).toBe('open');
    expect(storageRule([site({ hoursAbove: 73 })], vaccine, t).state).toBe('supported');
    expect(storageRule([site({ froze: true, hoursBelow: 6 }), site()], vaccine, t).state).toBe('supported');
  });
});

describe('cannot separate and next test', () => {
  const supportedPair = (qualitySites: string[]) => {
    const resistance = resistanceRule(lab(40, 20), lab(80, 12), t);
    const rows = qualitySites.map((f, i) => failure('A', f, i));
    return separate([resistance, qualityRule(rows, [batch('A', { alert: true })], t)], t);
  };
  it('marks two supported causes at the same sites', () => {
    const out = supportedPair(['f1']);
    expect(out.map((r) => r.state)).toEqual(['cannot_separate', 'cannot_separate']);
    expect(nextTest(out, 30)).toBe('Test isolates from patients on a different batch of the same drug.');
  });
  it('lets causes at different sites both stand', () => {
    expect(supportedPair(['f2', 'f3']).map((r) => r.state)).toEqual(['supported', 'supported']);
  });
  it('states how many more isolates are needed', () => {
    expect(nextTest([resistanceRule(lab(18, 1), [], t)], 30)).toContain('12 more needed');
  });
  it('falls back to clinical review when everything is weakened', () => {
    expect(nextTest([{ hypothesis: 'storage', state: 'weakened', metrics: {} }], 30)).toContain('clinical factors');
  });
});

describe('drafted text checks', () => {
  const findings = [
    { prefix: 'quality', ids: new Set(['e1']) },
    { prefix: 'storage', ids: new Set(['e2']) },
  ];
  const values = { quality_a: '80%', quality_b: 'DEMO-A123' };
  const run = (text: string, evidence_ids = ['e1']) => checkSentences([{ text, evidence_ids }], findings, values);
  it('fills placeholders', () => {
    expect(run('{{quality_a}} of failures are on {{quality_b}}.')[0]?.text).toBe('80% of failures are on DEMO-A123.');
  });
  it.each(['This caused the failures.', 'The batch is fake.', 'It is SAFE to use.', 'We saw 8 failures.', 'Value {{unknown}} here.'])(
    'drops "%s"',
    (text) => {
      expect(run(text)).toEqual([]);
    },
  );
  it('drops a sentence that cites one finding for another', () => {
    expect(run('{{quality_a}} of failures.', ['e2'])).toEqual([]);
    expect(run('A plain sentence.', ['e1', 'e2'])).toEqual([]);
  });
  it('drops unknown or missing evidence', () => {
    expect(run('A plain sentence.', ['nope'])).toEqual([]);
    expect(run('A plain sentence.', [])).toEqual([]);
  });
});

describe('finding templates', () => {
  it('locks every name and number behind a placeholder', () => {
    const t = templatise('80% of 10 failures are on DEMO-A123. Drug-D 625 too.', ['DEMO-A123', 'Drug-D 625'], 'quality');
    expect(t.text).not.toMatch(/\d/);
    expect(t.text.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => t.values[k]!)).toBe('80% of 10 failures are on DEMO-A123. Drug-D 625 too.');
  });
});

describe('missing or contradictory information', () => {
  it('never treats missing temperature records as correct storage', () => {
    expect(storageRule([], { freezeSensitive: true, heatBudgetHours: 72 }, t).state).toBe('open');
  });
  it('does not call a high but unchanged share of resistance mostly susceptible', () => {
    const out = resistanceRule(lab(40, 32), lab(80, 64), t);
    expect(out.state).toBe('weakened');
    expect(out.reason).toContain('has not risen');
    expect(out.reason).not.toContain('mostly susceptible');
  });
  it('links an alert to no record rather than to an unrelated report', () => {
    const out = qualityRule([failure('A', 'f1', 0), failure('A', 'f2', 1)], [batch('A', { alert: true })], t);
    expect(out.lines.for.find((l) => l.text.includes('alert'))?.evidenceId).toBeNull();
  });
});

describe('boundary', () => {
  it('engine code never reads patient, follow-up or handover tables', () => {
    const dir = new URL('.', import.meta.url);
    for (const file of readdirSync(dir).filter((f) => !f.endsWith('.test.ts'))) {
      expect(readFileSync(new URL(file, dir), 'utf8')).not.toMatch(/patient_exposures|followup_tasks|handovers|dispensing_records|lab_requests|reporter_requests/);
    }
  });
});
