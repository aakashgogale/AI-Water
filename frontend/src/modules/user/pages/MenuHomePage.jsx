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
import { useStorefrontConfig } from '@/shared/services/storefrontConfig';

export function MenuHomePage() {
  const navigate = useNavigate();
  const { session, toggleDietaryPreference } = useUserSession();
  const { config } = useStorefrontConfig();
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
        {/* Dynamic Top Announcement Ticker */}
        {config.announcement?.enabled && config.sections?.showAnnouncementTicker && (
          <div className="bg-amber-400 text-zinc-950 px-4 py-2 text-xs font-bold flex items-center justify-between shadow-xs select-none">
            <div className="flex items-center gap-2 truncate">
              <span className="bg-zinc-950 text-amber-400 text-[9px] font-black uppercase px-1.5 py-0.5 rounded tracking-wider">
                {config.announcement.badge || 'FLASH OFFER'}
              </span>
              <span className="truncate text-[11px] font-semibold">{config.announcement.text}</span>
            </div>
          </div>
        )}

        {/* Full-bleed Top Hero Banner with curved bottom and generated food offer */}
        {config.sections?.showHeroBanner !== false && (
          <FestivalHeroBanner
            onSearch={handleSearch}
            onToggleVegMode={handleToggleVegMode}
            isVegMode={isVegMode}
          />
        )}

        {/* Content Body with bottom clearance for fixed BottomNav */}
        <div className="p-5 sm:p-7 pt-4 pb-24 space-y-6 flex-1">
          {/* Circular Category Dish Carousel (Bhelpuri, Burger, Chaap, Chatpati Chat) */}
          {config.sections?.showCategoryBubbles !== false && (
            <section className="space-y-1">
              <CategoryIcons />
            </section>
          )}

          {/* Section: Today's Special */}
          {config.sections?.showSpecialCombo !== false && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-zinc-900 tracking-tight">
                    Today's Special
                  </h3>
                  {config.specialCombo?.badge && (
                    <span className="text-[10px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                      {config.specialCombo.badge}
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

              {loading && !config.specialCombo ? (
                <Skeleton className="h-24 rounded-2xl" />
              ) : (
                <SpecialComboCard combo={config.specialCombo || combo} />
              )}
            </section>
          )}

          {/* Section: Popular Items */}
          {config.sections?.showPopularItems !== false && (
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
          )}
        </div>

        {/* Bottom Navigation seamlessly inside the mobile card */}
        <BottomNav />
      </div>
    </div>
  );
}

export default MenuHomePage;
