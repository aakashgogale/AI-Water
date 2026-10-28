import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  ChevronLeft, 
  MapPin, 
  ChevronDown, 
  ShoppingBag, 
  Search, 
  Mic,
  Sparkles,
  Tag
} from 'lucide-react';
import { useUserSession } from '../context/UserSessionContext';
import { useUserCart } from '../context/UserCartContext';
import { useStorefrontConfig } from '@/shared/services/storefrontConfig';

const FALLBACK_OFFERS = [
  {
    badge: 'SPECIAL FESTIVAL OFFER',
    title: 'FLAT 30% OFF',
    highlight: '30% OFF',
    subtitle: 'Delicious food for every celebration',
    code: 'TASTE30',
    extra: 'Applicable on all orders'
  },
  {
    badge: 'WEEKEND COMBO DEAL',
    title: 'BUY 1 GET 1 FREE',
    highlight: '1 FREE',
    subtitle: 'On all gourmet cheeseburgers & pizzas',
    code: 'BOGOFEAST',
    extra: 'Dine-in special'
  },
  {
    badge: 'CHEF\'S SPECIAL TREAT',
    title: 'FREE DESSERT',
    highlight: 'DESSERT',
    subtitle: 'On all orders above ₹299',
    code: 'SWEET299',
    extra: 'Auto applied at checkout'
  }
];

