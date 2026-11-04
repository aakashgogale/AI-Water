import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, ShoppingBag } from 'lucide-react';
import { formatCurrency } from '@/shared/utils/formatters';
import { useUserCart } from '../context/UserCartContext';

const ADDED_FOR_MS = 1800;
const EXIT_MS = 250;

/**
 * Floating cart bar above the bottom nav. Slides up when the first dish is added, bumps and briefly names
 * the dish on every add ("Butter Cube added"), and slides away when the cart is emptied.
 */
export function CartBar() {
  const navigate = useNavigate();
  const { items, cartCount, cartTotal } = useUserCart();
  const [visible, setVisible] = useState(cartCount > 0);
  const [leaving, setLeaving] = useState(false);
  const [added, setAdded] = useState(null); // { name, imageUrl, key }
  const previous = useRef(new Map(items.map((i) => [i.id, i.quantity])));

  // Work out which line just grew, so the bar can say what was added.
  useEffect(() => {
    const before = previous.current;
    const grown = items.find((i) => i.quantity > (before.get(i.id) ?? 0));
    previous.current = new Map(items.map((i) => [i.id, i.quantity]));
    if (!grown) return undefined;
    setAdded({ name: grown.name, imageUrl: grown.imageUrl, key: Date.now() });
    try {
      navigator.vibrate?.(12);
    } catch {
      // vibration is a nicety; some browsers block it
    }
    const t = setTimeout(() => setAdded(null), ADDED_FOR_MS);
    return () => clearTimeout(t);
  }, [items]);

  // Keep the bar mounted for its exit animation when the cart empties.
  useEffect(() => {
    if (cartCount > 0) {
      setVisible(true);
      setLeaving(false);
      return undefined;
    }
    if (!visible) return undefined;
    setLeaving(true);
    const t = setTimeout(() => {
      setVisible(false);
      setLeaving(false);
    }, EXIT_MS);
    return () => clearTimeout(t);
  }, [cartCount]);

  if (!visible) return null;

  const recent = [...items].reverse().slice(0, 3);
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
        key={added?.key ?? 'cart'}
        type="button"
        onClick={() => navigate('/user/cart')}
        aria-label={`${label} in cart, ${formatCurrency(cartTotal)}. View cart`}
        className="pointer-events-auto w-full flex items-center justify-between gap-3 rounded-2xl bg-zinc-950 text-white pl-2.5 pr-2 py-2 shadow-2xl shadow-zinc-950/40 border border-white/10 active:scale-[0.99] transition-transform cursor-pointer motion-safe:animate-cart-bump"
      >
        <span className="flex items-center gap-3 min-w-0">
          <span className="relative flex shrink-0 items-center">
            {recent.length > 0 ? (
              recent.map((item, i) => (
                <span
                  key={item.id}
                  className="w-9 h-9 rounded-xl overflow-hidden border-2 border-zinc-950 bg-zinc-800 flex items-center justify-center"
                  style={{ marginLeft: i === 0 ? 0 : -14, zIndex: 3 - i }}
                >
                  {item.imageUrl ? (
                    <img src={item.imageUrl} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <ShoppingBag className="w-4 h-4 text-zinc-400" />
                  )}
                </span>
              ))
            ) : (
              <ShoppingBag className="w-5 h-5" />
            )}
            <span
              key={`badge-${cartCount}`}
              className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-diner text-diner-fg text-[11px] font-black flex items-center justify-center shadow motion-safe:animate-badge-pop"
              style={{ zIndex: 4 }}
            >
              {cartCount}
            </span>
          </span>

          <span className="min-w-0 text-left leading-tight">
            {added ? (
              <span key={added.key} className="block motion-safe:animate-added-in">
                <span className="block text-[13px] font-bold truncate">{added.name}</span>
                <span className="block text-[11px] font-semibold text-diner">added to cart</span>
              </span>
            ) : (
              <span className="block motion-safe:animate-added-in">
                <span className="block text-[13px] font-bold">{label}</span>
                <span className="block text-[11px] text-zinc-400">{formatCurrency(cartTotal)} · plus taxes</span>
              </span>
            )}
          </span>
        </span>

        <span className="shrink-0 flex items-center gap-1 rounded-xl bg-diner text-diner-fg px-3.5 py-2.5 text-xs font-extrabold">
          View cart
          <ChevronRight className="w-4 h-4 stroke-[3]" />
        </span>
      </button>
    </div>
  );
}

export default CartBar;
