import * as React from 'react';
import { cn } from '@/shared/lib/cn';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'elevated' | 'alt' | 'tinted';
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, variant = 'default', ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={cn(
          'rounded-card border transition-all duration-200',
          {
            'bg-surface border-border shadow-soft': variant === 'default',
            'bg-surface border-border shadow-card': variant === 'elevated',
            'bg-surface-alt border-border': variant === 'alt',
            'bg-brand-50 border-brand-200': variant === 'tinted',
          },
          className
        )}
        {...props}
      />
    );
  }
);
Card.displayName = 'Card';
