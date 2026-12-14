// Everyone shares one demo database, so anyone can put it back to the start. Two presses, no dialog.
import { useState } from 'react';
import { api } from '../lib/api.ts';

export default function ResetDemo() {
  const [state, setState] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [error, setError] = useState<string>();

  async function reset() {
    setState('busy');
    setError(undefined);
    try {
      await api('/api/reset', { method: 'POST', body: '{}' });
      window.location.assign('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The reset did not work.');
      setState('idle');
    }
  }

  return (
    <span className="flex flex-wrap items-center gap-2">
      {state === 'idle' ? (
        <button type="button" className="underline" onClick={() => setState('confirm')}>
          Reset demo data
        </button>
      ) : (
        <>
          <span>This undoes everyone's demo changes.</span>
          <button type="button" className="font-semibold underline" disabled={state === 'busy'} onClick={() => void reset()}>
            {state === 'busy' ? 'Resetting…' : 'Yes, reset'}
          </button>
          <button type="button" className="underline" disabled={state === 'busy'} onClick={() => setState('idle')}>
            Cancel
          </button>
        </>
      )}
      {error && <span role="alert">{error}</span>}
    </span>
  );
}
