import { AlertTriangle, Inbox, Loader2 } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

export function Page({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · Medverity`;
  }, [title]);
  return (
    <section>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {intro && <p className="mt-1 text-slate-600">{intro}</p>}
      <div className="mt-6 space-y-4">{children}</div>
    </section>
  );
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <p role="status" className="flex items-center gap-2 text-slate-600">
      <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> {label}…
    </p>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-dashed border-slate-300 p-6 text-slate-600">
      <Inbox aria-hidden className="h-5 w-5 shrink-0" />
      <p>{children}</p>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-400 bg-slate-50 p-4">
      <AlertTriangle aria-hidden className="h-5 w-5 shrink-0" />
      <p className="flex-1">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="rounded-md border border-slate-400 px-3 py-1.5 text-sm font-medium">
          Try again
        </button>
      )}
    </div>
  );
}

export function SyntheticTag() {
  return (
    <span className="inline-block rounded border border-slate-300 px-1.5 py-0.5 text-xs font-medium text-slate-600">
      Synthetic demo data
    </span>
  );
}
