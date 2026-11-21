import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, X, Clock, Sparkles } from 'lucide-react';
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
import {
  getDynamicQuickChips,
  getRecentSearches,
  addRecentSearch,
  removeRecentSearch,
  clearRecentSearches,
} from '../lib/smartSearch';

export function MenuCategoriesPage() {
  const { session, setDietaryPreference } = useUserSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const [menuCategories, setMenuCategories] = useState(() => userApiService.peekCategories() ?? []);
  const [allMenuItems, setAllMenuItems] = useState(() => userApiService.peekMenu('all', '') ?? []);
  const categories = menuCategories.length > 0 ? [{ id: 'all', label: 'All' }, ...menuCategories] : [];

  const initialCategory = searchParams.get('category') || 'all';
  const initialSearch = searchParams.get('search') || '';

  const [activeCategory, setActiveCategory] = useState(initialCategory);
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [searchOpen, setSearchOpen] = useState(Boolean(initialSearch));
  const [recentSearches, setRecentSearches] = useState(() => getRecentSearches(session?.cafeId));

  // Pure Veg is the guest's Veg Mode (same switch as Home and Profile), so it holds on every screen;
  // Non-Veg is just a way to browse this list.
  const vegMode = session.dietaryPreferences?.includes('veg_only') ?? false;
  const [nonVegOnly, setNonVegOnly] = useState(false);
  const vegFilter = session.cafeFoodType !== 'both' ? 'all' : vegMode ? 'veg' : nonVegOnly ? 'non_veg' : 'all';
  const setVegFilter = (filter) => {
    setDietaryPreference('veg_only', filter === 'veg');
    setNonVegOnly(filter === 'non_veg');
  };

  // A menu already loaded (e.g. on Home) is drawn at once, and switching categories never shows a loader.
  const initialDetail = userApiService.peekSearchMenuDetailed(initialCategory, initialSearch);
  const [items, setItems] = useState(() => initialDetail?.items ?? []);
  const [searchHint, setSearchHint] = useState(() => initialDetail?.meta?.hint ?? '');
  const [loading, setLoading] = useState(() => !initialDetail);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!session.isPreview) trackVisit('menu_view');
  }, []);

  useEffect(() => {
    setRecentSearches(getRecentSearches(session?.cafeId));
  }, [session?.cafeId]);

  // Save deep-linked ?search= query to recent searches once on arrival
  useEffect(() => {
    if (initialSearch.trim()) {
      setRecentSearches(addRecentSearch(session?.cafeId, initialSearch));
    }
  }, [initialSearch, session?.cafeId]);

  useEffect(() => {
    userApiService.getCategories().then(setMenuCategories).catch(() => {});
    userApiService.getMenu('all', '').then(setAllMenuItems).catch(() => {});
  }, [reloadKey]);

  // A link to a category this restaurant does not have falls back to the whole menu.
  useEffect(() => {
    if (menuCategories.length === 0 || activeCategory === 'all') return;
    if (!menuCategories.some((c) => c.id === activeCategory)) setActiveCategory('all');
  }, [menuCategories]);

  useEffect(() => {
    let active = true;
    const cached = userApiService.peekSearchMenuDetailed(activeCategory, searchQuery);
    if (cached) {
      setItems(cached.items);
      setSearchHint(cached.meta?.hint || '');
    }
    setLoading(!cached);
    setLoadError('');
    userApiService
      .searchMenuDetailed(activeCategory, searchQuery)
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setSearchHint(res.meta?.hint || '');
      })
      .catch((err) => {
        if (!active) return;
        setItems([]);
        setSearchHint('');
        setLoadError(err.message || 'Could not load the menu.');
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [activeCategory, searchQuery, reloadKey]);

  // Save a typed query to recent searches once the diner pauses for ~900ms and it matched at least one item
  useEffect(() => {
    const clean = searchQuery.trim();
    if (clean.length < 2 || items.length === 0) return undefined;
    const t = setTimeout(() => {
      setRecentSearches(addRecentSearch(session?.cafeId, clean));
    }, 900);
    return () => clearTimeout(t);
  }, [searchQuery, items.length, session?.cafeId]);

  const quickChips = useMemo(
    () => getDynamicQuickChips(allMenuItems, menuCategories, 6),
    [allMenuItems, menuCategories],
  );

  const applyQuickQuery = (q) => {
    const clean = String(q || '').trim();
    if (!clean) return;
    setSearchOpen(true);
    setSearchQuery(clean);
    setRecentSearches(addRecentSearch(session?.cafeId, clean));
  };

  const handleSelectCategory = (categoryId) => {
    setActiveCategory(categoryId);
    setSearchQuery('');
    setSearchHint('');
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
          onSearchClick={() => setSearchOpen((open) => !open)}
        />

        <div className="empty:hidden mt-1 mb-2">
          <GroupOrderBanner hideWhenSolo />
        </div>

        {/* Toggled Smart Search Input + Recent Searches & Dynamic Chips */}
        {searchOpen && (
          <div className="my-2 space-y-2.5 animate-in fade-in duration-150">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (searchQuery.trim()) setRecentSearches(addRecentSearch(session?.cafeId, searchQuery));
              }}
              className="relative"
            >
              <input
                type="text"
                autoFocus
                placeholder='Search dish, "thanda", "panir", "meetha"...'
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-zinc-50 border border-zinc-200 rounded-xl pl-9 pr-8 py-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-900"
              />
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-zinc-400" />
              <button
                type="button"
                onClick={() => {
                  if (searchQuery) {
                    setSearchQuery('');
                    setSearchHint('');
                  } else {
                    setSearchOpen(false);
                  }
                }}
                aria-label={searchQuery ? 'Clear search' : 'Close search'}
                className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-zinc-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </form>

            {!searchQuery.trim() && (recentSearches.length > 0 || quickChips.length > 0) && (
              <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-3 space-y-2.5">
                {recentSearches.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                        Recent searches
                      </span>
                      <button
                        type="button"
                        onClick={() => setRecentSearches(clearRecentSearches(session?.cafeId))}
                        className="text-[10px] font-semibold text-zinc-400 hover:text-zinc-700 cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {recentSearches.map((term) => (
                        <span
                          key={term}
                          className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-white pl-2.5 pr-1.5 py-1 text-[11px] font-semibold text-zinc-700"
                        >
                          <button
                            type="button"
                            onClick={() => applyQuickQuery(term)}
                            className="inline-flex items-center gap-1 hover:text-zinc-950 cursor-pointer"
                          >
                            <Clock className="w-3 h-3 text-zinc-400" />
                            <span>{term}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setRecentSearches(removeRecentSearch(session?.cafeId, term))}
                            aria-label={`Remove ${term}`}
                            className="p-0.5 text-zinc-400 hover:text-zinc-700 rounded-full cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {quickChips.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      Try searching
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {quickChips.map((chipItem) => (
                        <button
                          key={chipItem.query}
                          type="button"
                          onClick={() => applyQuickQuery(chipItem.label)}
                          className="rounded-full border border-zinc-200 bg-white hover:bg-zinc-100 px-2.5 py-1 text-[11px] font-semibold text-zinc-700 transition cursor-pointer"
                        >
                          {chipItem.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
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

        {/* 1-Click Dietary Filter: All | Pure Veg | Non-Veg (only where the kitchen serves both) */}
        {session.cafeFoodType === 'both' && (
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
        )}

        {/* Category / Search Title Heading */}
        <div className="pt-2 pb-2 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-zinc-900 tracking-tight truncate">
              {searchQuery ? `Search: "${searchQuery}"` : categoryTitle}
            </h2>
            <span className="text-[11px] font-semibold text-zinc-400 shrink-0">
              {displayedItems.length} {displayedItems.length === 1 ? 'item' : 'items'}
            </span>
          </div>
          {searchQuery && searchHint && displayedItems.length > 0 && (
            <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-500">
              <Sparkles className="w-3 h-3 text-amber-500 shrink-0" />
              <span>{searchHint}</span>
            </p>
          )}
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
            <div className="space-y-4">
              <EmptyState
                title="No items found"
                description={
                  vegFilter !== 'all'
                    ? `No ${vegFilter === 'veg' ? 'pure veg' : 'non-veg'} items matched${searchQuery ? ` "${searchQuery}"` : ' this category'}.`
                    : 'Try another word like "thanda", "meetha", or clear your search.'
                }
                actionLabel="Show All Items"
                onAction={() => {
                  setVegFilter('all');
                  handleSelectCategory('all');
                }}
              />
              {searchQuery && quickChips.length > 0 && (
                <div className="flex flex-wrap justify-center gap-1.5">
                  {quickChips.slice(0, 5).map((chipItem) => (
                    <button
                      key={chipItem.query}
                      type="button"
                      onClick={() => applyQuickQuery(chipItem.label)}
                      className="rounded-full border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-3 py-1 text-xs font-semibold text-zinc-700 cursor-pointer"
                    >
                      {chipItem.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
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
