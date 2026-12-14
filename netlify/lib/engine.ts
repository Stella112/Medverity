import { runCase, type Pool } from '../../src/engine/runCase.ts';
import { db } from './http.ts';

const pool = () => db().pool as unknown as Pool;

export const rerunCase = (caseId: string) => runCase(pool(), caseId);

/** Reruns every case that is not closed. */
export async function rerunOpenCases() {
  const { rows } = await db().pool.query("select id from cases where status <> 'closed' order by created_at");
  for (const c of rows as { id: string }[]) await rerunCase(c.id);
}

/** Computes states for any case that has none yet, e.g. straight after a seed or reset. */
export async function ensureStates() {
  const { rows } = await db().pool.query(
    `select c.id from cases c where c.status <> 'closed'
        and not exists (select 1 from hypothesis_states h where h.case_id = c.id)`,
  );
  for (const c of rows as { id: string }[]) await rerunCase(c.id);
}

/** Applies the case opening rule to the given products, then reruns open cases. */
export async function afterEvidence(productIds: string[]) {
  for (const id of new Set(productIds)) await db().pool.query('select fn_open_cases($1)', [id]);
  await rerunOpenCases();
}

export async function afterStorageEvidence() {
  const { rows } = await db().pool.query('select id from products where freeze_sensitive');
  await afterEvidence((rows as { id: string }[]).map((r) => r.id));
}
