import React from 'react';
import { cn } from '@/shared/utils/helpers';

export function Card({ children, className, ...props }) {
  return (
    <div
      className={cn(
        'bg-white border border-zinc-100 rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.04)]',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export default Card;

