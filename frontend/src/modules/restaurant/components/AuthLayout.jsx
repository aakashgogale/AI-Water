'use client';

import * as React from 'react';
import QRCode from 'qrcode';
import { BarChart3, Home, Menu, MoreHorizontal, QrCode, ReceiptText, Sparkles, Utensils, UtensilsCrossed } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

/** FoodGo emerald accent used across the sign-in pages. */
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
    <div className={cn('flex items-center gap-3', className)}>
      <span className={cn('flex shrink-0 items-center justify-center rounded-full bg-black text-white', compact ? 'size-8' : 'size-12')}>
        <Utensils className={compact ? 'size-4' : 'size-6'} strokeWidth={2.4} />
      </span>
      <span className="leading-none">
        <span className={cn('block font-extrabold tracking-tight text-black', compact ? 'text-base' : 'text-[28px]')}>FoodGo</span>
        {!compact && <span className="mt-1 block text-[11px] font-medium text-zinc-600">Smart Restaurant Solutions</span>}
      </span>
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
    <aside className="relative overflow-hidden bg-[#F3EADF] lg:sticky lg:top-0 lg:h-dvh" aria-label="Why restaurants use FoodGo">
      {/* Warm café light */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_70%_10%,#FFF6E8_0%,transparent_55%),radial-gradient(ellipse_at_20%_90%,#E9D7C2_0%,transparent_60%),linear-gradient(160deg,#F7EFE5_0%,#EBDCC9_100%)]" />
      <div className="absolute right-[12%] top-0 size-56 rounded-full bg-amber-200/50 blur-3xl" aria-hidden="true" />
      <div className="absolute bottom-10 left-[8%] size-64 rounded-full bg-emerald-200/30 blur-3xl" aria-hidden="true" />
      {/* Curved seam against the form column */}
      <svg className="absolute inset-y-0 -left-px hidden h-full w-24 text-[#FBFAF8] lg:block" viewBox="0 0 100 800" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 0h62C10 140 96 260 46 400S6 660 70 800H0Z" fill="currentColor" />
      </svg>

      {/* Stacked (text over phone) up to xl; side by side from xl, where the column is wide enough. */}
      <div className="relative mx-auto flex h-full max-w-[780px] flex-col justify-center gap-8 px-5 py-10 sm:px-10 lg:py-12 lg:pl-24 lg:pr-10 xl:flex-row xl:items-center xl:gap-4 xl:pr-8 2xl:gap-8">
        <div className="xl:w-[230px] xl:shrink-0 2xl:w-[290px]">
          <h2 style={{ animationDelay: '70ms' }} className="text-[26px] font-bold leading-tight tracking-tight text-black motion-safe:animate-fade-up sm:text-3xl 2xl:text-[34px]">
            Go Digital, <span className="whitespace-nowrap" style={{ color: ACCENT }}>Grow Faster</span>
            <br />
            with FoodGo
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

        {/* The standee sits just behind the phone's right edge, as on a café table. */}
        <div className="relative mx-auto w-fit sm:pr-[104px] xl:mx-0 2xl:pr-28">
          <Standee className="absolute bottom-6 right-0 hidden sm:block" />
          <div className="relative z-10">
            <PhoneMockup />
          </div>
        </div>
      </div>
    </aside>
  );
}

const PHONE_ITEMS = [
  { name: 'Tandoori Chaap', price: '₹249', img: '/assets/categories/chaap.jpg' },
  { name: 'Classic Burger', price: '₹199', img: '/assets/categories/burger.jpg' },
  { name: 'Bhel Puri', price: '₹149', img: '/assets/categories/bhelpuri.jpg' },
];

/** A drawn phone showing the diner QR menu (decorative). */
function PhoneMockup() {
  return (
    <div className="relative motion-safe:animate-float" aria-hidden="true">
      <div className="relative w-[230px] rotate-[4deg] rounded-[40px] border-[9px] border-zinc-900 bg-white shadow-[0_30px_60px_-20px_rgba(40,25,10,0.55)] 2xl:w-[250px]">
        <div className="absolute left-1/2 top-1.5 h-5 w-24 -translate-x-1/2 rounded-full bg-zinc-900" />
        <div className="overflow-hidden rounded-[31px] px-3 pb-2 pt-8">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[13px] font-extrabold text-black">
              <span className="flex size-5 items-center justify-center rounded-full bg-black text-white">
                <Utensils className="size-3" />
              </span>
              FoodGo
            </span>
            <Menu className="size-4 text-black" />
          </div>
          <div className="relative mt-2.5 h-24 overflow-hidden rounded-xl">
            <img src="/assets/restaurant_hero_banner.jpg" alt="" className="size-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 to-transparent" />
            <div className="absolute bottom-2 left-2.5 text-white">
              <p className="text-[15px] font-bold italic leading-none">Our Menu</p>
              <p className="mt-1 text-[8px] opacity-90">Delicious food, just a tap away</p>
            </div>
          </div>
          <div className="mt-2.5 flex gap-1">
            {['All', 'Starters', 'Main', 'Drinks'].map((c, i) => (
              <span key={c} className={cn('rounded-full px-2 py-1 text-[8px] font-semibold', i === 0 ? 'bg-black text-white' : 'bg-zinc-100 text-zinc-700')}>
                {c}
              </span>
            ))}
          </div>
          <div className="mt-2 space-y-1.5">
            {PHONE_ITEMS.map((item) => (
              <div key={item.name} className="flex items-center gap-2 rounded-lg border border-zinc-100 p-1.5">
                <img src={item.img} alt="" className="size-10 rounded-md object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[10px] font-semibold text-black">{item.name}</p>
                  <p className="text-[9px] text-zinc-500">{item.price}</p>
                </div>
                <span className="flex size-5 items-center justify-center rounded-full bg-black text-[11px] font-bold leading-none text-white">+</span>
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-around border-t border-zinc-100 pt-2 text-zinc-500">
            {[Home, UtensilsCrossed, ReceiptText, MoreHorizontal].map((Icon, i) => (
              <Icon key={i} className={cn('size-3.5', i === 0 && 'text-black')} />
            ))}
          </div>
        </div>
      </div>
      {/* Wooden stand */}
      <div className="mx-auto -mt-3 h-5 w-44 rounded-xl bg-gradient-to-b from-[#C99A6A] to-[#8E6440] shadow-lg" />
    </div>
  );
}

/** The table standee diners scan; the QR opens FoodGo's diner page. */
function Standee({ className }) {
  const [qr, setQr] = React.useState('');
  React.useEffect(() => {
    const target = typeof window !== 'undefined' ? `${window.location.origin}/user/welcome` : 'https://foodgo.app';
    QRCode.toDataURL(target, { width: 220, margin: 0, errorCorrectionLevel: 'M' })
      .then(setQr)
      .catch(() => setQr(''));
  }, []);
  return (
    <div
      className={cn('mb-1 w-[120px] rounded-2xl bg-white p-3 text-center shadow-[0_20px_40px_-18px_rgba(40,25,10,0.5)] motion-safe:animate-fade-up 2xl:w-[150px]', className)}
      style={{ animationDelay: '420ms' }}
      aria-hidden="true"
    >
      <p className="text-[13px] font-semibold leading-tight text-black">
        Scan for
        <br />
        Our Menu
      </p>
      <div className="mx-auto mt-2.5 aspect-square w-full max-w-[104px]">{qr && <img src={qr} alt="" className="size-full" />}</div>
      <div className="mt-2.5 flex justify-center">
        <BrandMark compact />
      </div>
    </div>
  );
}
