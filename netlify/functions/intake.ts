import { createHash } from 'node:crypto';
import { z } from 'zod';
import { compare, flatten } from '../../src/ai/agreement.ts';
import { RateLimited, readImage, type ImageMime } from '../../src/ai/readers.ts';
import { IMAGE_KINDS, SCHEMAS, type ImageKind, type LabBookReading, type PackReading } from '../../src/ai/schemas.ts';
import { parseLoggerCsv } from '../../src/engine/csv.ts';
import { LIMIT_MESSAGE, reserveCall, visitorOf } from '../lib/ai.ts';
import { confirmEvidence, confirmSchema } from '../lib/confirm.ts';
import { afterEvidence, afterStorageEvidence, rerunOpenCases } from '../lib/engine.ts';
import { db, handle, HttpError, json, requireRole, type Role } from '../lib/http.ts';
import { lookupFrom, matchNames, type NameType } from '../lib/names.ts';
import { getSettings, type Settings } from '../lib/settings.ts';

export const ROLE_FOR: Record<ImageKind | 'logger_csv', Role> = {
  lab_book_photo: 'lab',
  pack_photo: 'pharmacist',
  temp_chart_photo: 'storage',
  logger_csv: 'storage',
};

const MAX_BYTES = 4_000_000; // request limit is 6 MB and Base64 adds about a third

const readSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(IMAGE_KINDS), mime: z.enum(['image/png', 'image/jpeg']), data: z.string().min(100), hash: z.string().length(64) }),
  z.object({ kind: z.literal('logger_csv'), text: z.string().min(1).max(500_000) }),
]);

interface Reader {
  model: string;
  data: unknown;
  error: string | null;
  source: 'live' | 'cache' | 'preextracted' | 'code parser' | 'none';
}

async function readWith(model: string, kind: ImageKind, hash: string, data: string, mime: ImageMime, settings: Settings, visitor: string): Promise<Reader> {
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

async function read(req: Request): Promise<Response> {
  const body = readSchema.parse(await req.json());
  const who = requireRole(req, ROLE_FOR[body.kind]);
  const { pool } = db();

  if (body.kind === 'logger_csv') {
    const parsed = parseLoggerCsv(body.text);
    if (parsed.readings.length === 0) throw new HttpError(400, 'No readings found. Expected lines like "2026-12-14 08:00,4.5".');
    const hash = createHash('sha256').update(body.text).digest('hex');
    const reading: Reader = { model: 'code parser', data: { readings: parsed.readings }, error: null, source: 'code parser' };
    const inserted = await pool.query(
      `insert into evidence (kind, image_hash, reading_a) values ('logger_csv', $1, $2) returning id`,
      [hash, JSON.stringify(reading)],
    );
    return json({ evidenceId: (inserted.rows[0] as { id: string }).id, kind: body.kind, readers: [reading], rejected: parsed.rejected, agreement: {}, matches: null, alreadyConfirmed: false });
  }

  const bytes = Buffer.from(body.data, 'base64');
  if (bytes.length > MAX_BYTES) throw new HttpError(413, 'That image is too large. Use one under 4 MB.');
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (hash !== body.hash) throw new HttpError(400, 'The image changed during upload. Try again.');

  const settings = await getSettings();
  const visitor = visitorOf(req);
  const readers = await Promise.all(
    [settings.model_reader_a, settings.model_reader_b].map((model) => readWith(model, body.kind, hash, body.data, body.mime, settings, visitor)),
  );
  // Cached JSON is re-checked so a malformed row can never reach the form.
  for (const r of readers) {
    if (r.data !== null && !SCHEMAS[body.kind].safeParse(r.data).success) Object.assign(r, { data: null, error: 'This reader returned invalid data.' });
  }
  if (readers.every((r) => r.data === null) && readers.some((r) => r.error === LIMIT_MESSAGE)) {
    throw new HttpError(429, `${LIMIT_MESSAGE} Try one of the sample images instead.`);
  }

  const wanted: Record<NameType, string[]> = { organism: [], antibiotic: [], product: [] };
  for (const r of readers) {
    if (!r.data) continue;
    if (body.kind === 'lab_book_photo') {
      for (const row of (r.data as LabBookReading).rows) {
        if (row.organism) wanted.organism.push(row.organism);
        if (row.antibiotic) wanted.antibiotic.push(row.antibiotic);
      }
    } else if (body.kind === 'pack_photo') {
      const name = (r.data as PackReading).product_name;
      if (name) wanted.product.push(name);
    }
  }
  const matches = await matchNames(wanted, settings, visitor);
  const flat = readers.map((r) => (r.data ? flatten(body.kind, r.data, lookupFrom(matches)) : null));
  const agreement = compare(flat[0] ?? null, flat[1] ?? null);

  const already = await pool.query('select 1 from evidence where image_hash = $1 and kind = $2 and confirmed_at is not null', [hash, body.kind]);
  const inserted = await pool.query(
    `insert into evidence (kind, image_hash, reading_a, reading_b, agreement) values ($1, $2, $3, $4, $5) returning id`,
    [body.kind, hash, JSON.stringify(readers[0]), JSON.stringify(readers[1]), JSON.stringify(agreement)],
  );
  return json({
    evidenceId: (inserted.rows[0] as { id: string }).id,
    kind: body.kind,
    readers,
    agreement,
    matches,
    alreadyConfirmed: already.rows.length > 0,
  });
}

async function refs(): Promise<Response> {
  const { pool } = db();
  const [facilities, organisms, antibiotics, products] = await Promise.all([
    pool.query('select id, name, type from facilities order by name'),
    pool.query('select id, name from ref_organisms order by name'),
    pool.query('select id, name from ref_antibiotics order by name'),
    pool.query('select id, name from products order by name'),
  ]);
  return json({ facilities: facilities.rows, organisms: organisms.rows, antibiotics: antibiotics.rows, products: products.rows });
}

export default handle(async (req) => {
  const action = new URL(req.url).pathname.split('/').pop();
  if (action === 'refs' && req.method === 'GET') return refs();
  if (action === 'read' && req.method === 'POST') return read(req);
  if (action === 'confirm' && req.method === 'POST') {
    const body = confirmSchema.parse(await req.json());
    const who = requireRole(req, ROLE_FOR[body.kind]);
    const saved = await confirmEvidence(body, who.user);
    // Confirmed evidence reaches the engine at once.
    if (body.kind === 'lab_book_photo') await rerunOpenCases();
    else if (body.kind === 'pack_photo') await afterEvidence([body.productId]);
    else await afterStorageEvidence();
    return json(saved);
  }
  throw new HttpError(404, 'Not found.');
});

export const config = { path: '/api/intake/:action' };
