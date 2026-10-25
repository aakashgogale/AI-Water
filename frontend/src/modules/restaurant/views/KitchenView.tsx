'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, Maximize, ChefHat, Volume2, Clock, Sparkles } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { ThemeToggle } from '@/shared/ui/theme-toggle';
import { useBoard } from '../api/hooks';
import type { OrderStatus } from '../api/types';
import { OrderCard, useNow } from '../components/OrderCard';
import { OrderDetailDrawer } from '../components/OrderDetailDrawer';
import { usePanelConnection } from '../realtime/PanelRealtimeProvider';
import { isSoundEnabled, playAlert, setSoundEnabled, unlockAudio } from '../lib/alerts';

const KDS_COLUMNS: { status: OrderStatus; title: string; accent: string; badge: string }[] = [
  { status: 'new', title: 'New Tickets', accent: 'border-t-rose-500', badge: 'bg-rose-500 text-white' },
  { status: 'preparing', title: 'Cooking / In Prep', accent: 'border-t-brand-500', badge: 'bg-brand-500 text-white' },
  { status: 'ready', title: 'Ready to Deliver', accent: 'border-t-emerald-500', badge: 'bg-emerald-500 text-white' },
];

/** Full-screen kitchen ticket view for a wall-mounted tablet or TV. No prices, oversized text. */
export function KitchenView() {
  const { data: board } = useBoard();
  const [openId, setOpenId] = React.useState<string | null>(null);
  const now = useNow(15_000);
  const connection = usePanelConnection();
  const [sound, setSound] = React.useState(true);

  React.useEffect(() => {
    setSound(isSoundEnabled());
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

  const clock = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(now);

  const totalKitchenTickets = (board?.orders ?? []).filter((o) => ['new', 'preparing', 'ready'].includes(o.order_status)).length;

  return (
    <div className="min-h-dvh bg-zinc-950 text-white select-none">
      {/* KDS Header Bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-zinc-800 bg-zinc-900/95 backdrop-blur px-5 h-16">
        <div className="flex items-center gap-3">
          <Link 
            href="/restaurant/orders" 
            className="p-2 -ml-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-colors cursor-pointer" 
            aria-label="Back to panel"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>

          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-amber-400 text-zinc-950 flex items-center justify-center font-black">
              <ChefHat className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-black text-lg tracking-tight leading-none">Kitchen KDS</h1>
              <p className="text-[10px] text-zinc-400 font-medium mt-0.5">Live Cooking Station</p>
            </div>
          </div>

          <span
            className={cn(
              'ml-2 text-xs font-bold rounded-full px-2.5 py-1 flex items-center gap-1.5',
              connection === 'connected' ? 'bg-emerald-950 text-emerald-400 border border-emerald-800' : 'bg-rose-950 text-rose-400 border border-rose-800'
            )}
          >
            <span className={cn('w-2 h-2 rounded-full', connection === 'connected' ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400')} />
            {connection === 'connected' ? 'Live Network' : 'Reconnecting'}
          </span>
        </div>

        {/* Center Active Count */}
        <div className="hidden md:flex items-center gap-2 bg-zinc-800/80 border border-zinc-700 px-4 py-1.5 rounded-xl">
          <span className="text-xs text-zinc-400 font-medium">Active Kitchen Orders:</span>
          <span className="text-base font-black text-amber-400 tabular-nums">{totalKitchenTickets}</span>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-3">
          <span className="text-xl sm:text-2xl font-black tabular-nums tracking-wider text-amber-300 font-mono">
            {clock}
          </span>

          <button
            onClick={toggleSound}
            title={sound ? 'Kitchen Chime Active' : 'Sound Muted'}
            className={cn(
              'p-2 rounded-xl transition-colors cursor-pointer',
              sound ? 'bg-emerald-900/60 text-emerald-400 border border-emerald-700' : 'bg-zinc-800 text-zinc-500'
            )}
          >
            <Volume2 className="w-5 h-5" />
          </button>

          <button
            className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-colors cursor-pointer"
            aria-label="Full screen"
            onClick={() => document.documentElement.requestFullscreen?.().catch(() => undefined)}
            title="Toggle Fullscreen"
          >
            <Maximize className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* KDS 3-Column Display */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 p-5">
        {KDS_COLUMNS.map((col) => {
          const orders = (board?.orders ?? []).filter((o) => o.order_status === col.status);
          return (
            <section 
              key={col.status} 
              className={cn(
                'rounded-3xl bg-zinc-900/90 border border-zinc-800 border-t-4 p-4 shadow-xl', 
                col.accent
              )}
            >
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-zinc-800">
                <h2 className="font-black text-xl tracking-tight text-white flex items-center gap-2">
                  <span>{col.title}</span>
                </h2>
                <span className={cn('text-sm font-black px-2.5 py-0.5 rounded-full tabular-nums shadow-xs', col.badge)}>
                  {orders.length}
                </span>
              </div>

              <div className="space-y-4">
                {orders.map((o) => (
                  <OrderCard key={o.id} order={o} now={now} onOpen={setOpenId} kitchen />
                ))}

                {orders.length === 0 && (
                  <div className="text-center py-16 border-2 border-dashed border-zinc-800 rounded-2xl bg-zinc-950/40">
                    <p className="text-sm font-semibold text-zinc-500">No tickets in this stage</p>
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
