'use client';

import * as React from 'react';
import QRCode from 'qrcode';
import { BarChart3, BellRing, ChevronRight, Minus, Plus, QrCode, Search, Sparkles } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { HelloTableLockup, HelloTableLogo, PRODUCT_NAME, PRODUCT_TAGLINE, PRODUCT_URL } from '@/shared/brand';

/** HelloTable emerald accent used across the sign-in pages. */
export const ACCENT = '#0D9668';

/**
 * Staggered entrance: each block passes its order (and its own classes, since a spread className would replace
 * them). Motion-reduced users get no animation.
 */
export const enter = (step, className) => ({
  className: cn('motion-safe:animate-fade-up', className),
  style: { animationDelay: `${step * 70}ms` },
});

export function BrandMark({ className, compact }) {
  return (
    <div className={cn('flex flex-col items-start text-black', className)}>
      {compact ? <HelloTableLogo className="h-[14px]" /> : <HelloTableLockup markClassName="h-10" wordmarkClassName="h-7" className="gap-2.5" />}
      {!compact && <span className="mt-2 block text-[11px] font-medium leading-none text-zinc-600">{PRODUCT_TAGLINE}</span>}
    </div>
  );
}

/**
 * Split sign-in layout: the form column on the left, the restaurant showcase on the right. Below `lg` the two
 * stack (form first) and the showcase becomes a compact band, so phones don't scroll through empty space.
 * `ui-light` keeps the panel kit on its light palette here regardless of the panel theme.
 */
export function AuthSplitLayout({ children, wide }) {
  return (
    <div className="ui-light min-h-dvh bg-[#FBFAF8] text-black lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] xl:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
      <div className="relative flex flex-col overflow-hidden px-5 pb-10 pt-8 sm:px-10 lg:min-h-dvh lg:px-14 lg:py-12 xl:px-16 2xl:px-20">
        <Leaf className="pointer-events-none absolute -left-12 -top-14 w-24 rotate-[-35deg] text-emerald-700/15 sm:w-28" />
        <Leaf className="pointer-events-none absolute -bottom-16 -left-12 hidden w-32 rotate-[40deg] text-emerald-700/10 sm:block" />
        <div className={cn('relative mx-auto flex w-full flex-1 flex-col lg:justify-center', wide ? 'max-w-[560px]' : 'max-w-[460px]')}>{children}</div>
      </div>
      <Showcase />
    </div>
  );
}

function Leaf({ className }) {
  return (
    <svg viewBox="0 0 120 160" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M60 4C20 40 6 92 30 130c10 16 24 24 30 26 6-2 20-10 30-26C114 92 100 40 60 4Z" />
      <path d="M60 18v136" stroke="white" strokeOpacity=".5" strokeWidth="2" fill="none" />
    </svg>
  );
}

const FEATURES = [
  { icon: QrCode, title: 'QR Menu', sub: 'Contactless Dining' },
  { icon: Sparkles, title: 'AI Assistant', sub: 'Smart Recommendations' },
  { icon: BarChart3, title: 'Boost Sales', sub: 'Grow Your Business' },
];

