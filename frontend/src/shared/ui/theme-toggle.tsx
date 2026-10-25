'use client';

import * as React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/core/providers/ThemeProvider';
import { cn } from '@/shared/lib/cn';

/** Sun/moon button that flips light/dark for the current area (admin, restaurant or customer). */
export function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={label}
      aria-label={label}
      className={cn(
        'w-9 h-9 shrink-0 rounded-full bg-[#EAEAEA] dark:bg-surface-strong text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center transition-colors active:scale-95 shadow-xs',
        className
      )}
    >
      {/* Icon displays Sun for light mode (matching reference image) and Moon for dark mode */}
      {theme === null ? <Sun className="w-4 h-4 stroke-[1.8]" /> : isDark ? <Moon className="w-4 h-4 stroke-[1.8]" /> : <Sun className="w-4 h-4 stroke-[1.8]" />}
    </button>
  );
}

