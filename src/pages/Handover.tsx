import { useState } from 'react';
import { Empty, ErrorState, Loading, Page, SyntheticTag } from '../components/ui.tsx';
import { api, useFetch } from '../lib/api.ts';
import { date, title } from '../lib/format.ts';
import { loadIdentity } from '../lib/role.ts';

interface Data {
  mine: { item_type: string; label: string; is_synthetic: boolean }[];
  incoming: { id: string; label: string; from_name: string; is_synthetic: boolean }[];
  history: { id: string; label: string; from_name: string; to_name: string; status: string; created_at: string }[];
  people: { id: string; name: string }[];
}

const primary = 'rounded-md bg-teal-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50';
const select = 'rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm';

export default function Handover() {
  const { data, error, reload } = useFetch<Data>('/api/handover');
  const me = loadIdentity().user;
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const [note, setNote] = useState<string>();

  async function post(path: string, body: unknown, key: string) {
    setBusy(key);
    setFailed(undefined);
    setNote(undefined);
    try {
      const out = await api<{ items?: number }>(`/api/handover/${path}`, { method: 'POST', body: JSON.stringify(body) });
      if (out.items !== undefined) setNote(`Signed off. ${out.items} item(s) handed over.`);
      await reload();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : 'That did not work.');
    } finally {
      setBusy(undefined);
    }
  }

  if (error) return <ErrorState message={error} onRetry={() => void reload()} />;

  return (
    <Page title="Shift handover" intro={`Signed in as ${me}. Every item stays open until someone takes it.`}>
      {!data && <Loading label="Loading handover" />}
      {failed && <ErrorState message={failed} />}
      {note && (
        <p role="status" className="rounded-lg border border-teal-600 bg-teal-50 p-3 text-sm">
          {note}
        </p>
      )}
      {data && (
        <div className="space-y-8">
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Waiting for me ({data.incoming.length})</h2>
            {data.incoming.length === 0 && <Empty>Nothing is waiting for you to accept.</Empty>}
            <ul className="space-y-2">
              {data.incoming.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm">
                  <span>
                    {h.label} <span className="text-slate-500">from {h.from_name}</span> {h.is_synthetic && <SyntheticTag />}
                  </span>
                  <span className="flex flex-wrap gap-2">
                    <button type="button" className={primary} disabled={!!busy} onClick={() => void post(h.id, { action: 'accept' }, h.id)}>
                      {busy === h.id ? 'Saving…' : 'Accept'}
                    </button>
                    {data.people.length > 0 && (
                      <select
                        aria-label={`Reassign ${h.label}`}
                        className={select}
                        value=""
                        disabled={!!busy}
                        onChange={(e) => e.target.value && void post(h.id, { action: 'reassign', to: e.target.value }, h.id)}
                      >
                        <option value="">Reassign to…</option>
                        {data.people.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold">My open items ({data.mine.length})</h2>
            {data.mine.length === 0 ? (
              <Empty>You have no open items to hand over.</Empty>
            ) : (
              <>
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-sm">
                  {data.mine.map((i) => (
                    <li key={i.label} className="px-3 py-2">
                      {i.label}
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap items-center gap-2">
                  <select aria-label="Incoming person" className={select} value={to} onChange={(e) => setTo(e.target.value)}>
                    <option value="">Choose who takes over…</option>
                    {data.people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <button type="button" className={primary} disabled={!to || !!busy} onClick={() => void post('signoff', { to }, 'signoff')}>
                    {busy === 'signoff' ? 'Signing off…' : 'Sign off shift'}
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold">History</h2>
            {data.history.length === 0 ? (
              <p className="text-sm text-slate-600">No handovers yet.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {data.history.map((h) => (
                  <li key={h.id}>
                    {date(h.created_at)}: {h.label}, {h.from_name} to {h.to_name}, <strong>{title(h.status)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Page>
  );
}
