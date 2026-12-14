// Reports, reporter links, recall from dispensing records, the public feed. APP_URL=... npx vitest run tests/features
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const base = process.env.APP_URL;

async function call<T = Record<string, unknown>>(role: string | null, user: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (role) Object.assign(headers, { 'x-demo-role': role, 'x-demo-user': user });
  const response = await fetch(`${base}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: (await response.json().catch(() => ({}))) as T };
}
const inv = <T>(path: string, body?: unknown) => call<T>('investigator', 'Demo Investigator A', path, body);
const pharm = <T>(path: string, body?: unknown) => call<T>('pharmacist', 'Demo Pharmacist A', path, body);

type Named = { id: string; name: string };

describe.runIf(base)('features from the product description', () => {
  let facilities: Named[] = [];
  let products: Named[] = [];

  beforeAll(async () => {
    await inv('/api/reset', {});
    await inv('/api/queue');
    const refs = await pharm<{ facilities: Named[]; products: Named[] }>('/api/reports');
    ({ facilities, products } = refs.data);
  }, 180_000);

  afterAll(async () => {
    await inv('/api/reset', {});
  }, 180_000);

  it('adds reports to the case for that medicine, and keeps them private until approved', async () => {
    const product = products.find((p) => p.name === 'Artemax-D')!.id;
    const body = (facility: number) => ({
      type: 'treatment_failure',
      facilityId: facilities[facility]!.id,
      productId: product,
      batchNumber: 'demo-c201',
      organismId: null,
      date: new Date().toISOString().slice(0, 10),
    });
    // netlify dev reports a function's 403 as 404; the live site keeps 403.
    expect([403, 404]).toContain((await call('lab', 'Demo Lab Technologist A', '/api/reports', body(0))).status);
    const first = await pharm<{ id: string; caseId: string | null }>('/api/reports', body(0));
    // The antimalarial already has an open case, so every new report joins it.
    expect(first.data.caseId).not.toBeNull();
    await pharm('/api/reports', body(1));
    const third = await pharm<{ caseId: string | null }>('/api/reports', body(1));
    expect(third.data.caseId).toBe(first.data.caseId);

    const check = () => call<{ result: string; reports: number }>(null, '', '/api/check?p=Artemax-D&b=DEMO-C201');
    expect((await check()).data.reports).toBe(0);
    expect([403, 404]).toContain((await pharm(`/api/reports/${first.data.id}/approve`, {})).status);
    expect((await inv(`/api/reports/${first.data.id}/approve`, {})).status).toBe(200);
    expect((await check()).data).toMatchObject({ result: 'not_listed', reports: 1 });
  }, 240_000);

  it('signs a reporter in with a link that works once', async () => {
    const asked = await call(null, '', '/api/access/request', { name: 'Test Reporter', role: 'pharmacist', facilityId: facilities[0]!.id });
    expect(asked.status).toBe(200);
    const list = await inv<{ requests: { id: string; display_name: string }[] }>('/api/access');
    const id = list.data.requests.find((r) => r.display_name === 'Test Reporter')!.id;
    expect([403, 404]).toContain((await pharm(`/api/access/${id}/approve`, {})).status);
    const { token } = (await inv<{ token: string }>(`/api/access/${id}/approve`, {})).data;
    expect((await call(null, '', '/api/access/redeem', { token })).data).toEqual({ role: 'pharmacist', user: 'Test Reporter' });
    expect((await call(null, '', '/api/access/redeem', { token })).status).toBe(404);
  }, 120_000);

  it('builds the patient list from dispensing records and chases outstanding lab results', async () => {
    const queue = await inv<{ cases: { id: string; product: string }[] }>('/api/queue');
    const caseId = queue.data.cases.find((c) => c.product === 'Artemax-D')!.id;
    const detail = await inv<{ batches: { id: string; batch_number: string }[]; people: { id: string }[] }>(`/api/cases/${caseId}`);
    const out = await inv<{ followups: number }>(`/api/cases/${caseId}/actions`, {
      type: 'recall',
      batchId: detail.data.batches.find((b) => b.batch_number === 'DEMO-C201')!.id,
      ownerId: detail.data.people[0]!.id,
      dueDate: '2026-12-31',
      note: null,
    });
    // DEMO-C201 has three patients in the dispensing records; P-0204, P-0208 and P-0212 also await a lab result.
    expect(out.data.followups).toBe(6);
  }, 120_000);

  it('matches the real NAFDAC alert on the public check, with its source', async () => {
    const out = await call<{ result: string; alerts: { source_url: string; is_synthetic: boolean }[] }>(null, '', '/api/check?p=annmox&b=360m');
    expect(out.data.result).toBe('on_alert');
    expect(out.data.alerts[0]!.is_synthetic).toBe(false);
    expect(out.data.alerts[0]!.source_url).toContain('https://nafdac.gov.ng/');
  }, 60_000);

  it('publishes only a closed case, in fixed wording', async () => {
    const queue = await inv<{ cases: { id: string; product: string }[] }>('/api/queue');
    const open = queue.data.cases.find((c) => c.product === 'HepB-D vaccine')!.id;
    expect((await inv(`/api/cases/${open}/publish`, {})).status).toBe(409);
    // The vaccine case carries the overdue recall: finish everything on it, then close.
    const detail = (await inv<{ actions: { id: string; facilities: { id: string }[] }[] }>(`/api/cases/${open}`)).data;
    const actionId = detail.actions[0]!.id;
    for (const f of detail.actions[0]!.facilities) await inv(`/api/cases/${open}/ack`, { actionId, facilityId: f.id });
    const clinB = <T>(path: string, body?: unknown) => call<T>('clinician', 'Demo Clinician B', path, body);
    const incoming = (await clinB<{ incoming: { id: string }[] }>('/api/handover')).data.incoming;
    for (const h of incoming) await clinB(`/api/handover/${h.id}`, { action: 'accept' });
    const tasks = (await clinB<{ tasks: { id: string; status: string }[] }>('/api/followups')).data.tasks;
    for (const task of tasks.filter((x) => x.status !== 'done')) await clinB(`/api/followups/${task.id}`, { outcome: 'no_action_needed' });
    await inv(`/api/cases/${open}/complete`, { actionId });
    expect((await inv(`/api/cases/${open}/close`, {})).status).toBe(200);
    const note = await inv<{ note: string }>(`/api/cases/${open}/publish`, {});
    expect(note.data.note).toBe('Closed: the evidence pointed to storage conditions. This is not a finding about any manufacturer or batch.');
    const feed = await call<{ cases: { note: string }[] }>(null, '', '/api/closed');
    expect(feed.data.cases.map((c) => c.note)).toContain(note.data.note);
  }, 120_000);
});
