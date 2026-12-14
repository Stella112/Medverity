import { useState } from 'react';
import { ErrorState, Loading, Page } from '../components/ui.tsx';
import { api, useFetch } from '../lib/api.ts';
import { loadIdentity } from '../lib/role.ts';

interface Data {
  settings: { key: string; value: string | number }[];
  editable: boolean;
}

export default function Settings() {
  const { data, error, reload } = useFetch<Data>('/api/settings');
  const investigator = loadIdentity().role === 'investigator';
  const [passcode, setPasscode] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string>();

  async function save(key: string) {
    setMessage(undefined);
    try {
      await api('/api/settings', { method: 'POST', body: JSON.stringify({ passcode, key, value: edits[key] }) });
      setMessage(`Saved ${key}.`);
      await reload();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not save.');
    }
  }

  const editable = !!data?.editable && investigator;
  return (
    <Page title="Settings" intro="Every threshold the rules use. They live in the database.">
      {error && <ErrorState message={error} onRetry={() => void reload()} />}
      {!data && !error && <Loading />}
      {data && !editable && (
        <p className="text-sm text-slate-600">
          {data.editable ? 'Only an investigator can change settings.' : 'Read-only: no admin passcode is set on this site.'}
        </p>
      )}
      {editable && (
        <label className="block max-w-xs text-sm">
          Admin passcode
          <input
            type="password"
            autoComplete="off"
            className="w-full rounded-md border border-slate-300 px-2 py-1.5"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
          />
        </label>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      <ul className="divide-y divide-slate-100">
        {data?.settings.map((s) => (
          <li key={s.key} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="font-mono">{s.key}</span>
            {editable ? (
              <span className="flex gap-2">
                <input
                  aria-label={s.key}
                  className="w-48 rounded-md border border-slate-300 px-2 py-1"
                  value={edits[s.key] ?? String(s.value)}
                  onChange={(e) => setEdits({ ...edits, [s.key]: e.target.value })}
                />
                <button
                  type="button"
                  className="rounded-md border border-slate-300 px-3 py-1 font-medium disabled:opacity-50"
                  disabled={!passcode || !(s.key in edits)}
                  onClick={() => void save(s.key)}
                >
                  Save
                </button>
              </span>
            ) : (
              <span className="font-medium">{String(s.value)}</span>
            )}
          </li>
        ))}
      </ul>
    </Page>
  );
}
