import React from 'react';
import { X, Minus, Plus } from 'lucide-react';
import { formatCurrency } from '@/shared/utils/formatters';
import { FoodImage } from './FoodImage';

export function CartItemRow({ item, onUpdateQuantity, onRemove }) {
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
          {/* Add-ons and a kitchen note, e.g. from the AI waiter ("extra cheese · less spicy") */}
          {(item.addOns?.length > 0 || item.note) && (
            <p className="text-[11px] text-zinc-500 truncate">{[...(item.addOns || []), item.note].filter(Boolean).join(' · ')}</p>
          )}
          <span className="text-xs font-black text-zinc-950 block mt-1">
            {formatCurrency(item.price)}
          </span>
        </div>
      </div>

      {/* Right Controls: Remove X & Stepper */}
      <div className="flex flex-col items-end justify-between h-16 py-0.5 shrink-0">
        <button
          type="button"
          onClick={() => onRemove(item.id)}
          aria-label={`Remove ${item.name}`}
          className="text-zinc-400 hover:text-zinc-700 p-0.5 rounded transition"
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
      </div>
    </div>
  );
}

export default CartItemRow;

