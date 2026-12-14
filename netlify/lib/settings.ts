import { db } from './http.ts';

export interface Settings {
  [key: string]: number | string;
  ai_visitor_daily_cap: number;
  ai_global_daily_cap: number;
  ai_max_tokens: number;
  model_reader_a: string;
  model_reader_b: string;
  model_text: string;
}

export async function getSettings(): Promise<Settings> {
  const { rows } = await db().pool.query('select key, value from settings');
  return Object.fromEntries((rows as { key: string; value: number | string }[]).map((r) => [r.key, r.value])) as Settings;
}
