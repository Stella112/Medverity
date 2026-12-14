import { getDatabase } from '@netlify/database';
import { ZodError } from 'zod';

export const ROLES = ['lab', 'pharmacist', 'storage', 'investigator', 'clinician'] as const;
export type Role = (typeof ROLES)[number];

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const db = () => getDatabase();

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

// Demo mode: the role comes from headers. It is not authentication.
export function actor(req: Request): { role: Role; user: string } {
  const role = req.headers.get('x-demo-role') as Role | null;
  const user = req.headers.get('x-demo-user') ?? '';
  if (!role || !ROLES.includes(role) || !user) throw new HttpError(401, 'Pick a demo role first.');
  return { role, user };
}

export function requireRole(req: Request, ...allowed: Role[]) {
  const who = actor(req);
  if (!allowed.includes(who.role)) {
    throw new HttpError(403, `This needs the ${allowed.join(' or ')} role. You are using ${who.role}.`);
  }
  return who;
}

export function handle(fn: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    try {
      return await fn(req);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      if (error instanceof ZodError) return json({ error: 'Some fields are missing or invalid. Check the form.' }, 400);
      console.error(error);
      return json({ error: 'Something went wrong on the server.' }, 500);
    }
  };
}
