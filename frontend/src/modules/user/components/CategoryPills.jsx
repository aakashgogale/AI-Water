import React from 'react';
import { MENU_CATEGORIES } from '@/shared/constants';
import { useStorefrontConfig } from '@/shared/services/storefrontConfig';
import { cn } from '@/shared/utils/helpers';

export function CategoryPills({ activeCategory, onSelectCategory, categories: propCategories }) {
  const { config } = useStorefrontConfig();

  const categories =
    propCategories ||
    (config.categories && config.categories.length > 0
      ? config.categories.filter((c) => c.isVisible !== false)
      : MENU_CATEGORIES);

  return (
    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
      {categories.map((cat) => {
        const isActive = activeCategory === cat.id;
        return (
          <button
            key={cat.id}
            type="button"
            onClick={() => onSelectCategory(cat.id)}
            className={cn(
              'px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all duration-150 border cursor-pointer',
              isActive
                ? 'bg-zinc-950 text-white border-zinc-950 shadow-xs'
                : 'bg-zinc-100/80 text-zinc-700 border-zinc-200/70 hover:bg-zinc-200/70'
            )}
          >
            {cat.label}
          </button>
        );
      })}
    </div>
  );
}

export default CategoryPills;

