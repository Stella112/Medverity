// Reads each sample twice against a site: node scripts/check-live-intake.mjs <site-url>
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const base = process.argv[2];
const headers = (role, user) => ({ 'content-type': 'application/json', 'x-demo-role': role, 'x-demo-user': user, 'x-visitor-id': '00000000-0000-4000-8000-000000000002' });
for (const [kind, name, role, user] of [
  ['lab_book_photo', 'lab-book', 'lab', 'Demo Lab Technologist A'],
  ['pack_photo', 'pack', 'pharmacist', 'Demo Pharmacist A'],
  ['temp_chart_photo', 'temp-chart', 'storage', 'Demo Storage Officer A'],
]) {
  const bytes = await readFile(new URL(`../public/samples/${name}.png`, import.meta.url));
  const body = JSON.stringify({ kind, mime: 'image/png', data: bytes.toString('base64'), hash: createHash('sha256').update(bytes).digest('hex') });
  for (const attempt of [1, 2]) {
    const started = Date.now();
    const res = await fetch(`${base}/api/intake/read`, { method: 'POST', headers: headers(role, user), body });
    const json = await res.json();
    const agree = Object.values(json.agreement ?? {});
    console.log(kind, `attempt ${attempt}`, res.status, `${Date.now() - started}ms`, (json.readers ?? []).map((r) => `${r.model}:${r.source}`).join(' '), `agree ${agree.filter(Boolean).length}/${agree.length}`, json.error ?? '');
  }
}