export function FestivalHeroBanner({ onSearch, onToggleVegMode, isVegMode }) {
  const navigate = useNavigate();
  const { session } = useUserSession();
  const { cartCount } = useUserCart();
  const { config } = useStorefrontConfig();
  const [searchInput, setSearchInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [activeSlide, setActiveSlide] = useState(0);

  const activeBanners = (config.banners && config.banners.length > 0)
    ? config.banners.filter((b) => b.isActive !== false)
    : FALLBACK_OFFERS;
  const slides = activeBanners.length > 0 ? activeBanners : FALLBACK_OFFERS;

  // Auto-advance banner slides every 5 seconds
  useEffect(() => {
    if (slides.length <= 1) return;
    const timer = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % slides.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [slides.length]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (onSearch) onSearch(searchInput);
  };

  const handleMicClick = () => {
    if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      const recognition = new SpeechRecognition();
      recognition.lang = 'en-IN';
      recognition.start();
      setIsListening(true);

      recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        setSearchInput(transcript);
        if (onSearch) onSearch(transcript);
        setIsListening(false);
      };

      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => setIsListening(false);
    } else {
      setIsListening(true);
      setTimeout(() => {
        setSearchInput('Burger');
        if (onSearch) onSearch('Burger');
        setIsListening(false);
      }, 1000);
    }
  };

  const currentOffer = slides[activeSlide % slides.length] || slides[0];
  const bannerImage = currentOffer?.imageUrl || '/assets/food_feast_promo_banner.jpg';

  const curveClass =
    config.heroCurve === 'soft'
      ? 'rounded-b-2xl'
      : config.heroCurve === 'sharp'
      ? 'rounded-none'
      : 'rounded-b-[3rem]';

  const heightClass =
    config.heroHeight === 'tall'
      ? 'h-96 sm:h-[26rem]'
      : config.heroHeight === 'compact'
      ? 'h-64 sm:h-72'
      : 'h-80 sm:h-88';

  return (
    <div className="w-full relative">
      <div className={`relative w-full overflow-hidden bg-zinc-950 sm:rounded-t-3xl ${curveClass} shadow-lg border-b border-zinc-200/40`}>
        {/* Dynamic Commercial Food Photography */}
        <div className={`relative w-full ${heightClass} select-none`}>
          <img
            src={bannerImage}
            alt="Delicious Restaurant Feast"
            className="w-full h-full object-cover object-center transform transition-transform duration-700 ease-out hover:scale-105"
            onError={(e) => {
              if (!e.target.src.includes('restaurant_hero_banner.jpg')) {
                e.target.src = '/assets/restaurant_hero_banner.jpg';
              }
            }}
          />

          {/* Premium dark gradient overlay for text readability & depth */}
          <div className="absolute inset-0 bg-gradient-to-r from-black/90 via-black/60 to-black/25 pointer-events-none" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/75 pointer-events-none" />

          {/* Top Floating Controls */}
          <div className="absolute top-0 left-0 right-0 p-4 sm:p-5 flex items-center justify-between z-20">
            <div className="flex items-center gap-2">
              {/* Back to Table button */}
              <button
                type="button"
                onClick={() => navigate('/user/welcome')}
                className="w-9 h-9 rounded-full bg-black/45 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/65 active:scale-95 transition border border-white/20 shadow-md cursor-pointer"
                aria-label="Back to Table Setup"
              >
                <ChevronLeft className="w-5 h-5 stroke-[2.5]" />
              </button>

              {/* Table Location Pill */}
              <div className="flex items-center gap-1.5 bg-black/45 backdrop-blur-md text-white rounded-full px-3 py-1.5 border border-white/20 shadow-md">
                <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="text-xs font-bold tracking-tight">Table {session.tableNumber || '5'}</span>
                <span className="text-white/40 text-xs">•</span>
                <span className="text-[11px] text-white/90 font-medium">Dine-in</span>
                <ChevronDown className="w-3 h-3 text-white/70 ml-0.5" />
              </div>
            </div>

            {/* Cart Icon with Live Counter */}
            <button
              type="button"
              onClick={() => navigate('/user/cart')}
              className="flex items-center gap-1.5 bg-black/45 backdrop-blur-md text-white rounded-full px-3 py-1.5 border border-white/20 shadow-md hover:bg-black/65 active:scale-95 transition cursor-pointer"
              aria-label="Shopping Cart"
            >
              <ShoppingBag className="w-4 h-4 text-white" />
              {cartCount > 0 && (
                <span className="bg-amber-400 text-zinc-950 text-[11px] font-black w-4.5 h-4.5 rounded-full flex items-center justify-center -mr-0.5 shadow-xs">
                  {cartCount}
                </span>
              )}
            </button>
          </div>

          {/* Promotional Offer Copy inside Banner */}
          <div className="absolute bottom-12 left-5 right-5 z-20 space-y-2">
            {/* Tag Badge */}
            <div className="inline-flex items-center gap-1.5 bg-amber-400/95 text-zinc-950 text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full shadow-sm">
              <Sparkles className="w-3 h-3 stroke-[2.5]" />
              <span>{currentOffer.badge}</span>
            </div>

            {/* Offer Heading */}
            <div className="space-y-0.5">
              <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight leading-none drop-shadow-md">
                {currentOffer.title}
              </h2>
              <p className="text-xs font-medium text-zinc-200 drop-shadow-xs">
                {currentOffer.subtitle}
              </p>
            </div>

            {/* Promo Code & Details */}
            <div className="flex items-center gap-2 pt-0.5">
              <div className="inline-flex items-center gap-1 bg-white/20 backdrop-blur-md border border-white/25 text-white text-[11px] font-bold px-2.5 py-0.5 rounded-lg">
                <Tag className="w-3 h-3 text-amber-300" />
                <span>CODE: {currentOffer.code}</span>
              </div>
              <span className="text-[10px] text-zinc-300 font-medium">
                • {currentOffer.extra}
              </span>
            </div>

            {/* Carousel Indicator Dots */}
            <div className="flex items-center gap-1.5 pt-1">
              {slides.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActiveSlide(idx)}
                  className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                    activeSlide === idx
                      ? 'w-5 bg-amber-400'
                      : 'w-1.5 bg-white/40 hover:bg-white/70'
                  }`}
                  aria-label={`Go to slide ${idx + 1}`}
                />
              ))}
            </div>
          </div>

        </div>
      </div>

      {/* 
        Floating Search Bar & VEG MODE Switch:
        - Overlaps the bottom curve (-mt-6) for a modern, sleek app aesthetic
        - Elevated card with clean drop shadow
      */}
      <div className="relative -mt-6 sm:-mt-7 px-4 sm:px-6 z-30">
        <div className="flex items-center gap-2">
          {/* Search Input Card */}
          <form
            onSubmit={handleSearchSubmit}
            className="flex-1 flex items-center bg-white rounded-2xl px-3.5 py-3 shadow-md border border-zinc-200/90 focus-within:ring-2 focus-within:ring-zinc-900/10 focus-within:border-zinc-900 transition-all"
          >
            <Search className="w-4 h-4 text-zinc-400 shrink-0 mr-2.5" />
            <input
              type="text"
              placeholder={isListening ? 'Listening... speak now' : 'Search burgers, pizzas, drinks...'}
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                if (onSearch) onSearch(e.target.value);
              }}
              className="w-full bg-transparent text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none font-medium"
            />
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
          </form>

          {/* VEG MODE Toggle Pill */}
          {config.sections?.showVegToggleInHero !== false && (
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
                <span className="text-[9px] font-extrabold uppercase tracking-tight">
                  Veg
                </span>
                <span className="text-[8px] font-bold opacity-75">
                  Mode
                </span>
              </div>

              {/* Toggle Switch */}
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
      </div>
    </div>
  );
}

export default FestivalHeroBanner;
