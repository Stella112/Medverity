import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.ts';
import { date, title } from '../lib/format.ts';
import { loadIdentity } from '../lib/role.ts';
import type { CaseData } from '../lib/types.ts';
import { Empty, ErrorState, SyntheticTag } from './ui.tsx';

const button = 'rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium disabled:opacity-50';
const primary = 'rounded-md bg-teal-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50';
const input = 'w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm';

export default function CloseLoop({ data, reload }: { data: CaseData; reload: () => Promise<void> }) {
  const { role } = loadIdentity();
  const investigator = role === 'investigator';
  const canAck = investigator || role === 'pharmacist';
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<string>();
  const [form, setForm] = useState({ type: 'recall', batchId: '', ownerId: data.case.owner_id, dueDate: '', text: '' });
  const closed = data.case.status === 'closed';

  async function post(path: string, body: unknown, key: string) {
    setBusy(key);
    setError(undefined);
    setNote(undefined);
    try {
      const out = await api<{ followups?: number }>(`/api/cases/${data.case.id}/${path}`, { method: 'POST', body: JSON.stringify(body) });
      if (out.followups !== undefined) {
        const recall = (body as { type?: string }).type === 'recall';
        setNote(
          !recall
            ? 'Action recorded.'
            : out.followups > 0
              ? `Recall recorded. ${out.followups} follow-up task(s) made for potentially affected patient codes.`
              : 'Recall recorded. No patient-level dispensing records are held for this batch, so each facility must identify patients from its own records.',
        );
      }
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work.');
    } finally {
      setBusy(undefined);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void post(
      'actions',
      { type: form.type, batchId: form.batchId || null, ownerId: form.ownerId, dueDate: form.dueDate, note: form.text || null },
      'action',
    );
  }

  const acks = (actionId: string) => data.acks.filter((a) => a.action_id === actionId);

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-200 p-4">
        <h2 className="font-semibold">What still blocks closing</h2>
        {closed ? (
          <>
            <p className="mt-1 text-sm">This case is closed.</p>
            {data.case.public_note ? (
              <p className="mt-2 text-sm">
                Published to <Link className="text-teal-800 underline" to="/closed">closed cases</Link>: {data.case.public_note}
              </p>
            ) : (
              investigator && (
                <button type="button" className={`${button} mt-2`} disabled={!!busy} onClick={() => void post('publish', {}, 'publish')}>
                  Approve for the public feed
                </button>
              )
            )}
          </>
        ) : data.blockers.length === 0 ? (
          <p className="mt-1 text-sm">Nothing. Every action, acknowledgement, review and handover is documented.</p>
        ) : (
          <>
            <ul className="mt-1 list-disc pl-5 text-sm">
              {data.blockers.slice(0, 8).map((b, i) => (
                <li key={i}>{b.detail}</li>
              ))}
            </ul>
            {data.blockers.length > 8 && (
              <details className="text-sm">
                <summary className="cursor-pointer pl-5 text-teal-800">and {data.blockers.length - 8} more</summary>
                <ul className="list-disc pl-5">
                  {data.blockers.slice(8).map((b, i) => (
                    <li key={i}>{b.detail}</li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={primary}
            disabled={closed || !investigator || data.blockers.length > 0 || !!busy}
            onClick={() => void post('close', {}, 'close')}
          >
            Close case
          </button>
          <button type="button" className={button} onClick={() => window.print()}>
            Print evidence report
          </button>
          {!investigator && <span className="text-sm text-slate-500">Only an investigator can close a case.</span>}
        </div>
      </section>

      {error && <ErrorState message={error} />}
      {note && (
        <p role="status" className="rounded-lg border border-teal-600 bg-teal-50 p-3 text-sm">
          {note}{' '}
          <Link to="/followup" className="underline">
            Open follow-up
          </Link>
        </p>
      )}

      <section className="space-y-3">
        <h2 className="font-semibold">Actions</h2>
        {data.actions.length === 0 && <Empty>No action yet. Add a test, recall or referral below.</Empty>}
        {data.actions.map((a) => {
          const have = acks(a.id);
          const recallAt = a.facilities ?? [];
          return (
            <article key={a.id} className="rounded-lg border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium">
                  {title(a.type)}
                  {a.batch_number && (
                    <>
                      {' '}
                      of batch{' '}
                      <Link className="text-teal-800 underline" to={`/batch/${a.batch_id}`}>
                        {a.batch_number}
                      </Link>
                    </>
                  )}
                </h3>
                <span className="text-sm text-slate-600">
                  {a.owner} · due {date(a.due_date)} · {a.status === 'done' ? 'Done' : 'Open'}
                </span>
              </div>
              {a.note && <p className="mt-1 text-sm">{a.note}</p>}
              {a.type === 'recall' && (
                <>
                  <p className="mt-2 text-sm font-medium">
                    Acknowledged by {have.length} of {recallAt.length} facilities that held or are part of the case
                  </p>
                  <progress className="h-2 w-full accent-teal-700" max={recallAt.length} value={have.length} aria-label="Acknowledgement progress" />
                  <ul className="mt-2 divide-y divide-slate-100">
                    {recallAt.map((f) => {
                      const ack = have.find((x) => x.facility_id === f.id);
                      return (
                        <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                          <span>{f.name}</span>
                          {ack ? (
                            <span className="text-teal-800">
                              ✓ {ack.acked_by}, {date(ack.acked_at)}
                            </span>
                          ) : canAck ? (
                            <button type="button" className={button} disabled={!!busy} onClick={() => void post('ack', { actionId: a.id, facilityId: f.id }, f.id)}>
                              {busy === f.id ? 'Saving…' : 'Acknowledge'}
                            </button>
                          ) : (
                            <span className="text-slate-500">Waiting (pharmacist or investigator)</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              {a.status !== 'done' && investigator && !closed && (
                <button type="button" className={`${button} mt-2`} disabled={!!busy} onClick={() => void post('complete', { actionId: a.id }, a.id)}>
                  Mark done
                </button>
              )}
            </article>
          );
        })}
      </section>

      {investigator && !closed && (
        <form onSubmit={submit} className="space-y-3 rounded-lg border border-slate-200 p-4">
          <h2 className="font-semibold">Add an action</h2>
          <p className="text-sm text-slate-600">Demo: a recall is recorded here and creates tasks. Nothing is sent to anyone outside Medverity.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              Type
              <select className={input} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                <option value="recall">Send a recall</option>
                <option value="test">Run a test</option>
                <option value="referral">Refer</option>
              </select>
            </label>
            {form.type === 'recall' && (
              <label className="text-sm">
                Batch
                <select required className={input} value={form.batchId} onChange={(e) => setForm({ ...form, batchId: e.target.value })}>
                  <option value="">Choose a batch…</option>
                  {data.batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.batch_number}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="text-sm">
              Owner
              <select required className={input} value={form.ownerId} onChange={(e) => setForm({ ...form, ownerId: e.target.value })}>
                {data.people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Due date
              <input required type="date" className={input} value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
            </label>
            <label className="text-sm sm:col-span-2">
              Note (no patient details)
              <input className={input} maxLength={300} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
            </label>
          </div>
          <button type="submit" className={primary} disabled={!!busy}>
            {busy === 'action' ? 'Saving…' : 'Add action'}
          </button>
          <SyntheticTag />
        </form>
      )}
    </div>
  );
}
