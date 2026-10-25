import * as React from 'react';
import { cn } from '@/shared/lib/cn';

interface VegMarkerProps {
  isVeg?: boolean;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function VegMarker({ isVeg = true, className, size = 'md' }: VegMarkerProps) {
  const sizeClass = {
    sm: 'w-3.5 h-3.5',
    md: 'w-4 h-4',
    lg: 'w-5 h-5',
  }[size];

  if (isVeg) {
    return (
      <span
        role="img"
        aria-label="Vegetarian"
        className={cn(
          'inline-flex items-center justify-center border-2 border-emerald-600 rounded-[3px] bg-white flex-shrink-0',
          sizeClass,
          className
        )}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 block" />
      </span>
    );
  }

  return (
    <span
      role="img"
      aria-label="Non-Vegetarian"
      className={cn(
        'inline-flex items-center justify-center border-2 border-amber-900 rounded-[3px] bg-white flex-shrink-0 relative overflow-hidden',
        sizeClass,
        className
      )}
    >
      {/* Red-brown triangle with dot for accessible non-veg indicator */}
      <span
        className="w-0 h-0 border-l-[3.5px] border-l-transparent border-r-[3.5px] border-r-transparent border-b-[6px] border-b-amber-900 block"
      />
    </span>
  );
}
