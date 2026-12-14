// Closes Case A end to end, then resets the demo data. APP_URL=... npx vitest run tests/loop
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const base = process.env.APP_URL;

async function call<T = Record<string, unknown>>(role: string, user: string, path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'x-demo-role': role,
      'x-demo-user': user,
      'x-visitor-id': '00000000-0000-4000-8000-000000000001',
      'content-type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: (await response.json().catch(() => ({}))) as T };
}
const inv = <T>(path: string, body?: unknown) => call<T>('investigator', 'Demo Investigator A', path, body);

interface Detail {
  case: { status: string };
  facilities: { id: string }[];
  actions: { id: string; type: string ; facilities: { id: string }[]}[];
  acks: { facility_id: string }[];
  blockers: { detail: string }[];
}

describe.runIf(base)('closing the loop', () => {
  let caseId = '';

  beforeAll(async () => {
    expect((await inv('/api/reset', {})).status).toBe(200);
    const queue = await inv<{ cases: { id: string; product: string }[] }>('/api/queue');
    caseId = queue.data.cases.find((c) => c.product === 'Amoxiclav-D 625')!.id;
  }, 120_000);

  afterAll(async () => {
    await inv('/api/reset', {});
  }, 120_000);

  it('refuses to close, then closes once everything is documented', async () => {
    const before = (await inv<Detail & { batches: { id: string; batch_number: string }[]; people: { id: string }[] }>(`/api/cases/${caseId}`)).data;
    const sent = await inv<{ followups: number }>(`/api/cases/${caseId}/actions`, {
      type: 'recall',
      batchId: before.batches.find((b) => b.batch_number === 'DEMO-A123')!.id,
      ownerId: before.people[0]!.id,
      dueDate: '2026-12-31',
      note: null,
    });
    // Twelve patients to review, two of them also waiting for a lab result.
    expect(sent.data.followups).toBe(14);

    const refused = await inv<{ error: string }>(`/api/cases/${caseId}/close`, {});
    expect(refused.status).toBe(409);
    expect(refused.data.error).toContain('has not acknowledged');

    let detail = (await inv<Detail>(`/api/cases/${caseId}`)).data;
    const recall = detail.actions.find((a) => a.type === 'recall')!;
    expect((await inv(`/api/cases/${caseId}/complete`, { actionId: recall.id })).status).toBe(409);
    for (const f of recall.facilities.filter((x) => !detail.acks.some((a) => a.facility_id === x.id))) {
      expect((await inv(`/api/cases/${caseId}/ack`, { actionId: recall.id, facilityId: f.id })).status).toBe(200);
    }

    const incoming = await call<{ incoming: { id: string }[] }>('clinician', 'Demo Clinician B', '/api/handover');
    expect(incoming.data.incoming).toHaveLength(3);
    for (const h of incoming.data.incoming) {
      const out = await call('clinician', 'Demo Clinician B', `/api/handover/${h.id}`, { action: 'accept' });
      expect(out.status).toBe(200);
    }

    for (const user of ['Demo Clinician A', 'Demo Clinician B']) {
      const list = await call<{ tasks: { id: string; status: string }[] }>('clinician', user, '/api/followups');
      for (const task of list.data.tasks.filter((t) => t.status !== 'done')) {
        const out = await call('clinician', user, `/api/followups/${task.id}`, { outcome: 'no_action_needed' });
        expect(out.status).toBe(200);
      }
    }

    expect((await inv(`/api/cases/${caseId}/complete`, { actionId: recall.id })).status).toBe(200);
    detail = (await inv<Detail>(`/api/cases/${caseId}`)).data;
    expect(detail.blockers).toEqual([]);
    expect((await inv(`/api/cases/${caseId}/close`, {})).status).toBe(200);
    expect((await inv<Detail>(`/api/cases/${caseId}`)).data.case.status).toBe('closed');
  }, 240_000);

  it('sends a recall once, and only with a batch', async () => {
    const queue = await inv<{ cases: { id: string; product: string }[] }>('/api/queue');
    const other = queue.data.cases.find((c) => c.product === 'Artemax-D')!.id;
    const detail = await inv<{ batches: { id: string; batch_number: string }[]; people: { id: string }[] }>(`/api/cases/${other}`);
    const body = {
      type: 'recall',
      batchId: detail.data.batches.find((b) => b.batch_number === 'DEMO-C201')!.id,
      ownerId: detail.data.people[0]!.id,
      dueDate: '2026-12-31',
      note: null,
    };
    expect((await inv(`/api/cases/${other}/actions`, { ...body, batchId: null })).status).toBe(400);
    expect((await inv(`/api/cases/${other}/actions`, body)).status).toBe(200);
    expect((await inv(`/api/cases/${other}/actions`, body)).status).toBe(409);
  }, 120_000);

  it('lets a shift be signed off and reassigned', async () => {
    const view = await call<{ mine: unknown[]; people: { id: string }[] }>('pharmacist', 'Demo Pharmacist A', '/api/handover');
    const out = await call<{ items: number }>('pharmacist', 'Demo Pharmacist A', '/api/handover/signoff', {
      to: view.data.people[0]!.id,
    });
    expect(out.status).toBe(200);
    expect(out.data.items).toBe(view.data.mine.length);
  }, 60_000);

  it('answers the public check without a sign-in', async () => {
    const check = async (query: string) =>
      (await (await fetch(`${base}/api/check?${query}`)).json()) as { result: string; issues: string[] };
    expect((await check('p=Amoxiclav-D%20625&b=demo-a123')).result).toBe('on_alert');
    expect((await check('p=Amoxiclav-D%20625&b=NOPE-1')).result).toBe('not_listed');
    expect((await check('p=Amoxiclav-D%20625&b=NOPE-1&m=2026-05-01&e=2026-04-01')).result).toBe('details_wrong');
  }, 60_000);
});
