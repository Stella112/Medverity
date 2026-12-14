// Patient follow-up tasks and shift handover.
import { z } from 'zod';
import { actor, db, handle, HttpError, json, requireRole } from '../lib/http.ts';

const q = async <T>(text: string, values: unknown[] = []) => (await db().pool.query(text, values)).rows as T[];

export const OUTCOMES = ['reviewed_no_change', 'treatment_changed_by_clinician', 'unreachable', 'no_action_needed', 'referred_for_testing'] as const;

async function me(req: Request) {
  const who = actor(req);
  const [p] = await q<{ id: string; role: string }>('select id, role from people where name = $1', [who.user]);
  if (!p) throw new HttpError(401, 'Unknown demo user.');
  return { ...who, id: p.id };
}

/** Readable names for the three kinds of handed-over item. */
const ITEM = `
  select 'case' as item_type, c.id as item_id, 'Case: ' || p.name as label, c.is_synthetic
    from cases c join products p on p.id = c.product_id
  union all
  select 'action', a.id, initcap(a.type) || ' for ' || p.name || ', due ' || to_char(a.due_date, 'DD Mon YYYY'), a.is_synthetic
    from actions a join cases c on c.id = a.case_id join products p on p.id = c.product_id
  union all
  select 'followup_task', t.id, 'Review ' || t.patient_code || ' at ' || f.name || ', due ' || to_char(t.due_date, 'DD Mon YYYY'), t.is_synthetic
    from followup_tasks t join facilities f on f.id = t.facility_id`;

async function followups(req: Request) {
  const who = await me(req);
  const tasks = await q(
    `select t.id, t.patient_code, t.type, t.status, t.outcome, to_char(t.due_date, 'YYYY-MM-DD') as due_date,
            f.name as facility, p.name as product, b.batch_number, t.case_id, t.is_synthetic
       from followup_tasks t
       join facilities f on f.id = t.facility_id
       join cases c on c.id = t.case_id
       join products p on p.id = c.product_id
       left join actions a on a.id = t.action_id
       left join batches b on b.id = a.batch_id
      where t.owner_id = $1
      order by t.status = 'done', t.due_date, t.patient_code`,
    [who.id],
  );
  return json({ tasks });
}

async function recordOutcome(req: Request, id: string) {
  requireRole(req, 'clinician');
  const who = await me(req);
  const { outcome } = z.object({ outcome: z.enum(OUTCOMES) }).parse(await req.json());
  const done = await q(
    `update followup_tasks set status = 'done', outcome = $1, outcome_by = $2, outcome_at = now()
      where id = $3 and owner_id = $2 and status <> 'done' returning id`,
    [outcome, who.id, id],
  );
  if (!done.length) throw new HttpError(409, 'That task is already done or is not yours.');
  await q("select fn_audit($1, 'followup_outcome', 'followup_tasks', $2, null, $3)", [who.user, id, JSON.stringify({ outcome })]);
  return json({ ok: true });
}

async function handover(req: Request) {
  const who = await me(req);
  const [mine, incoming, history, people] = await Promise.all([
    q(`select i.item_type, i.label, i.is_synthetic from (${ITEM}) i
        where (i.item_type, i.item_id) in (
              select 'case', id from cases where owner_id = $1 and status <> 'closed'
              union all select 'action', id from actions where owner_id = $1 and status <> 'done'
              union all select 'followup_task', id from followup_tasks where owner_id = $1 and status <> 'done')
          and not exists (select 1 from handovers h where h.status = 'pending' and h.item_type = i.item_type and h.item_id = i.item_id)
        order by i.item_type, i.label`, [who.id]),
    q(`select h.id, i.label, p.name as from_name, h.is_synthetic from handovers h
         join (${ITEM}) i on i.item_type = h.item_type and i.item_id = h.item_id
         join people p on p.id = h.from_id
        where h.to_id = $1 and h.status = 'pending' order by i.label`, [who.id]),
    q(`select h.id, i.label, f.name as from_name, t.name as to_name, h.status, h.resolved_at, h.created_at, h.is_synthetic
         from handovers h
         join (${ITEM}) i on i.item_type = h.item_type and i.item_id = h.item_id
         join people f on f.id = h.from_id join people t on t.id = h.to_id
        where h.from_id = $1 or h.to_id = $1
        order by h.created_at desc, i.label limit 50`, [who.id]),
    q(`select id, name from people where role = $1 and id <> $2 order by name`, [who.role, who.id]),
  ]);
  return json({ mine, incoming, history, people });
}

async function signOff(req: Request) {
  const who = await me(req);
  const { to } = z.object({ to: z.guid() }).parse(await req.json());
  const valid = await q('select 1 from people where id = $1 and role = $2 and id <> $3', [to, who.role, who.id]);
  if (!valid.length) throw new HttpError(400, 'Hand over to another person in the same role.');

  const client = await db().pool.connect();
  try {
    await client.query('begin');
    const open = await client.query('select id from shifts where person_id = $1 and signed_off_at is null order by started_at desc limit 1', [who.id]);
    const shift =
      (open.rows[0] as { id: string } | undefined) ??
      ((await client.query('insert into shifts (person_id) values ($1) returning id', [who.id])).rows[0] as { id: string });
    const result = await client.query('select fn_sign_off_shift($1, $2) as n', [shift.id, to]);
    await client.query('commit');
    return json({ items: (result.rows[0] as { n: number }).n });
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

async function resolve(req: Request, id: string) {
  const who = await me(req);
  const body = z
    .discriminatedUnion('action', [z.object({ action: z.literal('accept') }), z.object({ action: z.literal('reassign'), to: z.guid() })])
    .parse(await req.json());
  const [h] = await q('select 1 from handovers where id = $1 and to_id = $2', [id, who.id]);
  if (!h) throw new HttpError(403, 'This item was not handed to you.');
  if (body.action === 'reassign') {
    const valid = await q('select 1 from people where id = $1 and role = $2', [body.to, who.role]);
    if (!valid.length) throw new HttpError(400, 'Reassign to a person in the same role.');
  }
  try {
    await q('select fn_resolve_handover($1, $2, $3)', [id, body.action === 'accept' ? who.id : body.to, who.user]);
  } catch (error) {
    throw new HttpError(409, (error as Error).message);
  }
  return json({ ok: true });
}

export default handle(async (req) => {
  const [, , root, id] = new URL(req.url).pathname.split('/');
  const isId = z.guid().safeParse(id).success;
  if (root === 'followups') {
    if (!id && req.method === 'GET') return followups(req);
    if (isId && req.method === 'POST') return recordOutcome(req, id as string);
  }
  if (root === 'handover') {
    if (!id && req.method === 'GET') return handover(req);
    if (id === 'signoff' && req.method === 'POST') return signOff(req);
    if (isId && req.method === 'POST') return resolve(req, id as string);
  }
  throw new HttpError(404, 'Not found.');
});

export const config = { path: ['/api/followups', '/api/followups/:id', '/api/handover', '/api/handover/:id'] };
