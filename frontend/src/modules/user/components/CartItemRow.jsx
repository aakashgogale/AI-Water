import React from 'react';
import { X, Minus, Plus, Lock } from 'lucide-react';
import { formatCurrency } from '@/shared/utils/formatters';
import { FoodImage } from './FoodImage';

export function CartItemRow({
  item,
  onUpdateQuantity,
  onRemove,
  canEdit = true,
  addedByLabel = null,
  badgeClass = 'bg-zinc-100 text-zinc-700 border-zinc-200',
}) {
  return (
    <div className="bg-white rounded-2xl p-3 border border-zinc-200/70 shadow-2xs flex items-center justify-between gap-3">
      {/* Thumbnail + Details */}
      <div className="flex items-center gap-3 min-w-0">
        <FoodImage
          src={item.imageUrl}
          alt={item.name}
          className="w-16 h-16 object-cover rounded-xl bg-zinc-100 shrink-0"
        />

        <div className="min-w-0">
          <h4 className="text-sm font-bold text-zinc-900 tracking-tight truncate">
            {item.name}
          </h4>
          {/* A combo's dishes ("Burger + Fries + Coke") */}
          {item.comboParts?.length > 0 && (
            <p className="text-[11px] font-medium text-amber-700 line-clamp-2">{item.comboParts.join(' + ')}</p>
          )}
          {/* Add-ons and a kitchen note, e.g. from the AI waiter ("extra cheese · less spicy") */}
          {(item.addOns?.length > 0 || item.note) && (
            <p className="text-[11px] text-zinc-500 truncate">{[...(item.addOns || []), item.note].filter(Boolean).join(' · ')}</p>
          )}
          <div className="flex items-center gap-1.5 flex-wrap mt-1">
            <span className="text-xs font-black text-zinc-950">
              {formatCurrency(item.price)}
            </span>
            {addedByLabel && (
              <span className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9px] font-bold leading-none ${badgeClass}`}>
                {addedByLabel}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Right Controls: Remove X & Stepper (or read-only qty pill when locked / owned by another member) */}
      <div className="flex flex-col items-end justify-between h-16 py-0.5 shrink-0">
        {canEdit ? (
          <>
            <button
              type="button"
              onClick={() => onRemove(item.id)}
              aria-label={`Remove ${item.name}`}
              className="text-zinc-400 hover:text-zinc-700 p-0.5 rounded transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>

            {/* Stepper [ - 1 + ] */}
            <div className="flex items-center bg-zinc-100/90 border border-zinc-200/60 rounded-lg px-1.5 py-0.5 gap-2.5 text-xs font-bold text-zinc-800">
              <button
                type="button"
                onClick={() => onUpdateQuantity(item.id, item.quantity - 1)}
                aria-label="Decrease quantity"
                className="p-1 hover:text-zinc-950 cursor-pointer"
              >
                <Minus className="w-3 h-3 stroke-[2.5]" />
              </button>
              <span className="min-w-3 text-center">{item.quantity}</span>
              <button
                type="button"
                onClick={() => onUpdateQuantity(item.id, item.quantity + 1)}
                aria-label="Increase quantity"
                className="p-1 hover:text-zinc-950 cursor-pointer"
              >
                <Plus className="w-3 h-3 stroke-[2.5]" />
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="text-zinc-300 p-0.5" title="Added by another member or cart is locked">
              <Lock className="w-3 h-3" />
            </span>
            <span className="inline-flex items-center rounded-lg bg-zinc-100 border border-zinc-200/70 px-2.5 py-1 text-xs font-bold text-zinc-600 tabular-nums">
              ×{item.quantity}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

export default CartItemRow;
