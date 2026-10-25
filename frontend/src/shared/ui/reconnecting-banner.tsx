'use client';

import * as React from 'react';
import { Loader2 } from 'lucide-react';

interface ReconnectingBannerProps {
  isReconnecting?: boolean;
}

export function ReconnectingBanner({ isReconnecting }: ReconnectingBannerProps) {
  if (!isReconnecting) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-warning text-white px-3 py-1.5 text-xs font-medium flex items-center justify-center gap-2 shadow-sm transition-all animate-in slide-in-from-top duration-150"
    >
      <Loader2 className="w-3.5 h-3.5 animate-spin" />
      <span>Reconnecting to cafe live updates...</span>
    </div>
  );
}
