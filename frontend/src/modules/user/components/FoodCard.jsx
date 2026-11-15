import React, { useEffect, useRef, useState } from 'react';
import { Plus, Minus, X } from 'lucide-react';
import { formatCurrency } from '@/shared/utils/formatters';
import { useUserCart } from '../context/UserCartContext';
import { FoodImage } from './FoodImage';
import { foodTypeOf, trackDish } from '../services/userApiService';
import { useUserSession } from '../context/UserSessionContext';

const SEEN_AFTER_MS = 900;

/** Reports the dish as seen once its card has been mostly on screen for about a second (not while scrolling past). */
function useDishSeen(itemId) {
  const ref = useRef(null);
  const { session } = useUserSession();
  const preview = Boolean(session?.isPreview);
  useEffect(() => {
    const el = ref.current;
    if (!el || !itemId || preview || typeof IntersectionObserver === 'undefined') return undefined;
    let timer = null;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          timer = timer || setTimeout(() => {
            trackDish('view', itemId);
            observer.disconnect();
          }, SEEN_AFTER_MS);
        } else if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      },
      { threshold: 0.6 },
    );
    observer.observe(el);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [itemId, preview]);
  return ref;
}

const FOOD_MARK = {
  veg: { label: 'Veg', box: 'border-emerald-600 bg-emerald-50', dot: 'bg-emerald-600' },
  egg: { label: 'Contains egg', box: 'border-amber-500 bg-amber-50', dot: 'bg-amber-500' },
  'non-veg': { label: 'Non-Veg', box: 'border-rose-600 bg-rose-50', dot: 'bg-rose-600' },
};

/** Veg / Egg / Non-Veg mark, as on Indian menus. */
export function FoodMark({ item }) {
  const mark = FOOD_MARK[foodTypeOf(item)];
  return (
    <span
      className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center shrink-0 ${mark.box}`}
      title={mark.label}
      role="img"
      aria-label={mark.label}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${mark.dot}`} />
    </span>
  );
}

/**
 * Light "ADD +" button that turns into a "- 1 +" stepper of the same size, so the card doesn't shift.
 * Dishes with sizes (Half / Full) open a size sheet first.
 */
