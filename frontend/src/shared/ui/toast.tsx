'use client';

import * as React from 'react';
import { X, CheckCircle2, AlertCircle, Info } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

export type ToastVariant = 'default' | 'success' | 'warning' | 'danger' | 'info';

type ToastItem = {
  id: string;
  message: string;
  variant: ToastVariant;
  duration: number;
};

interface ToastContextType {
  toast: (message: string, variant?: ToastVariant, duration?: number) => void;
}

const ToastContext = React.createContext<ToastContextType>({
  toast: () => {},
});

export function ToastContainer({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);

  const showToast = React.useCallback(
    (message: string, variant: ToastVariant = 'default', duration = 4000) => {
      const id = Math.random().toString(36).substring(2, 9);
      setToasts((prev) => [...prev, { id, message, variant, duration }]);

      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    },
    []
  );

  const removeToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toast: showToast }}>
      {children}
      {/* Toast Notification Viewport */}
      <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cn(
              'pointer-events-auto flex items-center justify-between gap-3 p-3.5 rounded-2xl shadow-xl border animate-in slide-in-from-bottom-3 duration-200 backdrop-blur-md',
              t.variant === 'success' && 'bg-emerald-50/95 border-emerald-300 text-emerald-900 dark:bg-emerald-950/95 dark:text-emerald-200 dark:border-emerald-800',
              t.variant === 'danger' && 'bg-rose-50/95 border-rose-300 text-rose-900 dark:bg-rose-950/95 dark:text-rose-200 dark:border-rose-800',
              t.variant === 'warning' && 'bg-amber-50/95 border-amber-300 text-amber-900 dark:bg-amber-950/95 dark:text-amber-200 dark:border-amber-800',
              t.variant === 'info' && 'bg-sky-50/95 border-sky-300 text-sky-900 dark:bg-sky-950/95 dark:text-sky-200 dark:border-sky-800',
              t.variant === 'default' && 'bg-surface/95 border-border text-text'
            )}
          >
            <div className="flex items-center gap-2.5 flex-1 min-w-0">
              {t.variant === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
              {t.variant === 'danger' && <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />}
              {t.variant === 'warning' && <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />}
              {t.variant === 'info' && <Info className="w-4 h-4 text-sky-600 shrink-0" />}
              <span className="text-xs font-semibold leading-snug truncate">{t.message}</span>
            </div>
            <button
              type="button"
              onClick={() => removeToast(t.id)}
              className="p-1 rounded-lg text-text-muted hover:text-text hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = React.useContext(ToastContext);
  return context;
}
