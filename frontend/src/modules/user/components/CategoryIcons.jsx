import React from 'react';
import { useNavigate } from 'react-router-dom';
import { FoodImage } from './FoodImage';

/** Circular category shortcuts built from the restaurant's own categories. */
export function CategoryIcons({ categories = [] }) {
  const navigate = useNavigate();

  if (categories.length === 0) return null;

  return (
    <div className="w-full space-y-2">
      <div className="flex items-start gap-3.5 sm:gap-5 overflow-x-auto no-scrollbar scroll-smooth py-2 px-0.5">
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => navigate(`/user/menu?category=${encodeURIComponent(cat.id)}`)}
            className="flex flex-col items-center shrink-0 group focus:outline-none cursor-pointer max-w-24"
          >
            <div className="w-20 h-20 sm:w-22 sm:h-22 rounded-full overflow-hidden bg-white shadow-md border-2 border-white ring-1 ring-zinc-200/80 relative flex items-center justify-center transition-all duration-300 group-hover:scale-105 group-hover:shadow-lg group-active:scale-95">
              <FoodImage
                src={cat.image}
                alt={cat.label}
                className="w-full h-full object-cover object-center"
                iconClassName="w-7 h-7"
              />
            </div>
            <span className="text-xs sm:text-[13px] font-bold text-zinc-800 tracking-tight mt-2 text-center leading-tight group-hover:text-amber-600 transition-colors line-clamp-2">
              {cat.label}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export default CategoryIcons;
