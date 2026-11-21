'use client';

import * as React from 'react';
import { Clock, MessageSquareText, Printer } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { minutesSince } from '@/shared/lib/formatTime';
import { useToast } from '@/shared/ui/toast';
import { useCafe, useKotPrinting, useReprintKot, useTransitionOrder } from '../api/hooks';
import { isKotAutoPrint, printKot } from '../lib/kot';
import { AGE_LATE_MIN, AGE_WARN_MIN, ORDER_TYPE_META, isCounterOrder, latestPayment, needsVerification, orderNo, orderPlace } from '../lib/order-flow';
import { Button, IconButton, PaymentStatusBadge } from './ui';

/** The guest's note for the whole order, in a box the kitchen can't miss. */
export function OrderNote({ note, large = false, className }) {
  if (!note) return null;
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-lg border border-tone-amber-line bg-tone-amber-soft text-tone-amber-fg',
        large ? 'px-3 py-2.5 text-[15px]' : 'px-2.5 py-2 text-[13px]',
        className
      )}
    >
      <MessageSquareText className={cn('mt-0.5 shrink-0', large ? 'size-[18px]' : 'size-4')} aria-hidden="true" />
      <p className="min-w-0 whitespace-pre-wrap break-words">
        <span className="font-semibold">Note: </span>
        <span className="font-medium">{note}</span>
      </p>
    </div>
  );
}

/**
 * Print an order's KOT. With a KOT printer set up (Printers page) it goes through the print device;
 * without one, the browser slip opens, reporting a blocked pop-up instead of failing silently.
 * `kot.onAccept(order)` is for the moment an order is accepted, so a KOT is never printed twice.
 */
export function usePrintKot() {
  const { toast } = useToast();
  const { data: cafe } = useCafe();
  const { ready, autoPrint } = useKotPrinting();
  const { mutate: serverPrint } = useReprintKot();
  return React.useMemo(() => {
    const print = (order) => {
      if (ready) return serverPrint(order.id);
      try {
        printKot(order, { cafeName: cafe?.name });
      } catch (err) {
        toast(err.message, 'danger');
      }
    };
    // With a printer and automatic printing on, the server prints it by itself; otherwise this device's
    // "Auto-print KOT" switch decides.
    print.onAccept = (order) => {
      if (ready && autoPrint) return;
      if (isKotAutoPrint()) print(order);
    };
    return print;
  }, [ready, autoPrint, serverPrint, cafe?.name, toast]);
}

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
export function stageAge(order, now) {
  const last = order?.status_history?.length
    ? order.status_history[order.status_history.length - 1].timestamp
    : order?.created_at;
  return minutesSince(last, now);
}

/** 45 -> "45m", 150 -> "2h 30m", 2328 -> "1d 14h": long waits stay readable on a ticket. */
function formatAge(minutes) {
  const m = Math.max(0, Math.floor(minutes || 0));
  if (m < 60) return `${m}m`;
  if (m < 24 * 60) {
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest ? `${h}h ${rest}m` : `${h}h`;
  }
  const d = Math.floor(m / (24 * 60));
  const h = Math.floor((m % (24 * 60)) / 60);
  return h ? `${d}d ${h}h` : `${d}d`;
}

