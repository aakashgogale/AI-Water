import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Star, X } from 'lucide-react';
import { storage } from '@/shared/utils/storage';
import { useLiveOrders } from '../hooks/useLiveOrders';

const DISMISSED_KEY = 'ht_rate_prompt_dismissed';

/**
 * "How was your meal?" once the food has reached the table: tapping a star opens the order's rating card on
 * Orders with those stars filled in (low ratings reach the restaurant privately; happy guests are offered the
 * Google review). "Not now" hides it for that order on this phone.
 */
export function RatePrompt({ className = '' }) {
  const navigate = useNavigate();
  const { orders } = useLiveOrders();
  const [dismissed, setDismissed] = useState(() => {
    const saved = storage.get(DISMISSED_KEY, []);
    return Array.isArray(saved) ? saved : [];
  });
  const order = orders.find((o) => o.id && o.trackingToken && o.feedback?.canRate && !dismissed.includes(o.id));
  if (!order) return null;

  const dismiss = () => {
    const next = [order.id, ...dismissed].slice(0, 50);
    storage.set(DISMISSED_KEY, next);
    setDismissed(next);
  };
  const rate = (stars) => navigate(`/user/orders?rate=${encodeURIComponent(order.id)}&stars=${stars}`);

  return (
    <section className={`relative rounded-2xl bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.06)] ${className}`} aria-label="Rate your meal">
      <button
        type="button"
        onClick={dismiss}
        aria-label="Not now"
        className="absolute right-2.5 top-2.5 rounded-full p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 cursor-pointer"
      >
        <X className="h-4 w-4" />
      </button>
      <p className="pr-6 text-sm font-bold text-zinc-900">How was your meal?</p>
      <p className="text-xs text-zinc-500">
        Order {order.orderId}
        {order.cafeName ? ` at ${order.cafeName}` : ''}. It takes 10 seconds and helps the kitchen.
      </p>
      <div className="mt-2.5 flex gap-1.5" role="group" aria-label="Rate from 1 to 5 stars">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => rate(n)}
            aria-label={`${n} star${n > 1 ? 's' : ''}`}
            className="rounded-lg p-1.5 text-amber-400 hover:bg-amber-50 active:scale-90 transition cursor-pointer"
          >
            <Star className="h-7 w-7" />
          </button>
        ))}
      </div>
    </section>
  );
}

export default RatePrompt;
