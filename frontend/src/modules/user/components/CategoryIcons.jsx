import React from 'react';
import { useNavigate } from 'react-router-dom';
import { MENU_CATEGORIES } from '@/shared/constants';
import { useStorefrontConfig } from '@/shared/services/storefrontConfig';

export function CategoryIcons() {
  const navigate = useNavigate();
  const { config } = useStorefrontConfig();

  const categories =
    config.categories && config.categories.length > 0
      ? config.categories.filter((c) => c.isVisible !== false)
      : MENU_CATEGORIES;

  const handleCategoryClick = (categoryId) => {
    navigate(`/user/menu?category=${categoryId}`);
  };

  return (
    <div className="w-full space-y-2">
      {/* Horizontal Scrollable Category Circles */}
      <div className="flex items-start gap-3.5 sm:gap-5 overflow-x-auto no-scrollbar scroll-smooth py-2 px-0.5">
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => handleCategoryClick(cat.id)}
            className="flex flex-col items-center shrink-0 group focus:outline-none cursor-pointer"
          >
            {/* Circular Food Image Avatar */}
            <div className="w-20 h-20 sm:w-22 sm:h-22 rounded-full overflow-hidden bg-white shadow-md border-2 border-white ring-1 ring-zinc-200/80 relative flex items-center justify-center transition-all duration-300 group-hover:scale-105 group-hover:shadow-lg group-active:scale-95">
              <img
                src={cat.image}
                alt={cat.label}
                className="w-full h-full object-cover object-center transform transition-transform duration-500 group-hover:scale-110"
                loading="lazy"
                onError={(e) => {
                  // Fallback to local food feast image if network image fails
                  if (!e.target.src.includes('food_feast_promo_banner.jpg')) {
                    e.target.src = '/assets/food_feast_promo_banner.jpg';
                  }
                }}
              />
            </div>

            {/* Category Title */}
            <span className="text-xs sm:text-[13px] font-bold text-zinc-800 tracking-tight mt-2 whitespace-nowrap text-center group-hover:text-amber-600 transition-colors">
              {cat.label}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export default CategoryIcons;
