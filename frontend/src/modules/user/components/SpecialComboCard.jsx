import React, { useState } from 'react';
import { ChevronRight, Plus, Check } from 'lucide-react';
import { formatCurrency } from '@/shared/utils/formatters';
import { Badge } from '@/shared/components/Badge';
import { useUserCart } from '../context/UserCartContext';

export function SpecialComboCard({ combo }) {
  const { addToCart } = useUserCart();
  const [added, setAdded] = useState(false);

  const handleAdd = (e) => {
    e.stopPropagation();
    addToCart(combo, 1);
    setAdded(true);
    setTimeout(() => setAdded(false), 1500);
  };

  return (
    <div
      onClick={handleAdd}
      className="bg-white border border-zinc-200/80 rounded-2xl p-3 flex items-center justify-between gap-3 shadow-2xs hover:border-zinc-300 transition-all cursor-pointer group"
    >
      <div className="flex items-center gap-3.5 min-w-0">
        <img
          src={combo.imageUrl}
          alt={combo.name}
          className="w-16 h-16 object-cover rounded-xl bg-zinc-100 shrink-0 group-hover:scale-105 transition-transform duration-200"
        />

        <div className="min-w-0">
          <h4 className="text-sm font-bold text-zinc-900 tracking-tight truncate">
            {combo.name}
          </h4>
          <p className="text-[11px] text-zinc-500 truncate mt-0.5">
            {combo.description}
          </p>

          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
            <span className="text-sm font-black text-zinc-950">
              {formatCurrency(combo.price)}
            </span>
            {combo.originalPrice && (
              <span className="text-xs text-zinc-400 line-through">
                {formatCurrency(combo.originalPrice)}
              </span>
            )}
            {combo.discountPercent && (
              <Badge variant="discount" className="text-[10px] px-1.5 py-0">
                Save {combo.discountPercent}%
              </Badge>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={handleAdd}
          className="w-8 h-8 rounded-full bg-zinc-100 hover:bg-zinc-900 hover:text-white text-zinc-800 flex items-center justify-center transition-colors"
        >
          {added ? <Check className="w-4 h-4 text-emerald-600" /> : <Plus className="w-4 h-4" />}
        </button>
        <ChevronRight className="w-4 h-4 text-zinc-400" />
      </div>
    </div>
  );
}

export default SpecialComboCard;

