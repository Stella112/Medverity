import { db, handle, json } from '../lib/http.ts';

const TABLES = [
  'people', 'facilities', 'products', 'ref_organisms', 'ref_antibiotics', 'batches', 'dispensing_weeks',
  'lab_results', 'storage_readings', 'regulator_alerts', 'reports', 'evidence', 'ai_cache', 'cases',
  'case_facilities', 'case_reports', 'hypothesis_states', 'actions', 'recall_acks', 'patient_exposures',
  'followup_tasks', 'dispensing_records', 'lab_requests', 'reporter_requests', 'shifts', 'handovers', 'audit_log', 'settings',
];

export default handle(async () => {
  try {
    const { pool } = db();
    // Table names come from the constant list above, never from the request.
    const query = TABLES.map((t) => `select '${t}' as table_name, count(*)::int as rows from ${t}`).join(' union all ');
    const result = await pool.query(query);
    const counts = Object.fromEntries(
      (result.rows as { table_name: string; rows: number }[]).map((r) => [r.table_name, r.rows]),
    );
    return json({ database: 'ok', counts });
  } catch (error) {
    console.error(error);
    return json({ database: 'error' }, 503);
  }
});

export const config = { path: '/api/health' };
