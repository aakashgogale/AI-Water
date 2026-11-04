import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Play } from 'lucide-react';
import { formatCurrency } from '@/shared/utils/formatters';
import { useUserCart } from '../context/UserCartContext';

const EXIT_MS = 250;

/**
 * Floating cart bar above the bottom nav, filled with the restaurant's accent colour. Slides up when the
 * first dish is added, bumps on every add, and slides away when the cart is emptied.
 */
export function CartBar() {
  const navigate = useNavigate();
  const { cartCount, cartTotal } = useUserCart();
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
        className="pointer-events-auto w-full flex items-center justify-between gap-3 rounded-xl bg-diner text-diner-fg px-4 py-3 shadow-lg shadow-diner/40 active:scale-[0.99] transition-transform cursor-pointer motion-safe:animate-cart-bump"
      >
        <span className="min-w-0 text-left leading-tight">
          <span className="block text-[15px] font-extrabold">
            <span key={cartCount} className="inline-block motion-safe:animate-badge-pop">
              {label}
            </span>{' '}
            added
          </span>
          <span className="block mt-0.5 text-[11px] font-semibold opacity-75">{formatCurrency(cartTotal)} · plus taxes</span>
        </span>

        <span className="shrink-0 flex items-center gap-1.5 text-[15px] font-extrabold">
          View cart
          <Play className="w-3 h-3 fill-current" />
        </span>
      </button>
    </div>
  );
}

export default CartBar;
