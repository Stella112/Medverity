const STYLE: Record<string, string> = {
  supported: 'border-amber-500 bg-amber-100 text-amber-900',
  weakened: 'border-slate-500 bg-slate-200 text-slate-800',
  open: 'border-slate-400 bg-white text-slate-700',
  cannot_separate: 'border-purple-500 bg-purple-100 text-purple-900',
};
const LABEL: Record<string, string> = {
  supported: 'Supported',
  weakened: 'Weakened',
  open: 'Open',
  cannot_separate: 'Cannot separate',
};
export const HYPOTHESIS: Record<string, string> = { resistance: 'Resistance', quality: 'Poor quality', storage: 'Storage' };

export default function StateChip({ state, prefix }: { state: string; prefix?: string }) {
  return (
    <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-semibold ${STYLE[state] ?? STYLE.open}`}>
      {prefix ? `${prefix}: ` : ''}
      {LABEL[state] ?? state}
    </span>
  );
}
