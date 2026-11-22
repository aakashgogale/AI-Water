import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, MapPin, ShoppingBag, Search, Mic, Sparkles, Tag, Users, Clock, X, ArrowRight } from 'lucide-react';
import { Modal } from '@/shared/components/Modal';
import { formatCurrency } from '@/shared/utils/formatters';
import { useUserSession } from '../context/UserSessionContext';
import { useUserCart } from '../context/UserCartContext';
import { useGroupOrder } from '../context/GroupOrderContext';
import { getTableSession } from '../services/userApiService';
import { FoodImage } from './FoodImage';
import { DishAddButton, FoodMark } from './FoodCard';
import {
  smartSearchMenu,
  getDynamicQuickChips,
  getRecentSearches,
  addRecentSearch,
  removeRecentSearch,
  clearRecentSearches,
} from '../lib/smartSearch';

const SpeechRecognitionApi =
  typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : undefined;

const dealDetail = (deal) =>
  [deal.discountText, deal.maxDiscount ? `up to ₹${deal.maxDiscount}` : null, deal.minOrder ? `on orders of ₹${deal.minOrder}+` : null]
    .filter(Boolean)
    .join(' ');

/**
 * Top of the diner home screen. With a cover banner from the Storefront settings, only the picture is shown
 * (no text over it); tapping it opens the banner link, or the active offers when there is no link. Without a
 * banner, the restaurant's real active deals (or its name) are shown on the accent background.
 */
