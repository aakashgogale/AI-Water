import React from 'react';
import { cn } from '@/shared/lib/cn';

const COLOR_VARIANTS = {
  emerald: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border-emerald-200/70 dark:border-emerald-900/50',
  sky: 'bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-400 border-sky-200/70 dark:border-sky-900/50',
  blue: 'bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 border-blue-200/70 dark:border-blue-900/50',
  purple: 'bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400 border-purple-200/70 dark:border-purple-900/50',
  amber: 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border-amber-200/70 dark:border-amber-900/50',
  orange: 'bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 border-orange-200/70 dark:border-orange-900/50',
  rose: 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border-rose-200/70 dark:border-rose-900/50',
  teal: 'bg-teal-50 dark:bg-teal-950/50 text-teal-600 dark:text-teal-400 border-teal-200/70 dark:border-teal-900/50',
  pink: 'bg-pink-50 dark:bg-pink-950/50 text-pink-600 dark:text-pink-400 border-pink-200/70 dark:border-pink-900/50',
};

export function AdminStatCard({
  title,
  value,
  subtitle,
  icon: Icon,
  variant = 'emerald',
  className,
}) {
  const badgeClasses = COLOR_VARIANTS[variant] || COLOR_VARIANTS.emerald;

  return (
    <div
      className={cn(
        'group bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between transition-all duration-150 hover:shadow-md hover:border-zinc-300 dark:hover:border-zinc-700 shadow-[0_1px_3px_rgba(0,0,0,0.03)] select-none',
        className
      )}
    >
      <div className="min-w-0 pr-2">
        <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 truncate">
          {title}
        </p>
        <p className="text-xl font-bold tracking-tight text-zinc-800 dark:text-zinc-100 mt-0.5 tabular-nums truncate">
          {value}
        </p>
        {subtitle && (
          <p className="text-[11px] text-zinc-400 dark:text-zinc-500 font-medium mt-0.5 truncate leading-tight">
            {subtitle}
          </p>
        )}
      </div>

      {Icon && (
        <div
          className={cn(
            'w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 shadow-2xs transition-transform group-hover:scale-105',
            badgeClasses
          )}
        >
          <Icon className="w-5 h-5" />
        </div>
      )}
    </div>
  );
}

export default AdminStatCard;

