import React, { useEffect, useRef, useState } from 'react';
import { Plus, Minus, Lock } from 'lucide-react';
import { formatCurrency } from '@/shared/utils/formatters';
import { useUserCart } from '../context/UserCartContext';
import { useGroupOrder } from '../context/GroupOrderContext';
import { FoodImage } from './FoodImage';
import { DishSheet } from './DishSheet';
import { HeartButton } from './HeartButton';
import { comboNeedsChoice, comboSummary, foodTypeOf, trackDish } from '../services/userApiService';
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

const SPICE_META = {
  mild: { label: 'Mild', icon: '🌶', tone: 'bg-amber-50 text-amber-800 border-amber-200/70' },
  medium: { label: 'Medium', icon: '🌶🌶', tone: 'bg-orange-50 text-orange-800 border-orange-200/70' },
  hot: { label: 'Hot', icon: '🌶🌶🌶', tone: 'bg-rose-50 text-rose-700 border-rose-200/70' },
};

/** Subtle spice level indicator (hidden when unset so coffee/desserts stay spotless). */
export function SpiceBadge({ level }) {
  const meta = level ? SPICE_META[String(level).toLowerCase()] : null;
  if (!meta) return null;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10px] font-bold leading-none ${meta.tone}`}
      title={`Spice level: ${meta.label}`}
    >
      <span aria-hidden="true">{meta.icon}</span>
      <span>{meta.label}</span>
    </span>
  );
}

/** Veg / Egg / Non-Veg mark, as on Indian menus. A pure veg restaurant shows none: everything there is veg. */
export function FoodMark({ item }) {
  const { session } = useUserSession();
  const mark = FOOD_MARK[foodTypeOf(item)];
  if (session?.cafeFoodType === 'veg') return null;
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
 * Dishes with choices (sizes like Half / Full, or add-ons) open the dish sheet to pick them first.
 */
export function DishAddButton({ item, compact = false, source }) {
  const { addToCart, updateQuantity, getMyItemQuantity, getMyDishLines, getDishLines, isGroupCart } = useUserCart();
  const { isLocked, isHost } = useGroupOrder();
  const [choosing, setChoosing] = useState(false);
  const hasSizes = (item.variants || []).length > 0;
  // A combo whose choice groups leave only one dish each needs no choosing: ADD adds it straight away.
  const hasChoices = hasSizes || (item.addOns || []).length > 0 || comboNeedsChoice(item);
  const lockedForMe = isGroupCart && isLocked && !isHost;

  // In group mode each diner controls their own lines on the menu card, while still seeing if friends added it.
  const myLines = getMyDishLines(item.id).filter((l) => (hasSizes ? l.variantId : !l.variantId));
  const quantity = hasSizes ? myLines.reduce((n, l) => n + l.quantity, 0) : getMyItemQuantity(item.id);
  const totalInGroup = isGroupCart
    ? getDishLines(item.id).filter((l) => (hasSizes ? l.variantId : !l.variantId)).reduce((n, l) => n + l.quantity, 0)
    : quantity;
  const friendsQty = Math.max(0, totalInGroup - quantity);

  const handleAdd = (e) => {
    e.stopPropagation();
    if (lockedForMe) return;
    if (hasChoices) setChoosing(true);
    else addToCart(source ? { ...item, source } : item, 1);
  };

  const handleIncrement = (e) => {
    e.stopPropagation();
    if (lockedForMe) return;
    if (hasChoices) setChoosing(true);
    else addToCart(item, 1);
  };

  const handleDecrement = (e) => {
    e.stopPropagation();
    if (lockedForMe) return;
    const last = myLines[myLines.length - 1];
    if (last) updateQuantity(last.id, last.quantity - 1);
  };

  return (
    <div className="flex flex-col items-center gap-0.5">
      {lockedForMe ? (
        <div
          onClick={(e) => e.stopPropagation()}
          title="Host has locked the group cart while placing the order"
          className={`flex items-center justify-center gap-1 border border-amber-200 bg-amber-50 text-amber-700 font-bold ${
            compact ? 'w-[68px] h-7 rounded-lg text-[10px]' : 'w-[84px] h-9 rounded-xl text-[11px]'
          }`}
        >
          <Lock className="w-3 h-3" />
          <span>Locked</span>
        </div>
      ) : quantity > 0 ? (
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

      {friendsQty > 0 && (
        <span className="text-[9px] font-bold text-zinc-500 whitespace-nowrap leading-none">
          +{friendsQty} by group
        </span>
      )}

      {choosing && <DishSheet item={item} source={source} onClose={() => setChoosing(false)} />}
    </div>
  );
}

export function FoodCard({ item }) {
  const seenRef = useDishSeen(item.id);
  const [open, setOpen] = useState(false);
  return (
    <>
    <div
      ref={seenRef}
      role="button"
      tabIndex={0}
      aria-label={`${item.name}: see details`}
      onClick={() => setOpen(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setOpen(true);
        }
      }}
      className="bg-white border border-zinc-200/70 rounded-2xl p-3 flex items-center justify-between gap-3 shadow-2xs hover:border-zinc-300 transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900"
    >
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
            <HeartButton itemId={item.id} name={item.name} className="-my-1 ml-auto" />
          </div>

          {(item.isSpecialToday || item.isChefsSpecial || item.isNew || item.isCombo) && (
            <div className="mt-1 flex items-center gap-1 flex-wrap">
              {item.isCombo && (
                <span className="inline-flex items-center rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-white">
                  Combo
                </span>
              )}
              {item.isSpecialToday && (
                <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
                  <span aria-hidden="true">★</span>
                  <span className="truncate">Today&apos;s special{item.specialNote ? ` · ${item.specialNote}` : ''}</span>
                </span>
              )}
              {item.isChefsSpecial && (
                <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-50/90 border border-amber-200/70 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                  <span aria-hidden="true">★</span>
                  <span>Chef&apos;s special</span>
                </span>
              )}
              {item.isNew && (
                <span className="inline-flex items-center rounded-md bg-emerald-50 border border-emerald-200/70 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                  New
                </span>
              )}
            </div>
          )}
          {item.isCombo ? (
            <p className="text-[11px] font-medium text-zinc-600 line-clamp-2 mt-0.5">{comboSummary(item.combo)}</p>
          ) : (
            <p className="text-[11px] text-zinc-400 line-clamp-1 mt-0.5">
              {item.description}
            </p>
          )}
          <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
            <span className="text-sm font-extrabold text-zinc-950">
              {formatCurrency(item.price)}
            </span>
            {item.originalPrice && item.originalPrice > item.price && (
              <span className="text-xs text-zinc-400 line-through">
                {formatCurrency(item.originalPrice)}
              </span>
            )}
            {item.isCombo && item.combo?.savings > 0 && (
              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md">
                Save {formatCurrency(item.combo.savings)}
              </span>
            )}
            <SpiceBadge level={item.spiceLevel} />
            {item.calories > 0 && (
              <span className="text-[10px] text-zinc-500 font-medium bg-zinc-100 px-1.5 py-0.5 rounded-md tabular-nums">
                {item.calories} kcal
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

      <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
        <DishAddButton item={item} />
      </div>
    </div>
    {open && <DishSheet item={item} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * A big card for the swipeable rows on the home page (Today's special, Combos): large photo with its badges,
 * the full name on two lines, what a combo has, and price with ADD. Several fit on one screen side by side,
 * and the next one peeks in so guests know to swipe.
 */
export function FeatureCard({ item, hideSpecialBadge = false }) {
  const seenRef = useDishSeen(item.id);
  const [open, setOpen] = useState(false);
  const saving = item.isCombo ? item.combo?.savings || 0 : 0;
  const strike = item.originalPrice && item.originalPrice > item.price ? item.originalPrice : null;
  const note = item.isSpecialToday && item.specialNote ? item.specialNote : '';
  return (
    <>
      <div
        ref={seenRef}
        role="button"
        tabIndex={0}
        aria-label={`${item.name}: see details`}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className="snap-start shrink-0 w-[68%] max-w-[250px] sm:w-[230px] flex flex-col overflow-hidden rounded-2xl border border-zinc-200/70 bg-white shadow-2xs hover:border-zinc-300 transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900"
      >
        <div className="relative">
          <FoodImage src={item.imageUrl} alt={item.name} className="aspect-[4/3] w-full bg-zinc-100 object-cover" iconClassName="w-8 h-8" />
          <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
            {item.isCombo && (
              <span className="rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-white shadow-sm">Combo</span>
            )}
            {item.isSpecialToday && !hideSpecialBadge && (
              <span className="rounded-md bg-white/95 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 shadow-sm">★ Today&apos;s special</span>
            )}
            {item.isChefsSpecial && (
              <span className="rounded-md bg-white/95 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 shadow-sm">★ Chef&apos;s special</span>
            )}
            {item.isNew && <span className="rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm">New</span>}
          </div>
          <span className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 shadow-sm">
            <HeartButton itemId={item.id} name={item.name} />
          </span>
          {saving > 0 && (
            <span className="absolute bottom-2 left-2 rounded-md bg-emerald-600 px-1.5 py-0.5 text-[11px] font-extrabold text-white shadow-sm">
              Save {formatCurrency(saving)}
            </span>
          )}
          {item.stockLeft > 0 && (
            <span className="absolute bottom-2 right-2 rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm">Only {item.stockLeft} left</span>
          )}
        </div>

        <div className="flex flex-1 flex-col p-3">
          <div className="flex items-start gap-1.5">
            <span className="mt-[3px]">
              <FoodMark item={item} />
            </span>
            <h4 className="text-[14px] font-bold leading-snug tracking-tight text-zinc-900 line-clamp-2">{item.name}</h4>
          </div>
          {note && <p className="mt-1 text-[11px] font-semibold text-amber-700 line-clamp-1">{note}</p>}
          <p className="mt-1 text-[11px] leading-snug text-zinc-500 line-clamp-2">
            {item.isCombo ? comboSummary(item.combo) : item.description}
          </p>
          <div className="mt-auto flex items-end justify-between gap-2 pt-2.5">
            <div className="min-w-0 leading-tight">
              <span className="block text-[15px] font-extrabold text-zinc-950">{formatCurrency(item.price)}</span>
              {strike && <span className="block text-[11px] text-zinc-400 line-through">{formatCurrency(strike)}</span>}
            </div>
            <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
              <DishAddButton item={item} compact />
            </div>
          </div>
        </div>
      </div>
      {open && <DishSheet item={item} onClose={() => setOpen(false)} />}
    </>
  );
}

/** A row of FeatureCards that swipes sideways, edge to edge on a phone (cards snap into place). */
export function FeatureRail({ children, label }) {
  return (
    <div
      aria-label={label}
      className="no-scrollbar -mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-5 px-5 pb-1 sm:-mx-7 sm:scroll-px-7 sm:px-7"
    >
      {children}
    </div>
  );
}

export default FoodCard;
