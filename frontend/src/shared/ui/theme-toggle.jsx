'use client';

import * as React from 'react';
import { flushSync } from 'react-dom';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/core/providers/ThemeProvider';
import { cn } from '@/shared/lib/cn';

/**
 * Theme switch with a circular reveal that expands from the clicked button across the screen
 * (View Transitions API). Falls back to an instant switch when unsupported or reduced motion is set.
 * Returns the current theme and a click handler so any button style can use the same animation.
 */
export function useThemeReveal() {
  const { theme, toggleTheme } = useTheme();

  const toggleWithReveal = React.useCallback(
    (event) => {
      if (
        typeof document === 'undefined' ||
        !document.startViewTransition ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        toggleTheme();
        return;
      }

      const rect = event.currentTarget.getBoundingClientRect();
      const x = event.clientX || rect.left + rect.width / 2;
      const y = event.clientY || rect.top + rect.height / 2;
      const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

      const transition = document.startViewTransition(() => {
        flushSync(() => toggleTheme());
      });

      transition.ready.then(() => {
        document.documentElement.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`] },
          { duration: 750, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', pseudoElement: '::view-transition-new(root)' }
        );
      });
    },
    [toggleTheme]
  );

  return { theme, isDark: theme === 'dark', toggleWithReveal };
}

export function ThemeToggle({ className }) {
  const { theme, isDark, toggleWithReveal } = useThemeReveal();
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      onClick={toggleWithReveal}
      title={label}
      aria-label={label}
      className={cn(
        'w-9 h-9 shrink-0 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 flex items-center justify-center transition-all duration-200 active:scale-95 shadow-xs border border-zinc-200/80 dark:border-zinc-700/80 cursor-pointer overflow-hidden group',
        className
      )}
    >
      <span className="transition-transform duration-300 transform group-hover:rotate-12 group-active:rotate-45">
        {theme === null ? (
          <Sun className="w-4 h-4 stroke-[1.8]" />
        ) : isDark ? (
          <Moon className="w-4 h-4 stroke-[1.8] text-amber-300" />
        ) : (
          <Sun className="w-4 h-4 stroke-[1.8] text-amber-500" />
        )}
      </span>
    </button>
  );
}

export default ThemeToggle;
