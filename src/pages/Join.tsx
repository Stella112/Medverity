// Reporter sign-in. Ask for access, or open the one-time link an investigator sent.
import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ErrorState, Page } from '../components/ui.tsx';
import { api, useFetch } from '../lib/api.ts';
import { switchIdentity, type Role } from '../lib/role.ts';

const input = 'w-full rounded-md border border-slate-300 bg-white px-2 py-2';
const primary = 'rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50';

export default function Join() {
  // The token sits after "#", so it is never sent in a page request.
  const token = new URLSearchParams(useLocation().hash.slice(1)).get('token');
  const { data, error } = useFetch<{ facilities: { id: string; name: string }[] }>('/api/access/facilities');
  const [form, setForm] = useState({ name: '', role: 'pharmacist', facilityId: '' });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [sent, setSent] = useState(false);
  const navigate = useNavigate();

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setFailed(undefined);
    try {
      await work();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  }

  const redeem = () =>
    run(async () => {
      const who = await api<{ role: Role; user: string }>('/api/access/redeem', { method: 'POST', body: JSON.stringify({ token }) });
      switchIdentity({ ...who, reporter: true });
      // Switching person remounts the page, so move on rather than keep a message here.
      navigate('/report', { replace: true });
    });

  function submit(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await api('/api/access/request', { method: 'POST', body: JSON.stringify(form) });
      setSent(true);
    });
  }

  return (
    <Page title="Reporter sign-in" intro="For pharmacists and clinicians who file reports.">
      {failed && <ErrorState message={failed} />}
      {error && <ErrorState message={error} />}
      {token ? (
        <button type="button" className={primary} disabled={busy} onClick={() => void redeem()}>
          Sign in with this link
        </button>
      ) : sent ? (
        <p role="status" className="rounded-lg border border-teal-600 bg-teal-50 p-3 text-sm">
          Request sent. An investigator approves it and sends you a sign-in link.
        </p>
      ) : (
        <form onSubmit={submit} className="max-w-md space-y-3 rounded-lg border border-slate-200 p-4">
          <p className="text-sm text-slate-600">This is a demo. Use an invented name; other visitors can see it.</p>
          <label className="block text-sm">
            Display name
            <input className={input} required minLength={3} maxLength={40} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className="block text-sm">
            Role
            <select className={input} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="pharmacist">Pharmacist</option>
              <option value="clinician">Clinician</option>
            </select>
          </label>
          <label className="block text-sm">
            Facility
            <select className={input} required value={form.facilityId} onChange={(e) => setForm({ ...form, facilityId: e.target.value })}>
              <option value="">Choose…</option>
              {data?.facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className={primary} disabled={busy}>
            Ask for access
          </button>
        </form>
      )}
    </Page>
  );
}
