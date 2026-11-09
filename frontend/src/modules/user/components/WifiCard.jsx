import React from 'react';
import { Wifi } from 'lucide-react';

/** The restaurant's guest Wi-Fi, from the panel's Storefront page. Renders nothing when none is set. */
export function WifiCard({ storefront }) {
  if (!storefront?.wifi_name) return null;
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-zinc-50 p-3">
      <div className="w-9 h-9 rounded-xl bg-diner/20 text-zinc-900 flex items-center justify-center shrink-0">
        <Wifi className="w-4 h-4" />
      </div>
      <div className="min-w-0 text-xs">
        <p className="font-bold text-zinc-900 truncate">Wi-Fi: {storefront.wifi_name}</p>
        {storefront.wifi_password && (
          <p className="text-zinc-500 mt-0.5">
            Password <span className="font-mono font-semibold text-zinc-800 select-all">{storefront.wifi_password}</span>
          </p>
        )}
      </div>
    </div>
  );
}

export default WifiCard;
