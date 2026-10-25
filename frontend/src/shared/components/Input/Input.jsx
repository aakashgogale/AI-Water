import React from 'react';
import { cn } from '@/shared/utils/helpers';

export const Input = React.forwardRef(
  (
    {
      label,
      isOptional = false,
      error,
      helperText,
      leftIcon: LeftIcon,
      rightIcon: RightIcon,
      className,
      id,
      ...props
    },
    ref
  ) => {
    const inputId = id || (label ? label.toLowerCase().replace(/[^a-z0-9]/g, '-') : undefined);

    return (
      <div className="w-full flex flex-col space-y-1.5">
        {label && (
          <div className="flex items-center justify-between">
            <label htmlFor={inputId} className="text-xs font-semibold text-zinc-800">
              {label}
            </label>
            {isOptional && (
              <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                Optional
              </span>
            )}
          </div>
        )}
        <div className="relative flex items-center">
          {LeftIcon && (
            <div className="absolute left-3.5 text-zinc-400 pointer-events-none flex items-center">
              <LeftIcon className="w-4 h-4" />
            </div>
          )}
          <input
            id={inputId}
            ref={ref}
            className={cn(
              'w-full bg-zinc-50/70 border border-zinc-200/90 text-zinc-900 text-sm rounded-xl px-3.5 py-2.5 transition-all',
              'placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 focus:border-zinc-900 focus:bg-white',
              LeftIcon ? 'pl-10' : 'pl-3.5',
              RightIcon ? 'pr-10' : 'pr-3.5',
              error && 'border-red-400 focus:border-red-500 focus:ring-red-100',
              className
            )}
            {...props}
          />
          {RightIcon && (
            <div className="absolute right-3.5 text-zinc-400 flex items-center">
              <RightIcon className="w-4 h-4" />
            </div>
          )}
        </div>
        {error && <span className="text-xs text-red-500 font-medium">{error}</span>}
        {!error && helperText && <span className="text-[11px] text-zinc-400">{helperText}</span>}
      </div>
    );
  }
);

Input.displayName = 'Input';
export default Input;

