'use client';

import * as React from 'react';
import Link from 'next/link';
import { ChefHat, Maximize2, Minimize2, Volume2, VolumeX, Clock, ArrowRight, Sparkles, Flame, CheckCircle2 } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/lib/cn';
import { useBoard } from '../api/hooks';
import { OrderCard, useNow } from '../components/OrderCard';
import { OrderDetailDrawer } from '../components/OrderDetailDrawer';
import { usePanelConnection } from '../realtime/PanelRealtimeProvider';
import { isSoundEnabled, playAlert, setSoundEnabled, unlockAudio } from '../lib/alerts';

const KDS_COLUMNS = [
  { 
    status: 'new', 
    title: 'New Tickets', 
    subtitle: 'Needs kitchen acceptance',
    dot: 'bg-blue-500', 
    accent: 'border-blue-500',
    icon: Sparkles
  },
  { 
    status: 'preparing', 
    title: 'Cooking / In Prep', 
    subtitle: 'Currently on stove / oven',
    dot: 'bg-amber-500', 
    accent: 'border-amber-500',
    icon: Flame
  },
  { 
    status: 'ready', 
    title: 'Ready for Pickup', 
    subtitle: 'Plated & ready to deliver',
    dot: 'bg-emerald-500', 
    accent: 'border-emerald-500',
    icon: CheckCircle2
  },
];

export function KitchenView() {
  const { data: board, isLoading } = useBoard();
  const [openId, setOpenId] = React.useState(null);
  const [isFullscreen, setIsFullscreen] = React.useState(false);
  const now = useNow(15_000);
  const connection = usePanelConnection();
  const [sound, setSound] = React.useState(true);

  React.useEffect(() => {
    setSound(isSoundEnabled());
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    setSoundEnabled(next);
    if (next) {
      unlockAudio();
      playAlert('order');
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const clock = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(now);

  const kitchenOrders = (board?.orders ?? []).filter((o) =>
    ['new', 'preparing', 'ready'].includes(o.order_status)
  );

  return (
    <div className={cn(
      "space-y-4 max-w-[1700px] mx-auto select-none",
      isFullscreen && "fixed inset-0 z-50 bg-[#121316] text-white p-6 overflow-y-auto"
    )}>
      {/* Modern KDS Operational Toolbar */}
      <div className={cn(
        "flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl border shadow-xs transition-all",
        isFullscreen 
          ? "bg-[#181a1e] border-[#26282e] text-white" 
          : "bg-white dark:bg-zinc-900 border-zinc-200/90 dark:border-zinc-800"
      )}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 flex items-center justify-center font-bold shadow-xs">
            <ChefHat className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-black tracking-tight text-zinc-950 dark:text-zinc-50">
                Kitchen Display System (KDS)
              </h1>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 tabular-nums">
                {kitchenOrders.length} Active
              </span>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">
              Live Cooking Station · Real-time floor sync
            </p>
          </div>
        </div>

        {/* Right Station Controls */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className={cn(
            "flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold font-mono tabular-nums",
            isFullscreen 
              ? "bg-[#202328] border-[#2e3238] text-amber-300" 
              : "bg-zinc-100 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200"
          )}>
            <Clock className="w-3.5 h-3.5 text-zinc-400" />
            <span>{clock}</span>
          </div>

          <button
            type="button"
            onClick={toggleSound}
            title={sound ? "Audio Chime Active (click to mute)" : "Muted"}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer",
              sound
                ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800"
                : "bg-zinc-100 text-zinc-500 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700"
            )}
          >
            {sound ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{sound ? "Chime On" : "Muted"}</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className={cn(
              "flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold border transition shadow-xs cursor-pointer",
              isFullscreen
                ? "bg-amber-400 hover:bg-amber-500 text-zinc-950 border-amber-400"
                : "bg-zinc-950 hover:bg-black text-white dark:bg-white dark:text-zinc-950 border-transparent"
            )}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{isFullscreen ? "Exit TV Mode" : "TV Mode (Full Screen)"}</span>
          </button>
        </div>
      </div>

      {/* 3 High-Legibility Kitchen Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {KDS_COLUMNS.map((col) => {
          const orders = (board?.orders ?? []).filter((o) => o.order_status === col.status);
          const Icon = col.icon;
          return (
            <section
              key={col.status}
              className={cn(
                "rounded-2xl border p-3 flex flex-col justify-start transition-all",
                isFullscreen
                  ? "bg-[#181a1e] border-[#26282e]"
                  : "bg-[#f1f3f6]/80 dark:bg-zinc-900/60 border-zinc-200/90 dark:border-zinc-800"
              )}
            >
              {/* Column Header */}
              <header className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-zinc-200/80 dark:border-zinc-800 px-1">
                <div className="flex items-center gap-2">
                  <span className={cn("w-2.5 h-2.5 rounded-full", col.dot)} />
                  <div>
                    <h3 className={cn(
                      "font-bold text-xs uppercase tracking-wider",
                      isFullscreen ? "text-white" : "text-zinc-900 dark:text-zinc-100"
                    )}>
                      {col.title}
                    </h3>
                  </div>
                </div>
                <span className={cn(
                  "w-6 h-6 rounded-full font-bold text-xs flex items-center justify-center border shadow-2xs tabular-nums",
                  isFullscreen
                    ? "bg-[#22252a] text-white border-zinc-700"
                    : "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 border-zinc-200 dark:border-zinc-700"
                )}>
                  {orders.length}
                </span>
              </header>

              {/* Tickets Stack */}
              <div className="space-y-3 xl:max-h-[calc(100dvh-14rem)] xl:overflow-y-auto no-scrollbar">
                {orders.map((o) => (
                  <OrderCard key={o.id} order={o} now={now} onOpen={setOpenId} kitchen />
                ))}

                {orders.length === 0 && (
                  <div className={cn(
                    "text-center py-16 rounded-xl border border-dashed",
                    isFullscreen
                      ? "border-zinc-800 bg-zinc-900/30 text-zinc-600"
                      : "border-zinc-200 dark:border-zinc-800 bg-white/40 dark:bg-zinc-900/20 text-zinc-400"
                  )}>
                    <Icon className="w-6 h-6 mx-auto mb-1.5 opacity-40" />
                    <p className="text-xs font-semibold">No orders in this stage</p>
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <OrderDetailDrawer orderId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}

export default KitchenView;
