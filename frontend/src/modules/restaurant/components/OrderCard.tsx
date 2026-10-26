'use client';

import * as React from 'react';
import { Clock, AlertCircle, CheckCircle2, ChevronRight, User, Phone, Sparkles } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { minutesSince } from '@/shared/lib/formatTime';
import { useTransitionOrder } from '../api/hooks';
import type { Order } from '../api/types';
import { AGE_LATE_MIN, AGE_WARN_MIN, NEXT_STEP, isPaid, latestPayment, needsVerification, orderNo } from '../lib/order-flow';
import { PaymentStatusBadge } from './ui';

/** Re-renders every 30s so ticket ages stay current without refetching. */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Minutes since the order entered its current stage (falls back to placement time). */
export function stageAge(order: Order, now: number): number {
  const last = order.status_history?.length ? order.status_history[order.status_history.length - 1].timestamp : order.created_at;
  return minutesSince(last, now);
}

export function OrderCard({
  order,
  now,
  onOpen,
  kitchen = false,
}: {
  order: Order;
  now: number;
  onOpen: (id: string) => void;
  kitchen?: boolean;
}) {
  const transition = useTransitionOrder();
  const age = minutesSince(order.created_at, now);
  const late = age >= AGE_LATE_MIN && !['served', 'awaiting_payment'].includes(order.order_status);
  const warn = !late && age >= AGE_WARN_MIN && !['served', 'awaiting_payment'].includes(order.order_status);
  const isFresh = order.order_status === 'new' && stageAge(order, now) < 2;

  const action = quickAction(order, kitchen);

  return (
    <article
      className={cn(
        'group rounded-2xl border bg-surface transition-all duration-200 overflow-hidden relative shadow-xs hover:shadow-md select-none',
        late 
          ? 'border-rose-400 dark:border-rose-700 bg-rose-50/15' 
          : warn 
          ? 'border-amber-400 dark:border-amber-700 bg-amber-50/15' 
          : 'border-border/80 hover:border-zinc-400 dark:hover:border-zinc-600',
        isFresh && 'ring-2 ring-brand-500/60 animate-pulse [animation-iteration-count:3]'
      )}
    >
      {/* Top Header Card */}
      <button 
        type="button" 
        onClick={() => onOpen(order.id)} 
        className="block w-full text-left p-3.5 pb-2.5 transition-colors cursor-pointer"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {/* Table Badge */}
            <div className={cn(
              'rounded-xl flex items-center justify-center font-black shadow-2xs',
              kitchen 
                ? 'w-14 h-14 text-3xl bg-zinc-950 text-amber-400 dark:bg-white dark:text-zinc-950' 
                : 'w-10 h-10 text-lg bg-zinc-900 text-amber-300 dark:bg-white dark:text-zinc-900'
            )}>
              T{order.table_number}
            </div>

            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-xs font-bold text-text-muted">{orderNo(order.id)}</span>
                {order.customer_name && (
                  <span className="text-[11px] font-semibold text-text truncate max-w-[110px]">
                    • {order.customer_name}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-text-muted capitalize">
                Table {order.table_number} • Dine-in
              </p>
            </div>
          </div>

          {/* Time Elapsed Badge */}
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums shadow-2xs',
              late 
                ? 'bg-rose-500 text-white animate-pulse' 
                : warn 
                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-800' 
                : 'bg-surface-alt border border-border text-text-muted'
            )}
          >
            <Clock className="w-3 h-3" />
            <span>{age}m</span>
          </span>
        </div>

        {/* Food Items List */}
        <ul className={cn('mt-3 space-y-1.5 divide-y divide-border/40 pt-1', kitchen ? 'text-lg' : 'text-xs')}>
          {(order.items ?? []).map((item, i) => {
            const addOns = item.selected_add_ons ?? (item as any).add_ons ?? [];
            const note = item.special_instructions ?? (item as any).notes;
            const itemId = item.item_id || (item as any).id || `item_${i}`;
            return (
              <li key={`${itemId}-${i}`} className="pt-1.5 first:pt-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-1.5 min-w-0">
                    <span className="font-extrabold text-brand-600 dark:text-brand-400 tabular-nums shrink-0">
                      {item.quantity}×
                    </span>
                    <span className="font-bold text-text truncate">
                      {item.name}
                    </span>
                  </div>
                </div>

                {addOns.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1 pl-5">
                    {addOns.map((a: any, idx: number) => (
                      <span key={`${a.name}-${idx}`} className="text-[10px] font-medium bg-surface-alt text-text-muted px-1.5 py-0.2 rounded-md border border-border/60">
                        +{a.name}
                      </span>
                    ))}
                  </div>
                )}

                {note && (
                  <span className="block text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-md px-2 py-0.5 mt-1 ml-5">
                    “{note}”
                  </span>
                )}
              </li>
            );
          })}
        </ul>

        {/* Order-level special instruction */}
        {order.special_instructions && (
          <div className="mt-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 px-2.5 py-1.5 flex items-center gap-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-200">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Note: {order.special_instructions}</span>
          </div>
        )}

        {/* Footer: Price + Payment Status */}
        {!kitchen && (
          <div className="mt-3 pt-2.5 border-t border-border/80 flex items-center justify-between gap-2">
            <PaymentStatusBadge status={order.payment_status} />
            <span className="text-sm font-black tabular-nums text-text">
              {formatCurrency(order.total_paise)}
            </span>
          </div>
        )}

        {needsVerification(order) && !kitchen && (
          <div className="mt-2 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60 px-2 py-1 text-[11px] text-sky-800 dark:text-sky-300 font-mono font-bold flex items-center justify-between">
            <span>Verify UTR</span>
            <span>{latestPayment(order)?.utr ?? 'Pending'}</span>
          </div>
        )}
      </button>

      {/* Quick Action Button */}
      {action && (
        <div className="p-3 pt-0">
          <Button
            size={kitchen ? 'lg' : 'sm'}
            fullWidth
            variant={action.kind === 'open' ? 'secondary' : 'primary'}
            isLoading={transition.isPending}
            onClick={() =>
              action.kind === 'open' ? onOpen(order.id) : transition.mutate({ orderId: order.id, to: action.to })
            }
            className="rounded-xl font-bold shadow-xs active:scale-[0.98] transition-all"
          >
            {action.label}
          </Button>
        </div>
      )}
    </article>
  );
}

type QuickAction = { kind: 'open'; label: string } | { kind: 'move'; label: string; to: Order['order_status'] };

function quickAction(order: Order, kitchen: boolean): QuickAction | null {
  if (order.order_status === 'awaiting_payment') {
    if (kitchen) return null;
    return needsVerification(order)
      ? { kind: 'open', label: 'Verify UTR Payment' }
      : { kind: 'open', label: 'Collect Cash / UPI' };
  }
  if (order.order_status === 'served') {
    if (kitchen) return null;
    if (!isPaid(order)) return { kind: 'open', label: `Collect ${formatCurrency(order.total_paise)}` };
  }
  if (kitchen && order.order_status === 'ready') return null;
  const next = NEXT_STEP[order.order_status];
  return next ? { kind: 'move', label: next.label, to: next.to } : null;
}
export default OrderCard;
