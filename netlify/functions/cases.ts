import { z } from 'zod';
import { nextTest, type Summary } from '../../src/engine/rules.ts';
import { visitorOf } from '../lib/ai.ts';
import { ensureStates, rerunCase } from '../lib/engine.ts';
import { actor, db, handle, HttpError, json, requireRole } from '../lib/http.ts';
import { ITEM } from '../lib/items.ts';
import { publishCase } from '../lib/publish.ts';
import { draftSummary } from '../lib/summary.ts';
import { getSettings } from '../lib/settings.ts';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const actionSchema = z.object({
  type: z.enum(['test', 'recall', 'referral']),
  batchId: z.guid().nullable(),
  ownerId: z.guid(),
  dueDate: day,
  note: z.string().trim().max(300).nullable(),
});

const q = async <T>(text: string, values: unknown[] = []) => (await db().pool.query(text, values)).rows as T[];

async function personId(name: string): Promise<string> {
  const [p] = await q<{ id: string }>('select id from people where name = $1', [name]);
  if (!p) throw new HttpError(401, 'Unknown demo user.');
  return p.id;
}

async function queue(req: Request) {
  const who = actor(req);
  await ensureStates();
  const me = await personId(who.user);
  const [cases, overdue, followups, handovers, pending] = await Promise.all([
    q(`select c.id, c.status, c.created_at, (current_date - c.created_at::date) as age_days,
              p.name as product, o.name as owner, c.is_synthetic,
              (select json_agg(json_build_object('hypothesis', h.hypothesis, 'state', h.state) order by h.hypothesis)
                 from hypothesis_states h where h.case_id = c.id) as states,
              (select count(*)::int from case_reports cr join reports r on r.id = cr.report_id
                where cr.case_id = c.id and r.type = 'treatment_failure') as failures
         from cases c join products p on p.id = c.product_id join people o on o.id = c.owner_id
        where c.status <> 'closed'
        order by exists (select 1 from hypothesis_states h
                          where h.case_id = c.id and h.state in ('supported','cannot_separate')) desc,
                 (select count(*) from case_reports cr where cr.case_id = c.id) desc, c.created_at`),
    q(`select a.case_id, f.name as facility, b.batch_number, to_char(a.due_date, 'YYYY-MM-DD') as due_date, a.is_synthetic
         from actions a
         join batches b on b.id = a.batch_id
         join v_recall_facilities rf on rf.action_id = a.id
         join facilities f on f.id = rf.facility_id
        where a.type = 'recall' and a.status <> 'done' and a.due_date < current_date
          and not exists (select 1 from recall_acks r where r.action_id = a.id and r.facility_id = rf.facility_id)
        order by a.due_date, f.name`),
    q(`select id, patient_code, to_char(due_date, 'YYYY-MM-DD') as due_date, is_synthetic
         from followup_tasks where owner_id = $1 and status <> 'done' order by due_date, patient_code`, [me]),
    // Every unaccepted item, whoever it is waiting for, so nothing is lost between shifts.
    q(`select h.id, i.label, f.name as from_name, t.name as to_name, (h.to_id = $1) as mine, h.is_synthetic
         from handovers h
         join (${ITEM}) i on i.item_type = h.item_type and i.item_id = h.item_id
         join people f on f.id = h.from_id join people t on t.id = h.to_id
        where h.status = 'pending' order by (h.to_id = $1) desc, h.created_at, i.label`, [me]),
    q(`select id, kind, created_at, is_synthetic from evidence e
        where confirmed_at is null
          and not exists (select 1 from evidence c where c.image_hash = e.image_hash and c.kind = e.kind and c.confirmed_at is not null)
          and created_at > now() - interval '1 day'
        order by created_at desc limit 10`),
  ]);
  return json({ cases, overdue, followups, handovers, pending });
}

