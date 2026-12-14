// Reads SQL results, applies the rules, writes states and the audit entry in one transaction.
// The engine only ever reads medicine-level evidence.
import {
  qualityRule,
  resistanceRule,
  separate,
  storageRule,
  type BatchCount,
  type BatchSignal,
  type FailureRow,
  type LabRow,
  type Result,
  type SiteStorage,
  type Thresholds,
} from './rules.ts';

export interface Client {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}
export interface Pool {
  connect(): Promise<Client & { release(): void }>;
}

async function rows<T>(client: Client, text: string, values: unknown[] = []): Promise<T[]> {
  return (await client.query(text, values)).rows as T[];
}

// Batches named in the case's reports, or else dispensed at its facilities.
const CASE_BATCHES = `
  with named as (
    select distinct r.batch_id as id from case_reports cr join reports r on r.id = cr.report_id
     where cr.case_id = $1 and r.batch_id is not null and r.status = 'confirmed'),
  case_batches as (
    select id from named
    union
    select d.batch_id from dispensing_weeks d
      join batches b on b.id = d.batch_id
      join cases k on k.id = $1 and k.product_id = b.product_id
      join case_facilities cf on cf.case_id = k.id and cf.facility_id = d.facility_id
     where not exists (select 1 from named))`;

export async function runCase(pool: Pool, caseId: string): Promise<Result[]> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const [c] = await rows<{
      product_id: string;
      is_antibiotic: boolean;
      antibiotic_id: string | null;
      freeze_sensitive: boolean;
      heat_budget_hours: number | null;
    }>(
      client,
      `select c.product_id, p.is_antibiotic, p.antibiotic_id, p.freeze_sensitive, p.heat_budget_hours
         from cases c join products p on p.id = c.product_id where c.id = $1 for update of c`,
      [caseId],
    );
    if (!c) throw new Error('case not found');
    const settings = await rows<{ key: string; value: unknown }>(client, 'select key, value from settings');
    const t = Object.fromEntries(settings.map((r) => [r.key, Number(r.value)])) as unknown as Thresholds & { baseline_weeks: number };

    const results: Result[] = [];

    const failures = await rows<FailureRow>(
      client,
      `select r.facility_id as "facilityId", b.batch_number as "batchNumber", r.evidence_id as "evidenceId",
              r.organism_id as "organismId"
         from case_reports cr
         join reports r on r.id = cr.report_id
         left join batches b on b.id = r.batch_id
        where cr.case_id = $1 and r.status = 'confirmed' and r.type = 'treatment_failure' and r.evidence_id is not null
        order by r.week, r.id`,
      [caseId],
    );

    if (c.is_antibiotic && c.antibiotic_id) {
      const lab = await rows<LabRow & { in_window: boolean }>(
        client,
        `select l.facility_id as "facilityId", l.result, l.evidence_id as "evidenceId", l.iso_week >= k.window_start as in_window
           from lab_results l
           join cases k on k.id = $1
           join case_facilities cf on cf.case_id = k.id and cf.facility_id = l.facility_id
          where l.antibiotic_id = $2 and l.iso_week <= k.window_end and l.iso_week >= k.window_start - ($3::int * 7)
          order by l.iso_week, l.id`,
        [caseId, c.antibiotic_id, t.baseline_weeks],
      );
      const now = lab.filter((r) => r.in_window);
      const before = lab.filter((r) => !r.in_window);
      const notS = (list: LabRow[]) => list.filter((r) => r.result !== 'S').length;
      const [test] = await rows<{ p: number }>(client, 'select fn_fisher_one_sided($1, $2, $3, $4) as p', [
        notS(now),
        now.length - notS(now),
        notS(before),
        before.length - notS(before),
      ]);
      results.push(resistanceRule(now, before, t, failures, test!.p));
    }

    const batches = await rows<BatchSignal>(
      client,
      `${CASE_BATCHES}
       select b.batch_number as "batchNumber",
              al.alert_id is not null as alert,
              coalesce(al.is_synthetic, false) as "alertSynthetic",
              k.inconsistent or coalesce((b.pack_flags ->> 'confirmed_inconsistency')::boolean, false) as inconsistent,
              b.pack_flags ->> 'evidence_id' as "packEvidenceId",
              (select sum(d.units)::int from dispensing_weeks d
                 join case_facilities cf on cf.case_id = $1 and cf.facility_id = d.facility_id
                where d.batch_id = b.id) as "unitsDispensed",
              (select r.evidence_id from case_reports cr join reports r on r.id = cr.report_id
                where cr.case_id = $1 and r.batch_id = b.id order by r.week, r.id limit 1) as "evidenceId",
              (select count(distinct d.facility_id)::int from dispensing_weeks d
                where d.batch_id = b.id and not exists (
                  select 1 from case_reports cr join reports r on r.id = cr.report_id
                   where cr.case_id = $1 and r.batch_id = b.id and r.facility_id = d.facility_id)) as "quietSites"
         from case_batches x
         join batches b on b.id = x.id
         join v_batch_checks k on k.batch_id = b.id
         left join lateral (select alert_id, is_synthetic from v_batch_alerts v where v.batch_id = b.id limit 1) al on true
        order by b.batch_number`,
      [caseId],
    );
    const counted = await rows<BatchCount>(
      client,
      `select batch_number as "batchNumber", failures, facilities, per_1000 as "per1000"
         from v_case_batch_failures where case_id = $1`,
      [caseId],
    );
    results.push(qualityRule(failures, batches, t, counted));

    const sites = await rows<SiteStorage>(
      client,
      `${CASE_BATCHES},
       span as (
         select (min(d.iso_week) - 56)::timestamp at time zone 'UTC' as from_ts,
                (max(d.iso_week) + 7)::timestamp at time zone 'UTC' as to_ts
           from dispensing_weeks d
           join case_facilities cf on cf.case_id = $1 and cf.facility_id = d.facility_id
          where d.batch_id in (select id from case_batches)),
       sites as (
         select f.id as facility_id, f.id as affects
           from case_facilities cf join facilities f on f.id = cf.facility_id where cf.case_id = $1
         union
         select f.supplier_store_id, f.id
           from case_facilities cf join facilities f on f.id = cf.facility_id
          where cf.case_id = $1 and f.supplier_store_id is not null)
       select s.facility_id as "facilityId", f.name, s.affects,
              coalesce(sum(h.hours), 0)::float8 as "coveredHours",
              (extract(epoch from (span.to_ts - span.from_ts)) / 3600)::float8 as "totalHours",
              coalesce(sum(h.hours) filter (where h.temp_c > p.max_c), 0)::float8 as "hoursAbove",
              coalesce(sum(h.hours) filter (where h.temp_c < p.min_c), 0)::float8 as "hoursBelow",
              coalesce(bool_or(h.temp_c <= 0), false) as froze,
              coalesce(array_agg(distinct h.evidence_id) filter (where h.evidence_id is not null), '{}') as "evidenceIds"
         from sites s
         cross join span
         join facilities f on f.id = s.facility_id
         join products p on p.id = $2
         left join v_reading_hours h on h.facility_id = s.facility_id and h.ts >= span.from_ts and h.ts < span.to_ts
        where span.from_ts is not null
        group by s.facility_id, f.name, s.affects, span.from_ts, span.to_ts
        order by f.name`,
      [caseId, c.product_id],
    );
    results.push(storageRule(sites, { freezeSensitive: c.freeze_sensitive, heatBudgetHours: c.heat_budget_hours }, t));

    const final = separate(results, t);
    await client.query('delete from hypothesis_states where case_id = $1 and not (hypothesis = any($2))', [
      caseId,
      final.map((r) => r.hypothesis),
    ]);
    let changed = false;
    for (const r of final) {
      const stored = await client.query(
        `insert into hypothesis_states (case_id, hypothesis, state, reason, evidence_ids, metrics)
         values ($1, $2, $3, $4, $5, $6)
         on conflict (case_id, hypothesis) do update
           set state = excluded.state, reason = excluded.reason, evidence_ids = excluded.evidence_ids,
               metrics = excluded.metrics, computed_at = now()
         where (hypothesis_states.state, hypothesis_states.reason, hypothesis_states.evidence_ids, hypothesis_states.metrics)
               is distinct from (excluded.state, excluded.reason, excluded.evidence_ids, excluded.metrics)
         returning 1`,
        [caseId, r.hypothesis, r.state, r.reason, r.evidenceIds, JSON.stringify({ ...r.metrics, lines: r.lines })],
      );
      changed ||= stored.rows.length > 0;
    }
    // Same inputs, same outputs: only a change is recorded.
    if (changed) {
      await client.query(`select fn_audit('engine', 'hypotheses_computed', 'cases', $1, null, $2)`, [
        caseId,
        JSON.stringify(Object.fromEntries(final.map((r) => [r.hypothesis, r.state]))),
      ]);
    }
    await client.query('commit');
    return final;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
