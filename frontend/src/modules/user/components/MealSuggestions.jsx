import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { formatCurrency } from '@/shared/utils/formatters';
import { useUserCart } from '../context/UserCartContext';
import { useUserSession } from '../context/UserSessionContext';
import { userApiService } from '../services/userApiService';
import { FoodImage } from './FoodImage';
import { DishAddButton, FoodMark } from './FoodCard';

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

  if (!cartKey || visible.length === 0) return null;

  return (
    <section aria-labelledby="meal-suggestions" className="space-y-2.5">
      <div className="flex items-center gap-1.5">
        <Sparkles className="w-4 h-4 text-diner" />
        <h3 id="meal-suggestions" className="text-sm font-bold text-zinc-900">
          Complete your meal
        </h3>
      </div>
      {/* scroll-px keeps the first card off the screen edge: snapping ignores the row's own padding */}
      <div className="-mx-5 sm:-mx-7 px-5 sm:px-7 scroll-px-5 sm:scroll-px-7 flex gap-3 overflow-x-auto no-scrollbar pb-1 snap-x">
        {visible.map((dish) => (
          <article key={dish.id} className="snap-start shrink-0 w-[148px] rounded-2xl border border-zinc-200 bg-white overflow-hidden">
            <FoodImage src={dish.imageUrl} alt={dish.name} className="w-full h-24 object-cover bg-zinc-100" />
            <div className="p-2.5 space-y-2">
              <div>
                <div className="flex items-start gap-1.5 min-h-[34px]">
                  <span className="mt-0.5">
                    <FoodMark item={dish} />
                  </span>
                  <h4 className="text-xs font-semibold text-zinc-900 leading-snug line-clamp-2">{dish.name}</h4>
                </div>
                <p className="mt-1 text-[10.5px] font-medium text-amber-700 truncate" data-reason>
                  {dish.reason}
                </p>
              </div>
              <span className="block text-xs font-bold text-zinc-900">{formatCurrency(dish.price)}</span>
              <div className="flex justify-center [&>button]:w-full [&>div]:w-full">
                <DishAddButton item={dish} />
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export default MealSuggestions;
