import { useCallback, useEffect, useState } from 'react';
import { loadIdentity, visitorId } from './role.ts';

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { role, user } = loadIdentity();
  const headers = new Headers(init.headers);
  headers.set('x-demo-role', role);
  headers.set('x-demo-user', user);
  headers.set('x-visitor-id', visitorId());
  if (init.body) headers.set('content-type', 'application/json');

  const response = await fetch(path, { ...init, headers });
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok || body === null) {
    throw new Error(body?.error ?? `Request failed (${response.status}).`);
  }
  return body as T;
}

export function useFetch<T>(path: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    try {
      setData(await api<T>(path));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, loading, reload };
}
