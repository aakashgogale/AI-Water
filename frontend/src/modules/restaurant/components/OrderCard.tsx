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
        'group rounded-2xl border bg-white dark:bg-zinc-900 transition-all duration-200 overflow-hidden relative shadow-xs hover:shadow-md select-none flex flex-col justify-between',
        isFresh
          ? 'ring-2 ring-emerald-500/60 border-emerald-400'
          : 'border-zinc-200/90 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
      )}
    >
      {/* Top Header Card */}
      <button 
        type="button" 
        onClick={() => onOpen(order.id)} 
        className="block w-full text-left p-4 pb-3 transition-colors cursor-pointer"
      >
        {/* Ticket Header: Table Number & Status Pill */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            {/* Table Badge */}
            <div className={cn(
              'rounded-xl flex items-center justify-center font-black shrink-0 select-none shadow-2xs',
              kitchen 
                ? 'w-14 h-14 text-2xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950' 
                : 'w-10 h-10 text-base bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
            )}>
              T{order.table_number}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-mono text-xs font-bold text-zinc-500 dark:text-zinc-400">{orderNo(order.id)}</span>
                {order.customer_name && (
                  <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate max-w-[140px]">
                    • {order.customer_name}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium mt-0.5">
                Table {order.table_number} • Dine-In
              </p>
            </div>
          </div>

          {/* Time Elapsed Pill */}
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums shrink-0',
              isLate 
                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800' 
                : 'bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400'
            )}
          >
            <Clock className="w-3 h-3" />
            <span>{age}m</span>
          </span>
        </div>

        {/* Food Items List (Clean Receipt Style) */}
        <ul className={cn('mt-3.5 space-y-2 border-t border-zinc-100 dark:border-zinc-800/80 pt-3', kitchen ? 'text-lg' : 'text-xs')}>
          {(order.items ?? []).map((item, i) => {
            const addOns = item.selected_add_ons ?? (item as any).add_ons ?? [];
            const note = item.special_instructions ?? (item as any).notes;
            const itemId = item.item_id || (item as any).id || `item_${i}`;
            return (
              <li key={`${itemId}-${i}`} className="space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-1.5 min-w-0">
                    <span className="font-black text-[#2d4f3e] dark:text-[#528a6d] tabular-nums shrink-0">
                      {item.quantity}×
                    </span>
                    <span className="font-bold text-zinc-900 dark:text-zinc-100 truncate">
                      {item.name}
                    </span>
                  </div>
                </div>

                {addOns.length > 0 && (
                  <div className="flex flex-wrap gap-1 pl-5">
                    {addOns.map((a: any, idx: number) => (
                      <span key={`${a.name}-${idx}`} className="text-[10px] font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 px-1.5 py-0.5 rounded-md border border-zinc-200/80 dark:border-zinc-700/60">
                        +{a.name}
                      </span>
                    ))}
                  </div>
                )}

                {note && (
                  <div className="pl-5">
                    <span className="inline-block text-[11px] font-medium text-amber-800 dark:text-amber-300 bg-amber-500/10 dark:bg-amber-950/40 border border-amber-500/30 dark:border-amber-700/60 rounded-md px-2 py-0.5">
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
          <div className="mt-2.5 rounded-xl bg-amber-500/10 dark:bg-amber-950/40 border border-amber-500/30 dark:border-amber-800/80 px-2.5 py-1.5 flex items-center gap-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-200">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Note: {order.special_instructions}</span>
          </div>
        )}

        {/* Footer: Price + Payment Status */}
        {!kitchen && (
          <div className="mt-3.5 pt-2.5 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
            <PaymentStatusBadge status={order.payment_status} />
            <span className="text-base font-black tabular-nums text-zinc-950 dark:text-zinc-50">
              {formatCurrency(order.total_paise)}
            </span>
          </div>
        )}

        {needsVerification(order) && !kitchen && (
          <div className="mt-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60 px-2.5 py-1.5 text-xs text-sky-800 dark:text-sky-300 font-mono font-bold flex items-center justify-between">
            <span className="text-[11px] uppercase tracking-wider font-semibold">Verify UTR</span>
            <span className="tracking-wider">{latestPayment(order)?.utr ?? 'Pending'}</span>
          </div>
        )}
      </button>

      {/* Quick Action Button */}
      {action && (
        <div className="p-3.5 pt-0">
          <Button
            size={kitchen ? 'lg' : 'sm'}
            fullWidth
            isLoading={transition.isPending}
            onClick={() =>
              action.kind === 'open' ? onOpen(order.id) : transition.mutate({ orderId: order.id, to: action.to })
            }
            className={cn(
              'rounded-xl font-bold py-2.5 shadow-xs active:scale-[0.98] transition-all text-xs tracking-tight',
              action.kind === 'move'
                ? 'bg-[#2d4f3e] hover:bg-[#233f32] text-white border-0'
                : 'bg-zinc-950 hover:bg-zinc-800 text-white dark:bg-zinc-800 dark:hover:bg-zinc-700'
            )}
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
