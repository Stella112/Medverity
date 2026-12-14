// The public wording for a closed case. Fixed sentences chosen by code; none states a cause as fact.
import { db, HttpError } from './http.ts';

export function publicNote(states: Record<string, string>, alerted: boolean): string {
  const is = (h: string, s: string) => states[h] === s;
  if (is('quality', 'supported')) {
    // Only an alert lets anything about the product be said in public.
    return alerted
      ? 'Closed: a batch on an alert was recalled, and facility acknowledgements and patient reviews are recorded.'
      : 'Closed: follow-up is documented. There is no regulator finding to report.';
  }
  if (is('storage', 'supported')) return 'Closed: the evidence pointed to storage conditions. This is not a finding about any manufacturer or batch.';
  if (is('resistance', 'supported') && is('quality', 'weakened')) {
    return 'Closed: the evidence pointed to resistance, and did not single out a batch. This does not clear any batch.';
  }
  return 'Closed: follow-up is documented. There is no public finding.';
}

export async function publishCase(caseId: string, user: string): Promise<string> {
  const { pool } = db();
  const states = (await pool.query('select hypothesis, state from hypothesis_states where case_id = $1', [caseId])).rows as {
    hypothesis: string;
    state: string;
  }[];
  const alerted = await pool.query(
    `select 1 from actions a join v_batch_alerts v on v.batch_id = a.batch_id where a.case_id = $1 and a.type = 'recall'`,
    [caseId],
  );
  const note = publicNote(Object.fromEntries(states.map((s) => [s.hypothesis, s.state])), alerted.rows.length > 0);
  const done = await pool.query(
    `update cases set public_note = $2, published_at = now() where id = $1 and status = 'closed' and published_at is null returning id`,
    [caseId, note],
  );
  if (!done.rows.length) throw new HttpError(409, 'Only a closed case that is not yet published can be published.');
  await pool.query("select fn_audit($1, 'case_published', 'cases', $2, null, $3)", [user, caseId, JSON.stringify({ note })]);
  return note;
}
