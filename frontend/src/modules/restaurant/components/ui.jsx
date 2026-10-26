'use client';

import * as React from 'react';
import { cn } from '@/shared/lib/cn';
import { Badge } from '@/shared/ui/badge';
import { ORDER_STATUS_META, PAYMENT_STATUS_META } from '../lib/order-flow';
import { EmptyState } from '@/shared/ui/empty-state';

export { PageHeader } from '@/shared/ui/page-header';
export { TextField, Select, Textarea, FieldLabel } from '@/shared/ui/form-fields';
export { Drawer } from '@/shared/ui/drawer';
export { EmptyState } from '@/shared/ui/empty-state';
export { StatTile } from '@/shared/ui/stat-tile';
export { Toggle } from '@/shared/ui/toggle';
export { downloadCsv } from '@/shared/ui/csv';

export function ChipToggle({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'h-8 px-3 rounded-full text-xs font-semibold border transition-colors',
        active ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-white dark:text-zinc-950 dark:border-white' : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300'
      )}
    >
      {children}
    </button>
  );
}

export function OrderStatusBadge({ status }) {
  const meta = ORDER_STATUS_META[status] ?? { label: status, tone: 'neutral' };
  return <Badge variant={meta.tone}>{meta.label}</Badge>;
}

export function PaymentStatusBadge({ status }) {
  const meta = PAYMENT_STATUS_META[status] ?? { label: status, tone: 'warning' };
  return <Badge variant={meta.tone} dot>{meta.label}</Badge>;
}

export function OwnerOnly() {
  return <EmptyState title="Owner access only" body="Ask the cafe owner to open this section." />;
}

