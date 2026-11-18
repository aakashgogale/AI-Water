import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, MapPin, ShoppingBag, Search, Mic, Sparkles, Tag, Users } from 'lucide-react';
import { Modal } from '@/shared/components/Modal';
import { useUserSession } from '../context/UserSessionContext';
import { useUserCart } from '../context/UserCartContext';
import { useGroupOrder } from '../context/GroupOrderContext';
import { getTableSession } from '../services/userApiService';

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
export function FestivalHeroBanner({ deals = [], cafeName = '', tagline = '', storefront = null, onSearch, onToggleVegMode, isVegMode }) {
  const navigate = useNavigate();
  const { session } = useUserSession();
  const { cartCount, applyDealCode } = useUserCart();
  const { isInGroup, tableGroup, participants, openSheet } = useGroupOrder();
  const canUseGroup = !session?.isPreview && Boolean(getTableSession());
  const [offersOpen, setOffersOpen] = useState(false);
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
  const bannerLink = storefront?.banner_link || null;

  const deal = deals.length > 0 ? deals[activeSlide % deals.length] : null;
  const detail = deal ? dealDetail(deal) : '';

  const openBanner = () => {
    if (bannerLink?.startsWith('/')) navigate(bannerLink);
    else if (bannerLink) window.open(bannerLink, '_blank', 'noopener,noreferrer');
    else setOffersOpen(true);
  };
  const bannerTappable = Boolean(bannerLink || deals.length > 0);

  const applyOffer = (code) => {
    applyDealCode(code);
    setOffersOpen(false);
    navigate(cartCount > 0 ? '/user/cart' : '/user/menu');
  };

  // Light frosted chips read on any banner picture as well as on the dark accent header.
  const chip = 'h-9 bg-white/90 backdrop-blur-md text-zinc-900 border border-white/60 shadow-[0_4px_14px_-4px_rgba(0,0,0,0.3)]';
  const controls = (
    <div className="absolute top-0 left-0 right-0 p-4 sm:p-5 flex items-center justify-between gap-2 z-20">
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
          <div className={`${chip} min-w-0 rounded-full pl-1.5 pr-3 flex items-center gap-2`}>
            <span className="w-6 h-6 shrink-0 rounded-full bg-diner text-diner-fg flex items-center justify-center">
              <MapPin className="w-3.5 h-3.5 stroke-[2.5]" />
            </span>
            <span className="text-xs font-extrabold tracking-tight whitespace-nowrap">Table {session.tableNumber}</span>
            <span className="w-1 h-1 shrink-0 rounded-full bg-zinc-300" aria-hidden="true" />
            <span className="text-[11px] font-semibold text-zinc-500 whitespace-nowrap">Dine-in</span>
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
      {coverUrl ? (
        <div className="relative w-full overflow-hidden bg-zinc-200 rounded-b-[3rem] shadow-lg select-none">
          {bannerTappable ? (
            <button
              type="button"
              onClick={openBanner}
              aria-label={bannerLink ? 'Open the banner link' : 'See offers'}
              className="block w-full cursor-pointer"
            >
              <img src={coverUrl} alt="" className="block w-full aspect-[16/10] object-cover" onError={() => setCoverBroken(true)} />
            </button>
          ) : (
            <img src={coverUrl} alt="" className="block w-full aspect-[16/10] object-cover" onError={() => setCoverBroken(true)} />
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
