import React from 'react';
import { cn } from '@/shared/utils/helpers';

export function Skeleton({ className, ...props }) {
  return (
    <div
      className={cn('animate-pulse rounded-xl bg-zinc-200/70', className)}
      {...props}
    />
  );
}

export default Skeleton;

