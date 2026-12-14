// Settings (read by anyone signed in as a demo user, changed only with the passcode) and demo reset.
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { ensureStates } from '../lib/engine.ts';
import { actor, db, handle, HttpError, json, requireRole } from '../lib/http.ts';

const q = async <T>(text: string, values: unknown[] = []) => (await db().pool.query(text, values)).rows as T[];

function passcodeMatches(given: string): boolean {
  const expected = Buffer.from(process.env.ADMIN_PASSCODE ?? '');
  const received = Buffer.from(given);
  return expected.length > 0 && expected.length === received.length && timingSafeEqual(expected, received);
}

async function update(req: Request) {
  const who = requireRole(req, 'investigator');
  const body = z
    .object({ passcode: z.string().max(200), key: z.string().max(60), value: z.string().trim().min(1).max(80) })
    .parse(await req.json());
  if (!process.env.ADMIN_PASSCODE) throw new HttpError(403, 'Settings are read-only: no admin passcode is set on this site.');
  if (!passcodeMatches(body.passcode)) throw new HttpError(403, 'Wrong passcode.');
  const [current] = await q<{ id: string; value: unknown }>('select id, value from settings where key = $1', [body.key]);
  if (!current) throw new HttpError(400, 'Unknown setting.');
  let next: string | number = body.value;
  if (typeof current.value === 'number') {
    next = Number(body.value);
    if (!Number.isFinite(next) || next < 0) throw new HttpError(400, 'Enter a number that is zero or more.');
  }
  await q('update settings set value = $1 where id = $2', [JSON.stringify(next), current.id]);
  await q("select fn_audit($1, 'setting_changed', 'settings', $2, $3, $4)", [
    who.user,
    current.id,
    JSON.stringify({ [body.key]: current.value }),
    JSON.stringify({ [body.key]: next }),
  ]);
  return json({ ok: true });
}

export default handle(async (req) => {
  const [, , root] = new URL(req.url).pathname.split('/');
  if (root === 'settings') {
    if (req.method === 'GET') {
      actor(req);
      const settings = await q('select key, value from settings order by key');
      return json({ settings, editable: Boolean(process.env.ADMIN_PASSCODE) });
    }
    if (req.method === 'POST') return update(req);
  }
  if (root === 'reset' && req.method === 'POST') {
    actor(req);
    await q('select fn_reset_demo()');
    await ensureStates();
    return json({ ok: true });
  }
  throw new HttpError(404, 'Not found.');
});

export const config = { path: ['/api/settings', '/api/reset'] };
