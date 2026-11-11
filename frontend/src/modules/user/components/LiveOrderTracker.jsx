import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellRing, CheckCircle2, ChefHat, ChevronRight, Clock, Wallet, XCircle } from 'lucide-react';
import { cn } from '@/shared/utils/helpers';
import { useUserCart } from '../context/UserCartContext';
import { useLiveOrders, useTick } from '../hooks/useLiveOrders';
import { TRACK_STEPS, describeOrder, isTrackable } from '../lib/orderProgress';

const TONE = {
  amber: { tile: 'bg-amber-400/15 text-amber-300', bar: 'bg-amber-400' },
  orange: { tile: 'bg-orange-400/15 text-orange-300', bar: 'bg-orange-400' },
  green: { tile: 'bg-emerald-400/15 text-emerald-300', bar: 'bg-emerald-400' },
  red: { tile: 'bg-rose-400/15 text-rose-300', bar: 'bg-rose-400' },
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
          className="pointer-events-auto w-full rounded-[22px] bg-zinc-950/95 backdrop-blur-xl text-left text-white p-3.5 ring-1 ring-white/10 shadow-[0_14px_36px_-8px_rgba(0,0,0,0.45)] active:scale-[0.99] transition-transform cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <span className={cn('w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center', tone.tile)}>
              <StatusIcon status={view.status} paymentStatus={order.paymentStatus} />
            </span>
            <span className="min-w-0 flex-1" role="status" aria-live="polite">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-white/50">
                <span className="truncate">
                  {order.orderId}
                  {order.tableNumber ? ` · Table ${order.tableNumber}` : ''}
                </span>
                {tracked.length > 1 && (
                  <span className="shrink-0 rounded-full bg-white/10 px-1.5 py-px text-white/70">+{tracked.length - 1} more</span>
                )}
              </span>
              <span className="block truncate text-[15px] font-bold tracking-tight">{view.title}</span>
              <span className="block truncate text-xs font-medium text-white/65">{view.detail}</span>
            </span>
            {view.eta != null ? (
              <span className="shrink-0 text-right leading-none">
                <span className="block text-2xl font-extrabold tabular-nums tracking-tight">{view.eta}</span>
                <span className="block mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-white/50">min</span>
              </span>
            ) : (
              <ChevronRight className="w-5 h-5 shrink-0 text-white/40" />
            )}
          </div>

          {!closed && (
            <div className="mt-3">
              <div className="relative h-1.5 overflow-hidden rounded-full bg-white/[0.12]">
                <div
                  className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ease-out', tone.bar)}
                  style={{ width: `${Math.max(view.progress * 100, 4)}%` }}
                />
              </div>
              <div className="mt-1.5 grid grid-cols-4 text-[10px] font-semibold">
                {TRACK_STEPS.map((s, i) => (
                  <span
                    key={s.key}
                    className={cn(
                      i === 0 ? 'text-left' : i === TRACK_STEPS.length - 1 ? 'text-right' : 'text-center',
                      i <= view.step ? 'text-white/85' : 'text-white/35',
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
