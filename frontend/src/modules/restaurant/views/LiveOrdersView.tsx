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
  ArrowRight
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { cn } from '@/shared/lib/cn';
import { minutesSince } from '@/shared/lib/formatTime';
import { usePanelAuth } from '../api/client';
import { useBoard, useCafe, useFullMenu, useStaffCalls, useTables, useUpdateCall } from '../api/hooks';
import type { Order, OrderStatus } from '../api/types';
import { CALL_REASON_LABEL } from '../lib/order-flow';
import { OrderCard, useNow } from '../components/OrderCard';
import { OrderDetailDrawer } from '../components/OrderDetailDrawer';
import { EmptyState, PageHeader } from '../components/ui';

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
  const [openId, setOpenId] = React.useState<string | null>(null);
  const now = useNow();

  const grouped = React.useMemo(() => {
    const map = new Map<OrderStatus, Order[]>();
    COLUMNS.forEach((c) => map.set(c.status, []));
    (board?.orders ?? []).forEach((o) => map.get(o.order_status)?.push(o));
    return map;
  }, [board]);

  const totalActive = (board?.orders ?? []).length;
  const inKitchen = (grouped.get('preparing') ?? []).length + (grouped.get('new') ?? []).length;
  const readyCount = (grouped.get('ready') ?? []).length;
  const awaitingPayment = (grouped.get('awaiting_payment') ?? []).length;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-text tracking-tight">
            Live Orders Board
          </h1>
          <p className="text-xs sm:text-sm text-text-muted mt-0.5 font-medium">
            Real-time floor monitor. New orders chime automatically.
          </p>
        </div>

        {/* Quick Floor Metrics Bar */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
          <div className="flex items-center gap-2 bg-white dark:bg-surface border border-zinc-200/90 dark:border-border/80 px-3 py-1.5 rounded-xl text-xs font-bold shadow-2xs">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-zinc-500 dark:text-text-muted font-medium">Total Active:</span>
            <span className="text-zinc-950 dark:text-text font-black">{totalActive}</span>
          </div>

          <div className="flex items-center gap-2 bg-white dark:bg-surface border border-zinc-200/90 dark:border-border/80 px-3 py-1.5 rounded-xl text-xs font-bold shadow-2xs">
            <ChefHat className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" />
            <span className="text-zinc-500 dark:text-text-muted font-medium">Kitchen:</span>
            <span className="text-zinc-950 dark:text-text font-black">{inKitchen}</span>
          </div>

          {awaitingPayment > 0 && (
            <div className="flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 px-3 py-1.5 rounded-xl text-xs font-extrabold shadow-2xs">
              <CreditCard className="w-3.5 h-3.5" />
              <span>{awaitingPayment} Verify UTR</span>
            </div>
          )}
        </div>
      </div>

      <OpenCallsStrip />

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4">
          {COLUMNS.map((c) => (
            <Skeleton key={c.status} className="h-72 rounded-2xl" />
          ))}
        </div>
      ) : (board?.orders.length ?? 0) === 0 ? (
        <div className="rounded-3xl border border-dashed border-border/80 bg-surface/50 p-12 text-center shadow-xs">
          <div className="w-16 h-16 rounded-2xl bg-surface-alt flex items-center justify-center mx-auto text-text-muted mb-4 border border-border">
            <ClipboardList className="w-8 h-8" />
          </div>
          <h2 className="text-lg font-black text-text">No active orders right now</h2>
          <p className="text-xs sm:text-sm text-text-muted max-w-md mx-auto mt-1 font-medium">
            When a diner scans their table QR code and places an order, the ticket will pop up here with a sound alert.
          </p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <Link
              href="/restaurant/tables"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-bold shadow-xs hover:bg-zinc-800 transition-colors"
            >
              <span>View Table QR Codes</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      ) : (
        /* Kanban Board Columns */
        <div className="flex gap-4 xl:gap-3.5 overflow-x-auto pb-6 -mx-4 px-4 sm:mx-0 sm:px-0 snap-x no-scrollbar">
          {COLUMNS.map((col) => {
            const orders = grouped.get(col.status) ?? [];
            return (
              <section 
                key={col.status} 
                className="snap-start shrink-0 w-[86vw] sm:w-80 xl:w-auto xl:flex-1 xl:min-w-0 xl:shrink bg-zinc-100/70 dark:bg-surface-alt/40 rounded-2xl border border-zinc-200/80 dark:border-border/60 p-3"
              >
                {/* Column Header */}
                <header className="mb-3 pb-2 border-b border-zinc-200/80 dark:border-border/60 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className={cn('w-2.5 h-2.5 rounded-full', col.accent)} />
                    <h2 className="font-extrabold text-sm text-zinc-950 dark:text-zinc-100 tracking-tight">{col.title}</h2>
                  </div>
                  <span className={cn('text-xs font-black px-2 py-0.5 rounded-full tabular-nums', col.badgeBg, col.textCol)}>
                    {orders.length}
                  </span>
                </header>

                {/* Orders Ticket Stack */}
                <div className="space-y-3 xl:max-h-[calc(100dvh-17rem)] xl:overflow-y-auto xl:pr-1 no-scrollbar">
                  {orders.map((o) => (
                    <OrderCard key={o.id} order={o} now={now} onOpen={setOpenId} />
                  ))}
                  {orders.length === 0 && (
                    <div className="text-center py-10 rounded-xl border border-dashed border-border/60 bg-surface/30">
                      <p className="text-xs font-medium text-text-subtle">No tickets</p>
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Order Detail Modal / Drawer */}
      <OrderDetailDrawer orderId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}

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
            className="flex items-center justify-between gap-3 rounded-xl bg-white dark:bg-surface border border-amber-300/80 dark:border-amber-800/80 px-3 py-2 shadow-2xs"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-zinc-950 dark:bg-zinc-900 text-amber-400 flex items-center justify-center font-black text-xs shrink-0 shadow-2xs">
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
                className="px-3 py-1 rounded-lg text-xs font-bold bg-[#3f6350] hover:bg-[#345242] text-white shadow-2xs transition cursor-pointer"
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

/** First-run guide for owners: the four things needed before the first real order. */
function SetupChecklist() {
  const role = usePanelAuth((s) => s.session?.role);
  const { data: cafe } = useCafe();
  const { data: menu } = useFullMenu();
  const { data: tables } = useTables();
  const [dismissed, setDismissed] = React.useState(false);

  React.useEffect(() => {
    try {
      setDismissed(localStorage.getItem('panel_setup_dismissed') === '1');
    } catch {
      // ignore
    }
  }, []);

  if (role !== 'owner' || dismissed || !cafe || !menu || !tables) return null;

  const steps = [
    {
      done: cafe.upi_id !== 'cafe@upi' && Boolean(cafe.upi_id),
      label: 'Set your UPI ID, payment mode and GST',
      href: '/restaurant/settings',
    },
    { done: menu.items.some((i) => i.status === 'published'), label: 'Add your menu items and prices', href: '/restaurant/menu' },
    { done: tables.length > 1, label: 'Add restaurant tables and print their QR codes', href: '/restaurant/tables' },
    {
      done: false,
      label: 'Place a test order: scan any table QR with your phone and order something',
      href: '/restaurant/tables',
    },
  ];
  if (steps.slice(0, 3).every((s) => s.done)) return null;

  return (
    <div className="rounded-2xl border border-brand-200 dark:border-brand-800 bg-brand-50/70 dark:bg-brand-950/30 p-4 shadow-2xs">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-extrabold text-sm text-text">Quick Launch Checklist</p>
          <p className="text-xs text-text-muted mt-0.5">Finish these steps and diners can order seamlessly from their table.</p>
        </div>
        <button
          className="text-xs text-text-muted hover:text-text underline cursor-pointer"
          onClick={() => {
            setDismissed(true);
            try {
              localStorage.setItem('panel_setup_dismissed', '1');
            } catch {
              // ignore
            }
          }}
        >
          Dismiss
        </button>
      </div>
      <ol className="mt-3 space-y-2">
        {steps.map((s, i) => (
          <li key={i}>
            <Link href={s.href} className="flex items-center gap-2.5 text-xs sm:text-sm hover:underline group">
              {s.done ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <Circle className="w-4 h-4 text-text-subtle shrink-0 group-hover:text-brand-600" />
              )}
              <span className={s.done ? 'text-text-muted line-through' : 'text-text font-bold'}>{s.label}</span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

export default LiveOrdersView;
