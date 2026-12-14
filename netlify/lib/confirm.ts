// The only path from a reading into the tables the engine uses.
import { z } from 'zod';
import { db, HttpError } from './http.ts';

const id = z.guid(); // seeded ids are not versioned UUIDs
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const stamp = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

export const confirmSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('lab_book_photo'),
    evidenceId: id,
    facilityId: id,
    rows: z.array(z.object({ date: day, organismId: id, antibioticId: id, result: z.enum(['S', 'I', 'R']) })).min(1).max(200),
  }),
  z.object({
    kind: z.literal('pack_photo'),
    evidenceId: id,
    productId: id,
    batchNumber: z.string().trim().min(2).max(40).transform((s) => s.toUpperCase()),
    mfgDate: day.nullable(),
    expiryDate: day.nullable(),
    registrationNumber: z.string().trim().max(40).nullable(),
  }),
  z.object({
    kind: z.enum(['temp_chart_photo', 'logger_csv']),
    evidenceId: id,
    facilityId: id,
    readings: z.array(z.object({ timestamp: stamp, temp_c: z.number().gt(-90).lt(90) })).min(1).max(5000),
  }),
]);
export type ConfirmBody = z.infer<typeof confirmSchema>;

export async function confirmEvidence(body: ConfirmBody, user: string) {
  const client = await db().pool.connect();
  try {
    await client.query('begin');
    const person = await client.query('select id from people where name = $1', [user]);
    if (!person.rows[0]) throw new HttpError(401, 'Unknown demo user.');
    const personId = (person.rows[0] as { id: string }).id;

    let batchId: string | null = null;
    const facilityId = 'facilityId' in body ? body.facilityId : null;
    let saved = 0;

    const updated = await client.query(
      `update evidence set confirmed_fields = $1, confirmed_by = $2, confirmed_at = now(), facility_id = $3
        where id = $4 and kind = $5 and confirmed_at is null`,
      [JSON.stringify(body), personId, facilityId, body.evidenceId, body.kind],
    );
    if (updated.rowCount !== 1) throw new HttpError(409, 'That record is already confirmed or does not exist.');

    if (body.kind === 'lab_book_photo') {
      for (const r of body.rows) {
        if (new Date(r.date) > new Date(Date.now() + 86_400_000)) throw new HttpError(400, `The date ${r.date} is in the future.`);
        await client.query(
          `insert into lab_results (facility_id, iso_week, organism_id, antibiotic_id, result, evidence_id)
           values ($1, date_trunc('week', $2::date)::date, $3, $4, $5, $6)`,
          [body.facilityId, r.date, r.organismId, r.antibioticId, r.result, body.evidenceId],
        );
        saved += 1;
      }
    } else if (body.kind === 'pack_photo') {
      // The database refuses an expiry that is not after manufacture, so such dates are kept on the flag.
      const badDates = !!body.mfgDate && !!body.expiryDate && body.expiryDate <= body.mfgDate;
      const inserted = await client.query(
        `insert into batches (product_id, batch_number, mfg_date, expiry_date, registration_number, manufacturer)
         select $1, $2, $3, $4, $5, p.manufacturer from products p where p.id = $1
         on conflict (product_id, batch_number) do nothing`,
        [body.productId, body.batchNumber, badDates ? null : body.mfgDate, badDates ? null : body.expiryDate, body.registrationNumber],
      );
      saved = inserted.rowCount ?? 0;
      const batch = await client.query('select id from batches where product_id = $1 and batch_number = $2', [body.productId, body.batchNumber]);
      batchId = (batch.rows[0] as { id: string }).id;
      // A confirmed pack that is internally inconsistent is recorded on the batch.
      await client.query(
        `update batches b set pack_flags = b.pack_flags
             || jsonb_build_object('confirmed_inconsistency', true, 'evidence_id', $2::text)
             || case when $3::boolean then jsonb_build_object('expiry_not_after_mfg', true, 'mfg_date', $4::text, 'expiry_date', $5::text)
                     else '{}'::jsonb end
           from products p
          where b.id = $1 and p.id = b.product_id
            and ($3::boolean or ($6::text is not null and $6::text !~ p.registration_regex))`,
        [batchId, body.evidenceId, badDates, body.mfgDate, body.expiryDate, body.registrationNumber],
      );
    } else {
      for (const r of body.readings) {
        const inserted = await client.query(
          `insert into storage_readings (facility_id, ts, temp_c, evidence_id)
           select $1, $2::timestamptz, $3, $4
            where not exists (select 1 from storage_readings where facility_id = $1 and ts = $2::timestamptz)`,
          [body.facilityId, `${r.timestamp}:00Z`, r.temp_c, body.evidenceId],
        );
        saved += inserted.rowCount ?? 0;
      }
    }

    // Detected excursions: confirmed readings outside the limits of a product held at that site.
    let excursions: number | null = null;
    if (body.kind === 'temp_chart_photo' || body.kind === 'logger_csv') {
      const out = await client.query(
        `select count(distinct r.ts)::int as n from storage_readings r
           join dispensing_weeks d on d.facility_id = r.facility_id
           join batches b on b.id = d.batch_id
           join products p on p.id = b.product_id
          where r.evidence_id = $1 and (r.temp_c > p.max_c or r.temp_c < p.min_c)`,
        [body.evidenceId],
      );
      excursions = (out.rows[0] as { n: number }).n;
    }

    await client.query(`select fn_audit($1, 'evidence_confirmed', 'evidence', $2, null, $3)`, [
      user,
      body.evidenceId,
      JSON.stringify({ kind: body.kind, saved }),
    ]);
    await client.query('commit');
    return { saved, batchId, facilityId, excursions };
  } catch (error) {
    await client.query('rollback');
    if ((error as { code?: string }).code === '23505') throw new HttpError(409, 'This same image was already confirmed.');
    throw error;
  } finally {
    client.release();
  }
}
