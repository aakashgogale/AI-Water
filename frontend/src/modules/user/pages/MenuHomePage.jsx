import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FestivalHeroBanner } from '../components/FestivalHeroBanner';
import { CategoryIcons } from '../components/CategoryIcons';
import { SpecialComboCard } from '../components/SpecialComboCard';
import { FoodCard } from '../components/FoodCard';
import { BottomNav } from '../components/BottomNav';
import { userApiService } from '../services/userApiService';
import { Skeleton } from '@/shared/components/Skeleton';
import { useUserSession } from '../context/UserSessionContext';

export function MenuHomePage() {
  const navigate = useNavigate();
  const { session, toggleDietaryPreference } = useUserSession();
  const [popularItems, setPopularItems] = useState([]);
  const [combo, setCombo] = useState(null);
  const [loading, setLoading] = useState(true);

  // Check if veg only preference is currently active
  const isVegMode = session.dietaryPreferences?.includes('veg_only') ?? false;

  useEffect(() => {
    Promise.all([userApiService.getPopularItems(), userApiService.getSpecialCombo()])
      .then(([popular, special]) => {
        setPopularItems(popular);
        setCombo(special);
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSearch = (query) => {
    if (query && query.trim()) {
      navigate(`/user/menu?search=${encodeURIComponent(query.trim())}`);
    }
  };

  const handleToggleVegMode = () => {
    toggleDietaryPreference('veg_only');
  };

  // Filter items based on Veg Mode
  const displayedItems = isVegMode
    ? popularItems.filter((item) => item.isVeg)
    : popularItems;

  return (
    <div className="min-h-screen bg-zinc-100 sm:bg-zinc-200/60 flex justify-center items-start sm:p-4 md:p-6 transition-colors">
      {/* Mobile Card Container: Edge-to-edge on mobile, sleek elevated card on desktop */}
      <div className="w-full max-w-md bg-white min-h-screen sm:min-h-0 sm:rounded-3xl sm:border sm:border-zinc-200/80 sm:shadow-xl flex flex-col relative overflow-hidden">
        {/* Full-bleed Top Hero Banner with curved bottom and generated food offer */}
        <FestivalHeroBanner
          onSearch={handleSearch}
          onToggleVegMode={handleToggleVegMode}
          isVegMode={isVegMode}
        />

        {/* Content Body with bottom clearance for fixed BottomNav */}
        <div className="p-5 sm:p-7 pt-4 pb-24 space-y-6 flex-1">
          {/* Circular Category Dish Carousel (Bhelpuri, Burger, Chaap, Chatpati Chat) */}
          <section className="space-y-1">
            <CategoryIcons />
          </section>

          {/* Section: Today's Special */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-zinc-900 tracking-tight">
                Today's Special
              </h3>
              <Link
                to="/user/menu"
                className="text-xs font-semibold text-zinc-500 hover:text-zinc-900 transition-colors"
              >
                View all
              </Link>
            </div>

            {loading || !combo ? (
              <Skeleton className="h-24 rounded-2xl" />
            ) : (
              <SpecialComboCard combo={combo} />
            )}
          </section>

          {/* Section: Popular Items */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-zinc-900 tracking-tight">
                  Popular Items
                </h3>
                {isVegMode && (
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                    Veg Only
                  </span>
                )}
              </div>
              <Link
                to="/user/menu"
                className="text-xs font-semibold text-zinc-500 hover:text-zinc-900 transition-colors"
              >
                View all
              </Link>
            </div>

            {loading ? (
              <div className="space-y-2.5">
                <Skeleton className="h-20 rounded-2xl" />
                <Skeleton className="h-20 rounded-2xl" />
                <Skeleton className="h-20 rounded-2xl" />
                <Skeleton className="h-20 rounded-2xl" />
              </div>
            ) : (
              <div className="space-y-2.5">
                {displayedItems.slice(0, 8).map((item) => (
                  <FoodCard key={item.id} item={item} displayMode="popular" />
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Bottom Navigation seamlessly inside the mobile card */}
        <BottomNav />
      </div>
    </div>
  );
}

export default MenuHomePage;
