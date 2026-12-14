// Investigator: approve reporters and hand them their one-time sign-in link.
import { useState } from 'react';
import { Empty, ErrorState, Loading, Page } from '../components/ui.tsx';
import { api, useFetch } from '../lib/api.ts';
import { title } from '../lib/format.ts';

interface Data {
  requests: { id: string; display_name: string; role: string; status: string; facility: string }[];
}

const button = 'rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium disabled:opacity-50';
const STATUS: Record<string, string> = { pending: 'Waiting', approved: 'Approved, link not used yet', used: 'Signed in', rejected: 'Rejected' };

export default function Reporters() {
  const { data, error, reload } = useFetch<Data>('/api/access');
  const [busy, setBusy] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const [link, setLink] = useState<{ name: string; url: string }>();

  async function decide(id: string, action: 'approve' | 'reject', name: string) {
    setBusy(id);
    setFailed(undefined);
    try {
      const out = await api<{ token: string | null }>(`/api/access/${id}/${action}`, { method: 'POST', body: '{}' });
      setLink(out.token ? { name, url: `${window.location.origin}/join#token=${out.token}` } : undefined);
      await reload();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : 'That did not work.');
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Page title="Reporters" intro="Pharmacists and clinicians who asked to file reports.">
      {error && <ErrorState message={error} onRetry={() => void reload()} />}
      {failed && <ErrorState message={failed} />}
      {!data && !error && <Loading label="Loading requests" />}
      {link && (
        <div role="status" className="rounded-lg border border-teal-600 bg-teal-50 p-3 text-sm">
          <p>Send this link to {link.name}. It works once and is shown only now.</p>
          <p className="mt-1 break-all font-mono">{link.url}</p>
          <button type="button" className={`${button} mt-2 bg-white`} onClick={() => void navigator.clipboard?.writeText(link.url)}>
            Copy link
          </button>
          {/* Opens the investigator's own mail app; no address is stored here. */}
          <a
            className={`${button} ml-2 mt-2 inline-block bg-white`}
            href={`mailto:?subject=${encodeURIComponent('Your Medverity sign-in link')}&body=${encodeURIComponent(`Open this link once to sign in:\n${link.url}`)}`}
          >
            Email the link
          </a>
        </div>
      )}
      {data && data.requests.length === 0 && <Empty>No one has asked for access. The request form is under Reporter sign-in in the footer.</Empty>}
      <ul className="space-y-2">
        {data?.requests.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm">
            <span>
              <strong>{r.display_name}</strong>, {title(r.role)} at {r.facility} <span className="text-slate-500">({STATUS[r.status]})</span>
            </span>
            {r.status === 'pending' && (
              <span className="flex gap-2">
                <button type="button" className={button} disabled={busy === r.id} onClick={() => void decide(r.id, 'approve', r.display_name)}>
                  Approve
                </button>
                <button type="button" className={button} disabled={busy === r.id} onClick={() => void decide(r.id, 'reject', r.display_name)}>
                  Reject
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </Page>
  );
}
