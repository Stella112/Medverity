// Gates a judge or a clinician would try to get round. APP_URL=... npx vitest run tests/safety
import { deflateSync, crc32 } from 'node:zlib';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const base = process.env.APP_URL;

async function call<T = Record<string, unknown>>(role: string | null, user: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-visitor-id': randomUUID() };
  if (role) Object.assign(headers, { 'x-demo-role': role, 'x-demo-user': user });
  const response = await fetch(`${base}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: (await response.json().catch(() => ({}))) as T };
}
const inv = <T>(path: string, body?: unknown) => call<T>('investigator', 'Demo Investigator A', path, body);

interface Queue {
  cases: { id: string; product: string }[];
}

/** A tiny blank PNG that no model has read before. */
function blankPng(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
  };
  const header = Buffer.from([0, 0, 0, 8, 0, 0, 0, 8, 8, 0, 0, 0, 0]);
  const pixels = Buffer.concat(Array.from({ length: 8 }, () => Buffer.concat([Buffer.from([0]), randomBytes(8)])));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

describe.runIf(base)('safety gates', () => {
  let ids: Record<string, string> = {};

  beforeAll(async () => {
    await inv('/api/reset', {});
    const queue = await inv<Queue>('/api/queue');
    ids = Object.fromEntries(queue.data.cases.map((c) => [c.product, c.id]));
  }, 180_000);

  afterAll(async () => {
    await inv('/api/reset', {});
  }, 180_000);

  it('does not show a case to a visitor without a role', async () => {
    expect((await call(null, '', `/api/cases/${ids['Artemax-D']}`)).status).toBe(401);
  });

  it('does not close a case before anything has been done', async () => {
    const out = await inv<{ error: string }>(`/api/cases/${ids['Artemax-D']}/close`, {});
    expect(out.status).toBe(409);
    expect(out.data.error).toContain('No test, recall or referral');
  });

  it('asks every facility that held a recalled batch, and refuses a batch of another medicine', async () => {
    const id = ids['Amoxiclav-D 625']!;
    type Detail = {
      facilities: { id: string }[];
      batches: { id: string; batch_number: string }[];
      people: { id: string }[];
      actions: { facilities: { id: string }[] }[];
      history: { action: string }[];
    };
    const before = (await inv<Detail>(`/api/cases/${id}`)).data;
    const other = (await inv<Detail>(`/api/cases/${ids['Artemax-D']}`)).data.batches[0]!.id;
    const body = { type: 'recall', ownerId: before.people[0]!.id, dueDate: '2027-01-15', note: null };
    expect((await inv(`/api/cases/${id}/actions`, { ...body, batchId: other })).status).toBe(400);

    const batch = before.batches.find((b) => b.batch_number === 'DEMO-A123')!.id;
    expect((await inv(`/api/cases/${id}/actions`, { ...body, batchId: batch })).status).toBe(200);
    const after = (await inv<Detail>(`/api/cases/${id}`)).data;
    const asked = new Set(after.actions[0]!.facilities.map((f) => f.id));
    for (const f of before.facilities) expect(asked.has(f.id)).toBe(true);
    expect(after.history.map((h) => h.action)).toContain('action_created');
  }, 60_000);

  it('finds an alert when the medicine is typed by another of its names', async () => {
    const out = await call<{ result: string }>(null, '', '/api/check?p=Amoxiclav-D&b=DEMO-A123');
    expect(out.data.result).toBe('on_alert');
  });

  it('copes with a picture the models cannot use, and saves nothing as confirmed', async () => {
    const png = blankPng();
    const out = await call<{ readers: { data: unknown; error: string | null }[]; alreadyConfirmed: boolean; error?: string }>(
      'lab',
      'Demo Lab Technologist A',
      '/api/intake/read',
      { kind: 'lab_book_photo', mime: 'image/png', data: png.toString('base64'), hash: createHash('sha256').update(png).digest('hex') },
    );
    expect([200, 429]).toContain(out.status);
    if (out.status === 200) {
      expect(out.data.alreadyConfirmed).toBe(false);
      for (const reader of out.data.readers) expect(reader.data !== null || typeof reader.error === 'string').toBe(true);
    }
  }, 120_000);
});