async function detail(caseId: string) {
  await ensureStates();
  const [c] = await q<{ id: string; product: string; is_antibiotic: boolean; status: string }>(
    `select c.id, c.status, c.public_note, c.owner_id, o.name as owner, p.name as product, p.id as product_id, p.is_antibiotic,
            to_char(c.window_start, 'YYYY-MM-DD') as window_start, to_char(c.window_end, 'YYYY-MM-DD') as window_end, c.is_synthetic,
            coalesce(p.antibiotic_id in (select id from ref_antibiotics where name like 'Artemether%'), false) as antimalarial
       from cases c join products p on p.id = c.product_id join people o on o.id = c.owner_id where c.id = $1`,
    [caseId],
  );
  if (!c) throw new HttpError(404, 'Case not found.');

  const [facilities, hypotheses, actions, acks, blockers, batches, people, settings, history] = await Promise.all([
    q(`select f.id, f.name from case_facilities cf join facilities f on f.id = cf.facility_id where cf.case_id = $1 order by f.name`, [caseId]),
    q<Summary & { evidence_ids: string[] }>(
      `select hypothesis, state, reason, evidence_ids, metrics, computed_at from hypothesis_states where case_id = $1
        order by array_position(array['resistance','quality','storage'], hypothesis)`,
      [caseId],
    ),
    q(`select a.id, a.type, a.status, a.note, to_char(a.due_date, 'YYYY-MM-DD') as due_date, o.name as owner,
              a.batch_id, b.batch_number,
              (select json_agg(json_build_object('id', f.id, 'name', f.name) order by f.name)
                 from v_recall_facilities rf join facilities f on f.id = rf.facility_id where rf.action_id = a.id) as facilities
         from actions a join people o on o.id = a.owner_id left join batches b on b.id = a.batch_id
        where a.case_id = $1 order by a.created_at`, [caseId]),
    q(`select r.action_id, r.facility_id, r.acked_at, p.name as acked_by from recall_acks r
         join actions a on a.id = r.action_id join people p on p.id = r.acked_by where a.case_id = $1`, [caseId]),
    q('select kind, detail from fn_case_blockers($1)', [caseId]),
    q(`select b.id, b.batch_number from batches b join cases c on c.product_id = b.product_id where c.id = $1 order by b.batch_number`, [caseId]),
    q('select id, name, role from people order by name'),
    getSettings(),
    // The add-only audit entries for this case and its actions.
    q(`select to_char(at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as at, actor, action from audit_log
        where entity_id = $1 or entity_id in (select id from actions where case_id = $1) order by audit_log.at, action`, [caseId]),
  ]);

  const ids = [...new Set(hypotheses.flatMap((h) => h.evidence_ids))];
  const evidence = await q(
    `select e.id, e.kind, f.name as facility, p.name as confirmed_by, e.confirmed_at, e.confirmed_fields, e.is_synthetic
       from evidence e left join facilities f on f.id = e.facility_id left join people p on p.id = e.confirmed_by
      where e.id = any($1) order by e.kind, e.confirmed_at, e.id`,
    [ids],
  );

  return json({
    case: c,
    facilities,
    hypotheses,
    nextTest: nextTest(hypotheses, Number(settings.min_results)),
    actions,
    acks,
    blockers,
    batches,
    people,
    evidence,
    history,
  });
}

