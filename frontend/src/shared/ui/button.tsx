import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/shared/lib/cn';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 select-none active:scale-[0.98]',
  {
    variants: {
      variant: {
        primary:
          'bg-brand-600 text-white hover:bg-brand-700 shadow-soft hover:shadow-card',
        secondary:
          'bg-surface border border-border text-text hover:bg-surface-alt hover:border-brand-200',
        tertiary:
          'bg-transparent text-text-muted hover:text-text hover:bg-surface-alt',
        ghost:
          'bg-transparent text-text-muted hover:text-brand-600 hover:bg-brand-50',
        danger:
          'bg-danger text-white hover:bg-danger/90',
        outlineDanger:
          'bg-transparent border border-danger text-danger hover:bg-danger-bg',
      },
      size: {
        sm: 'h-9 px-3 text-xs rounded-input',
        md: 'h-11 px-4 text-sm rounded-input min-h-[44px]',
        lg: 'h-13 px-6 text-base rounded-input min-h-[48px]',
        icon: 'h-11 w-11 rounded-input min-h-[44px] min-w-[44px]',
        chip: 'h-8 px-3 text-xs rounded-full',
      },
      fullWidth: {
        true: 'w-full',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
      fullWidth: false,
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  isLoading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, fullWidth, isLoading, children, disabled, ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={cn(buttonVariants({ variant, size, fullWidth, className }))}
        disabled={disabled || isLoading}
        {...props}
      >
        {isLoading && (
          <svg
            className="animate-spin -ml-1 mr-2 h-4 w-4 text-current"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            ></circle>
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            ></path>
          </svg>
        )}
        {children}
      </button>
    );
  }
);
Button.displayName = 'Button';
export { buttonVariants };
