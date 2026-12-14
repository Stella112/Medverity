// Reporter access: a pharmacist or clinician asks, an investigator approves, a one-time link signs them in.
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { db, handle, HttpError, json, requireRole } from '../lib/http.ts';

const q = async <T>(text: string, values: unknown[] = []) => (await db().pool.query(text, values)).rows as T[];
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

const requestSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[A-Za-z][A-Za-z .'-]{2,39}$/),
  role: z.enum(['pharmacist', 'clinician']),
  facilityId: z.guid(),
});

async function request(req: Request) {
  const body = requestSchema.parse(await req.json());
  const [{ n }] = (await q<{ n: number }>("select count(*)::int as n from reporter_requests where status = 'pending'")) as [{ n: number }];
  if (n >= 20) throw new HttpError(429, 'Too many requests are already waiting. Try again later.');
  const taken = await q(
    `select 1 from people where lower(name) = lower($1)
     union all select 1 from reporter_requests where lower(display_name) = lower($1) and status in ('pending','approved')`,
    [body.name],
  );
  if (taken.length) throw new HttpError(409, 'That name is already in use. Choose another.');
  await q('insert into reporter_requests (display_name, role, facility_id) values ($1, $2, $3)', [body.name, body.role, body.facilityId]);
  return json({ ok: true });
}

async function list(req: Request) {
  requireRole(req, 'investigator');
  const requests = await q(
    `select r.id, r.display_name, r.role, r.status, f.name as facility, r.created_at
       from reporter_requests r join facilities f on f.id = r.facility_id
      order by r.status = 'pending' desc, r.created_at desc limit 30`,
  );
  return json({ requests });
}

async function decide(req: Request, id: string, action: 'approve' | 'reject') {
  const who = requireRole(req, 'investigator');
  const client = await db().pool.connect();
  try {
    await client.query('begin');
    const found = await client.query("select display_name, role from reporter_requests where id = $1 and status = 'pending' for update", [id]);
    const row = found.rows[0] as { display_name: string; role: string } | undefined;
    if (!row) throw new HttpError(409, 'That request was already decided.');

    let token: string | null = null;
    let personId: string | null = null;
    if (action === 'approve') {
      const person = await client.query('insert into people (name, role) values ($1, $2) returning id', [row.display_name, row.role]);
      personId = (person.rows[0] as { id: string }).id;
      token = randomBytes(24).toString('base64url');
    }
    await client.query(
      `update reporter_requests set status = $2, token_hash = $3, person_id = $4, decided_at = now(),
              decided_by = (select id from people where name = $5) where id = $1`,
      [id, action === 'approve' ? 'approved' : 'rejected', token ? hash(token) : null, personId, who.user],
    );
    await client.query("select fn_audit($1, $2, 'reporter_requests', $3, null, null)", [who.user, `reporter_${action}`, id]);
    await client.query('commit');
    return json({ token });
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

async function redeem(req: Request) {
  const { token } = z.object({ token: z.string().min(20).max(100) }).parse(await req.json());
  // One statement, so a link works once.
  const [row] = await q<{ role: string; user: string }>(
    `update reporter_requests set status = 'used' where token_hash = $1 and status = 'approved'
     returning role, display_name as user`,
    [hash(token)],
  );
  if (!row) throw new HttpError(404, 'This link is not valid or was already used.');
  return json(row);
}

export default handle(async (req) => {
  const [, , , first, action] = new URL(req.url).pathname.split('/');
  if (req.method === 'GET' && !first) return list(req);
  if (req.method === 'GET' && first === 'facilities') {
    return json({ facilities: await q("select id, name from facilities where type <> 'store' order by name") });
  }
  if (req.method === 'POST' && first === 'request') return request(req);
  if (req.method === 'POST' && first === 'redeem') return redeem(req);
  if (req.method === 'POST' && z.guid().safeParse(first).success && (action === 'approve' || action === 'reject')) {
    return decide(req, first as string, action);
  }
  throw new HttpError(404, 'Not found.');
});

export const config = { path: ['/api/access', '/api/access/:first', '/api/access/:first/:action'] };
