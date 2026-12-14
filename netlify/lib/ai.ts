import { db, HttpError } from './http.ts';
import type { Settings } from './settings.ts';

export const LIMIT_MESSAGE = 'Demo AI limit reached today.';

/** Counts one model call against the visitor and global daily caps. */
export async function reserveCall(visitorId: string, settings: Settings): Promise<boolean> {
  const { pool } = db();
  await pool.query(
    'insert into ai_usage (day, visitor_id, calls) values (current_date, $1, 0) on conflict (day, visitor_id) do nothing',
    [visitorId],
  );
  const { rows } = await pool.query(
    `update ai_usage set calls = calls + 1
      where day = current_date and visitor_id = $1 and calls < $2
        and (select coalesce(sum(calls), 0) from ai_usage where day = current_date) < $3
      returning calls`,
    [visitorId, settings.ai_visitor_daily_cap, settings.ai_global_daily_cap],
  );
  return rows.length > 0;
}

export function visitorOf(req: Request): string {
  const id = req.headers.get('x-visitor-id') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, 'Missing visitor id.');
  return id;
}
