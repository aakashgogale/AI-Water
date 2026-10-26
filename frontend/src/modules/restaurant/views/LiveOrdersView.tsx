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
import { useBoard, useCafe, useFullMenu, useStaffCalls, useTables, useUpdateCall, useTransitionOrder } from '../api/hooks';
import type { Order, OrderStatus } from '../api/types';
import { CALL_REASON_LABEL, orderNo } from '../lib/order-flow';
import { OrderCard, useNow } from '../components/OrderCard';
import { OrderDetailDrawer } from '../components/OrderDetailDrawer';
import { EmptyState, PageHeader, PaymentStatusBadge } from '../components/ui';

const COLUMNS: { status: OrderStatus; title: string; hint: string; accent: string; badgeBg: string; textCol: string }[] = [
  { 
    status: 'awaiting_payment', 
    title: 'Awaiting Payment', 
    hint: 'Verify UTR or take counter cash', 
    accent: 'bg-amber-500',
    badgeBg: 'bg-amber-100 dark:bg-amber-950/60',
    textCol: 'text-amber-800 dark:text-amber-400'
  },
  { 
    status: 'new', 
    title: 'New Orders', 
    hint: 'Accept and send to kitchen', 
    accent: 'bg-rose-500',
    badgeBg: 'bg-rose-100 dark:bg-rose-950/60',
    textCol: 'text-rose-800 dark:text-rose-400'
  },
  { 
    status: 'preparing', 
    title: 'In Kitchen', 
    hint: 'Chef is cooking & preparing', 
    accent: 'bg-emerald-500',
    badgeBg: 'bg-emerald-100 dark:bg-emerald-950/60',
    textCol: 'text-emerald-800 dark:text-emerald-400'
  },
  { 
    status: 'ready', 
    title: 'Ready to Serve', 
    hint: 'Pick up and deliver to table', 
    accent: 'bg-teal-500',
    badgeBg: 'bg-teal-100 dark:bg-teal-950/60',
    textCol: 'text-teal-800 dark:text-teal-400'
  },
  { 
    status: 'served', 
    title: 'Served (Active)', 
    hint: 'Eating · Collect bill to complete', 
    accent: 'bg-zinc-400',
    badgeBg: 'bg-zinc-100 dark:bg-zinc-800',
    textCol: 'text-zinc-800 dark:text-zinc-300'
  },
];

