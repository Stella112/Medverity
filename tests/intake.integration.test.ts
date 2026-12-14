// Runs against a running app: APP_URL=http://localhost:8888 npx vitest run tests
import { describe, expect, it } from 'vitest';

const base = process.env.APP_URL;
const headers = {
  'content-type': 'application/json',
  'x-demo-role': 'storage',
  'x-demo-user': 'Demo Storage Officer A',
  'x-visitor-id': '00000000-0000-4000-8000-000000000001',
};

const readings = async () => {
  const body = (await (await fetch(`${base}/api/health`)).json()) as { counts: { storage_readings: number } };
  return body.counts.storage_readings;
};
const post = (path: string, body: unknown, extra: Record<string, string> = {}) =>
  fetch(`${base}${path}`, { method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(body) });

describe.runIf(base)('intake', () => {
  it('writes nothing the engine reads until a person confirms, and confirms once', async () => {
    // A unique time each run, so the test can be repeated.
    const stamp = new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 16);
    const text = `timestamp,temp_c\n${stamp.replace('T', ' ')},4.5`;
    const before = await readings();

    const read = (await (await post('/api/intake/read', { kind: 'logger_csv', text })).json()) as { evidenceId: string };
    expect(await readings()).toBe(before);

    const refs = (await (await fetch(`${base}/api/intake/refs`)).json()) as { facilities: { id: string }[] };
    const body = { kind: 'logger_csv', evidenceId: read.evidenceId, facilityId: refs.facilities[0]!.id, readings: [{ timestamp: stamp, temp_c: 4.5 }] };

    const wrongRole = await post('/api/intake/confirm', body, { 'x-demo-role': 'clinician', 'x-demo-user': 'Demo Clinician A' });
    // netlify dev retries a 403 as static paths and answers 404; the deployed site answers 403.
    expect([403, 404]).toContain(wrongRole.status);
    expect(await readings()).toBe(before);

    expect((await post('/api/intake/confirm', body)).status).toBe(200);
    expect(await readings()).toBe(before + 1);
    expect((await post('/api/intake/confirm', body)).status).toBe(409);
  }, 120_000);
});
