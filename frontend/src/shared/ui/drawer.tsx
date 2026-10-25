'use client';

import * as React from 'react';
import { X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

/** Right-hand slide-over drawer for order details, food item editing, and forms. */
export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  React.useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
        onClick={() => onOpenChange(false)}
      />

      {/* Drawer Container */}
      <div
        className={cn(
          'relative z-50 h-dvh w-full bg-surface shadow-2xl border-l border-border flex flex-col focus:outline-none animate-in slide-in-from-right duration-200',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'
        )}
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-border">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-text leading-tight">{title}</h2>
            {description && (
              <p className="text-xs text-text-muted mt-0.5 leading-snug">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-xl p-1.5 text-text-muted hover:bg-surface-alt hover:text-text transition-colors"
          >
            <X className="h-5 w-5" />
            <span className="sr-only">Close</span>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="border-t border-border px-5 py-3 bg-surface">{footer}</div>}
      </div>
    </div>
  );
}

export default Drawer;
