export interface Choice {
  label: string; // what the reader saw
  value: string; // what to put in the form
}

interface Props {
  label: string;
  value: string;
  onChange: (next: string) => void;
  agreed: boolean;
  a: Choice | null;
  b: Choice | null;
  type?: 'text' | 'date' | 'datetime-local' | 'number';
  options?: { id: string; name: string }[];
}

const box = 'w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm';

export default function Field({ label, value, onChange, agreed, a, b, type = 'text', options }: Props) {
  return (
    <div>
      <label className="block text-xs font-medium text-slate-600">
        {label}
        {options ? (
          <select className={box} value={value} onChange={(e) => onChange(e.target.value)}>
            <option value="">Choose…</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        ) : (
          <input className={box} type={type} step={type === 'number' ? '0.1' : undefined} value={value} onChange={(e) => onChange(e.target.value)} />
        )}
      </label>
      {agreed ? (
        <p className="mt-1 text-xs text-teal-700">✓ Both readers agree</p>
      ) : (
        <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-amber-800">
          <span>Check this:</span>
          {[['A', a] as const, ['B', b] as const].map(([who, choice]) =>
            choice ? (
              <button key={who} type="button" onClick={() => onChange(choice.value)} className="rounded border border-amber-400 bg-amber-50 px-1.5 py-0.5">
                {who}: {choice.label}
              </button>
            ) : (
              <span key={who} className="rounded border border-slate-300 px-1.5 py-0.5 text-slate-600">
                {who}: not read
              </span>
            ),
          )}
        </p>
      )}
    </div>
  );
}
