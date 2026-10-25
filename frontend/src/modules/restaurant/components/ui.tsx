'use client';

import * as React from 'react';
import { cn } from '@/shared/lib/cn';
import { Badge } from '@/shared/ui/badge';
import { ORDER_STATUS_META, PAYMENT_STATUS_META } from '../lib/order-flow';
import type { OrderStatus, PaymentStatus } from '../api/types';

// Generic admin-form primitives live in shared/ui so both the restaurant owner panel and the
// platform admin panel use the same building blocks. Re-exported here so existing imports
// (`import { X } from '../components/ui'`) across this feature keep working unchanged.
export { PageHeader } from '@/shared/ui/page-header';
export { TextField, Select, Textarea, FieldLabel } from '@/shared/ui/form-fields';
export { Drawer } from '@/shared/ui/drawer';
export { EmptyState } from '@/shared/ui/empty-state';
export { StatTile } from '@/shared/ui/stat-tile';
export { Toggle } from '@/shared/ui/toggle';
export { downloadCsv } from '@/shared/ui/csv';

import { EmptyState } from '@/shared/ui/empty-state';

export function ChipToggle({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'h-8 px-3 rounded-full text-xs font-semibold border transition-colors',
        active ? 'bg-brand-600 text-white border-brand-600' : 'bg-surface text-text-muted border-border hover:border-brand-200'
      )}
    >
      {children}
    </button>
  );
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const meta = ORDER_STATUS_META[status] ?? { label: status, tone: 'neutral' as const };
  return <Badge variant={meta.tone}>{meta.label}</Badge>;
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const meta = PAYMENT_STATUS_META[status] ?? { label: status, tone: 'warning' as const };
  return <Badge variant={meta.tone} dot>{meta.label}</Badge>;
}

export function OwnerOnly() {
  return <EmptyState title="Owner access only" body="Ask the cafe owner to open this section." />;
}