async function addAction(req: Request, caseId: string) {
  const who = requireRole(req, 'investigator');
  const body = actionSchema.parse(await req.json());
  if (body.type === 'recall' && !body.batchId) throw new HttpError(400, 'Pick the batch to recall.');
  const [existing] = await q<{ status: string }>('select status from cases where id = $1', [caseId]);
  if (!existing || existing.status === 'closed') throw new HttpError(409, 'This case is closed.');
  if (body.type === 'recall') {
    const own = await q('select 1 from batches b join cases c on c.product_id = b.product_id where c.id = $1 and b.id = $2', [caseId, body.batchId]);
    if (!own.length) throw new HttpError(400, 'That batch is not of this medicine.');
    const dup = await q("select 1 from actions where case_id = $1 and type = 'recall' and batch_id = $2", [caseId, body.batchId]);
    if (dup.length) throw new HttpError(409, 'A recall for that batch was already sent.');
  }
  // Inserting a recall also creates the follow-up tasks (database trigger).
  const [a] = await q<{ id: string }>(
    `insert into actions (case_id, type, batch_id, owner_id, due_date, note)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [caseId, body.type, body.batchId, body.ownerId, body.dueDate, body.note],
  );
  const [count] = await q<{ n: number }>('select count(*)::int as n from followup_tasks where action_id = $1', [a!.id]);
  if (existing.status !== 'action') await q("select fn_set_case_status($1, 'action', $2)", [caseId, who.user]);
  await q("select fn_audit($1, 'action_created', 'actions', $2, null, $3)", [who.user, a!.id, JSON.stringify(body)]);
  return json({ id: a!.id, followups: count!.n });
}

async function acknowledge(req: Request, caseId: string) {
  const who = requireRole(req, 'pharmacist', 'investigator');
  const body = z.object({ actionId: z.guid(), facilityId: z.guid() }).parse(await req.json());
  const valid = await q(
    `select 1 from actions a join v_recall_facilities rf on rf.action_id = a.id and rf.facility_id = $3
      where a.id = $1 and a.case_id = $2`,
    [body.actionId, caseId, body.facilityId],
  );
  if (!valid.length) throw new HttpError(400, 'That facility is not part of this recall.');
  const added = await q(
    `insert into recall_acks (action_id, facility_id, acked_by) values ($1, $2, $3)
     on conflict (action_id, facility_id) do nothing returning id`,
    [body.actionId, body.facilityId, await personId(who.user)],
  );
  if (added.length) await q("select fn_audit($1, 'recall_ack', 'actions', $2, null, $3)", [who.user, body.actionId, JSON.stringify(body)]);
  return json({ ok: true });
}

async function complete(req: Request, caseId: string) {
  const who = requireRole(req, 'investigator');
  const { actionId } = z.object({ actionId: z.guid() }).parse(await req.json());
  try {
    await q("update actions set status = 'done' where id = $1 and case_id = $2", [actionId, caseId]);
  } catch (error) {
    throw new HttpError(409, (error as Error).message);
  }
  await q("select fn_audit($1, 'action_done', 'actions', $2, null, null)", [who.user, actionId]);
  return json({ ok: true });
}

async function close(req: Request, caseId: string) {
  const who = requireRole(req, 'investigator');
  try {
    await q("select fn_set_case_status($1, 'closed', $2)", [caseId, who.user]);
  } catch (error) {
    // The database refuses with the list of blockers.
    throw new HttpError(409, (error as Error).message);
  }
  return json({ ok: true });
}

/** Public: investigator-published outcomes, in fixed wording. */
async function closedFeed() {
  const cases = await q(
    `select p.name as product, c.public_note as note, to_char(c.published_at, 'YYYY-MM-DD') as published, c.is_synthetic
       from cases c join products p on p.id = c.product_id
      where c.status = 'closed' and c.published_at is not null order by c.published_at desc limit 30`,
  );
  return json({ cases });
}

export default handle(async (req) => {
  const [, , root, caseId, action] = new URL(req.url).pathname.split('/');
  if (root === 'queue' && req.method === 'GET') return queue(req);
  if (root === 'closed' && req.method === 'GET') return closedFeed();
  if (root !== 'cases' || !z.guid().safeParse(caseId).success) throw new HttpError(404, 'Not found.');
  const id = caseId as string;
  if (!action && req.method === 'GET') {
    actor(req);
    return detail(id);
  }
  if (req.method !== 'POST') throw new HttpError(404, 'Not found.');
  if (action === 'rerun') {
    requireRole(req, 'investigator');
    await rerunCase(id);
    return json({ ok: true });
  }
  if (action === 'summary') {
    actor(req);
    return json(await draftSummary(id, visitorOf(req)));
  }
  if (action === 'actions') return addAction(req, id);
  if (action === 'ack') return acknowledge(req, id);
  if (action === 'complete') return complete(req, id);
  if (action === 'close') return close(req, id);
  if (action === 'publish') {
    const who = requireRole(req, 'investigator');
    return json({ note: await publishCase(id, who.user) });
  }
  throw new HttpError(404, 'Not found.');
});

export const config = { path: ['/api/queue', '/api/closed', '/api/cases/:id', '/api/cases/:id/:action'] };
