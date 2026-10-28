import React, { useState, useEffect } from 'react';
import { Plus, Minus } from 'lucide-react';
import { formatCurrency } from '@/shared/utils/formatters';
import { useUserCart } from '../context/UserCartContext';
import { useStorefrontConfig } from '@/shared/services/storefrontConfig';

export function FoodCard({ item, displayMode = 'menu' }) {
  // displayMode: 'popular' (icon button +) or 'menu' (pill "Add" / "- 1 +")
  const { addToCart, updateQuantity, getItemQuantity } = useUserCart();
  const { config } = useStorefrontConfig();
  const quantity = getItemQuantity(item.id);
  const [imgSrc, setImgSrc] = useState(item.imageUrl);

  useEffect(() => {
    setImgSrc(item.imageUrl);
  }, [item.imageUrl]);

  const handleAdd = (e) => {
    e.stopPropagation();
    addToCart(item, 1);
  };

  const handleIncrement = (e) => {
    e.stopPropagation();
    updateQuantity(item.id, quantity + 1);
  };

  const handleDecrement = (e) => {
    e.stopPropagation();
    updateQuantity(item.id, quantity - 1);
  };

  const handleImageError = () => {
    if (item.category === 'burgers') {
      setImgSrc('/assets/categories/burger.jpg');
    } else if (item.category === 'bhelpuri') {
      setImgSrc('/assets/categories/bhelpuri.jpg');
    } else if (item.category === 'chaap') {
      setImgSrc('/assets/categories/chaap.jpg');
    } else if (item.category === 'chatpati-chat') {
      setImgSrc('/assets/categories/chatpati_chat.jpg');
    } else {
      setImgSrc('/assets/food_feast_promo_banner.jpg');
    }
  };

  return (
    <div className="bg-white border border-zinc-200/70 rounded-2xl p-3 flex items-center justify-between gap-3 shadow-2xs hover:border-zinc-300 transition-all">
      {/* Food Visual Thumbnail */}
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        <img
          src={imgSrc || '/assets/categories/burger.jpg'}
          alt={item.name}
          onError={handleImageError}
          className="w-16 h-16 sm:w-18 sm:h-18 object-cover rounded-xl bg-zinc-100 shrink-0 shadow-2xs"
        />

        {/* Item Info */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {/* Veg / Non-Veg Badge */}
            <span
              className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center shrink-0 ${
                item.isVeg !== false
                  ? 'border-emerald-600 bg-emerald-50'
                  : 'border-rose-600 bg-rose-50'
              }`}
              title={item.isVeg !== false ? 'Pure Veg' : 'Non-Veg'}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  item.isVeg !== false ? 'bg-emerald-600' : 'bg-rose-600'
                }`}
              />
            </span>
            <h4 className="text-sm font-bold text-zinc-900 tracking-tight truncate">
              {item.name}
            </h4>
          </div>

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
            {/* Prep Time Tag */}
            {config.sections?.showPrepTimes !== false && (
              <span className="text-[10px] text-zinc-500 font-medium bg-zinc-100 px-1.5 py-0.5 rounded-md flex items-center gap-1">
                <span>⏱</span>
                <span>{item.prepTime || '12-15m'}</span>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Action Button: '+' icon or 'Add' pill / Stepper */}
      <div className="shrink-0">
        {displayMode === 'popular' ? (
          quantity > 0 ? (
            <div className="flex items-center bg-zinc-900 text-white rounded-xl px-2 py-1 gap-2 text-xs font-bold">
              <button onClick={handleDecrement} className="p-0.5 hover:text-zinc-300 cursor-pointer">
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="min-w-3 text-center">{quantity}</span>
              <button onClick={handleIncrement} className="p-0.5 hover:text-zinc-300 cursor-pointer">
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleAdd}
              aria-label={`Add ${item.name}`}
              className="w-9 h-9 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white flex items-center justify-center transition-colors shadow-xs active:scale-95 cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
            </button>
          )
        ) : (
          /* displayMode === 'menu' (Matches Screen 3) */
          quantity > 0 ? (
            <div className="flex items-center bg-zinc-900 text-white rounded-full px-2.5 py-1 gap-2 text-xs font-bold shadow-xs">
              <button onClick={handleDecrement} className="p-0.5 hover:text-zinc-300 cursor-pointer">
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="min-w-3.5 text-center text-xs">{quantity}</span>
              <button onClick={handleIncrement} className="p-0.5 hover:text-zinc-300 cursor-pointer">
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleAdd}
              className="px-4 py-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
            >
              Add
            </button>
          )
        )}
      </div>
    </div>
  );
}

export default FoodCard;
