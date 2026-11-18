import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { UserHeader } from '../components/UserHeader';
import { CategoryPills } from '../components/CategoryPills';
import { FoodCard } from '../components/FoodCard';
import { BottomNav } from '../components/BottomNav';
import { userApiService, foodTypeOf, trackVisit } from '../services/userApiService';
import { Skeleton } from '@/shared/components/Skeleton';
import { EmptyState } from '@/shared/components/EmptyState';
import { CartBar } from '../components/CartBar';
import { LiveOrderTracker } from '../components/LiveOrderTracker';
import { GroupOrderBanner } from '../components/GroupOrderBanner';
import { useUserSession } from '../context/UserSessionContext';

export function MenuCategoriesPage() {
  const { session, setDietaryPreference } = useUserSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const [menuCategories, setMenuCategories] = useState(() => userApiService.peekCategories() ?? []);
  const categories = menuCategories.length > 0 ? [{ id: 'all', label: 'All' }, ...menuCategories] : [];

  const initialCategory = searchParams.get('category') || 'all';
  const initialSearch = searchParams.get('search') || '';

  const [activeCategory, setActiveCategory] = useState(initialCategory);
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [searchOpen, setSearchOpen] = useState(Boolean(initialSearch));
  // Pure Veg is the guest's Veg Mode (same switch as Home and Profile), so it holds on every screen;
  // Non-Veg is just a way to browse this list.
  const vegMode = session.dietaryPreferences?.includes('veg_only') ?? false;
  const [nonVegOnly, setNonVegOnly] = useState(false);
  const vegFilter = vegMode ? 'veg' : nonVegOnly ? 'non_veg' : 'all';
  const setVegFilter = (filter) => {
    setDietaryPreference('veg_only', filter === 'veg');
    setNonVegOnly(filter === 'non_veg');
  };
  // A menu already loaded (e.g. on Home) is drawn at once, and switching categories never shows a loader.
  const [items, setItems] = useState(() => userApiService.peekMenu(initialCategory, initialSearch) ?? []);
  const [loading, setLoading] = useState(() => !userApiService.peekMenu());
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);


  useEffect(() => {
    if (!session.isPreview) trackVisit('menu_view');
  }, []);

  useEffect(() => {
    userApiService.getCategories().then(setMenuCategories).catch(() => {});
  }, [reloadKey]);

  // A link to a category this restaurant does not have falls back to the whole menu.
  useEffect(() => {
    if (menuCategories.length === 0 || activeCategory === 'all') return;
    if (!menuCategories.some((c) => c.id === activeCategory)) setActiveCategory('all');
  }, [menuCategories]);

  useEffect(() => {
    let active = true;
    const cached = userApiService.peekMenu(activeCategory, searchQuery);
    if (cached) setItems(cached);
    setLoading(!cached);
    setLoadError('');
    userApiService
      .getMenu(activeCategory, searchQuery)
      .then((data) => active && setItems(data))
      .catch((err) => {
        if (!active) return;
        setItems([]);
        setLoadError(err.message || 'Could not load the menu.');
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [activeCategory, searchQuery, reloadKey]);

  const handleSelectCategory = (categoryId) => {
    setActiveCategory(categoryId);
    setSearchQuery('');
    setSearchParams({ category: categoryId });
  };

  const currentCategoryObj = categories.find((c) => c.id === activeCategory);
  const categoryTitle = currentCategoryObj && activeCategory !== 'all' ? currentCategoryObj.label : 'Menu';

  const displayedItems = items.filter((item) => {
    if (vegFilter === 'veg') return foodTypeOf(item) === 'veg';
    if (vegFilter === 'non_veg') return foodTypeOf(item) !== 'veg'; // non-veg and egg dishes
    return true;
  });

  return (
    <div className="min-h-dvh bg-zinc-100 sm:bg-zinc-200/60 flex justify-center items-start transition-colors">
      <div className="w-full max-w-md bg-white min-h-dvh sm:border-x sm:border-zinc-200/80 sm:shadow-xl flex flex-col p-5 sm:p-7 pb-36 relative overflow-hidden">
        
        {/* Top Header */}
        <UserHeader
          variant="menu"
          title="Menu"
          onSearchClick={() => setSearchOpen(!searchOpen)}
        />

        <div className="empty:hidden mt-1 mb-2">
          <GroupOrderBanner hideWhenSolo />
        </div>

        {/* Toggled Search Input */}
        {searchOpen && (
          <div className="relative my-2 animate-in fade-in duration-150">
            <input
              type="text"
              autoFocus
              placeholder="Search in menu..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-zinc-50 border border-zinc-200 rounded-xl pl-9 pr-8 py-2 text-xs text-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900"
            />
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-zinc-400" />
            <button
              type="button"
              onClick={() => {
                setSearchOpen(false);
                setSearchQuery('');
              }}
              className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-zinc-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Horizontal Category Tabs */}
        <div className="py-2">
          <CategoryPills
            activeCategory={activeCategory}
            onSelectCategory={handleSelectCategory}
            categories={categories}
          />
        </div>

        {/* 1-Click Dietary Filter: All | 🟢 Pure Veg | 🔴 Non-Veg */}
        <div className="flex items-center gap-2 py-1 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setVegFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              vegFilter === 'all'
                ? 'bg-zinc-900 text-white shadow-xs'
                : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
            }`}
          >
            All Items
          </button>
          <button
            type="button"
            onClick={() => setVegFilter('veg')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
              vegFilter === 'veg'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>Pure Veg</span>
          </button>
          <button
            type="button"
            onClick={() => setVegFilter('non_veg')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
              vegFilter === 'non_veg'
                ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                : 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-rose-400" />
            <span>Non-Veg</span>
          </button>
        </div>

        {/* Category Title Heading */}
        <div className="pt-2 pb-2 flex items-center justify-between">
          <h2 className="text-base font-bold text-zinc-900 tracking-tight">
            {searchQuery ? `Search: "${searchQuery}"` : categoryTitle}
          </h2>
          <span className="text-[11px] font-semibold text-zinc-400">
            {displayedItems.length} items
          </span>
        </div>

        {/* Food Items Vertical Stack */}
        <div className="space-y-3 flex-1">
          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, idx) => (
                <Skeleton key={idx} className="h-20 rounded-2xl" />
              ))}
            </div>
          ) : loadError ? (
            <EmptyState
              title="Menu unavailable"
              description={loadError}
              actionLabel="Try again"
              onAction={() => setReloadKey((k) => k + 1)}
            />
          ) : displayedItems.length === 0 ? (
            <EmptyState
              title="No items found"
              description={vegFilter !== 'all' ? `No ${vegFilter === 'veg' ? 'pure veg' : 'non-veg'} items in this category.` : "Try selecting a different category or clearing your search."}
              actionLabel="Show All Items"
              onAction={() => {
                setVegFilter('all');
                handleSelectCategory('all');
              }}
            />
          ) : (
            displayedItems.map((item) => (
              <FoodCard key={item.id} item={item} />
            ))
          )}
        </div>

        <LiveOrderTracker />

        {/* Fixed Bottom Navigation Footer */}
        <BottomNav />
      </div>

      <CartBar />
    </div>
  );
}

export default MenuCategoriesPage;
