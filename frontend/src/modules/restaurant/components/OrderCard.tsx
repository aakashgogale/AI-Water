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
  const isLate = age >= AGE_LATE_MIN && !['served', 'awaiting_payment'].includes(order.order_status);
  const isFresh = order.order_status === 'new' && stageAge(order, now) < 2;

  const action = quickAction(order, kitchen);

  return (
    <article
      className={cn(
        'group rounded-2xl border bg-white dark:bg-zinc-900 transition-all duration-150 overflow-hidden relative shadow-[0_2px_4px_rgba(0,0,0,0.03)] hover:shadow-md hover:border-zinc-300 dark:hover:border-zinc-700 select-none flex flex-col justify-between',
        isFresh
          ? 'ring-1 ring-zinc-900 dark:ring-white border-zinc-900 dark:border-white'
          : 'border-zinc-200/90 dark:border-zinc-800'
      )}
    >
      {/* Top Header Card */}
      <button 
        type="button" 
        onClick={() => onOpen(order.id)} 
        className="block w-full text-left p-4 pb-2.5 transition-colors cursor-pointer"
      >
        {/* Ticket Header: Table Number & Status Pill */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-black text-zinc-950 dark:text-zinc-50 tracking-tight">
                Table {order.table_number}
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded border border-zinc-200/60 dark:border-zinc-700/60">
                Dine-In
              </span>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 font-medium truncate mt-0.5">
              {order.customer_name ? `Guest: ${order.customer_name}` : 'Dine-In Guest'}
            </p>
          </div>

          {/* Right: Order ID & Time Elapsed */}
          <div className="flex flex-col items-end gap-1 shrink-0">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-xs font-bold text-zinc-400 dark:text-zinc-500">{orderNo(order.id)}</span>
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums border',
                  isLate 
                    ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border-rose-200 dark:border-rose-800' 
                    : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-700'
                )}
              >
                <Clock className="w-3 h-3" />
                <span>{age}m</span>
              </span>
            </div>
          </div>
        </div>

        {/* Food Items List (Clean Receipt Style) */}
        <ul className={cn('mt-2.5 space-y-1.5 border-t border-zinc-100 dark:border-zinc-800 pt-2', kitchen ? 'text-base' : 'text-xs')}>
          {(order.items ?? []).map((item, i) => {
            const addOns = item.selected_add_ons ?? (item as any).add_ons ?? [];
            const note = item.special_instructions ?? (item as any).notes;
            const itemId = item.item_id || (item as any).id || `item_${i}`;
            return (
              <li key={`${itemId}-${i}`} className="space-y-0.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-1.5 min-w-0">
                    <span className="font-black text-zinc-950 dark:text-zinc-50 tabular-nums shrink-0">
                      {item.quantity}×
                    </span>
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {item.name}
                    </span>
                  </div>
                </div>

                {addOns.length > 0 && (
                  <div className="flex flex-wrap gap-1 pl-4">
                    {addOns.map((a: any, idx: number) => (
                      <span key={`${a.name}-${idx}`} className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        + {a.name}
                      </span>
                    ))}
                  </div>
                )}

                {note && (
                  <div className="pl-4 pt-0.5">
                    <span className="inline-flex items-center gap-1 text-[11px] text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded px-1.5 py-0.5 font-medium italic">
                      “{note}”
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {/* Order-level special instruction */}
        {order.special_instructions && (
          <div className="mt-2 rounded bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 px-2 py-1 flex items-center gap-1.5 text-xs text-amber-900 dark:text-amber-200">
            <span className="font-bold text-[10px] uppercase tracking-wider text-amber-700 dark:text-amber-400">Note:</span>
            <span className="truncate font-medium">{order.special_instructions}</span>
          </div>
        )}

        {/* Footer: Price + Payment Status */}
        {!kitchen && (
          <div className="mt-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2">
            <span className={cn(
              'inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border',
              isPaid(order)
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800'
                : 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
            )}>
              <span className={cn('w-1.5 h-1.5 rounded-full', isPaid(order) ? 'bg-emerald-500' : 'bg-zinc-400')} />
              {isPaid(order) ? 'Paid' : 'Unpaid'}
            </span>
            <span className="text-sm font-bold tabular-nums text-zinc-950 dark:text-zinc-50">
              {formatCurrency(order.total_paise)}
            </span>
          </div>
        )}

        {needsVerification(order) && !kitchen && (
          <div className="mt-2 rounded-lg bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-800 dark:text-zinc-200 font-mono font-bold flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-zinc-500 dark:text-zinc-400">Verify UTR</span>
            <span className="tracking-wider">{latestPayment(order)?.utr ?? 'Pending'}</span>
          </div>
        )}
      </button>

      {/* Quick Action Button */}
      {action && (
        <div className="p-3 pt-0">
          <Button
            size={kitchen ? 'lg' : 'sm'}
            fullWidth
            isLoading={transition.isPending}
            onClick={() =>
              action.kind === 'open' ? onOpen(order.id) : transition.mutate({ orderId: order.id, to: action.to })
            }
            className="rounded-lg font-semibold py-2 shadow-xs active:scale-[0.98] transition-all text-xs tracking-tight bg-zinc-900 hover:bg-black text-white dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-100 border border-transparent"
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
      ? { kind: 'open', label: 'Verify UTR Payment →' }
      : { kind: 'open', label: 'Collect Cash / UPI →' };
  }
  if (order.order_status === 'new') {
    return { kind: 'move', label: 'Accept & Start Cooking →', to: 'preparing' };
  }
  if (order.order_status === 'preparing') {
    return { kind: 'move', label: 'Mark Food as Ready ✓', to: 'ready' };
  }
  if (order.order_status === 'ready') {
    return { kind: 'move', label: 'Delivered to Table ✓', to: 'served' };
  }
  if (order.order_status === 'served') {
    if (kitchen) return null;
    if (!isPaid(order)) return { kind: 'open', label: `Collect ${formatCurrency(order.total_paise)} Bill` };
    return { kind: 'move', label: 'Complete & Close Ticket ✓', to: 'completed' };
  }
  return null;
}

export default OrderCard;
