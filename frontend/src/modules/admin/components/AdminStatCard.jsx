import React from 'react';
import { cn } from '@/shared/lib/cn';

/**
 * Eatiefy / HelloTable Soft Pastel Theme Color Variants
 * Card background has a delicate pastel tint, subtle border,
 * dark readable text, and a clean white icon pill on the right.
 */
const CARD_THEMES = {
  emerald: {
    card: 'bg-[#EEFBF4] dark:bg-emerald-950/25 border-[#D2F4E3] dark:border-emerald-800/40 hover:border-[#B7ECCF]',
    title: 'text-[#22563F] dark:text-emerald-400',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#D2F4E3] dark:border-emerald-800/50 text-[#10B981]',
  },
  purple: {
    card: 'bg-[#F7F4FE] dark:bg-purple-950/25 border-[#E9DFFD] dark:border-purple-800/40 hover:border-[#D8C7FB]',
    title: 'text-[#553894] dark:text-purple-400',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#E9DFFD] dark:border-purple-800/50 text-[#8B5CF6]',
  },
  amber: {
    card: 'bg-[#FEF9EE] dark:bg-amber-950/25 border-[#FDE8C7] dark:border-amber-800/40 hover:border-[#FAD79E]',
    title: 'text-[#7C5317] dark:text-amber-400',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#FDE8C7] dark:border-amber-800/50 text-[#F59E0B]',
  },
  sky: {
    card: 'bg-[#F0F7FF] dark:bg-sky-950/25 border-[#DCEAFC] dark:border-sky-800/40 hover:border-[#BDDCFA]',
    title: 'text-[#1F5396] dark:text-sky-400',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#DCEAFC] dark:border-sky-800/50 text-[#0284C7]',
  },
  blue: {
    card: 'bg-[#F2F6FE] dark:bg-blue-950/25 border-[#D9E4FA] dark:border-blue-800/40 hover:border-[#BCD1F7]',
    title: 'text-[#204987] dark:text-blue-400',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#D9E4FA] dark:border-blue-800/50 text-[#2563EB]',
  },
  orange: {
    card: 'bg-[#FFF7F0] dark:bg-orange-950/25 border-[#FFE6D4] dark:border-orange-800/40 hover:border-[#FED0B2]',
    title: 'text-[#853D14] dark:text-orange-400',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#FFE6D4] dark:border-orange-800/50 text-[#EA580C]',
  },
  teal: {
    card: 'bg-[#EDFAF8] dark:bg-teal-950/25 border-[#CEF2EC] dark:border-teal-800/40 hover:border-[#A8E6DC]',
    title: 'text-[#1A6258] dark:text-teal-400',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#CEF2EC] dark:border-teal-800/50 text-[#0D9488]',
  },
  rose: {
    card: 'bg-[#FFF4F4] dark:bg-rose-950/25 border-[#FEDADA] dark:border-rose-800/40 hover:border-[#FDBEBE]',
    title: 'text-[#872D2D] dark:text-rose-400',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#FEDADA] dark:border-rose-800/50 text-[#E11D48]',
  },
  pink: {
    card: 'bg-[#FFF2F6] dark:bg-pink-950/25 border-[#FDDEE7] dark:border-pink-800/40 hover:border-[#FCC2D2]',
    title: 'text-[#842A4A] dark:text-pink-400',
    value: 'text-zinc-900 dark:text-zinc-100',
    subtitle: 'text-zinc-500 dark:text-zinc-400',
    iconWrap: 'bg-white dark:bg-zinc-800 border-[#FDDEE7] dark:border-pink-800/50 text-[#DB2777]',
  },
  slate: {
    card: 'bg-[#F8FAFC] dark:bg-zinc-900/50 border-[#E2E8F0] dark:border-zinc-800 hover:border-[#CBD5E1]',
    title: 'text-[#475569] dark:text-slate-400',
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
        'group relative border rounded-[20px] p-4 sm:p-5 flex items-center justify-between gap-3 transition-all duration-200 ease-out shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:shadow-[0_8px_24px_-12px_rgba(0,0,0,0.12)] hover:-translate-y-px cursor-default',
        theme.card,
        className
      )}
    >
      <div className="min-w-0 flex-1">
        <p className={cn('text-[10.5px] font-semibold uppercase tracking-[0.16em] truncate opacity-90', theme.title)}>
          {title}
        </p>
        <p className={cn('text-[22px] sm:text-[26px] font-semibold tracking-[-0.02em] mt-1.5 tabular-nums truncate leading-none', theme.value)}>
          {value}
        </p>
        {subtitle && (
          <p className={cn('text-[12px] mt-2 truncate leading-tight', theme.subtitle)}>
            {subtitle}
          </p>
        )}
      </div>

      {Icon && (
        <div
          className={cn(
            'w-11 h-11 rounded-[14px] border shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-[1.04]',
            theme.iconWrap
          )}
        >
          <Icon className="w-5 h-5" strokeWidth={2} />
        </div>
      )}
    </div>
  );
}

export default AdminStatCard;
