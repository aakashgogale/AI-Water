import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Play, ShoppingBag, Users } from 'lucide-react';
import { formatCurrency } from '@/shared/utils/formatters';
import { useUserCart } from '../context/UserCartContext';
import { useGroupOrder } from '../context/GroupOrderContext';

const EXIT_MS = 250;

/**
 * Floating white cart bar above the bottom nav; View cart uses the restaurant's accent colour. Slides up when the
 * first dish is added, bumps on every add, and slides away when the cart is emptied.
 */
export function CartBar() {
  const navigate = useNavigate();
  const { cartCount, cartTotal } = useUserCart();
  const { isInGroup, participants } = useGroupOrder();
  const [visible, setVisible] = useState(cartCount > 0);
  const [leaving, setLeaving] = useState(false);
  const [bump, setBump] = useState(0);
  const lastCount = useRef(cartCount);

  useEffect(() => {
    const grew = cartCount > lastCount.current;
    lastCount.current = cartCount;
    if (grew) {
      setBump((n) => n + 1);
      try {
        navigator.vibrate?.(12);
      } catch {
        // vibration is a nicety; some browsers block it
      }
    }

    if (cartCount > 0) {
      setVisible(true);
      setLeaving(false);
      return undefined;
    }
    // Keep the bar mounted for its exit animation when the cart empties.
    if (!visible) return undefined;
    setLeaving(true);
    const t = setTimeout(() => {
      setVisible(false);
      setLeaving(false);
    }, EXIT_MS);
    return () => clearTimeout(t);
  }, [cartCount]);

  if (!visible) return null;

  const label = cartCount === 1 ? '1 item' : `${cartCount} items`;

  return (
    <div
      className={`fixed left-0 right-0 z-40 mx-auto max-w-md px-4 pointer-events-none bottom-[calc(4.5rem+env(safe-area-inset-bottom))] ${
        leaving ? 'motion-safe:animate-cart-out' : 'motion-safe:animate-cart-in'
      }`}
      role="status"
      aria-live="polite"
    >
      <button
        key={bump}
        type="button"
        onClick={() => navigate('/user/cart')}
        aria-label={`${label} in cart, ${formatCurrency(cartTotal)}. View cart`}
        className="pointer-events-auto w-full flex items-center justify-between gap-3 rounded-2xl bg-white text-zinc-900 border border-zinc-200/80 pl-2.5 pr-2 py-2 shadow-[0_10px_30px_-6px_rgba(0,0,0,0.22)] active:scale-[0.99] transition-transform cursor-pointer motion-safe:animate-cart-bump"
      >
        <span className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <span className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 rounded-xl bg-diner/15 flex items-center justify-center">
            {isInGroup ? <Users className="w-4 h-4 sm:w-5 sm:h-5 text-zinc-900" /> : <ShoppingBag className="w-4 h-4 sm:w-5 sm:h-5 text-zinc-900" />}
          </span>
          <span className="min-w-0 text-left leading-tight">
            <span className="flex items-center gap-1.5 text-sm sm:text-[15px] font-extrabold">
              <span key={cartCount} className="inline-block motion-safe:animate-badge-pop">
                {label}
              </span>{' '}
              {isInGroup ? 'in group' : 'added'}
              {isInGroup && participants.length > 0 && (
                <span className="rounded-full bg-zinc-900 text-white px-1.5 py-0.5 text-[9px] font-bold leading-none">
                  {participants.length}
                </span>
              )}
            </span>
            <span className="block mt-0.5 text-xs font-medium text-zinc-500">{formatCurrency(cartTotal)} · plus taxes</span>
          </span>
        </span>

        <span className="shrink-0 flex items-center gap-1.5 rounded-xl bg-diner text-diner-fg ring-1 ring-black/5 px-3 sm:px-4 py-2 sm:py-2.5 text-xs sm:text-sm font-extrabold">
          View cart
          <Play className="w-3 h-3 fill-current" />
        </span>
      </button>
    </div>
  );
}

export default CartBar;
