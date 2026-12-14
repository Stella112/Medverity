// Batch passport (demo users) and the public batch check (anyone).
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { packSchema } from '../../src/ai/schemas.ts';
import { LIMIT_MESSAGE, visitorOf } from '../lib/ai.ts';
import { actor, db, handle, HttpError, json } from '../lib/http.ts';
import { readWith } from '../lib/read.ts';
import { getSettings } from '../lib/settings.ts';

const q = async <T>(text: string, values: unknown[] = []) => (await db().pool.query(text, values)).rows as T[];
const clean = "lower(regexp_replace(trim(%), '\\s+', ' ', 'g'))";
const norm = (x: string) => clean.replace('%', x);

async function passport(id: string) {
  const [batch] = await q<{ product_id: string }>(
    `select b.id, b.batch_number, p.id as product_id, p.name as product, p.min_c::float8, p.max_c::float8,
            coalesce(to_char(b.mfg_date, 'YYYY-MM-DD'), b.pack_flags ->> 'mfg_date') as mfg_date,
            coalesce(to_char(b.expiry_date, 'YYYY-MM-DD'), b.pack_flags ->> 'expiry_date') as expiry_date,
            b.registration_number, b.manufacturer, b.is_synthetic, k.expiry_not_after_mfg, k.registration_bad,
            coalesce((b.pack_flags ->> 'confirmed_inconsistency')::boolean, false) as confirmed_inconsistency
       from batches b join products p on p.id = b.product_id join v_batch_checks k on k.batch_id = b.id
      where b.id = $1`,
    [id],
  );
  if (!batch) throw new HttpError(404, 'Batch not found.');
  const [alerts, reports, dispensing, storage, timeline] = await Promise.all([
    q(`select finding, to_char(publish_date, 'YYYY-MM-DD') as publish_date, source_url, is_synthetic
         from v_batch_alerts where batch_id = $1 order by publish_date`, [id]),
    q(`select r.id, r.type, r.status, to_char(r.week, 'YYYY-MM-DD') as week, f.name as facility, r.is_synthetic
         from reports r join facilities f on f.id = r.facility_id where r.batch_id = $1 order by r.week, f.name`, [id]),
    q(`select to_char(iso_week, 'YYYY-MM-DD') as week, sum(units)::int as units
         from dispensing_weeks where batch_id = $1 group by iso_week order by iso_week`, [id]),
    q(`with sites as (
         select distinct facility_id as id from dispensing_weeks where batch_id = $1
         union
         select f.supplier_store_id from facilities f join dispensing_weeks d on d.facility_id = f.id
          where d.batch_id = $1 and f.supplier_store_id is not null)
       select f.name,
              count(h.ts)::int as readings,
              coalesce(sum(h.hours) filter (where h.temp_c > p.max_c), 0)::float8 as hours_above,
              coalesce(sum(h.hours) filter (where h.temp_c < p.min_c), 0)::float8 as hours_below,
              min(h.temp_c)::float8 as lowest, max(h.temp_c)::float8 as highest
         from sites s
         join facilities f on f.id = s.id
         join products p on p.id = $2
         left join v_reading_hours h on h.facility_id = s.id
        group by f.name order by f.name`, [id, batch.product_id]),
    q(`select to_char(at, 'YYYY-MM-DD') as day, what from (
         select mfg_date::timestamp as at, 'Manufactured (pack date)' as what from batches where id = $1 and mfg_date is not null
         union all
         select min(d.iso_week)::timestamp, 'First dispensed at ' || f.name
           from dispensing_weeks d join facilities f on f.id = d.facility_id where d.batch_id = $1 group by f.name
         union all
         select r.week::timestamp, replace(initcap(r.type), '_', ' ') || ' reported at ' || f.name
           from reports r join facilities f on f.id = r.facility_id where r.batch_id = $1 and r.status = 'confirmed'
         union all
         select publish_date::timestamp, 'Alert published' from v_batch_alerts where batch_id = $1
         union all
         select a.created_at::timestamp, 'Recall sent' from actions a where a.batch_id = $1 and a.type = 'recall'
         union all
         select expiry_date::timestamp, 'Expiry (pack date)' from batches where id = $1 and expiry_date is not null
       ) t order by at, what`, [id]),
  ]);
  return json({ batch, alerts, reports, dispensing, storage, timeline });
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal(''));
const checkSchema = z.object({
  p: z.string().trim().max(120),
  b: z.string().trim().max(40),
  m: date,
  e: date,
  r: z.string().trim().max(40),
});

