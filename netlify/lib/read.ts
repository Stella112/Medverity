// One model reading of one image: stored result first, then a live call, then the labelled sample.
import { RateLimited, readImage, type ImageMime } from '../../src/ai/readers.ts';
import type { ImageKind } from '../../src/ai/schemas.ts';
import { LIMIT_MESSAGE, reserveCall } from './ai.ts';
import { db } from './http.ts';
import type { Settings } from './settings.ts';

export interface Reader {
  model: string;
  data: unknown;
  error: string | null;
  source: 'live' | 'cache' | 'preextracted' | 'code parser' | 'none';
}

export async function readWith(model: string, kind: ImageKind, hash: string, data: string, mime: ImageMime, settings: Settings, visitor: string): Promise<Reader> {
  const { pool } = db();
  const { rows } = await pool.query('select output, preextracted from ai_cache where image_hash = $1 and kind = $2 and model = $3', [hash, kind, model]);
  const stored = rows[0] as { output: unknown; preextracted: boolean } | undefined;
  if (stored && !stored.preextracted) {
    console.log(`ai_cache hit: ${kind} ${model} ${hash.slice(0, 12)} - no gateway call`);
    return { model, data: stored.output, error: null, source: 'cache' };
  }
  const fallback = (message: string): Reader =>
    stored ? { model, data: stored.output, error: null, source: 'preextracted' } : { model, data: null, error: message, source: 'none' };

  if (!(await reserveCall(visitor, settings))) return fallback(LIMIT_MESSAGE);
  try {
    console.log(`gateway call: ${kind} ${model} ${hash.slice(0, 12)}`);
    const output = await readImage<unknown>(kind, model, data, mime, settings.ai_max_tokens);
    await pool.query(
      `insert into ai_cache (image_hash, kind, model, output) values ($1, $2, $3, $4)
       on conflict (image_hash, kind, model) do update set output = excluded.output, preextracted = false`,
      [hash, kind, model, JSON.stringify(output)],
    );
    return { model, data: output, error: null, source: 'live' };
  } catch (error) {
    console.error('reader failed', model, error);
    return fallback(error instanceof RateLimited ? LIMIT_MESSAGE : 'This reader failed. Fill the fields from the image.');
  }
}
