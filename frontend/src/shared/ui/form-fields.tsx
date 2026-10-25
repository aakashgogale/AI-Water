'use client';

import * as React from 'react';
import { cn } from '@/shared/lib/cn';

export function FieldLabel({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="block text-xs font-semibold text-text uppercase tracking-wider mb-1.5">
      {children}
    </label>
  );
}

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement> & { label?: string }>(
  ({ label, className, id, children, ...props }, ref) => {
    const autoId = React.useId();
    const selectId = id ?? autoId;
    return (
      <div className="w-full">
        {label && <FieldLabel htmlFor={selectId}>{label}</FieldLabel>}
        <select
          ref={ref}
          id={selectId}
          className={cn(
            'h-11 w-full rounded-input border border-border bg-surface px-3 text-sm text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
            className
          )}
          {...props}
        >
          {children}
        </select>
      </div>
    );
  }
);
Select.displayName = 'Select';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string }>(
  ({ label, className, id, ...props }, ref) => {
    const autoId = React.useId();
    const areaId = id ?? autoId;
    return (
      <div className="w-full">
        {label && <FieldLabel htmlFor={areaId}>{label}</FieldLabel>}
        <textarea
          ref={ref}
          id={areaId}
          className={cn(
            'w-full rounded-input border border-border bg-surface px-3.5 py-2.5 text-sm text-text placeholder:text-text-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
            className
          )}
          {...props}
        />
      </div>
    );
  }
);
Textarea.displayName = 'Textarea';

/** Compact input for dense admin forms (the shared Input is sized for mobile ordering). */
export const TextField = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string }>(
  ({ label, hint, className, id, ...props }, ref) => {
    const autoId = React.useId();
    const inputId = id ?? autoId;
    return (
      <div className="w-full">
        {label && <FieldLabel htmlFor={inputId}>{label}</FieldLabel>}
        <input
          ref={ref}
          id={inputId}
          className={cn(
            'h-11 w-full rounded-input border border-border bg-surface px-3 text-sm text-text placeholder:text-text-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 disabled:opacity-60',
            className
          )}
          {...props}
        />
        {hint && <p className="text-xs text-text-muted mt-1">{hint}</p>}
      </div>
    );
  }
);
TextField.displayName = 'TextField';