function Showcase() {
  return (
    <aside className="relative overflow-hidden bg-[#F3EADF] lg:sticky lg:top-0 lg:h-dvh" aria-label={`Why restaurants use ${PRODUCT_NAME}`}>
      {/* Warm café light */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_70%_10%,#FFF6E8_0%,transparent_55%),radial-gradient(ellipse_at_20%_90%,#E9D7C2_0%,transparent_60%),linear-gradient(160deg,#F7EFE5_0%,#EBDCC9_100%)]" />
      <div className="absolute right-[12%] top-0 size-56 rounded-full bg-amber-200/50 blur-3xl" aria-hidden="true" />
      <div className="absolute bottom-10 left-[8%] size-64 rounded-full bg-emerald-200/30 blur-3xl" aria-hidden="true" />
      {/* Curved seam against the form column */}
      <svg className="absolute inset-y-0 -left-px hidden h-full w-24 text-[#FBFAF8] lg:block" viewBox="0 0 100 800" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 0h62C10 140 96 260 46 400S6 660 70 800H0Z" fill="currentColor" />
      </svg>

      {/* Stacked (text over phone) up to xl; side by side from xl, where the column is wide enough. */}
      <div className="relative mx-auto flex h-full max-w-[780px] flex-col justify-center gap-8 px-5 py-10 sm:px-10 lg:py-12 lg:pl-20 lg:pr-10 xl:flex-row xl:items-center xl:justify-center xl:gap-4 xl:pr-6 2xl:gap-8">
        <div className="xl:w-[210px] xl:shrink-0 2xl:w-[250px]">
          <h2 style={{ animationDelay: '70ms' }} className="text-[26px] font-bold leading-tight tracking-tight text-black motion-safe:animate-fade-up sm:text-3xl 2xl:text-[34px]">
            Go Digital, <span className="whitespace-nowrap" style={{ color: ACCENT }}>Grow Faster</span>
            <br />
            with {PRODUCT_NAME}
          </h2>
          <svg viewBox="0 0 90 70" className="ml-[45%] mt-1 hidden w-14 text-black/70 xl:block" fill="none" aria-hidden="true">
            <path d="M80 4C78 34 58 56 14 60" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M24 50 12 60l13 7" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <ul className="mt-5 flex flex-wrap gap-2.5 xl:mt-2 xl:flex-col xl:gap-4">
            {FEATURES.map((f, i) => {
              const Icon = f.icon;
              return (
                <li
                  key={f.title}
                  className="flex items-center gap-3 rounded-full bg-white/85 py-2 pl-2.5 pr-5 shadow-[0_8px_24px_-12px_rgba(60,40,20,0.35)] backdrop-blur motion-safe:animate-fade-up xl:w-fit xl:py-3 xl:pl-3.5 xl:pr-6"
                  style={{ animationDelay: `${200 + i * 90}ms` }}
                >
                  <span className="flex size-8 items-center justify-center rounded-full bg-[#F4F1EC] text-black xl:size-10">
                    <Icon className="size-4 xl:size-5" />
                  </span>
                  <span className="whitespace-nowrap leading-tight">
                    <span className="block text-[13px] font-semibold text-black xl:text-[15px]">{f.title}</span>
                    <span className="block text-[11px] text-zinc-600">{f.sub}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        {/* The phone shows the diner menu; the QR card and a live order float around it. */}
        <div className="relative mx-auto w-fit shrink-0 sm:px-16 sm:pb-10 xl:mx-0">
          <div className="absolute -bottom-1 left-1/2 hidden h-10 w-[58%] -translate-x-1/2 rounded-[50%] bg-[#5A3A1A]/25 blur-2xl sm:block" aria-hidden="true" />
          <PhoneMockup />
          <FloatCard delay={420} className="absolute right-0 top-[84px] z-20 hidden sm:block">
            <QrCard />
          </FloatCard>
          <FloatCard delay={560} drift="-3s" className="absolute bottom-0 left-0 z-20 hidden sm:block">
            <OrderToast />
          </FloatCard>
        </div>
      </div>
    </aside>
  );
}

/** Fades in once, then drifts gently (two wrappers, since an element takes a single animation). */
function FloatCard({ children, className, delay, drift = '-1.5s' }) {
  return (
    <div className={cn('motion-safe:animate-fade-up', className)} style={{ animationDelay: `${delay}ms` }} aria-hidden="true">
      <div className="motion-safe:animate-float" style={{ animationDelay: drift }}>
        {children}
      </div>
    </div>
  );
}

const PHONE_ITEMS = [
  { name: 'Tandoori Chaap', note: 'Smoky, with mint chutney', price: 249, img: '/assets/categories/chaap.jpg', veg: true, qty: 1 },
  { name: 'Classic Burger', note: 'Cheddar, house sauce', price: 199, img: '/assets/categories/burger.jpg', veg: false, qty: 1 },
  { name: 'Bhel Puri', note: 'Tangy, crunchy, fresh', price: 149, img: '/assets/categories/bhelpuri.jpg', veg: true, qty: 0 },
  { name: 'Chatpati Chaat', note: 'Sweet, spicy, tangy', price: 129, img: '/assets/categories/chatpati_chat.jpg', veg: true, qty: 0 },
];

function VegMark({ veg }) {
  return (
    <span className={cn('flex size-[9px] shrink-0 items-center justify-center rounded-[2px] border', veg ? 'border-emerald-600' : 'border-red-600')}>
      <span className={cn('size-[4px] rounded-full', veg ? 'bg-emerald-600' : 'bg-red-600')} />
    </span>
  );
}

/** A drawn phone showing the diner QR menu with two dishes in the cart (decorative). */
function PhoneMockup() {
  const inCart = PHONE_ITEMS.filter((i) => i.qty);
  const total = inCart.reduce((sum, i) => sum + i.price * i.qty, 0);
  return (
    <div className="relative motion-safe:animate-float" aria-hidden="true">
      <div className="relative w-[228px] rounded-[44px] bg-gradient-to-b from-zinc-600 via-zinc-900 to-zinc-700 p-[5px] shadow-[0_40px_70px_-30px_rgba(70,40,10,0.65),0_14px_28px_-14px_rgba(70,40,10,0.4)] 2xl:w-[252px]">
        {/* Side buttons */}
        <span className="absolute -left-[2px] top-[92px] h-5 w-[3px] rounded-l-sm bg-zinc-700" />
        <span className="absolute -left-[2px] top-[124px] h-9 w-[3px] rounded-l-sm bg-zinc-700" />
        <span className="absolute -right-[2px] top-[112px] h-12 w-[3px] rounded-r-sm bg-zinc-700" />
        <div className="rounded-[39px] bg-black p-[3px]">
          <div className="relative aspect-[9/19.4] overflow-hidden rounded-[36px] bg-[#FAF8F5]">
            {/* Status bar + Dynamic Island */}
            <div className="absolute left-1/2 top-[7px] h-[18px] w-[62px] -translate-x-1/2 rounded-full bg-black" />
            <div className="flex h-8 items-center justify-between px-5 pt-0.5 text-[9.5px] font-semibold text-black">
              <span>9:41</span>
              <StatusIcons />
            </div>

            <div className="flex items-center justify-between px-3.5 pt-1.5">
              <div className="leading-tight">
                <p className="flex items-center gap-1 text-[7.5px] font-medium text-zinc-500">
                  <span className="size-1.5 rounded-full bg-emerald-500" />
                  Table 4 · Dine-in
                </p>
                <p className="mt-0.5 text-[12.5px] font-bold tracking-tight text-black">The Brew House</p>
              </div>
              <span className="flex size-7 items-center justify-center rounded-full bg-white text-zinc-700 shadow-sm ring-1 ring-black/5">
                <Search className="size-3.5" />
              </span>
            </div>

            <div className="relative mx-3.5 mt-2.5 h-[78px] overflow-hidden rounded-2xl 2xl:h-[86px]">
              <img src="/assets/restaurant_hero_banner.jpg" alt="" className="size-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
              <span className="absolute left-2 top-2 rounded-full bg-white/90 px-1.5 py-0.5 text-[6.5px] font-semibold text-black">Chef&apos;s special</span>
              <div className="absolute bottom-2 left-2.5 text-white">
                <p className="text-[13px] font-bold leading-none tracking-tight">Our Menu</p>
                <p className="mt-0.5 text-[7.5px] opacity-85">Fresh off the tandoor</p>
              </div>
            </div>

            <div className="mt-2.5 flex gap-1 px-3.5">
              {['All', 'Starters', 'Mains', 'Drinks'].map((c, i) => (
                <span
                  key={c}
                  className={cn('rounded-full px-2.5 py-[3px] text-[7.5px] font-semibold', i === 0 ? 'text-white' : 'bg-white text-zinc-600 ring-1 ring-black/5')}
                  style={i === 0 ? { backgroundColor: ACCENT } : undefined}
                >
                  {c}
                </span>
              ))}
            </div>

            {/* AI waiter nudge */}
            <div className="mx-3.5 mt-2 flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-50 to-amber-50 p-1.5 pr-2 ring-1 ring-emerald-700/10">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-white shadow-sm" style={{ color: ACCENT }}>
                <Sparkles className="size-3.5" />
              </span>
              <span className="min-w-0 leading-tight">
                <span className="block text-[6.5px] font-bold uppercase tracking-wider" style={{ color: ACCENT }}>
                  AI Waiter
                </span>
                <span className="block truncate text-[7.5px] text-zinc-700">Pair a Masala Lemonade with it</span>
              </span>
            </div>

            <div className="mt-2 space-y-1.5 px-3.5">
              {PHONE_ITEMS.map((item) => (
                <div key={item.name} className="flex items-center gap-2 rounded-xl bg-white p-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.04]">
                  <img src={item.img} alt="" className="size-10 rounded-lg object-cover" />
                  <div className="min-w-0 flex-1 leading-tight">
                    <p className="flex items-center gap-1 truncate text-[9px] font-semibold text-black">
                      <VegMark veg={item.veg} />
                      {item.name}
                    </p>
                    <p className="mt-0.5 truncate text-[7px] text-zinc-500">{item.note}</p>
                    <p className="mt-0.5 text-[8.5px] font-semibold text-black">₹{item.price}</p>
                  </div>
                  {item.qty ? (
                    <span className="flex shrink-0 items-center gap-1 rounded-md px-1 py-1 text-[8px] font-bold text-white" style={{ backgroundColor: ACCENT }}>
                      <Minus className="size-2" strokeWidth={3} />
                      {item.qty}
                      <Plus className="size-2" strokeWidth={3} />
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-md border border-emerald-600/40 bg-emerald-50 px-2 py-1 text-[7.5px] font-bold text-emerald-700">ADD</span>
                  )}
                </div>
              ))}
            </div>

            {/* The list scrolls under the cart bar */}
            <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#FAF8F5] via-[#FAF8F5]/90 to-transparent" />
            <div
              className="absolute inset-x-3 bottom-5 flex items-center justify-between rounded-2xl py-2 pl-3 pr-2.5 text-white shadow-[0_10px_20px_-8px_rgba(13,150,104,0.7)]"
              style={{ backgroundColor: ACCENT }}
            >
              <span className="leading-tight">
                <span className="block text-[7px] font-medium opacity-80">{inCart.length} items</span>
                <span className="block text-[11px] font-bold">₹{total}</span>
              </span>
              <span className="flex items-center gap-0.5 text-[9px] font-semibold">
                View cart
                <ChevronRight className="size-3" strokeWidth={2.5} />
              </span>
            </div>
            <div className="absolute bottom-1.5 left-1/2 h-1 w-20 -translate-x-1/2 rounded-full bg-black/80" />
          </div>
        </div>
      </div>
    </div>
  );
}

function StatusIcons() {
  return (
    <span className="flex items-center gap-1">
      <svg viewBox="0 0 18 12" className="h-[7px]" fill="currentColor">
        <rect x="0" y="8" width="3" height="4" rx="1" />
        <rect x="5" y="5.5" width="3" height="6.5" rx="1" />
        <rect x="10" y="3" width="3" height="9" rx="1" />
        <rect x="15" y="0" width="3" height="12" rx="1" />
      </svg>
      <svg viewBox="0 0 16 12" className="h-[7px]" fill="currentColor">
        <path d="M8 2.2c2.3 0 4.4.9 6 2.4l1.3-1.3A10.3 10.3 0 0 0 8 .4 10.3 10.3 0 0 0 .7 3.3L2 4.6a8.5 8.5 0 0 1 6-2.4Zm0 3.6c1.3 0 2.5.5 3.4 1.3l1.3-1.3A6.6 6.6 0 0 0 8 4a6.6 6.6 0 0 0-4.7 1.8l1.3 1.3c.9-.8 2.1-1.3 3.4-1.3Zm0 3.5c-.5 0-1 .2-1.3.5L8 11.6l1.3-1.8c-.3-.3-.8-.5-1.3-.5Z" />
      </svg>
      <svg viewBox="0 0 26 12" className="h-[8px]" fill="none">
        <rect x=".5" y=".5" width="22" height="11" rx="3" stroke="currentColor" strokeOpacity=".4" />
        <rect x="2" y="2" width="17" height="8" rx="1.8" fill="currentColor" />
        <path d="M24 4v4c.8-.3 1.3-1.1 1.3-2S24.8 4.3 24 4Z" fill="currentColor" fillOpacity=".5" />
      </svg>
    </span>
  );
}

const QR_CORNERS = [
  'left-0 top-0 rounded-tl-xl border-l-2 border-t-2',
  'right-0 top-0 rounded-tr-xl border-r-2 border-t-2',
  'bottom-0 left-0 rounded-bl-xl border-b-2 border-l-2',
  'bottom-0 right-0 rounded-br-xl border-b-2 border-r-2',
];

/** Drawn like a table QR; it opens restaurant sign-up, so an owner can carry on from their phone. */
function QrCard() {
  const [qr, setQr] = React.useState('');
  React.useEffect(() => {
    const target = typeof window !== 'undefined' ? `${window.location.origin}/restaurant/register` : PRODUCT_URL;
    QRCode.toDataURL(target, { width: 220, margin: 0, errorCorrectionLevel: 'M' })
      .then(setQr)
      .catch(() => setQr(''));
  }, []);
  return (
    <div className="w-[112px] rotate-[4deg] rounded-[22px] bg-white p-2.5 text-center shadow-[0_24px_44px_-18px_rgba(70,40,10,0.55)] ring-1 ring-black/5 2xl:w-[124px]">
      <p className="text-[8.5px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Scan to sign up</p>
      <div className="relative mt-2 p-1.5">
        <div className="aspect-square w-full">{qr && <img src={qr} alt="" className="size-full" />}</div>
        {QR_CORNERS.map((c) => (
          <span key={c} className={cn('absolute size-3.5', c)} style={{ borderColor: ACCENT }} />
        ))}
      </div>
      <div className="mt-2 flex justify-center text-black">
        <HelloTableLogo className="h-[11px]" />
      </div>
      <p className="mt-0.5 text-[8px] font-medium text-zinc-500">on your phone</p>
    </div>
  );
}

/** What the restaurant sees the moment a diner orders. */
function OrderToast() {
  return (
    <div className="flex w-[190px] items-center gap-2.5 rounded-2xl bg-white/95 p-2.5 shadow-[0_22px_40px_-18px_rgba(70,40,10,0.55)] ring-1 ring-black/5 backdrop-blur 2xl:w-[204px]">
      <span className="relative flex size-9 shrink-0 items-center justify-center rounded-xl text-white" style={{ backgroundColor: ACCENT }}>
        <BellRing className="size-4" />
        <span className="absolute -right-1 -top-1 size-3 rounded-full border-2 border-white bg-amber-400" />
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block text-[12px] font-semibold text-black">New order · Table 4</span>
        <span className="mt-0.5 block text-[10.5px] text-zinc-500">2 items · ₹448 · just now</span>
      </span>
    </div>
  );
}