export function LiveOrdersView() {
  const { data: board, isLoading } = useBoard();
  const { data: calls } = useStaffCalls();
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
  const newCount = grouped.get('new')?.length ?? 0;
  const kitchenCount = grouped.get('preparing')?.length ?? 0;
  const readyCount = grouped.get('ready')?.length ?? 0;
  const openCallsCount = (calls ?? []).filter((c) => c.status === 'open').length;

  return (
    <div className="space-y-6 max-w-[1600px] mx-auto">
      {/* Top Welcome & Floor KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {/* KPI 1: New Orders */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
              New Orders
            </p>
            <p className="text-2xl font-black text-zinc-950 dark:text-zinc-50 mt-1 tabular-nums">
              {newCount}
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium mt-0.5">
              {newCount > 0 ? 'Action required: start prep' : 'All orders accepted'}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center font-black">
            <ClipboardList className="w-5 h-5" />
          </div>
        </div>

        {/* KPI 2: In Kitchen */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              In Kitchen
            </p>
            <p className="text-2xl font-black text-zinc-950 dark:text-zinc-50 mt-1 tabular-nums">
              {kitchenCount}
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium mt-0.5">
              Currently cooking
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center font-black">
            <ChefHat className="w-5 h-5" />
          </div>
        </div>

        {/* KPI 3: Ready to Serve */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Ready to Serve
            </p>
            <p className="text-2xl font-black text-zinc-950 dark:text-zinc-50 mt-1 tabular-nums">
              {readyCount}
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium mt-0.5">
              Food ready for delivery
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-black">
            <HandPlatter className="w-5 h-5" />
          </div>
        </div>

        {/* KPI 4: Table Assistance */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-sky-500" />
              Table Calls
            </p>
            <p className="text-2xl font-black text-zinc-950 dark:text-zinc-50 mt-1 tabular-nums">
              {openCallsCount}
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium mt-0.5">
              {openCallsCount > 0 ? 'Water / bill requested' : 'No pending calls'}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-400 flex items-center justify-center font-black">
            <Bell className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Table Assistance Banner */}
      <OpenCallsStrip />

      {/* Main Board Header & View Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
        <div>
          <h2 className="text-lg font-black text-zinc-950 dark:text-zinc-50 tracking-tight">
            Floor Operations
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">
            Manage incoming dine-in tickets and stages in real time.
          </p>
        </div>

        {/* View Switcher: Board vs Table List */}
        <div className="flex items-center gap-1 bg-zinc-100 dark:bg-zinc-800/80 p-1 rounded-xl border border-zinc-200/80 dark:border-zinc-700/80 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('board')}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer',
              viewMode === 'board'
                ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950'
            )}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Kanban Board</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer',
              viewMode === 'table'
                ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950'
            )}
          >
            <ListFilter className="w-3.5 h-3.5" />
            <span>Table-by-Table List</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4">
          {COLUMNS.map((c) => (
            <Skeleton key={c.status} className="h-72 rounded-2xl" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white/50 dark:bg-zinc-900/40 p-12 text-center shadow-xs">
          <div className="w-16 h-16 rounded-2xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center mx-auto text-zinc-500 mb-4 border border-zinc-200 dark:border-zinc-700">
            <ClipboardList className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-black text-zinc-950 dark:text-zinc-50">No active dine-in orders right now</h3>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 max-w-md mx-auto mt-1 font-medium">
            When a diner scans their table QR code and places an order, the ticket will pop up here with an audio chime.
          </p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <Link
              href="/restaurant/tables"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white dark:bg-white dark:text-zinc-950 text-xs font-bold shadow-xs transition-colors"
            >
              <span>View Table QR Codes</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      ) : viewMode === 'board' ? (
        /* Kanban Board Columns */
        <div className="flex gap-4 xl:gap-4 overflow-x-auto pb-6 -mx-4 px-4 sm:mx-0 sm:px-0 snap-x no-scrollbar">
          {COLUMNS.map((col) => {
            const columnOrders = grouped.get(col.status) ?? [];
            return (
              <section 
                key={col.status} 
                className="snap-start shrink-0 w-[88vw] sm:w-[330px] xl:w-auto xl:flex-1 xl:min-w-[310px] bg-zinc-100/70 dark:bg-zinc-900/60 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 p-3.5 flex flex-col justify-start"
              >
                {/* Column Header */}
                <header className="mb-3.5 pb-2.5 border-b border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className={cn('w-2.5 h-2.5 rounded-full', col.accent)} />
                    <h3 className="font-black text-sm text-zinc-950 dark:text-zinc-100 tracking-tight">{col.title}</h3>
                  </div>
                  <span className={cn('text-xs font-black px-2.5 py-0.5 rounded-full tabular-nums', col.badgeBg, col.textCol)}>
                    {columnOrders.length}
                  </span>
                </header>

                {/* Orders Ticket Stack */}
                <div className="space-y-3 xl:max-h-[calc(100dvh-17rem)] xl:overflow-y-auto xl:pr-1 no-scrollbar">
                  {columnOrders.map((o) => (
                    <OrderCard key={o.id} order={o} now={now} onOpen={setOpenId} />
                  ))}
                  {columnOrders.length === 0 && (
                    <div className="text-center py-12 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white/50 dark:bg-zinc-900/30">
                      <p className="text-xs font-semibold text-zinc-400 dark:text-zinc-500">No tickets</p>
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

/** Table Assistance Banner */
function OpenCallsStrip() {
  const { data: calls } = useStaffCalls();
  const update = useUpdateCall();
  const now = useNow();
  if (!calls?.length) return null;

  return (
    <div className="rounded-2xl border border-amber-500/80 dark:border-amber-500/60 bg-amber-50/40 dark:bg-amber-950/20 p-3.5 shadow-2xs animate-in slide-in-from-top-1">
      <div className="flex items-center justify-between mb-2.5">
        <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-amber-900 dark:text-amber-400">
          <Bell className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          <span>TABLE ASSISTANCE NEEDED ({calls.length})</span>
        </div>
        <span className="text-xs font-bold text-amber-700 dark:text-amber-400">
          Prioritize Table Attention
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {calls.map((c) => (
          <div 
            key={c.id} 
            className="flex items-center justify-between gap-3 rounded-xl bg-white dark:bg-zinc-900 border border-amber-300/80 dark:border-amber-800/80 px-3.5 py-2.5 shadow-2xs"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-zinc-950 dark:bg-zinc-800 text-amber-400 flex items-center justify-center font-black text-xs shrink-0 shadow-2xs">
                T{c.table_number}
              </div>
              
              <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                <span>{CALL_REASON_LABEL[c.reason]}</span>
                {c.note && (
                  <span className="text-zinc-500 dark:text-zinc-400 text-xs font-normal ml-1">
                    “{c.note}”
                  </span>
                )}
                <span className="text-zinc-400 dark:text-zinc-500 text-[11px] ml-1.5 tabular-nums font-medium">
                  ({minutesSince(c.created_at, now)}m ago)
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {c.status === 'open' ? (
                <button 
                  type="button"
                  onClick={() => update.mutate({ callId: c.id, action: 'acknowledge' })}
                  disabled={update.isPending}
                  className="px-3 py-1 rounded-lg text-xs font-bold border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition cursor-pointer"
                >
                  On My Way
                </button>
              ) : (
                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 px-1">
                  {c.acknowledged_by} handling
                </span>
              )}
              <button 
                type="button"
                onClick={() => update.mutate({ callId: c.id, action: 'resolve' })}
                disabled={update.isPending}
                className="px-3 py-1 rounded-lg text-xs font-bold bg-[#2d4f3e] hover:bg-[#233f32] text-white shadow-2xs transition cursor-pointer"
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
                      {o.items.map((i) => `${i.quantity}× ${i.name}`).join(' · ')}
                    </p>
                  </button>

                  <div className="flex items-center gap-2">
                    <PaymentStatusBadge status={o.payment_status} />
                    <span className="text-sm font-black text-zinc-950 dark:text-zinc-50 tabular-nums min-w-[70px] text-right">
                      {formatCurrency(o.total_paise)}
                    </span>
                    <Button 
                      size="sm" 
                      variant="secondary" 
                      onClick={() => onOpen(o.id)}
                      className="rounded-xl text-xs font-bold ml-2"
                    >
                      View Details
                    </Button>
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
