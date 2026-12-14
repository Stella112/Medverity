// Failure reports and quality complaints. No patient data and no free text.
import { z } from 'zod';
import { afterEvidence } from '../lib/engine.ts';
import { actor, db, handle, HttpError, json, requireRole } from '../lib/http.ts';

const q = async <T>(text: string, values: unknown[] = []) => (await db().pool.query(text, values)).rows as T[];

const reportSchema = z.object({
  type: z.enum(['treatment_failure', 'quality_complaint']),
  facilityId: z.guid(),
  productId: z.guid(),
  batchNumber: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9/-]{2,40}$/)
    .nullable(),
  organismId: z.guid().nullable(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

async function list(req: Request) {
  actor(req);
  const [facilities, products, organisms, reports] = await Promise.all([
    q("select id, name from facilities where type <> 'store' order by name"),
    q('select id, name, is_antibiotic from products order by name'),
    q('select id, name from ref_organisms order by name'),
    q(`select r.id, r.type, to_char(r.week, 'YYYY-MM-DD') as week, f.name as facility, p.name as product, b.batch_number,
              o.name as organism, u.name as reporter, r.public_approved, r.is_synthetic
         from reports r
         join facilities f on f.id = r.facility_id
         join products p on p.id = r.product_id
         join people u on u.id = r.reporter_id
         left join batches b on b.id = r.batch_id
         left join ref_organisms o on o.id = r.organism_id
        order by r.created_at desc, r.week desc limit 30`),
  ]);
  return json({ facilities, products, organisms, reports });
}

async function create(req: Request) {
  const who = requireRole(req, 'pharmacist', 'clinician');
  const body = reportSchema.parse(await req.json());
  const reported = new Date(body.date).getTime();
  if (Number.isNaN(reported) || reported > Date.now() + 86_400_000) throw new HttpError(400, 'The date cannot be in the future.');

  const client = await db().pool.connect();
  let id: string;
  try {
    await client.query('begin');
    const person = (await client.query('select id from people where name = $1', [who.user])).rows[0] as { id: string } | undefined;
    if (!person) throw new HttpError(401, 'Unknown demo user.');

    let batchId: string | null = null;
    const batchNumber = body.batchNumber?.toUpperCase() ?? null;
    if (batchNumber) {
      await client.query(
        `insert into batches (product_id, batch_number, manufacturer)
         select p.id, $2, p.manufacturer from products p where p.id = $1
         on conflict (product_id, batch_number) do nothing`,
        [body.productId, batchNumber],
      );
      const batch = await client.query('select id from batches where product_id = $1 and batch_number = $2', [body.productId, batchNumber]);
      batchId = (batch.rows[0] as { id: string } | undefined)?.id ?? null;
    }

    const evidence = await client.query(
      `insert into evidence (kind, facility_id, confirmed_fields, confirmed_by, confirmed_at)
       values ('report', $1, $2, $3, now()) returning id`,
      [body.facilityId, JSON.stringify({ type: body.type, batch_number: batchNumber, date: body.date }), person.id],
    );
    const report = await client.query(
      `insert into reports (facility_id, product_id, batch_id, type, reporter_id, week, status, evidence_id, organism_id)
       values ($1, $2, $3, $4, $5, date_trunc('week', $6::date)::date, 'confirmed', $7, $8) returning id`,
      [body.facilityId, body.productId, batchId, body.type, person.id, body.date, (evidence.rows[0] as { id: string }).id, body.organismId],
    );
    id = (report.rows[0] as { id: string }).id;
    await client.query("select fn_audit($1, 'report_filed', 'reports', $2, null, $3)", [who.user, id, JSON.stringify(body)]);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }

  // Applies the case opening rule, then reruns the open cases.
  await afterEvidence([body.productId]);
  const [linked] = await q<{ case_id: string }>(
    `select cr.case_id from case_reports cr join cases c on c.id = cr.case_id
      where cr.report_id = $1 and c.status <> 'closed' limit 1`,
    [id],
  );
  return json({ id, caseId: linked?.case_id ?? null });
}

/** Lets the public check count this report. It stays private until then. */
async function approve(req: Request, id: string) {
  const who = requireRole(req, 'investigator');
  const done = await q(
    `update reports set public_approved = true, approved_at = now(), approved_by = (select id from people where name = $2)
      where id = $1 and not public_approved returning id`,
    [id, who.user],
  );
  if (done.length) await q("select fn_audit($1, 'report_approved', 'reports', $2, null, null)", [who.user, id]);
  return json({ ok: true });
}

export default handle(async (req) => {
  const [, , , id, action] = new URL(req.url).pathname.split('/');
  if (!id && req.method === 'GET') return list(req);
  if (!id && req.method === 'POST') return create(req);
  if (action === 'approve' && req.method === 'POST' && z.guid().safeParse(id).success) return approve(req, id as string);
  throw new HttpError(404, 'Not found.');
});

export const config = { path: ['/api/reports', '/api/reports/:id/:action'] };
