import React from 'react';
import { cn } from '@/shared/utils/helpers';
import { Check } from 'lucide-react';

const VARIANTS = {
  verified: 'bg-emerald-50 text-emerald-700 border-emerald-200/60 font-semibold',
  discount: 'bg-emerald-600 text-white font-bold',
  neutral: 'bg-zinc-100 text-zinc-700 border-zinc-200/80',
  dark: 'bg-zinc-900 text-white',
};

export function Badge({ children, variant = 'neutral', className, icon, ...props }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border',
        VARIANTS[variant] || VARIANTS.neutral,
        className
      )}
      {...props}
    >
      {variant === 'verified' && <Check className="w-3 h-3 stroke-[3]" />}
      {icon}
      <span>{children}</span>
    </span>
  );
}

export default Badge;

