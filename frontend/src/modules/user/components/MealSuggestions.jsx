import React, { useEffect, useState } from 'react';
import { formatCurrency } from '@/shared/utils/formatters';
import { useUserCart } from '../context/UserCartContext';
import { useUserSession } from '../context/UserSessionContext';
import { userApiService } from '../services/userApiService';
import { FoodImage } from './FoodImage';
import { DishAddButton, FoodMark } from './FoodCard';

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * "Complete your meal": a sideways row of dishes that go with what is in the cart, each saying why it is
 * suggested. Learnt from this restaurant's orders and this guest's own past orders (see menu/suggestions.py).
 */
export function MealSuggestions() {
  const { items } = useUserCart();
  const { session } = useUserSession();
  const vegOnly = session.dietaryPreferences?.includes('veg_only') ?? false;
  const [suggestions, setSuggestions] = useState([]);

  // Only the set of dishes matters, not quantities, so changing "2" to "3" doesn't refetch.
  const dishIds = [...new Set(items.map((i) => i.itemId || i.id))];
  const cartKey = [...dishIds].sort().join(',');

  useEffect(() => {
    if (!cartKey) return undefined;
    let active = true;
    // A short pause so tapping ADD a few times in a row asks once.
    const t = setTimeout(() => {
      userApiService
        .getSuggestions(items, { vegOnly })
        .then((fresh) => {
          if (!active) return;
          // Keep the row steady: dishes already showing keep their place (one just added keeps its stepper),
          // dishes no longer suggested drop out, new ones join at the end.
          const inCart = new Set(dishIds);
          const freshById = new Map(fresh.map((f) => [f.id, f]));
          setSuggestions((prev) => {
            const stay = prev.filter((p) => inCart.has(p.id) || freshById.has(p.id)).map((p) => freshById.get(p.id) || p);
            const stayIds = new Set(stay.map((s) => s.id));
            return [...stay, ...fresh.filter((f) => !stayIds.has(f.id))];
          });
        })
        .catch(() => {}); // suggestions are a bonus; the cart works without them
    }, 300);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [cartKey, vegOnly]);

  const visible = vegOnly ? suggestions.filter((s) => s.foodType === 'veg') : suggestions;
  // A dish without its own photo borrows its section's photo; with neither, a plain tile keeps the card size.
  const sectionPhotos = new Map((userApiService.peekCategories() || []).filter((c) => c.image).map((c) => [norm(c.label), c.image]));

  if (!cartKey || visible.length === 0) return null;

  return (
    <section aria-labelledby="meal-suggestions" className="space-y-2">
      <h3 id="meal-suggestions" className="text-[13px] font-semibold text-zinc-800">
        Complete your meal
      </h3>
      {/* scroll-px keeps the first card off the screen edge: snapping ignores the row's own padding */}
      <div className="-mx-5 sm:-mx-7 px-5 sm:px-7 scroll-px-5 sm:scroll-px-7 flex gap-2 overflow-x-auto no-scrollbar snap-x">
        {visible.map((dish) => (
          <article
            key={dish.id}
            className="snap-start shrink-0 w-[232px] flex items-center gap-2.5 rounded-xl border border-zinc-200 bg-white p-2"
          >
            <FoodImage
              src={dish.imageUrl || sectionPhotos.get(norm(dish.category)) || null}
              alt=""
              className="w-10 h-10 shrink-0 rounded-lg object-cover bg-zinc-100"
              iconClassName="w-4 h-4"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <FoodMark item={dish} />
                <h4 className="text-xs font-semibold text-zinc-900 truncate">{dish.name}</h4>
              </div>
              <p className="mt-0.5 text-xs text-zinc-600 truncate">
                <span className="font-semibold text-zinc-900">{formatCurrency(dish.price)}</span>
                {dish.reason && <span className="text-zinc-400"> · {dish.reason}</span>}
              </p>
            </div>
            <DishAddButton item={dish} compact source="suggestion" />
          </article>
        ))}
      </div>
    </section>
  );
}

export default MealSuggestions;