export function FestivalHeroBanner({
  deals = [],
  cafeName = '',
  tagline = '',
  storefront = null,
  menuItems = [],
  categories = [],
  onSearch,
  onToggleVegMode,
  isVegMode,
}) {
  const navigate = useNavigate();
  const { session } = useUserSession();
  const { cartCount, applyDealCode } = useUserCart();
  const { isInGroup, tableGroup, participants, openSheet } = useGroupOrder();
  const canUseGroup = !session?.isPreview && Boolean(getTableSession());
  const [offersOpen, setOffersOpen] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState(() => getRecentSearches(session?.cafeId));
  const [isListening, setIsListening] = useState(false);
  const [activeSlide, setActiveSlide] = useState(0);
  const searchWrapRef = useRef(null);

  useEffect(() => {
    setRecentSearches(getRecentSearches(session?.cafeId));
  }, [session?.cafeId]);

  useEffect(() => {
    if (!searchFocused) return undefined;
    const onDown = (e) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target)) {
        setSearchFocused(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setSearchFocused(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [searchFocused]);

  const quickChips = useMemo(
    () => getDynamicQuickChips(menuItems, categories, 6),
    [menuItems, categories],
  );

  const liveSearch = useMemo(() => {
    if (!searchInput.trim()) return { items: [], meta: { hint: '' } };
    return smartSearchMenu(menuItems, searchInput);
  }, [menuItems, searchInput]);

  const commitSearch = (raw) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    setRecentSearches(addRecentSearch(session?.cafeId, clean));
    setSearchFocused(false);
    if (onSearch) onSearch(clean);
  };

  useEffect(() => {
    if (deals.length <= 1) return undefined;
    const timer = setInterval(() => setActiveSlide((prev) => (prev + 1) % deals.length), 5000);
    return () => clearInterval(timer);
  }, [deals.length]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    commitSearch(searchInput);
  };

  const handleMicClick = () => {
    if (!SpeechRecognitionApi) return;
    const recognition = new SpeechRecognitionApi();
    recognition.lang = 'en-IN';
    setIsListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      setSearchInput(transcript);
      commitSearch(transcript);
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);
    recognition.start();
  };

  // Cover photo, logo and slide banners from Storefront settings
  const [brokenBanners, setBrokenBanners] = useState(() => new Set());
  useEffect(() => setBrokenBanners(new Set()), [storefront?.banners, storefront?.cover_image_url]);

  const banners = useMemo(() => {
    const list = Array.isArray(storefront?.banners) && storefront.banners.length > 0
      ? storefront.banners.filter((b) => Boolean(b?.image_url))
      : storefront?.cover_image_url
        ? [{ image_url: storefront.cover_image_url, link: storefront.banner_link || null }]
        : [];
    return list.filter((b) => !brokenBanners.has(b.image_url));
  }, [storefront?.banners, storefront?.cover_image_url, storefront?.banner_link, brokenBanners]);

  const [activeBannerSlide, setActiveBannerSlide] = useState(0);

  // Auto slide horizontally every 4 seconds when multiple banners exist
  useEffect(() => {
    if (banners.length <= 1) return undefined;
    const timer = setInterval(() => {
      setActiveBannerSlide((prev) => (prev + 1) % banners.length);
    }, 4000);
    return () => clearInterval(timer);
  }, [banners.length]);

  // Keep active index in bounds if banners change
  useEffect(() => {
    if (activeBannerSlide >= banners.length && banners.length > 0) {
      setActiveBannerSlide(0);
    }
  }, [banners.length, activeBannerSlide]);

  const bannerTouchStartX = useRef(null);
  const bannerTouchEndX = useRef(null);

  const handleBannerTouchStart = (e) => {
    bannerTouchStartX.current = e.touches[0].clientX;
  };
  const handleBannerTouchMove = (e) => {
    bannerTouchEndX.current = e.touches[0].clientX;
  };
  const handleBannerTouchEnd = () => {
    if (bannerTouchStartX.current === null || bannerTouchEndX.current === null) return;
    const diff = bannerTouchStartX.current - bannerTouchEndX.current;
    if (diff > 40) {
      // Swiped left
      setActiveBannerSlide((prev) => (prev + 1) % banners.length);
    } else if (diff < -40) {
      // Swiped right
      setActiveBannerSlide((prev) => (prev - 1 + banners.length) % banners.length);
    }
    bannerTouchStartX.current = null;
    bannerTouchEndX.current = null;
  };

  const logoUrl = storefront?.logo_url || null;

  const deal = deals.length > 0 ? deals[activeSlide % deals.length] : null;
  const detail = deal ? dealDetail(deal) : '';

  const openBanner = (link) => {
    const targetLink = link || storefront?.banner_link;
    if (targetLink?.startsWith('/')) navigate(targetLink);
    else if (targetLink) window.open(targetLink, '_blank', 'noopener,noreferrer');
    else setOffersOpen(true);
  };

  const applyOffer = (code) => {
    applyDealCode(code);
    setOffersOpen(false);
    navigate(cartCount > 0 ? '/user/cart' : '/user/menu');
  };

  // Light frosted chips read on any banner picture as well as on the dark accent header.
  const chip = 'h-9 bg-white/90 backdrop-blur-md text-zinc-900 border border-white/60 shadow-[0_4px_14px_-4px_rgba(0,0,0,0.3)]';
  const controls = (
    <div className="absolute top-0 left-0 right-0 p-3 xs:p-4 sm:p-5 flex items-center justify-between gap-2 z-20">
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={() => navigate('/user/welcome')}
          className={`${chip} w-9 shrink-0 rounded-full flex items-center justify-center hover:bg-white active:scale-95 transition cursor-pointer`}
          aria-label="Back to Table Setup"
        >
          <ChevronLeft className="w-5 h-5 stroke-[2.5]" />
        </button>

        {session.tableNumber && (
          <div className={`${chip} min-w-0 rounded-full pl-1.5 pr-2.5 xs:pr-3 flex items-center gap-1.5 xs:gap-2`}>
            <span className="w-6 h-6 shrink-0 rounded-full bg-diner text-diner-fg flex items-center justify-center">
              <MapPin className="w-3.5 h-3.5 stroke-[2.5]" />
            </span>
            <span className="text-xs font-extrabold tracking-tight whitespace-nowrap">Table {session.tableNumber}</span>
            <span className="hidden xs:inline-block w-1 h-1 shrink-0 rounded-full bg-zinc-300" aria-hidden="true" />
            <span className="hidden xs:inline-block text-[11px] font-semibold text-zinc-500 whitespace-nowrap">Dine-in</span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {canUseGroup && (
          <button
            type="button"
            onClick={() => openSheet(isInGroup ? 'manage' : tableGroup ? 'join' : 'start', tableGroup?.code)}
            className={`${chip} h-9 rounded-full px-3 flex items-center gap-1.5 hover:bg-white active:scale-95 transition cursor-pointer ${
              isInGroup || tableGroup ? 'ring-1 ring-emerald-500/50' : ''
            }`}
            aria-label={isInGroup ? `Group order, ${participants.length} people` : tableGroup ? 'Join table group order' : 'Start group order'}
          >
            {(isInGroup || tableGroup) && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" aria-hidden="true" />
            )}
            <Users className="w-4 h-4 stroke-[2.2] shrink-0" />
            <span className="text-[11px] font-extrabold tracking-tight whitespace-nowrap">
              {isInGroup ? participants.length : tableGroup ? 'Join' : 'Group'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => navigate('/user/cart')}
          className={`${chip} relative w-9 shrink-0 rounded-full flex items-center justify-center hover:bg-white active:scale-95 transition cursor-pointer`}
          aria-label={cartCount > 0 ? `Cart, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}` : 'Cart'}
        >
          <ShoppingBag className="w-[18px] h-[18px] stroke-[2.2]" />
          {cartCount > 0 && (
            <span
              key={cartCount}
              className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-diner text-diner-fg text-[10px] font-black leading-none flex items-center justify-center ring-2 ring-white motion-safe:animate-badge-pop"
            >
              {cartCount > 99 ? '99+' : cartCount}
            </span>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="w-full relative">
      {banners.length > 0 ? (
        <div
          className="relative w-full overflow-hidden bg-zinc-200 rounded-b-[3rem] shadow-lg select-none"
          onTouchStart={banners.length > 1 ? handleBannerTouchStart : undefined}
          onTouchMove={banners.length > 1 ? handleBannerTouchMove : undefined}
          onTouchEnd={banners.length > 1 ? handleBannerTouchEnd : undefined}
        >
          {banners.length === 1 ? (
            Boolean(banners[0].link || deals.length > 0) ? (
              <button
                type="button"
                onClick={() => openBanner(banners[0].link)}
                aria-label={banners[0].link ? 'Open the banner link' : 'See offers'}
                className="block w-full cursor-pointer"
              >
                <img
                  src={banners[0].image_url}
                  alt=""
                  className="block w-full aspect-[16/10] object-cover"
                  onError={() => setBrokenBanners((s) => new Set(s).add(banners[0].image_url))}
                />
              </button>
            ) : (
              <img
                src={banners[0].image_url}
                alt=""
                className="block w-full aspect-[16/10] object-cover"
                onError={() => setBrokenBanners((s) => new Set(s).add(banners[0].image_url))}
              />
            )
          ) : (
            <>
              {/* Horizontal sliding carousel */}
              <div
                className="flex transition-transform duration-500 ease-out will-change-transform"
                style={{ transform: `translateX(-${activeBannerSlide * 100}%)` }}
              >
                {banners.map((b, idx) => {
                  const tappable = Boolean(b.link || deals.length > 0);
                  return (
                    <div key={b.image_url + idx} className="w-full shrink-0 relative aspect-[16/10]">
                      {tappable ? (
                        <button
                          type="button"
                          onClick={() => openBanner(b.link)}
                          aria-label={b.link ? `Open banner ${idx + 1} link` : 'See offers'}
                          className="block size-full cursor-pointer text-left"
                        >
                          <img
                            src={b.image_url}
                            alt=""
                            className="size-full object-cover"
                            onError={() => setBrokenBanners((s) => new Set(s).add(b.image_url))}
                          />
                        </button>
                      ) : (
                        <img
                          src={b.image_url}
                          alt=""
                          className="size-full object-cover"
                          onError={() => setBrokenBanners((s) => new Set(s).add(b.image_url))}
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Dots indicator */}
              <div className="absolute bottom-3 inset-x-0 z-20 flex items-center justify-center gap-1.5 pointer-events-auto">
                {banners.map((b, idx) => (
                  <button
                    key={b.image_url + idx}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveBannerSlide(idx);
                    }}
                    className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer shadow-sm ${
                      activeBannerSlide === idx ? 'w-5 bg-white' : 'w-1.5 bg-white/50 hover:bg-white/80'
                    }`}
                    aria-label={`Go to banner ${idx + 1}`}
                  />
                ))}
              </div>
            </>
          )}

          {/* Just enough shade for the back, table and cart controls to stay readable on any picture. */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/40 to-transparent" aria-hidden="true" />
          {controls}
        </div>
      ) : (
        <div className="relative w-full overflow-hidden bg-gradient-to-br from-zinc-950 via-zinc-900 to-diner-deep rounded-b-[3rem] shadow-lg border-b border-zinc-200/40">
          <div className={`relative w-full select-none ${deal ? 'h-72 sm:h-80' : 'h-40'}`}>
            {controls}

            {deal ? (
              <div className="absolute bottom-12 left-5 right-5 z-20 space-y-2">
                <div className="inline-flex items-center gap-1.5 bg-diner/95 text-diner-fg text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full shadow-sm">
                  <Sparkles className="w-3 h-3 stroke-[2.5]" />
                  <span>Offer</span>
                </div>

                <div className="space-y-0.5">
                  <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight leading-tight drop-shadow-md">
                    {deal.title}
                  </h2>
                  <p className="text-xs font-medium text-zinc-200 drop-shadow-xs">{deal.description || detail}</p>
                </div>

                <div className="flex items-center gap-2 pt-0.5 flex-wrap">
                  <div className="inline-flex items-center gap-1 bg-white/20 backdrop-blur-md border border-white/25 text-white text-[11px] font-bold px-2.5 py-0.5 rounded-lg">
                    <Tag className="w-3 h-3 text-diner" />
                    <span>CODE: {deal.code}</span>
                  </div>
                  <span className="text-[10px] text-zinc-300 font-medium">
                    {deal.description ? `${detail} · Apply at checkout` : `Apply code ${deal.code} at checkout`}
                  </span>
                </div>

                {deals.length > 1 && (
                  <div className="flex items-center gap-1.5 pt-1">
                    {deals.map((d, idx) => (
                      <button
                        key={d.id || idx}
                        type="button"
                        onClick={() => setActiveSlide(idx)}
                        className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                          activeSlide === idx ? 'w-5 bg-diner' : 'w-1.5 bg-white/40 hover:bg-white/70'
                        }`}
                        aria-label={`Show offer ${idx + 1}`}
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="absolute bottom-10 left-5 right-5 z-20 flex items-center gap-3">
                {logoUrl && (
                  <img src={logoUrl} alt="" className="w-11 h-11 rounded-xl object-cover bg-white border border-white/30 shadow-md shrink-0" />
                )}
                <div className="min-w-0">
                  <h2 className="text-xl font-black text-white tracking-tight leading-tight truncate">{cafeName}</h2>
                  {tagline && <p className="text-xs font-medium text-zinc-300 mt-0.5 truncate">{tagline}</p>}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <Modal isOpen={offersOpen} onClose={() => setOffersOpen(false)} title={deals.length > 1 ? 'Offers for you' : 'Offer for you'}>
        <div className="space-y-3">
          {deals.map((d) => (
            <div key={d.id || d.code} className="rounded-2xl border border-zinc-200 p-4 space-y-2.5">
              <div className="flex items-start gap-3">
                <span className="w-9 h-9 shrink-0 rounded-xl bg-diner/15 flex items-center justify-center">
                  <Sparkles className="w-4 h-4 text-zinc-900" />
                </span>
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-zinc-900">{d.title}</h4>
                  <p className="text-xs text-zinc-500 mt-0.5">{d.description || dealDetail(d)}</p>
                  {d.description && <p className="text-[11px] text-zinc-400 mt-0.5">{dealDetail(d)}</p>}
                </div>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-zinc-300 px-2.5 py-1 text-[11px] font-bold text-zinc-800">
                  <Tag className="w-3 h-3" />
                  {d.code}
                </span>
                <button
                  type="button"
                  onClick={() => applyOffer(d.code)}
                  className="rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white px-4 py-2 text-xs font-bold active:scale-95 transition cursor-pointer"
                >
                  Apply &amp; order
                </button>
              </div>
            </div>
          ))}
        </div>
      </Modal>

      <div ref={searchWrapRef} className="relative -mt-6 sm:-mt-7 px-4 sm:px-6 z-30">
        <div className="flex items-center gap-2">
          <form
            onSubmit={handleSearchSubmit}
            className="flex-1 flex items-center bg-white rounded-2xl px-3.5 py-3 shadow-md border border-zinc-200/90 focus-within:ring-2 focus-within:ring-zinc-900/10 focus-within:border-zinc-900 transition-all"
          >
            <Search className="w-4 h-4 text-zinc-400 shrink-0 mr-2.5" />
            <input
              type="text"
              placeholder={isListening ? 'Listening... speak now' : 'Search dish, "thanda", "panir"...'}
              value={searchInput}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setSearchInput(e.target.value);
                if (!searchFocused) setSearchFocused(true);
              }}
              className="w-full bg-transparent text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none font-medium"
            />
            {searchInput ? (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label="Clear search"
                className="p-1 text-zinc-400 hover:text-zinc-700 shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              SpeechRecognitionApi && (
                <button
                  type="button"
                  onClick={handleMicClick}
                  aria-label="Voice search"
                  className={`p-1 rounded-full transition shrink-0 cursor-pointer ${
                    isListening ? 'bg-red-500 text-white animate-pulse' : 'text-zinc-400 hover:text-zinc-700'
                  }`}
                >
                  <Mic className="w-4 h-4" />
                </button>
              )
            )}
          </form>

          {session?.cafeFoodType === 'veg' ? (
            <span
              className="flex items-center gap-1.5 px-3 py-2.5 rounded-2xl border border-emerald-300 bg-emerald-50 text-emerald-800 shrink-0 select-none shadow-md"
              title="Everything on this menu is vegetarian"
            >
              <span className="w-3.5 h-3.5 rounded-sm border border-emerald-600 flex items-center justify-center">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
              </span>
              <span className="flex flex-col items-start leading-none">
                <span className="text-[9px] font-extrabold uppercase tracking-tight">Pure</span>
                <span className="text-[9px] font-extrabold uppercase tracking-tight">Veg</span>
              </span>
            </span>
          ) : session?.cafeFoodType === 'non_veg' ? null : (
          <button
            type="button"
            onClick={onToggleVegMode}
            className={`flex items-center gap-2 px-3.5 py-2.5 rounded-2xl border transition-all cursor-pointer shrink-0 select-none shadow-md ${
              isVegMode
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-white border-zinc-200/90 text-zinc-600 hover:bg-zinc-50'
            }`}
          >
            <div className="flex flex-col items-start leading-none">
              <span className="text-[9px] font-extrabold uppercase tracking-tight">Veg</span>
              <span className="text-[8px] font-bold opacity-75">Mode</span>
            </div>
            <div
              className={`w-8 h-4 rounded-full flex items-center p-0.5 transition-colors ${
                isVegMode ? 'bg-emerald-600 justify-end' : 'bg-zinc-300 justify-start'
              }`}
            >
              <span className="w-3 h-3 rounded-full bg-white shadow-xs" />
            </div>
          </button>
          )}
        </div>

        {/* Live Smart Search Popover: Recent Searches, Dynamic Mood Chips & Instant Results */}
        {searchFocused && !session?.isPreview && (
          <div className="absolute left-4 right-4 sm:left-6 sm:right-6 top-[calc(100%+0.5rem)] z-40 rounded-2xl border border-zinc-200 bg-white shadow-xl overflow-hidden">
            {!searchInput.trim() ? (
              <div className="p-3.5 space-y-3">
                {recentSearches.length > 0 && (
                  <div className="space-y-2">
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
                          className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 pl-2.5 pr-1.5 py-1 text-[11px] font-semibold text-zinc-700"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSearchInput(term);
                              commitSearch(term);
                            }}
                            className="inline-flex items-center gap-1 hover:text-zinc-950 cursor-pointer"
                          >
                            <Clock className="w-3 h-3 text-zinc-400" />
                            <span>{term}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setRecentSearches(removeRecentSearch(session?.cafeId, term))}
                            aria-label={`Remove ${term} from recent searches`}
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
                  <div className="space-y-2">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      Try searching
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {quickChips.map((chipItem) => (
                        <button
                          key={chipItem.query}
                          type="button"
                          onClick={() => {
                            setSearchInput(chipItem.label);
                            commitSearch(chipItem.query);
                          }}
                          className="rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 hover:border-zinc-300 px-2.5 py-1 text-[11px] font-semibold text-zinc-700 transition cursor-pointer"
                        >
                          {chipItem.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : liveSearch.items.length === 0 ? (
              <div className="p-4 text-center space-y-2">
                <p className="text-xs font-semibold text-zinc-700">
                  No matches for &ldquo;{searchInput.trim()}&rdquo;
                </p>
                {quickChips.length > 0 && (
                  <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                    {quickChips.slice(0, 4).map((chipItem) => (
                      <button
                        key={chipItem.query}
                        type="button"
                        onClick={() => setSearchInput(chipItem.label)}
                        className="rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-semibold text-zinc-700 cursor-pointer"
                      >
                        {chipItem.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div>
                {liveSearch.meta.hint && (
                  <div className="px-3.5 py-2 bg-zinc-50 border-b border-zinc-100 flex items-center gap-1.5 text-[11px] font-semibold text-zinc-600">
                    <Sparkles className="w-3 h-3 text-amber-500 shrink-0" />
                    <span className="truncate">{liveSearch.meta.hint}</span>
                  </div>
                )}
                <div className="divide-y divide-zinc-100 max-h-72 overflow-y-auto">
                  {liveSearch.items.slice(0, 5).map((item) => (
                    <div
                      key={item.id}
                      onClick={() => commitSearch(item.name)}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:bg-zinc-50 transition cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FoodImage
                          src={item.imageUrl}
                          alt={item.name}
                          className="w-10 h-10 rounded-xl object-cover bg-zinc-100 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <FoodMark item={item} />
                            <span className="text-xs font-bold text-zinc-900 truncate">{item.name}</span>
                          </div>
                          <span className="text-[11px] font-semibold text-zinc-500 block mt-0.5">
                            {formatCurrency(item.price)}
                            {item.category ? ` · ${item.category}` : ''}
                          </span>
                        </div>
                      </div>
                      <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                        <DishAddButton item={item} compact />
                      </div>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => commitSearch(searchInput)}
                  className="w-full px-3.5 py-2.5 bg-zinc-50 hover:bg-zinc-100 border-t border-zinc-100 flex items-center justify-center gap-1.5 text-xs font-bold text-zinc-900 transition cursor-pointer"
                >
                  <span>
                    See all {liveSearch.items.length} {liveSearch.items.length === 1 ? 'result' : 'results'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default FestivalHeroBanner;
