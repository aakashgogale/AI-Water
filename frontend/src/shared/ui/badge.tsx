import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/shared/lib/cn';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors',
  {
    variants: {
      variant: {
        default: 'bg-surface-alt text-text border border-border',
        brand: 'bg-brand-50 text-brand-700 border border-brand-200 font-semibold',
        success: 'bg-success-bg text-success border border-success/20 font-semibold',
        warning: 'bg-warning-bg text-warning border border-warning/20 font-semibold',
        danger: 'bg-danger-bg text-danger border border-danger/20 font-semibold',
        info: 'bg-info-bg text-info border border-info/20 font-semibold',
        neutral: 'bg-surface-alt text-text-muted border border-border',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {
  dot?: boolean;
}

export function Badge({ className, variant, dot, children, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props}>
      {dot && (
        <span
          className={cn('w-1.5 h-1.5 rounded-full', {
            'bg-brand-600': variant === 'brand',
            'bg-success': variant === 'success',
            'bg-warning': variant === 'warning',
            'bg-danger': variant === 'danger',
            'bg-info': variant === 'info',
            'bg-text-muted': variant === 'neutral' || variant === 'default',
          })}
        />
      )}
      {children}
    </div>
  );
}

/**
 * Helper to get badge variant and display label for Order Status
 */
export function getOrderStatusBadgeProps(status: string) {
  switch (status) {
    case 'awaiting_payment':
      return { variant: 'warning' as const, label: 'Awaiting Payment' };
    case 'new':
      return { variant: 'info' as const, label: 'Order Placed' };
    case 'preparing':
      return { variant: 'brand' as const, label: 'Preparing' };
    case 'ready':
      return { variant: 'success' as const, label: 'Ready' };
    case 'served':
    case 'completed':
      return { variant: 'success' as const, label: 'Served' };
    case 'cancelled':
      return { variant: 'danger' as const, label: 'Cancelled' };
    case 'expired':
      return { variant: 'neutral' as const, label: 'Expired' };
    default:
      return { variant: 'default' as const, label: status };
  }
}

/**
 * Helper to get badge variant and display label for Payment Status
 */
export function getPaymentStatusBadgeProps(status: string) {
  switch (status) {
    case 'unpaid':
      return { variant: 'warning' as const, label: 'Unpaid' };
    case 'submitted':
      return { variant: 'info' as const, label: 'Submitted' };
    case 'verified':
    case 'paid':
      return { variant: 'success' as const, label: 'Paid / Verified' };
    case 'rejected':
      return { variant: 'danger' as const, label: 'Verification Failed' };
    case 'bill_requested':
      return { variant: 'warning' as const, label: 'Bill Requested' };
    default:
      return { variant: 'default' as const, label: status };
  }
}
