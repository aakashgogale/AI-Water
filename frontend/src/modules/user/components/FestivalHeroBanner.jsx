import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, MapPin, ShoppingBag, Search, Mic, Sparkles, Tag } from 'lucide-react';
import { useUserSession } from '../context/UserSessionContext';
import { useUserCart } from '../context/UserCartContext';

const SpeechRecognitionApi =
  typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : undefined;

/**
 * Top of the diner home screen. Offers come from the restaurant's real active deals; with none, only a
 * compact branded header is shown (controls + search stay).
 */
export function FestivalHeroBanner({ deals = [], cafeName = '', tagline = '', storefront = null, onSearch, onToggleVegMode, isVegMode }) {
  const navigate = useNavigate();
  const { session } = useUserSession();
  const { cartCount } = useUserCart();
  const [searchInput, setSearchInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [activeSlide, setActiveSlide] = useState(0);

  useEffect(() => {
    if (deals.length <= 1) return undefined;
    const timer = setInterval(() => setActiveSlide((prev) => (prev + 1) % deals.length), 5000);
    return () => clearInterval(timer);
  }, [deals.length]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (onSearch) onSearch(searchInput);
  };

  const handleMicClick = () => {
    if (!SpeechRecognitionApi) return;
    const recognition = new SpeechRecognitionApi();
    recognition.lang = 'en-IN';
    setIsListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      setSearchInput(transcript);
      if (onSearch) onSearch(transcript);
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);
    recognition.start();
  };

  // Cover photo and logo come from the restaurant's Storefront settings; the accent is the `diner` colour.
  const [coverBroken, setCoverBroken] = useState(false);
  useEffect(() => setCoverBroken(false), [storefront?.cover_image_url]);
  const coverUrl = storefront?.cover_image_url && !coverBroken ? storefront.cover_image_url : null;
  const logoUrl = storefront?.logo_url || null;

  const deal = deals.length > 0 ? deals[activeSlide % deals.length] : null;
  const detail = deal
    ? [
        deal.discountText,
        deal.maxDiscount ? `up to ₹${deal.maxDiscount}` : null,
        deal.minOrder ? `on orders of ₹${deal.minOrder}+` : null,
      ]
        .filter(Boolean)
        .join(' ')
    : '';

  return (
    <div className="w-full relative">
      <div className="relative w-full overflow-hidden bg-gradient-to-br from-zinc-950 via-zinc-900 to-diner-deep rounded-b-[3rem] shadow-lg border-b border-zinc-200/40">
        {coverUrl && (
          <>
            <img src={coverUrl} alt="" className="absolute inset-0 h-full w-full object-cover" onError={() => setCoverBroken(true)} />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/25" aria-hidden="true" />
          </>
        )}
        <div className={`relative w-full select-none ${deal ? 'h-72 sm:h-80' : coverUrl ? 'h-52' : 'h-40'}`}>
          <div className="absolute top-0 left-0 right-0 p-4 sm:p-5 flex items-center justify-between z-20">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/user/welcome')}
                className="w-9 h-9 rounded-full bg-black/45 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/65 active:scale-95 transition border border-white/20 shadow-md cursor-pointer"
                aria-label="Back to Table Setup"
              >
                <ChevronLeft className="w-5 h-5 stroke-[2.5]" />
              </button>

              {session.tableNumber && (
                <div className="flex items-center gap-1.5 bg-black/45 backdrop-blur-md text-white rounded-full px-3 py-1.5 border border-white/20 shadow-md">
                  <MapPin className="w-3.5 h-3.5 text-diner shrink-0" />
                  <span className="text-xs font-bold tracking-tight">Table {session.tableNumber}</span>
                  <span className="text-white/40 text-xs">•</span>
                  <span className="text-[11px] text-white/90 font-medium">Dine-in</span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => navigate('/user/cart')}
              className="flex items-center gap-1.5 bg-black/45 backdrop-blur-md text-white rounded-full px-3 py-1.5 border border-white/20 shadow-md hover:bg-black/65 active:scale-95 transition cursor-pointer"
              aria-label="Shopping Cart"
            >
              <ShoppingBag className="w-4 h-4 text-white" />
              {cartCount > 0 && (
                <span className="bg-diner text-diner-fg text-[11px] font-black w-4.5 h-4.5 rounded-full flex items-center justify-center -mr-0.5 shadow-xs">
                  {cartCount}
                </span>
              )}
            </button>
          </div>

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

      <div className="relative -mt-6 sm:-mt-7 px-4 sm:px-6 z-30">
        <div className="flex items-center gap-2">
          <form
            onSubmit={handleSearchSubmit}
            className="flex-1 flex items-center bg-white rounded-2xl px-3.5 py-3 shadow-md border border-zinc-200/90 focus-within:ring-2 focus-within:ring-zinc-900/10 focus-within:border-zinc-900 transition-all"
          >
            <Search className="w-4 h-4 text-zinc-400 shrink-0 mr-2.5" />
            <input
              type="text"
              placeholder={isListening ? 'Listening... speak now' : 'Search the menu...'}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="w-full bg-transparent text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none font-medium"
            />
            {SpeechRecognitionApi && (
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
            )}
          </form>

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
        </div>
      </div>
    </div>
  );
}

export default FestivalHeroBanner;
