import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import { FestivalHeroBanner } from '../components/FestivalHeroBanner';
import { CategoryIcons } from '../components/CategoryIcons';
import { FeatureCard, FeatureRail, FoodCard } from '../components/FoodCard';
import { BottomNav } from '../components/BottomNav';
import { CartBar } from '../components/CartBar';
import { LiveOrderTracker } from '../components/LiveOrderTracker';
import { RatePrompt } from '../components/RatePrompt';
import { useFavourites, usualsFrom } from '../lib/favourites';
import { WifiCard } from '../components/WifiCard';
import { GroupOrderBanner } from '../components/GroupOrderBanner';
import { useUserCart } from '../context/UserCartContext';
import { userApiService, describeDeal, fetchPublicMenu, foodTypeOf, trackVisit } from '../services/userApiService';
import { Skeleton } from '@/shared/components/Skeleton';
import { EmptyState } from '@/shared/components/EmptyState';
import { useUserSession } from '../context/UserSessionContext';

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

export function MenuHomePage() {
  const navigate = useNavigate();
  const { session, updateSession, toggleDietaryPreference } = useUserSession();
  const { cartCount } = useUserCart();
  const favourites = useFavourites();
  // A menu already loaded (e.g. on the Menu tab) is drawn at once and refreshed quietly below.
  const [menu, setMenu] = useState(() => (session.isPreview ? null : userApiService.peekMenuOverview()));
  const [loading, setLoading] = useState(() => !menu);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const isVegMode = session.dietaryPreferences?.includes('veg_only') ?? false;

  useEffect(() => {
    if (!session.isPreview) trackVisit('menu_view');
  }, []);

  useEffect(() => {
    let active = true;
    if (!menu) setLoading(true);
    setLoadError('');
    // The panel's Storefront preview loads that restaurant's live menu without the diner's cache or session.
    (session.isPreview ? fetchPublicMenu(session.cafeId) : userApiService.getMenuOverview())
      .then((data) => {
        if (!active) return;
        setMenu(data);
        if (data.cafeName && data.cafeName !== session.cafeName) updateSession({ cafeName: data.cafeName });
        if (data.storefront) updateSession({ storefront: data.storefront, cafeTagline: data.tagline || session.cafeTagline });
      })
      .catch((err) => active && setLoadError(err.message || 'Could not load the menu.'))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const handleSearch = (query) => {
    if (query && query.trim()) navigate(`/user/menu?search=${encodeURIComponent(query.trim())}`);
  };

  // Look and sections come from the restaurant's Storefront settings (the unsaved draft in the panel preview).
  const storefront = session.isPreview ? session.storefront : menu?.storefront || session.storefront || null;
  const tagline = session.isPreview ? session.cafeTagline : menu?.tagline || session.cafeTagline || '';
  const showSpecials = storefront?.show_specials !== false;
  const showCategories = storefront?.show_categories !== false;
  const items = menu?.items ?? [];
  const deals = menu?.deals ?? [];
  const announcement = storefront?.announcement || (deals.length > 0 ? describeDeal(deals[0]) : '');
  const visible = isVegMode ? items.filter((item) => foodTypeOf(item) === 'veg') : items;
  // Today's specials when the restaurant marked some for today; otherwise its recommended dishes.
  const todaysSpecials = visible.filter((item) => item.isSpecialToday);
  const hasTodaysSpecials = todaysSpecials.length > 0;
  const specials = showSpecials ? (hasTodaysSpecials ? todaysSpecials : visible.filter((item) => item.isPopular)) : [];
  const specialIds = new Set(specials.map((i) => i.id));
  // Combos get their own row (biggest saving first), so guests see the meal deals before the single dishes.
  const combos = visible
    .filter((item) => item.isCombo && !specialIds.has(item.id))
    .sort((a, b) => (b.combo?.savings || 0) - (a.combo?.savings || 0))
    .slice(0, 10);
  const comboIds = new Set(combos.map((i) => i.id));
  const fromMenu = visible.filter((item) => !specialIds.has(item.id) && !comboIds.has(item.id)).slice(0, 8);
  // Your usuals: the dishes you hearted, then what you order most here (in Veg Mode, only veg ones).
  const usuals = session.isPreview ? [] : usualsFrom(visible, favourites, 4);
  // Only sections with something to show (in Veg Mode, a section of only non-veg dishes is left out).
  const categories = (menu?.categories ?? []).filter((c) => visible.some((i) => norm(i.category) === norm(c.label)));
  const cafeName = menu?.cafeName || session.cafeName || '';

  const sectionHeader = (title, extra) => (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-bold text-zinc-900 tracking-tight">{title}</h3>
        {extra}
      </div>
      <Link to="/user/menu" className="text-xs font-semibold text-zinc-500 hover:text-zinc-900 transition-colors">
        View all
      </Link>
    </div>
  );

  const vegBadge = isVegMode && (
    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
      Veg Only
    </span>
  );

  return (
    <div className="min-h-dvh bg-zinc-100 sm:bg-zinc-200/60 flex justify-center items-start transition-colors">
      <div className="w-full max-w-md bg-white min-h-dvh sm:border-x sm:border-zinc-200/80 sm:shadow-xl flex flex-col relative overflow-hidden">
        {announcement && (
          <div className="bg-diner text-diner-fg px-4 py-2 text-xs font-bold flex items-center gap-2 shadow-xs select-none">
            <span className="bg-diner-fg text-diner text-[9px] font-black uppercase px-1.5 py-0.5 rounded tracking-wider shrink-0">
              {storefront?.announcement ? 'News' : 'Offer'}
            </span>
            <span className="truncate text-[11px] font-semibold">{announcement}</span>
          </div>
        )}

        <FestivalHeroBanner
          deals={deals}
          cafeName={cafeName}
          tagline={tagline}
          storefront={storefront}
          menuItems={visible}
          categories={categories}
          onSearch={handleSearch}
          onToggleVegMode={() => toggleDietaryPreference('veg_only')}
          isVegMode={isVegMode}
        />

        <div className={`p-5 sm:p-7 pt-4 space-y-6 flex-1 ${cartCount > 0 ? 'pb-44' : 'pb-24'}`}>
          {menu && menu.isAcceptingOrders === false && (
            <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] font-semibold text-amber-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{menu.orderingMessage || 'This restaurant is not accepting new orders right now.'} You can still browse the menu.</span>
            </div>
          )}

          <WifiCard storefront={storefront} />

          <GroupOrderBanner hideWhenSolo />

          {showCategories && categories.length > 0 && (
            <section className="space-y-1">
              <CategoryIcons categories={categories} />
            </section>
          )}

          {loading ? (
            <div className="space-y-2.5">
              <Skeleton className="h-20 rounded-2xl" />
              <Skeleton className="h-20 rounded-2xl" />
              <Skeleton className="h-20 rounded-2xl" />
            </div>
          ) : loadError ? (
            <div className="space-y-3">
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700">
                {loadError}
              </p>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="text-xs font-bold text-zinc-900 underline cursor-pointer"
              >
                Try again
              </button>
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              title="The menu is being set up"
              description="This restaurant has not published any dishes yet. Please check back soon or ask the staff."
            />
          ) : (
            <>
              {!session.isPreview && <RatePrompt />}

              {usuals.length > 0 && (
                <section className="space-y-2.5" aria-label="Your usuals">
                  <div className="flex items-baseline justify-between">
                    <h3 className="text-sm font-bold text-zinc-900 tracking-tight">Your usuals</h3>
                    <span className="text-[11px] text-zinc-400">Favourites and what you order most</span>
                  </div>
                  <div className="space-y-2.5">
                    {usuals.map((item) => (
                      <FoodCard key={`usual-${item.id}`} item={item} />
                    ))}
                  </div>
                </section>
              )}

              {specials.length > 0 && (
                <section className="space-y-2.5">
                  {sectionHeader(hasTodaysSpecials ? "Today's Special" : 'Recommended', vegBadge)}
                  {/* Side by side: every special fits in one swipeable row instead of a long list. */}
                  <FeatureRail label={hasTodaysSpecials ? "Today's special" : 'Recommended'}>
                    {specials.slice(0, 12).map((item) => (
                      <FeatureCard key={item.id} item={item} hideSpecialBadge={hasTodaysSpecials} />
                    ))}
                  </FeatureRail>
                </section>
              )}

              {combos.length > 0 && (
                <section className="space-y-2.5" aria-label="Combos">
                  {sectionHeader('Combos & meal deals', specials.length === 0 ? vegBadge : null)}
                  <FeatureRail label="Combos and meal deals">
                    {combos.map((item) => (
                      <FeatureCard key={item.id} item={item} />
                    ))}
                  </FeatureRail>
                </section>
              )}

              {fromMenu.length > 0 && (
                <section className="space-y-2.5">
                  {sectionHeader('From the Menu', specials.length === 0 ? vegBadge : null)}
                  <div className="space-y-2.5">
                    {fromMenu.map((item) => (
                      <FoodCard key={item.id} item={item} />
                    ))}
                  </div>
                </section>
              )}

              {specials.length === 0 && combos.length === 0 && fromMenu.length === 0 && (
                <EmptyState
                  title="No veg dishes to show"
                  description="Turn off Veg Mode to see the full menu."
                  actionLabel="Show everything"
                  onAction={() => toggleDietaryPreference('veg_only')}
                />
              )}
            </>
          )}
        </div>

        <LiveOrderTracker />
        <CartBar />
        <BottomNav />
      </div>
    </div>
  );
}

export default MenuHomePage;
