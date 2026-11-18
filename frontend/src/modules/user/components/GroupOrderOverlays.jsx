import React from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Users, X, ArrowRight } from 'lucide-react';
import { useGroupOrder } from '../context/GroupOrderContext';

/**
 * Global non-intrusive group overlays mounted inside DinerShell:
 *  - Live friend activity toast ("Priya added Cold Coffee")
 *  - Celebratory order-placed banner for non-host members ("Rahul placed the group order · Track live ->")
 */
export function GroupOrderOverlays() {
  const navigate = useNavigate();
  const {
    activityToast,
    dismissActivityToast,
    orderPlacedBanner,
    dismissOrderPlacedBanner,
  } = useGroupOrder();

  return (
    <>
      {activityToast && (
        <div
          key={activityToast.id}
          role="status"
          aria-live="polite"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-2rem)] max-w-sm pointer-events-none"
        >
          <div className="pointer-events-auto mx-auto w-fit max-w-full rounded-full bg-zinc-900/95 backdrop-blur-md text-white px-3.5 py-2 shadow-lg flex items-center gap-2 text-xs font-semibold">
            <Users className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="truncate">{activityToast.text}</span>
            <button
              type="button"
              onClick={dismissActivityToast}
              aria-label="Dismiss notification"
              className="text-zinc-400 hover:text-white ml-0.5 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {orderPlacedBanner && (
        <div
          role="status"
          aria-live="assertive"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-[65] w-[calc(100%-2rem)] max-w-md"
        >
          <div className="rounded-2xl border border-emerald-200 bg-white shadow-xl p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-9 h-9 shrink-0 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5 stroke-[2.4]" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-zinc-950 truncate">
                  {orderPlacedBanner.placedBy} placed the group order!
                </p>
                <p className="text-[11px] text-zinc-500 truncate">
                  {orderPlacedBanner.order?.orderId || 'Sent to kitchen'} · You can track it live or add Round 2
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  dismissOrderPlacedBanner();
                  navigate('/user/orders');
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-zinc-900 text-white px-3 py-1.5 text-[11px] font-bold cursor-pointer"
              >
                <span>Track</span>
                <ArrowRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={dismissOrderPlacedBanner}
                aria-label="Close banner"
                className="p-1 text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default GroupOrderOverlays;

