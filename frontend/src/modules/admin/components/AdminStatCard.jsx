import React from 'react';
import { cn } from '@/shared/lib/cn';

/**
 * Eatiefy / FoodGo Soft Pastel Theme Color Variants
 * Card background has a delicate pastel tint, subtle border,
 * dark readable text, and a clean white icon pill on the right.
 */
const CARD_THEMES = {
  emerald: {
    card: 'bg-[#EEFBF4] dark:bg-emerald-950/25 border-[#D2F4E3] dark:border-emerald-800/40 hover:border-[#B7ECCF]',
    title: 'text-[#22563F] dark:text-emerald-400 font-bold',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#D2F4E3] dark:border-emerald-800/50 text-[#10B981]',
  },
  purple: {
    card: 'bg-[#F7F4FE] dark:bg-purple-950/25 border-[#E9DFFD] dark:border-purple-800/40 hover:border-[#D8C7FB]',
    title: 'text-[#553894] dark:text-purple-400 font-bold',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#E9DFFD] dark:border-purple-800/50 text-[#8B5CF6]',
  },
  amber: {
    card: 'bg-[#FEF9EE] dark:bg-amber-950/25 border-[#FDE8C7] dark:border-amber-800/40 hover:border-[#FAD79E]',
    title: 'text-[#7C5317] dark:text-amber-400 font-bold',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#FDE8C7] dark:border-amber-800/50 text-[#F59E0B]',
  },
  sky: {
    card: 'bg-[#F0F7FF] dark:bg-sky-950/25 border-[#DCEAFC] dark:border-sky-800/40 hover:border-[#BDDCFA]',
    title: 'text-[#1F5396] dark:text-sky-400 font-bold',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#DCEAFC] dark:border-sky-800/50 text-[#0284C7]',
  },
  blue: {
    card: 'bg-[#F2F6FE] dark:bg-blue-950/25 border-[#D9E4FA] dark:border-blue-800/40 hover:border-[#BCD1F7]',
    title: 'text-[#204987] dark:text-blue-400 font-bold',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#D9E4FA] dark:border-blue-800/50 text-[#2563EB]',
  },
  orange: {
    card: 'bg-[#FFF7F0] dark:bg-orange-950/25 border-[#FFE6D4] dark:border-orange-800/40 hover:border-[#FED0B2]',
    title: 'text-[#853D14] dark:text-orange-400 font-bold',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#FFE6D4] dark:border-orange-800/50 text-[#EA580C]',
  },
  teal: {
    card: 'bg-[#EDFAF8] dark:bg-teal-950/25 border-[#CEF2EC] dark:border-teal-800/40 hover:border-[#A8E6DC]',
    title: 'text-[#1A6258] dark:text-teal-400 font-bold',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#CEF2EC] dark:border-teal-800/50 text-[#0D9488]',
  },
  rose: {
    card: 'bg-[#FFF4F4] dark:bg-rose-950/25 border-[#FEDADA] dark:border-rose-800/40 hover:border-[#FDBEBE]',
    title: 'text-[#872D2D] dark:text-rose-400 font-bold',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#FEDADA] dark:border-rose-800/50 text-[#E11D48]',
  },
  pink: {
    card: 'bg-[#FFF2F6] dark:bg-pink-950/25 border-[#FDDEE7] dark:border-pink-800/40 hover:border-[#FCC2D2]',
    title: 'text-[#842A4A] dark:text-pink-400 font-bold',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#FDDEE7] dark:border-pink-800/50 text-[#DB2777]',
  },
  slate: {
    card: 'bg-[#F8FAFC] dark:bg-zinc-900/50 border-[#E2E8F0] dark:border-zinc-800 hover:border-[#CBD5E1]',
    title: 'text-[#475569] dark:text-slate-400 font-bold',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#E2E8F0] dark:border-zinc-700 text-[#64748B]',
  },
};

export function AdminStatCard({
  title,
  value,
  subtitle,
  icon: Icon,
  variant = 'emerald',
  className,
}) {
  const theme = CARD_THEMES[variant] || CARD_THEMES.emerald;

  return (
    <div
      className={cn(
        'group border rounded-2xl p-4 sm:p-4.5 flex items-center justify-between transition-all duration-150 shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:shadow-md cursor-default',
        theme.card,
        className
      )}
    >
      <div className="min-w-0 pr-3 flex-1">
        <p className={cn('text-[10.5px] uppercase tracking-wider truncate', theme.title)}>
          {title}
        </p>
        <p className={cn('text-xl sm:text-2xl font-extrabold tracking-tight mt-1 tabular-nums truncate', theme.value)}>
          {value}
        </p>
        {subtitle && (
          <p className={cn('text-[11px] font-medium mt-1 truncate leading-tight', theme.subtitle)}>
            {subtitle}
          </p>
        )}
      </div>

      {Icon && (
        <div
          className={cn(
            'w-11 h-11 rounded-2xl border shadow-2xs flex items-center justify-center shrink-0 transition-transform group-hover:scale-105',
            theme.iconWrap
          )}
        >
          <Icon className="w-5 h-5" />
        </div>
      )}
    </div>
  );
}

export default AdminStatCard;