async function check(url: URL) {
  const input = checkSchema.parse(Object.fromEntries(['p', 'b', 'm', 'e', 'r'].map((k) => [k, url.searchParams.get(k) ?? ''])));
  const products = (await q<{ name: string }>('select name from products order by name')).map((x) => x.name);
  if (!input.p || !input.b) return json({ products });

  const alerts = await q(
    `select product_name, batch_number, finding, to_char(publish_date, 'YYYY-MM-DD') as publish_date, source_url, is_synthetic
       from regulator_alerts
      where (${norm('product_name')} = ${norm('$1')}
             or ${norm('product_name')} in (select ${norm('name')} from products
                                              where exists (select 1 from unnest(aliases) a where ${norm('a')} = ${norm('$1')})))
        and upper(trim(batch_number)) = upper($2)
      order by publish_date`,
    [input.p, input.b],
  );
  const issues: string[] = [];
  if (input.m && input.e && input.e <= input.m) issues.push('The expiry date is not after the manufacturing date.');
  const [product] = await q<{ id: string; bad_registration: boolean }>(
    `select id, ($2 <> '' and $2 !~ registration_regex) as bad_registration from products
      where ${norm('name')} = ${norm('$1')} or exists (select 1 from unnest(aliases) a where ${norm('a')} = ${norm('$1')})`,
    [input.p, input.r],
  );
  if (product?.bad_registration) issues.push('The registration number does not have the expected format for this product.');
  if (product) {
    const [held] = await q<{ flagged: boolean }>(
      `select k.inconsistent or coalesce((b.pack_flags ->> 'confirmed_inconsistency')::boolean, false) as flagged
         from batches b join v_batch_checks k on k.batch_id = b.id
        where b.product_id = $1 and upper(trim(b.batch_number)) = upper($2)`,
      [product.id, input.b],
    );
    if (held?.flagged) issues.push('Pack details recorded for this batch do not add up.');
  }
  // Reports are private until an investigator approves them, and are never shown as a finding.
  const [community] = await q<{ n: number }>(
    `select count(*)::int as n from reports r join batches b on b.id = r.batch_id join products p on p.id = r.product_id
      where r.public_approved and upper(trim(b.batch_number)) = upper($2) and ${norm('p.name')} = ${norm('$1')}`,
    [input.p, input.b],
  );
  const result = alerts.length ? 'on_alert' : issues.length ? 'details_wrong' : 'not_listed';
  return json({ products, result, alerts, issues, reports: community!.n });
}

const readSchema = z.object({ mime: z.enum(['image/png', 'image/jpeg']), data: z.string().min(100), hash: z.string().length(64) });

/** One reader only. The person checking confirms every field, and nothing is stored as evidence. */
async function readPack(req: Request) {
  const body = readSchema.parse(await req.json());
  const bytes = Buffer.from(body.data, 'base64');
  if (bytes.length > 4_000_000) throw new HttpError(413, 'That image is too large. Use one under 4 MB.');
  if (createHash('sha256').update(bytes).digest('hex') !== body.hash) throw new HttpError(400, 'The image changed during upload. Try again.');
  const settings = await getSettings();
  const reader = await readWith(settings.model_reader_a, 'pack_photo', body.hash, body.data, body.mime, settings, visitorOf(req));
  const parsed = packSchema.safeParse(reader.data);
  if (!parsed.success) throw new HttpError(reader.error === LIMIT_MESSAGE ? 429 : 502, reader.error ?? 'The photo could not be read. Type the details instead.');
  return json({ reading: parsed.data, model: reader.model, source: reader.source });
}

export default handle(async (req) => {
  const url = new URL(req.url);
  const [, , root, rest] = url.pathname.split('/');
  if (root === 'check') {
    if (!rest && req.method === 'GET') return check(url);
    if (rest === 'read' && req.method === 'POST') return readPack(req);
  }
  if (root === 'batches' && req.method === 'GET' && rest) {
    actor(req);
    if (z.guid().safeParse(rest).success) return passport(rest);
    // A batch number also works, so links can be written without knowing ids.
    const [found] = await q<{ id: string }>('select id from batches where upper(batch_number) = upper($1) limit 1', [decodeURIComponent(rest)]);
    if (found) return passport(found.id);
  }
  throw new HttpError(404, 'Not found.');
});

export const config = { path: ['/api/batches/:id', '/api/check', '/api/check/read'] };
