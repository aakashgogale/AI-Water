import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellRing, CheckCircle2, ChefHat, ChevronRight, Clock, Wallet, XCircle } from 'lucide-react';
import { cn } from '@/shared/utils/helpers';
import { useUserCart } from '../context/UserCartContext';
import { useLiveOrders, useTick } from '../hooks/useLiveOrders';
import { TRACK_STEPS, describeOrder, isTrackable } from '../lib/orderProgress';

// Light card tinted by status: soft wash, coloured icon tile, matching bar and step dots.
const TONE = {
  amber: {
    card: 'from-amber-50 via-white to-white ring-amber-200/70',
    tile: 'bg-amber-100 text-amber-600',
    bar: 'bg-gradient-to-r from-amber-400 to-amber-500',
    dot: 'bg-amber-500',
    text: 'text-amber-700',
  },
  orange: {
    card: 'from-orange-50 via-white to-white ring-orange-200/70',
    tile: 'bg-orange-100 text-orange-600',
    bar: 'bg-gradient-to-r from-orange-400 to-orange-500',
    dot: 'bg-orange-500',
    text: 'text-orange-700',
  },
  green: {
    card: 'from-emerald-50 via-white to-white ring-emerald-200/70',
    tile: 'bg-emerald-100 text-emerald-600',
    bar: 'bg-gradient-to-r from-emerald-400 to-emerald-500',
    dot: 'bg-emerald-500',
    text: 'text-emerald-700',
  },
  red: {
    card: 'from-rose-50 via-white to-white ring-rose-200/70',
    tile: 'bg-rose-100 text-rose-600',
    bar: 'bg-gradient-to-r from-rose-400 to-rose-500',
    dot: 'bg-rose-500',
    text: 'text-rose-700',
  },
};

function StatusIcon({ status, paymentStatus }) {
  const cls = 'w-5 h-5';
  if (status === 'awaiting_payment') return paymentStatus === 'submitted' ? <Clock className={cls} /> : <Wallet className={cls} />;
  if (status === 'new') return <Clock className={cn(cls, 'motion-safe:animate-pulse')} />;
  if (status === 'preparing') return <ChefHat className={cn(cls, 'motion-safe:animate-pulse')} />;
  if (status === 'ready') return <BellRing className={cn(cls, 'motion-safe:animate-bounce')} />;
  if (status === 'cancelled' || status === 'expired') return <XCircle className={cls} />;
  return <CheckCircle2 className={cls} />;
}

/**
 * A live card above the bottom nav (and above the cart bar when it shows) for the diner's current order:
 * what the kitchen is doing, how long it should take, and a step bar. Tapping it opens Your Orders.
 */
export function LiveOrderTracker() {
  const navigate = useNavigate();
  const { orders } = useLiveOrders();
  const now = useTick(15_000);
  const { cartCount } = useUserCart();
  const tracked = orders.filter((o) => isTrackable(o, now));

  // A short buzz when the food is ready, so a phone face-down on the table still tells the diner.
  const lastStatus = useRef(new Map());
  useEffect(() => {
    tracked.forEach((o) => {
      const before = lastStatus.current.get(o.id);
      if (before && before !== o.orderStatus && o.orderStatus === 'ready') {
        try {
          navigator.vibrate?.([120, 60, 120]);
        } catch {
          // vibration is optional
        }
      }
      lastStatus.current.set(o.id, o.orderStatus);
    });
  }, [tracked]);

  if (tracked.length === 0) return null;

  const order = tracked[0]; // newest first
  const view = describeOrder(order, now);
  const tone = TONE[view.tone] ?? TONE.amber;
  const closed = ['cancelled', 'expired'].includes(view.status);

  return (
    <>
      {/* Keeps the last dishes on the page scrollable above the floating card. */}
      <div aria-hidden="true" className="h-28" />
      <div
        className={cn(
          'fixed left-0 right-0 z-40 mx-auto max-w-md px-4 pointer-events-none motion-safe:animate-cart-in transition-[bottom] duration-300',
          cartCount > 0 ? 'bottom-[calc(8.75rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom))]',
        )}
      >
        <button
          type="button"
          onClick={() => navigate('/user/orders')}
          aria-label={`${view.title}. ${view.detail}. Open your orders`}
          className={cn(
            'pointer-events-auto w-full rounded-[22px] bg-gradient-to-br text-left text-zinc-900 p-3.5 ring-1 backdrop-blur-xl',
            'shadow-[0_12px_32px_-10px_rgba(0,0,0,0.22),0_2px_6px_-2px_rgba(0,0,0,0.06)] active:scale-[0.99] transition-transform cursor-pointer',
            tone.card,
          )}
        >
          <div className="flex items-center gap-3">
            <span className={cn('w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center', tone.tile)}>
              <StatusIcon status={view.status} paymentStatus={order.paymentStatus} />
            </span>
            <span className="min-w-0 flex-1" role="status" aria-live="polite">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400">
                <span className="truncate">
                  {order.orderId}
                  {order.tableNumber ? ` · Table ${order.tableNumber}` : ''}
                </span>
                {tracked.length > 1 && (
                  <span className="shrink-0 rounded-full bg-zinc-100 px-1.5 py-px text-zinc-600">+{tracked.length - 1} more</span>
                )}
              </span>
              <span className="block truncate text-[15px] font-bold tracking-tight text-zinc-950">{view.title}</span>
              <span className="block truncate text-xs font-medium text-zinc-500">{view.detail}</span>
            </span>
            {view.eta != null ? (
              <span className={cn('shrink-0 rounded-xl bg-white px-2.5 py-1.5 text-center leading-none ring-1 ring-zinc-200/80', tone.text)}>
                <span className="block text-xl font-extrabold tabular-nums tracking-tight">{view.eta}</span>
                <span className="block mt-0.5 text-[9px] font-bold uppercase tracking-wider text-zinc-400">min</span>
              </span>
            ) : (
              <ChevronRight className="w-5 h-5 shrink-0 text-zinc-300" />
            )}
          </div>

          {!closed && (
            <div className="mt-3.5 px-1">
              {/* Track with a dot per step; the coloured fill grows as the kitchen moves the order along. */}
              <div className="relative h-2">
                <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-zinc-200/80" />
                <div
                  className={cn('absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full transition-[width] duration-700 ease-out', tone.bar)}
                  style={{ width: `${Math.max(view.progress * 100, 3)}%` }}
                />
                {TRACK_STEPS.map((s, i) => {
                  const reached = i <= view.step;
                  return (
                    <span
                      key={s.key}
                      aria-hidden="true"
                      className={cn(
                        'absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white transition-colors',
                        reached ? tone.dot : 'bg-zinc-300',
                        i === view.step && !['served', 'completed'].includes(view.status) && 'motion-safe:animate-pulse',
                      )}
                      style={{ left: `${(i / (TRACK_STEPS.length - 1)) * 100}%` }}
                    />
                  );
                })}
              </div>
              <div className="mt-2 -mx-1 grid grid-cols-4 text-[10.5px] font-semibold">
                {TRACK_STEPS.map((s, i) => (
                  <span
                    key={s.key}
                    className={cn(
                      i === 0 ? 'text-left' : i === TRACK_STEPS.length - 1 ? 'text-right' : 'text-center',
                      i === view.step ? 'text-zinc-950 font-bold' : i < view.step ? 'text-zinc-600' : 'text-zinc-400',
                    )}
                  >
                    {s.label}
                  </span>
                ))}
              </div>
            </div>
          )}
        </button>
      </div>
    </>
  );
}

export default LiveOrderTracker;
