import React, { useState } from 'react';
import { Plus, Minus, X } from 'lucide-react';
import { formatCurrency } from '@/shared/utils/formatters';
import { useUserCart } from '../context/UserCartContext';
import { FoodImage } from './FoodImage';

export function FoodCard({ item, displayMode = 'menu' }) {
  // displayMode: 'popular' (icon button +) or 'menu' (pill "Add" / "- 1 +")
  const { addToCart, updateQuantity, getItemQuantity, getDishLines } = useUserCart();
  const [pickingSize, setPickingSize] = useState(false);
  const hasSizes = (item.variants || []).length > 0;
  const sizeLines = hasSizes ? getDishLines(item.id).filter((l) => l.variantId) : [];
  const quantity = hasSizes ? sizeLines.reduce((n, l) => n + l.quantity, 0) : getItemQuantity(item.id);

  const addSize = (size) => {
    addToCart(
      { ...item, id: `${item.id}::${size.id}`, itemId: item.id, variantId: size.id, name: `${item.name} (${size.name})`, price: size.price },
      1
    );
    setPickingSize(false);
  };

  const handleAdd = (e) => {
    e.stopPropagation();
    if (hasSizes) setPickingSize(true);
    else addToCart(item, 1);
  };

  const handleIncrement = (e) => {
    e.stopPropagation();
    if (hasSizes) setPickingSize(true);
    else updateQuantity(item.id, quantity + 1);
  };

  const handleDecrement = (e) => {
    e.stopPropagation();
    if (hasSizes) {
      const last = sizeLines[sizeLines.length - 1];
      if (last) updateQuantity(last.id, last.quantity - 1);
    } else {
      updateQuantity(item.id, quantity - 1);
    }
  };

  return (
    <div className="bg-white border border-zinc-200/70 rounded-2xl p-3 flex items-center justify-between gap-3 shadow-2xs hover:border-zinc-300 transition-all">
      {/* Food Visual Thumbnail */}
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        <FoodImage
          src={item.imageUrl}
          alt={item.name}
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
            {item.prepTime && (
              <span className="text-[10px] text-zinc-500 font-medium bg-zinc-100 px-1.5 py-0.5 rounded-md flex items-center gap-1">
                <span>⏱</span>
                <span>{item.prepTime}</span>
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

      {pickingSize && (
        <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label={`Choose a size for ${item.name}`}>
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
    </div>
  );
}

export default FoodCard;