export function DishAddButton({ item, compact = false, source }) {
  const { addToCart, updateQuantity, getItemQuantity, getDishLines } = useUserCart();
  const [pickingSize, setPickingSize] = useState(false);
  const hasSizes = (item.variants || []).length > 0;
  // Cart lines of this dish (one per size / note); the stepper shows their total.
  const lines = getDishLines(item.id).filter((l) => (hasSizes ? l.variantId : !l.variantId));
  const quantity = hasSizes ? lines.reduce((n, l) => n + l.quantity, 0) : getItemQuantity(item.id);

  const addSize = (size) => {
    addToCart({ ...item, itemId: item.id, variantId: size.id, name: `${item.name} (${size.name})`, price: size.price, source }, 1);
    setPickingSize(false);
  };

  const handleAdd = (e) => {
    e.stopPropagation();
    if (hasSizes) setPickingSize(true);
    else addToCart(source ? { ...item, source } : item, 1);
  };

  const handleIncrement = (e) => {
    e.stopPropagation();
    if (hasSizes) setPickingSize(true);
    else addToCart(item, 1);
  };

  const handleDecrement = (e) => {
    e.stopPropagation();
    const last = lines[lines.length - 1];
    if (last) updateQuantity(last.id, last.quantity - 1);
  };

  return (
    <>
      {quantity > 0 ? (
        <div
          className={`flex items-center justify-between border border-emerald-600/25 bg-emerald-50 text-emerald-700 font-extrabold ${
            compact ? 'w-[68px] h-7 rounded-lg text-xs' : 'w-[84px] h-9 rounded-xl text-sm shadow-[0_2px_8px_-2px_rgba(0,0,0,0.1)]'
          }`}
        >
          <button
            type="button"
            onClick={handleDecrement}
            aria-label={`Remove one ${item.name}`}
            className={`h-full hover:text-emerald-900 cursor-pointer ${compact ? 'px-2' : 'px-2.5'}`}
          >
            <Minus className={`stroke-[3] ${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'}`} />
          </button>
          <span key={quantity} className="motion-safe:animate-badge-pop">
            {quantity}
          </span>
          <button
            type="button"
            onClick={handleIncrement}
            aria-label={`Add one more ${item.name}`}
            className={`h-full hover:text-emerald-900 cursor-pointer ${compact ? 'px-2' : 'px-2.5'}`}
          >
            <Plus className={`stroke-[3] ${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'}`} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={handleAdd}
          aria-label={`Add ${item.name}`}
          className={`flex items-center justify-center gap-1 border border-zinc-200 bg-white text-emerald-700 font-extrabold tracking-wide hover:border-emerald-600/40 hover:bg-emerald-50/60 active:scale-95 transition cursor-pointer ${
            compact ? 'w-[60px] h-7 rounded-lg text-xs' : 'w-[84px] h-9 rounded-xl text-sm shadow-[0_2px_8px_-2px_rgba(0,0,0,0.12)]'
          }`}
        >
          ADD
          <Plus className={`stroke-[3] ${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'}`} />
        </button>
      )}

      {pickingSize && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={`Choose a size for ${item.name}`}>
          <button type="button" aria-label="Close" className="absolute inset-0 bg-black/40 cursor-pointer" onClick={() => setPickingSize(false)} />
          <div className="relative w-full max-w-md bg-white rounded-t-3xl p-5 pb-8 shadow-xl">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="min-w-0">
                <h4 className="text-base font-bold text-zinc-900 truncate">{item.name}</h4>
                <p className="text-xs text-zinc-500 mt-0.5">Choose a size</p>
              </div>
              <button type="button" onClick={() => setPickingSize(false)} className="p-1 text-zinc-500 hover:text-zinc-900 cursor-pointer" aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2">
              {item.variants.map((size) => (
                <button
                  key={size.id}
                  type="button"
                  onClick={() => addSize(size)}
                  className="w-full flex items-center justify-between rounded-2xl border border-zinc-200 px-4 py-3 text-left hover:border-zinc-900 transition-colors cursor-pointer"
                >
                  <span className="text-sm font-semibold text-zinc-900">{size.name}</span>
                  <span className="text-sm font-extrabold text-zinc-950">{formatCurrency(size.price)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function FoodCard({ item }) {
  const seenRef = useDishSeen(item.id);
  return (
    <div ref={seenRef} className="bg-white border border-zinc-200/70 rounded-2xl p-3 flex items-center justify-between gap-3 shadow-2xs hover:border-zinc-300 transition-all">
      {/* Food Visual Thumbnail */}
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        <FoodImage
          src={item.imageUrl}
          alt={item.name}
          className="w-16 h-16 sm:w-[72px] sm:h-[72px] object-cover rounded-xl bg-zinc-100 shrink-0 shadow-2xs"
        />

        {/* Item Info */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <FoodMark item={item} />
            <h4 className="text-sm font-bold text-zinc-900 tracking-tight truncate">
              {item.name}
            </h4>
          </div>

          {item.isSpecialToday && (
            <p className="mt-1 inline-flex max-w-full items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
              <span aria-hidden="true">★</span>
              <span className="truncate">Today&apos;s special{item.specialNote ? ` · ${item.specialNote}` : ''}</span>
            </p>
          )}
          <p className="text-[11px] text-zinc-400 line-clamp-1 mt-0.5">
            {item.description}
          </p>
          <div className="mt-1.5 flex items-center gap-2 flex-wrap">
            <span className="text-sm font-extrabold text-zinc-950">
              {formatCurrency(item.price)}
            </span>
            {item.originalPrice && item.originalPrice > item.price && (
              <span className="text-xs text-zinc-400 line-through">
                {formatCurrency(item.originalPrice)}
              </span>
            )}
            {item.stockLeft > 0 && (
              <span className="text-[10px] font-bold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded-md">Only {item.stockLeft} left</span>
            )}
            {/* Prep Time Tag */}
            {item.prepTime && (
              <span className="text-[10px] text-zinc-500 font-medium bg-zinc-100 px-1.5 py-0.5 rounded-md flex items-center gap-1">
                <span>⏱</span>
                <span>{item.prepTime}</span>
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="shrink-0">
        <DishAddButton item={item} />
      </div>
    </div>
  );
}

export default FoodCard;