export function OrderCard({ order, now, onOpen, kitchen = false }) {
  const transition = useTransitionOrder();
  const age = minutesSince(order?.created_at, now);
  const running = !['served', 'awaiting_payment'].includes(order?.order_status);
  const ageTone = running && age >= AGE_LATE_MIN ? 'late' : running && age >= AGE_WARN_MIN ? 'warn' : 'ok';
  const isFresh = order?.order_status === 'new' && stageAge(order, now) < 2;
  const action = quickAction(order, kitchen);
  const kot = usePrintKot();

  const runAction = () => {
    if (action.kind === 'open') return onOpen(order.id);
    // Accepting sends the ticket to the kitchen: its KOT prints in the same tap (usePrintKot picks the printer).
    if (action.to === 'preparing') kot.onAccept(order);
    return transition.mutate({ orderId: order.id, to: action.to });
  };

  return (
    <article
      className={cn(
        'group rounded-card border bg-surface shadow-apple transition-[border-color,box-shadow,transform] duration-200 ease-out hover:-translate-y-px hover:shadow-card',
        isFresh ? 'border-tone-blue-line ring-2 ring-tone-blue/20' : 'border-border/70 hover:border-border-strong/70 dark:border-border'
      )}
    >
      <button
        type="button"
        onClick={() => onOpen(order.id)}
        className={cn('block w-full text-left', kitchen ? 'p-4' : 'p-3.5')}
        aria-label={`Open order for ${orderPlace(order)}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className={cn('font-semibold tracking-[-0.01em] text-text', kitchen ? 'text-lg leading-6' : 'text-[15px] leading-5')}>
              {orderPlace(order)}
            </p>
            <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-text-muted">
              {isCounterOrder(order) && (
                <span className="shrink-0 rounded-full bg-tone-violet-soft px-1.5 py-px text-[10.5px] font-semibold text-tone-violet-fg">
                  {ORDER_TYPE_META[order.order_type].short}
                </span>
              )}
              <span className="truncate">{order.customer_name || 'Guest'}</span>
            </p>
            {order.pickup_time && <p className="mt-0.5 text-[11px] font-medium text-tone-amber-fg">Pickup {order.pickup_time}</p>}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <span className="font-mono text-[10.5px] tracking-wide text-text-subtle">{order.order_no || orderNo(order.id)}</span>
            <span
              className={cn(
                'inline-flex h-5 items-center gap-1 rounded-full px-1.5 text-[11px] font-semibold tabular-nums',
                ageTone === 'late'
                  ? 'bg-tone-red-soft text-tone-red-fg'
                  : ageTone === 'warn'
                    ? 'bg-tone-amber-soft text-tone-amber-fg'
                    : 'bg-text/[0.05] text-text-muted'
              )}
              title={`Placed ${age} minute${age === 1 ? '' : 's'} ago`}
            >
              <Clock className="size-3" strokeWidth={2.25} />
              {formatAge(age)}
            </span>
          </div>
        </div>

        <OrderNote note={order.special_instructions} large={kitchen} className="mt-3" />

        <ul className={cn('mt-3 space-y-1.5 border-t border-border/70 pt-3', kitchen ? 'text-[15px]' : 'text-[13px]')}>
          {(order.items ?? []).map((item, i) => {
            const addOns = item.selected_add_ons ?? item.add_ons ?? [];
            const note = item.special_instructions ?? item.notes;
            return (
              <li key={`${item.item_id || item.id || 'item'}-${i}`}>
                <div className="flex items-baseline gap-2">
                  <span className="w-5 shrink-0 font-medium tabular-nums text-text-muted">{item.quantity}×</span>
                  <span className="min-w-0 flex-1 text-text">{item.name}</span>
                </div>
                {/* A combo: every dish the kitchen makes for it (per combo x combos ordered). */}
                {item.combo_parts?.length > 0 && (
                  <ul className={cn('pl-7 font-medium text-text-muted', kitchen ? 'text-[13px]' : 'text-xs')}>
                    {item.combo_parts.map((p, j) => (
                      <li key={`${p.item_id}-${j}`}>
                        – {(item.quantity || 1) * (p.quantity || 1)} × {p.name}
                      </li>
                    ))}
                  </ul>
                )}
                {addOns.length > 0 && (
                  <p className="pl-7 text-xs text-text-subtle">{addOns.map((a) => `+ ${a.name || a}`).join('  ')}</p>
                )}
                {note && (
                  <p className={cn('ml-7 mt-1 inline-block rounded bg-tone-amber-soft px-1.5 py-0.5 font-medium text-tone-amber-fg', kitchen ? 'text-[13px]' : 'text-xs')}>
                    » {note}
                  </p>
                )}
              </li>
            );
          })}
        </ul>

        {!kitchen && (
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
            <PaymentStatusBadge status={order.payment_status} />
            <span className="text-[15px] font-semibold tracking-[-0.01em] tabular-nums text-text">{formatCurrency(order.total_paise)}</span>
          </div>
        )}

        {!kitchen && needsVerification(order) && (
          <div className="mt-2 flex items-center justify-between rounded-lg bg-surface-alt px-2.5 py-1.5 text-xs">
            <span className="text-text-muted">UTR</span>
            <span className="font-mono tracking-wide text-text">{latestPayment(order)?.utr ?? '—'}</span>
          </div>
        )}
      </button>

      {(action || kitchen) && (
        <div className={cn('flex items-center gap-2', kitchen ? 'px-4 pb-4' : 'px-3.5 pb-3.5')}>
          {action && (
            <Button
              variant={action.kind === 'move' ? 'primary' : 'secondary'}
              size={kitchen ? 'xl' : 'md'}
              fullWidth
              loading={transition.isPending}
              onClick={runAction}
            >
              {action.label}
            </Button>
          )}
          {kitchen && (
            <IconButton label={`Print KOT for ${orderPlace(order)}`} variant="secondary" className="size-11 shrink-0 rounded-xl" onClick={() => kot(order)}>
              <Printer />
            </IconButton>
          )}
        </div>
      )}
    </article>
  );
}

function quickAction(order, kitchen) {
  switch (order.order_status) {
    case 'awaiting_payment':
      if (kitchen) return null;
      return { kind: 'open', label: needsVerification(order) ? 'Verify payment' : 'Collect payment' };
    case 'new':
      return { kind: 'move', label: 'Accept order', to: 'preparing' };
    case 'preparing':
      return { kind: 'move', label: 'Mark ready', to: 'ready' };
    case 'ready':
      return { kind: 'move', label: isCounterOrder(order) ? 'Mark handed over' : 'Mark served', to: 'served' };
    case 'served':
      if (kitchen) return null;
      if (order.payment_status !== 'paid' && order.payment_status !== 'verified') {
        return { kind: 'open', label: `Collect ${formatCurrency(order.total_paise)}` };
      }
      return { kind: 'move', label: 'Close order', to: 'completed' };
    default:
      return null;
  }
}

export default OrderCard;
