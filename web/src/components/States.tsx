import Link from 'next/link';
import type { ReactNode } from 'react';

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="state" role="status">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ title, error, onRetry }: { title: string; error?: Error | null; onRetry?: () => void }) {
  return (
    <div className="state" role="alert">
      <h2>{title}</h2>
      <p>{error?.message ?? 'Something went wrong while loading data.'}</p>
      <div style={{ display: 'flex', gap: 8 }}>
        {onRetry && <button type="button" className="btn" onClick={onRetry}>Try again</button>}
        <Link className="btn btn--ghost" href="/library/">Go to the library</Link>
      </div>
    </div>
  );
}

export function LoadingGrid({ count = 6, label = 'Loading workflows' }: { count?: number; label?: string }) {
  return (
    <div role="status" aria-live="polite">
      <span className="visually-hidden">{label}…</span>
      <div className="grid" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => <div key={i} className="skeleton" style={{ height: 150 }} />)}
      </div>
    </div>
  );
}
