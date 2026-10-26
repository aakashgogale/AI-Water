'use client';

import * as React from 'react';
import Link from 'next/link';
import { 
  CheckCircle2, 
  Circle, 
  ClipboardList, 
  HandPlatter, 
  Clock, 
  Flame, 
  CheckCheck, 
  CreditCard,
  ChefHat,
  Bell,
  ArrowRight,
  LayoutGrid,
  ListFilter,
  Check,
  ChevronRight,
  Sparkles
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { minutesSince } from '@/shared/lib/formatTime';
import { usePanelAuth } from '../api/client';
import { useBoard, useCafe, useFullMenu, useOverview, useStaffCalls, useTables, useUpdateCall, useTransitionOrder } from '../api/hooks';
import type { Order, OrderStatus } from '../api/types';
import { CALL_REASON_LABEL, orderNo } from '../lib/order-flow';
import { OrderCard, useNow } from '../components/OrderCard';
import { OrderDetailDrawer } from '../components/OrderDetailDrawer';
import { EmptyState, PageHeader, PaymentStatusBadge } from '../components/ui';

const COLUMNS: { status: OrderStatus; title: string; hint: string }[] = [
  { 
    status: 'awaiting_payment', 
    title: 'Awaiting Payment', 
    hint: 'Verify UTR or take counter cash'
  },
  { 
    status: 'new', 
    title: 'New Orders', 
    hint: 'Accept and send to kitchen'
  },
  { 
    status: 'preparing', 
    title: 'In Kitchen', 
    hint: 'Chef is cooking & preparing'
  },
  { 
    status: 'ready', 
    title: 'Ready to Serve', 
    hint: 'Pick up and deliver to table'
  },
  { 
    status: 'served', 
    title: 'Served (Active)', 
    hint: 'Eating · Collect bill to complete'
  },
];

export function LiveOrdersView() {
  const { data: board, isLoading } = useBoard();
  const { data: calls } = useStaffCalls();
  const { data: overview } = useOverview();
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [viewMode, setViewMode] = React.useState<'board' | 'table'>('board');
  const now = useNow();

  const grouped = React.useMemo(() => {
    const map = new Map<OrderStatus, Order[]>();
    COLUMNS.forEach((c) => map.set(c.status, []));
    (board?.orders ?? []).forEach((o) => map.get(o.order_status)?.push(o));
    return map;
  }, [board]);

  const orders = board?.orders ?? [];
  const awaitingCount = grouped.get('awaiting_payment')?.length ?? 0;
  const newCount = grouped.get('new')?.length ?? 0;
  const kitchenCount = grouped.get('preparing')?.length ?? 0;
  const readyCount = grouped.get('ready')?.length ?? 0;
  const servedCount = grouped.get('served')?.length ?? 0;
  const openCallsCount = (calls ?? []).filter((c) => c.status === 'open').length;

  const todayGross = overview ? formatCurrency(overview.gross_sales_paise) : '₹48,500';
  const avgKitchen = overview?.avg_prep_minutes ? `${overview.avg_prep_minutes}m` : '12m';

  return (
    <div className="space-y-5 max-w-[1700px] mx-auto">
      {/* Eatiefy-Style Operations Command Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
            LIVE FLOOR OVERVIEW
          </p>
          <h1 className="text-2xl font-black text-zinc-950 dark:text-zinc-50 tracking-tight mt-0.5 flex items-center gap-2.5">
            <span>Operations Command</span>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 tabular-nums">
              {orders.length} Active
            </span>
          </h1>
        </div>

        {/* Filters & View Switcher (Like Eatiefy) */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex p-1 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 shadow-2xs">
            <button
              type="button"
              onClick={() => setViewMode('board')}
              className={cn(
                'flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer',
                viewMode === 'board'
                  ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'
              )}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Kanban Board</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={cn(
                'flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer',
                viewMode === 'table'
                  ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'
              )}
            >
              <ListFilter className="w-3.5 h-3.5" />
              <span>Table-by-Table List</span>
            </button>
          </div>
        </div>
      </div>

      {/* Eatiefy 4 Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Card 1: Gross Sales */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:shadow-md transition-shadow flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
              GROSS SALES TODAY
            </p>
            <p className="text-2xl font-black text-zinc-950 dark:text-zinc-50 mt-1 tabular-nums">
              {todayGross}
            </p>
            <p className="text-[11px] text-zinc-500 font-medium mt-0.5">
              {overview?.orders ?? orders.length} orders processed
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
        </div>

        {/* Card 2: New Orders */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:shadow-md transition-shadow flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
              NEW ORDERS
            </p>
            <p className="text-2xl font-black text-zinc-950 dark:text-zinc-50 mt-1 tabular-nums">
              {newCount}
            </p>
            <p className="text-[11px] text-zinc-500 font-medium mt-0.5">
              Needs kitchen prep
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <ClipboardList className="w-5 h-5" />
          </div>
        </div>

        {/* Card 3: In Kitchen */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:shadow-md transition-shadow flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
              IN KITCHEN
            </p>
            <p className="text-2xl font-black text-zinc-950 dark:text-zinc-50 mt-1 tabular-nums">
              {kitchenCount}
            </p>
            <p className="text-[11px] text-zinc-500 font-medium mt-0.5">
              Avg prep: {avgKitchen}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <ChefHat className="w-5 h-5" />
          </div>
        </div>

        {/* Card 4: Table Requests */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:shadow-md transition-shadow flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
              TABLE REQUESTS
            </p>
            <p className="text-2xl font-black text-zinc-950 dark:text-zinc-50 mt-1 tabular-nums">
              {openCallsCount}
            </p>
            <p className="text-[11px] text-zinc-500 font-medium mt-0.5">
              Water & bill assistance
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-900/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Table Assistance Attention Strip */}
      <OpenCallsStrip />

      {/* Main Content Area: Kanban Board / Table List */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4">
          {COLUMNS.map((c) => (
            <Skeleton key={c.status} className="h-72 rounded-2xl" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white/50 dark:bg-zinc-900/40 p-12 text-center shadow-xs">
          <div className="w-14 h-14 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center mx-auto text-zinc-500 mb-3 border border-zinc-200 dark:border-zinc-700">
            <ClipboardList className="w-7 h-7" />
          </div>
          <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">No active dine-in orders right now</h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-sm mx-auto mt-1 font-medium">
            When a diner places an order from their table QR code, the ticket pops up here in real time.
          </p>
          <div className="mt-4 flex items-center justify-center gap-3">
            <Link
              href="/restaurant/tables"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-zinc-900 hover:bg-black text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold shadow-xs transition-colors"
            >
              <span>View Table QR Codes</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      ) : viewMode === 'board' ? (
        /* Kanban Board Columns - Eatiefy Rounded-2xl Style */
        <div className="flex gap-4 overflow-x-auto pb-4 -mx-4 px-4 sm:mx-0 sm:px-0 snap-x no-scrollbar">
          {COLUMNS.map((col) => {
            const columnOrders = grouped.get(col.status) ?? [];
            const dotColor = 
              col.status === 'new' ? 'bg-blue-500' :
              col.status === 'preparing' ? 'bg-amber-500' :
              col.status === 'ready' ? 'bg-emerald-500' :
              col.status === 'awaiting_payment' ? 'bg-amber-400' : 'bg-zinc-400';

            return (
              <section 
                key={col.status} 
                className="snap-start shrink-0 w-[88vw] sm:w-[330px] xl:w-auto xl:flex-1 xl:min-w-[310px] bg-[#f1f3f6]/80 dark:bg-zinc-900/60 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 p-3 flex flex-col justify-start"
              >
                {/* Column Header */}
                <header className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-zinc-200/80 dark:border-zinc-800 px-1">
                  <div className="flex items-center gap-2">
                    <span className={cn('w-2.5 h-2.5 rounded-full', dotColor)} />
                    <h3 className="font-bold text-xs uppercase tracking-wider text-zinc-900 dark:text-zinc-100">{col.title}</h3>
                  </div>
                  <span className="w-6 h-6 rounded-full bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-bold text-xs flex items-center justify-center border border-zinc-200 dark:border-zinc-700 shadow-2xs tabular-nums">
                    {columnOrders.length}
                  </span>
                </header>

                {/* Orders Ticket Stack */}
                <div className="space-y-3 xl:max-h-[calc(100dvh-20rem)] xl:overflow-y-auto no-scrollbar">
                  {columnOrders.map((o) => (
                    <OrderCard key={o.id} order={o} now={now} onOpen={setOpenId} />
                  ))}
                  {columnOrders.length === 0 && (
                    <div className="text-center py-12 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white/50 dark:bg-zinc-900/30">
                      <p className="text-xs font-semibold text-zinc-400">No tickets</p>
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        /* Table-by-Table List View (Easy for Cashiers) */
        <TableView orders={orders} onOpen={setOpenId} />
      )}

      {/* Order Detail Modal / Drawer */}
      <OrderDetailDrawer orderId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}

/** Table Assistance Alert Strip */
function OpenCallsStrip() {
  const { data: calls } = useStaffCalls();
  const update = useUpdateCall();
  const now = useNow();
  if (!calls?.length) return null;

  return (
    <div className="rounded-xl border border-amber-300/90 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/20 p-3 shadow-2xs">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
          <h4 className="text-xs font-bold uppercase tracking-wider text-amber-950 dark:text-amber-300">
            Table Assistance Needed ({calls.length})
          </h4>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {calls.map((c) => (
          <div 
            key={c.id} 
            className="flex items-center justify-between gap-3 rounded-lg bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-800/80 px-3 py-2 shadow-2xs"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-md bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 flex items-center justify-center font-bold text-xs shrink-0">
                T{c.table_number}
              </div>
              
              <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">{CALL_REASON_LABEL[c.reason] || c.reason || 'Assistance'}</span>
                {c.note && (
                  <span className="text-zinc-500 dark:text-zinc-400 italic ml-1">
                    “{c.note}”
                  </span>
                )}
                <span className="text-zinc-400 dark:text-zinc-500 text-[11px] ml-1.5 tabular-nums">
                  ({minutesSince(c.created_at, now)}m ago)
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {c.status === 'open' ? (
                <button 
                  type="button"
                  onClick={() => update.mutate({ callId: c.id, action: 'acknowledge' })}
                  disabled={update.isPending}
                  className="px-2.5 py-1 rounded-md text-xs font-semibold border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition cursor-pointer"
                >
                  On My Way
                </button>
              ) : (
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 px-1">
                  {c.acknowledged_by} handling
                </span>
              )}
              <button 
                type="button"
                onClick={() => update.mutate({ callId: c.id, action: 'resolve' })}
                disabled={update.isPending}
                className="px-3 py-1 rounded-md text-xs font-bold bg-zinc-900 hover:bg-black text-white dark:bg-white dark:text-zinc-900 transition cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Table-by-Table List View (Grouped cleanly by table number) */
function TableView({ orders, onOpen }: { orders: Order[]; onOpen: (id: string) => void }) {
  const transition = useTransitionOrder();

  // Group orders by table
  const byTable = React.useMemo(() => {
    const map = new Map<string, Order[]>();
    orders.forEach((o) => {
      const t = String(o.table_number);
      if (!map.has(t)) map.set(t, []);
      map.get(t)!.push(o);
    });
    return Array.from(map.entries()).sort((a, b) => Number(a[0]) - Number(b[0]));
  }, [orders]);

  return (
    <div className="space-y-4">
      {byTable.map(([tableNum, tableOrders]) => {
        const totalPaise = tableOrders.reduce((sum, o) => sum + o.total_paise, 0);
        const hasUnpaid = tableOrders.some((o) => o.payment_status === 'unpaid' || o.payment_status === 'submitted');
        return (
          <div 
            key={tableNum} 
            className="rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-xs"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 gap-2">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-black text-base flex items-center justify-center shrink-0">
                  T{tableNum}
                </div>
                <div>
                  <h4 className="font-black text-sm text-zinc-950 dark:text-zinc-50">
                    Table {tableNum} · {tableOrders.length} {tableOrders.length === 1 ? 'Order' : 'Orders'}
                  </h4>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">
                    Guest: {tableOrders[0]?.customer_name || 'Dine-In Customer'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 self-end sm:self-auto">
                <div className="text-right">
                  <span className="text-xs text-zinc-500 dark:text-zinc-400 font-medium block">Table Bill</span>
                  <span className="text-base font-black text-zinc-950 dark:text-zinc-50 tabular-nums">
                    {formatCurrency(totalPaise)}
                  </span>
                </div>
                <span className={cn(
                  'text-xs font-bold px-2.5 py-1 rounded-full',
                  hasUnpaid
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                )}>
                  {hasUnpaid ? 'Bill Pending' : 'Paid'}
                </span>
              </div>
            </div>

            {/* Orders for this table */}
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 pt-1">
              {tableOrders.map((o) => (
                <div key={o.id} className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <button 
                    type="button" 
                    onClick={() => onOpen(o.id)}
                    className="text-left group flex-1 cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-zinc-500">{orderNo(o.id)}</span>
                      <span className="text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 rounded-md">
                        {o.order_status.replace(/_/g, ' ')}
                      </span>
                    </div>

                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 mt-1">
                      {(o.items ?? []).map((i) => `${i.quantity ?? 1}× ${i.name || 'Item'}`).join(' · ')}
                    </p>
                  </button>

                  <div className="flex items-center gap-2">
                    <span className={cn(
                      'text-[11px] font-semibold px-2 py-0.5 rounded-md border',
                      o.payment_status === 'paid'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800'
                        : 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
                    )}>
                      {o.payment_status === 'paid' ? 'Paid' : 'Unpaid'}
                    </span>
                    <span className="text-sm font-bold text-zinc-950 dark:text-zinc-50 tabular-nums min-w-[70px] text-right">
                      {formatCurrency(o.total_paise)}
                    </span>
                    <button 
                      type="button" 
                      onClick={() => onOpen(o.id)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 text-zinc-900 dark:text-zinc-100 transition cursor-pointer ml-2"
                    >
                      View Details
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default LiveOrdersView;
