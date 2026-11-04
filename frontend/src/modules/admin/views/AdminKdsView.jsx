import React, { useState, useEffect } from 'react';
import {
  Flame,
  CheckCircle2,
  Clock,
  RefreshCw,
  Sparkles,
  Store,
  Filter,
  Check,
  Utensils,
  Timer,
  AlertCircle,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  ArrowLeft,
  ChefHat,
  CheckCheck,
  ArrowRight,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { errorMessage } from '@/modules/restaurant/api/client';
import { cn } from '@/shared/lib/cn';

export function AdminKdsView() {
  const [orders, setOrders] = useState([]);
  const [restaurants, setRestaurants] = useState([]);
  const [cafeFilter, setCafeFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [actionNotice, setActionNotice] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [immersiveKds, setImmersiveKds] = useState(false);
  const [liveClock, setLiveClock] = useState('');

  // Live seconds clock like screenshot 1
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setLiveClock(
        now.toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        }).toLowerCase()
      );
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, []);

  const loadData = async () => {
    setLoading(true);
    const [ords, rests] = await Promise.all([
      adminService.getOrders(),
      adminService.getRestaurants(),
    ]);
    setOrders(ords);
    setRestaurants(rests);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleUpdateStatus = async (orderId, newStatus) => {
    try {
      const updated = await adminService.updateOrderStatus(orderId, newStatus);
      setOrders(adminService.getOrdersSync());
      showNotice(`Ticket ${updated?.order_no || ''} moved to ${newStatus.toUpperCase()}`);
    } catch (err) {
      showNotice(errorMessage(err));
    }
  };

  const showNotice = (msg) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(''), 3000);
  };

  const filtered = orders.filter((o) => {
    const matchesCafe = cafeFilter === 'all' || o.cafe_id === cafeFilter;
    const isKitchen = o.order_status === 'preparing' || o.order_status === 'new' || o.order_status === 'ready';
    return matchesCafe && isKitchen;
  });

  const preparingCount = orders.filter((o) => o.order_status === 'preparing').length;
  const newTicketsCount = orders.filter((o) => o.order_status === 'new').length;
  const readyCount = orders.filter((o) => o.order_status === 'ready').length;
  const totalActiveKitchen = newTicketsCount + preparingCount + readyCount;

  const getElapsedMins = (created_at, fallback = 15) => {
    if (!created_at) return `${fallback}m`;
    const diff = Math.max(1, Math.floor((Date.now() - new Date(created_at).getTime()) / 60000));
    return `${diff}m`;
  };

  return (
    <div className={cn('space-y-6', immersiveKds && 'fixed inset-0 z-50 bg-[#121316] text-white p-4 sm:p-6 overflow-y-auto')}>
      {/* Toast Notice */}
      {actionNotice && (
        <div className="fixed bottom-6 right-6 z-50 bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2 text-xs font-semibold animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Sparkles className="w-4 h-4 text-emerald-400" />
          <span>{actionNotice}</span>
        </div>
      )}

      {/* Top Header */}
      {!immersiveKds ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              Kitchen Operations Command
            </span>
            <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
              Kitchen KDS Live Station Monitor
            </h1>
            <p className="text-xs text-zinc-500 mt-0.5">
              Real-time multi-tenant kitchen display station telemetry, cooking timers, and dish preparation queues.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Cafe Switcher */}
            <div className="flex items-center gap-1.5 bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-xl px-3 py-1.5 text-xs shadow-2xs">
              <Store className="w-3.5 h-3.5 text-zinc-400" />
              <select
                value={cafeFilter}
                onChange={(e) => setCafeFilter(e.target.value)}
                className="bg-transparent font-semibold text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer"
              >
                <option value="all">All Kitchen Stations</option>
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Switch to Immersive KDS Station */}
            <button
              onClick={() => setImmersiveKds(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 transition-all shadow-xs cursor-pointer active:scale-95"
            >
              <ChefHat className="w-4 h-4" />
              <span>Station Mode (Dark)</span>
            </button>

            <button
              onClick={loadData}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>
      ) : (
        /* Immersive Dark KDS Top Bar matching Screenshot 1 */
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-zinc-800">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setImmersiveKds(false)}
              className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition-colors cursor-pointer"
              title="Exit Immersive KDS"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center">
              <ChefHat className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-base text-white tracking-tight">Kitchen KDS</h1>
                <span className="text-[11px] font-semibold text-rose-400 bg-rose-950/60 border border-rose-800/60 px-2 py-0.5 rounded-full flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" /> Live Station
                </span>
              </div>
              <p className="text-[11px] text-zinc-400">Live Cooking Station</p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden sm:inline-flex items-center px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-300">
              Active Kitchen Orders: <span className="text-amber-400 font-bold ml-1.5 tabular-nums">{totalActiveKitchen}</span>
            </div>

            <div className="font-mono text-amber-400 text-sm font-bold tracking-wider tabular-nums">
              {liveClock}
            </div>

            <button
              onClick={() => setSoundEnabled(!soundEnabled)}
              className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-emerald-400 hover:bg-zinc-800 transition-colors cursor-pointer"
              title={soundEnabled ? 'Mute Alert Chimes' : 'Enable Alert Chimes'}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-zinc-500" />}
            </button>

            <button
              onClick={() => setImmersiveKds(false)}
              className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
              title="Exit Fullscreen"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* KPI Stats Strip (in standard mode) */}
      {!immersiveKds && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-2xs">
            <span className="text-[11px] font-bold uppercase text-zinc-400">New Tickets</span>
            <p className="text-xl font-bold text-rose-600 mt-0.5">{newTicketsCount}</p>
            <span className="text-[10px] text-rose-600 font-semibold">Needs kitchen prep</span>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-2xs">
            <span className="text-[11px] font-bold uppercase text-zinc-400">Cooking In Prep</span>
            <p className="text-xl font-bold text-amber-600 mt-0.5">{preparingCount}</p>
            <span className="text-[10px] text-amber-600 font-semibold">On the fire / stove</span>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-2xs">
            <span className="text-[11px] font-bold uppercase text-zinc-400">Ready to Deliver</span>
            <p className="text-xl font-bold text-emerald-600 mt-0.5">{readyCount}</p>
            <span className="text-[10px] text-emerald-600 font-semibold">Pass counter ready</span>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-2xs">
            <span className="text-[11px] font-bold uppercase text-zinc-400">Avg Prep Speed</span>
            <p className="text-xl font-bold text-zinc-800 dark:text-zinc-100 mt-0.5">11.4 mins</p>
            <span className="text-[10px] text-zinc-400 font-medium">Optimal kitchen performance</span>
          </div>
        </div>
      )}

      {/* KDS 3 Columns Grid matching Screenshot 1 */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Column 1: New Tickets */}
        <div className="space-y-3">
          <div className={cn(
            'flex items-center justify-between pb-2',
            immersiveKds ? 'border-b border-rose-500/30' : 'border-b border-rose-200/80 dark:border-rose-900/60'
          )}>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
              <h3 className={cn(
                'font-extrabold text-sm uppercase tracking-wider',
                immersiveKds ? 'text-white' : 'text-rose-700 dark:text-rose-400'
              )}>
                New Tickets
              </h3>
            </div>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-500 text-white">
              {newTicketsCount}
            </span>
          </div>

          <div className="space-y-3">
            {filtered
              .filter((o) => o.order_status === 'new')
              .map((order) => (
                <KdsTicketCard
                  key={order.id}
                  order={order}
                  immersive={immersiveKds}
                  elapsedMins={getElapsedMins(order.created_at, 15)}
                  actionLabel="Accept & Start Cooking →"
                  onAction={() => handleUpdateStatus(order.id, 'preparing')}
                />
              ))}

            {newTicketsCount === 0 && (
              <div className={cn(
                'rounded-2xl border border-dashed p-8 text-center text-xs',
                immersiveKds ? 'border-zinc-800 text-zinc-500' : 'border-zinc-200 dark:border-zinc-800 text-zinc-400'
              )}>
                No new kitchen tickets
              </div>
            )}
          </div>
        </div>

        {/* Column 2: Cooking / In Prep */}
        <div className="space-y-3">
          <div className={cn(
            'flex items-center justify-between pb-2',
            immersiveKds ? 'border-b border-amber-500/30' : 'border-b border-amber-200/80 dark:border-amber-900/60'
          )}>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse" />
              <h3 className={cn(
                'font-extrabold text-sm uppercase tracking-wider',
                immersiveKds ? 'text-white' : 'text-amber-700 dark:text-amber-400'
              )}>
                Cooking / In Prep
              </h3>
            </div>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-500 text-zinc-950 font-mono">
              {preparingCount}
            </span>
          </div>

          <div className="space-y-3">
            {filtered
              .filter((o) => o.order_status === 'preparing')
              .map((order) => (
                <KdsTicketCard
                  key={order.id}
                  order={order}
                  immersive={immersiveKds}
                  elapsedMins={getElapsedMins(order.created_at, 23)}
                  actionLabel="Mark Food as Ready ✓"
                  onAction={() => handleUpdateStatus(order.id, 'ready')}
                />
              ))}

            {preparingCount === 0 && (
              <div className={cn(
                'rounded-2xl border border-dashed p-8 text-center text-xs',
                immersiveKds ? 'border-zinc-800 text-zinc-500' : 'border-zinc-200 dark:border-zinc-800 text-zinc-400'
              )}>
                No tickets in preparation
              </div>
            )}
          </div>
        </div>

        {/* Column 3: Ready to Deliver */}
        <div className="space-y-3">
          <div className={cn(
            'flex items-center justify-between pb-2',
            immersiveKds ? 'border-b border-emerald-500/30' : 'border-b border-emerald-200/80 dark:border-emerald-900/60'
          )}>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              <h3 className={cn(
                'font-extrabold text-sm uppercase tracking-wider',
                immersiveKds ? 'text-white' : 'text-emerald-700 dark:text-emerald-400'
              )}>
                Ready to Deliver
              </h3>
            </div>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-500 text-white">
              {readyCount}
            </span>
          </div>

          <div className="space-y-3">
            {filtered
              .filter((o) => o.order_status === 'ready')
              .map((order) => (
                <KdsTicketCard
                  key={order.id}
                  order={order}
                  immersive={immersiveKds}
                  elapsedMins={getElapsedMins(order.created_at, 31)}
                  actionLabel="Delivered to Table ✓"
                  onAction={() => handleUpdateStatus(order.id, 'served')}
                />
              ))}

            {readyCount === 0 && (
              <div className={cn(
                'rounded-2xl border border-dashed p-8 text-center text-xs',
                immersiveKds ? 'border-zinc-800 text-zinc-500' : 'border-zinc-200 dark:border-zinc-800 text-zinc-400'
              )}>
                No dishes ready for pick up
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// Subcomponent: Individual KDS Cooking Station Ticket matching Screenshot 1
function KdsTicketCard({ order, immersive, elapsedMins, actionLabel, onAction }) {
  return (
    <div className={cn(
      'rounded-2xl p-4 shadow-sm space-y-3 transition-all',
      immersive 
        ? 'bg-white text-zinc-900 border border-zinc-200 shadow-md' 
        : 'bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-800 dark:text-zinc-100 shadow-xs'
    )}>
      {/* Top Header Row */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="font-extrabold text-base text-zinc-900">
            Table {order.table_number}
          </span>
          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-600">
            DINE-IN
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-zinc-400">
            {order.order_no}
          </span>
          <span className="text-xs font-bold text-rose-500 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200 flex items-center gap-1">
            <Clock className="w-3 h-3" />
            {elapsedMins}
          </span>
        </div>
      </div>

      {/* Guest Name & Cafe */}
      <div className="flex items-center justify-between text-xs">
        <p className="font-medium text-zinc-500">
          Guest: <span className="font-semibold text-zinc-900">{order.customer_name}</span>
        </p>
        <span className="text-[10px] text-zinc-400 font-medium truncate max-w-[120px]">
          {order.cafe_name}
        </span>
      </div>

      {/* Recipe Items with Modifiers & Notes */}
      <div className="space-y-2 py-1 text-xs border-y border-zinc-100">
        {(order.items || [{ name: order.items_summary, quantity: 1 }]).map((item, idx) => (
          <div key={idx} className="space-y-1">
            <div className="flex items-center justify-between font-bold text-zinc-900">
              <span>{item.quantity}× {item.name}</span>
            </div>
            {item.options && (
              <p className="text-[11px] text-zinc-400 font-medium">
                + {item.options}
              </p>
            )}
          </div>
        ))}

        {/* Cooking instruction note bubble */}
        {order.notes && (
          <div className="p-2 rounded-xl bg-zinc-50 text-[11px] text-zinc-600 italic border border-zinc-200/60">
            “{order.notes}”
          </div>
        )}
      </div>

      {/* Bottom Action Button */}
      <button
        onClick={onAction}
        className="w-full py-2.5 rounded-xl text-xs font-bold bg-[#18191d] hover:bg-black text-white transition-all shadow-xs cursor-pointer flex items-center justify-center gap-1.5 active:scale-98"
      >
        <span>{actionLabel}</span>
      </button>
    </div>
  );
}

