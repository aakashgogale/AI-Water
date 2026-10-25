import * as React from 'react';

export function EmptyState({ icon, title, body, action }: { icon?: React.ReactNode; title: string; body?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-4 rounded-card border border-dashed border-border bg-surface">
      {icon && <div className="mb-3 text-text-subtle">{icon}</div>}
      <p className="font-semibold text-text">{title}</p>
      {body && <p className="text-sm text-text-muted mt-1 max-w-sm">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
