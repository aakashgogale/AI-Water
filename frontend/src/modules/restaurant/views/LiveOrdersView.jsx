'use client';

import * as React from 'react';
import { ClipboardList, Columns3, Rows3 } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { minutesSince } from '@/shared/lib/formatTime';
import { useBoard, useOverview, useStaffCalls, useUpdateCall } from '../api/hooks';
import { CALL_REASON_LABEL, isPaid, orderNo, orderPlace } from '../lib/order-flow';
import { OrderCard, useNow } from '../components/OrderCard';
import { OrderDetailDrawer } from '../components/OrderDetailDrawer';
import { PhoneAlertsPrompt } from '../components/PhoneAlerts';
import { OpenComplaints } from './ReviewsView';
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardHeader,
  Dot,
  EmptyState,
  OrderStatusBadge,
  PageHeader,
  PaymentStatusBadge,
  Segmented,
  Skeleton,
  Stat,
  StatGroup,
} from '../components/ui';

const COLUMNS = [
  { status: 'awaiting_payment', title: 'Awaiting payment', tone: 'amber' },
  { status: 'new', title: 'New', tone: 'blue' },
  { status: 'preparing', title: 'Preparing', tone: 'violet' },
  { status: 'ready', title: 'Ready', tone: 'green' },
  { status: 'served', title: 'Served', tone: 'gray' },
];

// Literal class names so Tailwind generates them.
const LANE_STRIP = {
  amber: 'bg-tone-amber',
  blue: 'bg-tone-blue',
  violet: 'bg-tone-violet',
  green: 'bg-tone-green',
  gray: 'bg-tone-gray/60',
};

const LANE_COUNT = {
  amber: 'bg-tone-amber-soft text-tone-amber-fg',
  blue: 'bg-tone-blue text-white',
  violet: 'bg-tone-violet-soft text-tone-violet-fg',
  green: 'bg-tone-green-soft text-tone-green-fg',
  gray: 'bg-tone-gray-soft text-tone-gray-fg',
};

export function LiveOrdersView() {
  const { data: board, isLoading } = useBoard();
  const { data: calls } = useStaffCalls();
  const { data: overview } = useOverview();
  const [openId, setOpenId] = React.useState(null);
  const [viewMode, setViewMode] = React.useState('board');
  const now = useNow();

  const orders = board?.orders ?? [];
  const grouped = React.useMemo(() => {
    const map = new Map(COLUMNS.map((c) => [c.status, []]));
    orders.forEach((o) => map.get(o.order_status)?.push(o));
    return map;
  }, [orders]);

  const count = (status) => grouped.get(status)?.length ?? 0;
  const openCalls = (calls ?? []).filter((c) => c.status === 'open').length;

  return (
    <div>
      <PageHeader
        title="Live orders"
        description="Tickets appear here the moment a diner orders from their table."
        meta={<Badge>{orders.length} active</Badge>}
        actions={
          <Segmented
            label="Layout"
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: 'board', label: 'Board', icon: Columns3 },
              { value: 'table', label: 'By table', icon: Rows3 },
            ]}
          />
        }
      />

      <PhoneAlertsPrompt className="mb-5" />

      <StatGroup className="mb-6">
        <Stat
          label="Sales today"
          value={overview ? formatCurrency(overview.gross_sales_paise) : '—'}
          sub={overview ? `${overview.orders} order${overview.orders === 1 ? '' : 's'}` : ' '}
        />
        <Stat label="New" tone="blue" value={count('new')} sub="Waiting to be accepted" />
        <Stat
          label="In the kitchen"
          tone="violet"
          value={count('preparing')}
          sub={overview?.avg_prep_minutes ? `Avg. prep ${overview.avg_prep_minutes} min` : 'No prep data yet'}
        />
        <Stat label="Table requests" tone="amber" value={openCalls} sub="Water, bill or help" />
      </StatGroup>

      <OpenCalls now={now} />
      <OpenComplaints className="mb-6" />

      {isLoading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
          {COLUMNS.map((c) => (
            <Skeleton key={c.status} className="h-64 rounded-[18px]" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <EmptyState
          icon={<ClipboardList />}
          title="No active orders"
          description="New orders from table QR codes show up here instantly, with a sound alert if it's turned on."
          action={
            <>
              <ButtonLink to="/restaurant/new-order" variant="primary">Take an order</ButtonLink>
              <ButtonLink to="/restaurant/tables">View table QR codes</ButtonLink>
            </>
          }
        />
      ) : viewMode === 'board' ? (
        <div className="-mx-4 flex snap-x gap-3.5 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0 no-scrollbar touch-pan-x xl:grid xl:grid-cols-5 xl:overflow-visible">
          {COLUMNS.map((col) => {
            const columnOrders = grouped.get(col.status) ?? [];
            return (
              <section
                key={col.status}
                aria-label={col.title}
                className="flex min-h-[260px] w-[84vw] shrink-0 snap-start flex-col rounded-[18px] bg-text/[0.035] p-2 ring-1 ring-inset ring-border/70 sm:w-[300px] xl:w-auto dark:bg-surface/60"
              >
                <header className="px-2 pb-2.5 pt-1.5">
                  <div className="flex items-center gap-2">
                    <Dot tone={col.tone} className="size-2" />
                    <h2 className="truncate text-[14px] font-semibold tracking-[-0.01em] text-text">{col.title}</h2>
                    <span
                      className={cn(
                        'ml-auto min-w-[22px] rounded-full px-1.5 text-center text-xs font-semibold leading-[22px] tabular-nums',
                        columnOrders.length ? LANE_COUNT[col.tone] : 'bg-text/[0.06] text-text-subtle'
                      )}
                    >
                      {columnOrders.length}
                    </span>
                  </div>
                  {/* Status strip: gives each lane its colour so the board reads left-to-right at a glance. */}
                  <div className={cn('mt-2.5 h-[3px] rounded-full', LANE_STRIP[col.tone])} />
                </header>
                <div className="flex flex-1 flex-col gap-2 xl:max-h-[calc(100dvh-22rem)] xl:overflow-y-auto">
                  {columnOrders.map((o) => (
                    <OrderCard key={o.id} order={o} now={now} onOpen={setOpenId} />
                  ))}
                  {columnOrders.length === 0 && (
                    <div className="flex min-h-[120px] flex-1 flex-col items-center justify-center gap-1.5 rounded-[14px] border border-dashed border-border-strong/70 text-text-subtle">
                      <ClipboardList className="size-5 stroke-[1.5] opacity-60" aria-hidden="true" />
                      <p className="text-xs font-medium">No orders</p>
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <ByTable orders={orders} onOpen={setOpenId} />
      )}

      <OrderDetailDrawer orderId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}

function OpenCalls({ now }) {
  const { data: calls } = useStaffCalls();
  const update = useUpdateCall();
  if (!calls?.length) return null;

  return (
    <Card className="mb-6 overflow-hidden">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Dot tone="amber" pulse />
            Table requests
            <span className="font-normal tabular-nums text-text-subtle">{calls.length}</span>
          </span>
        }
      />
      <ul className="divide-y divide-border">
        {calls.map((c) => (
          <li key={c.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:py-2.5">
            <div className="flex min-w-0 flex-1 items-baseline gap-3">
              <span className="w-16 shrink-0 text-[13px] font-semibold text-text">Table {c.table_number}</span>
              <span className="min-w-0 flex-1 text-[13px] text-text">
                {CALL_REASON_LABEL[c.reason] || c.reason || 'Assistance'}
                {c.note && <span className="text-text-muted"> · {c.note}</span>}
              </span>
              <span className="shrink-0 text-xs tabular-nums text-text-subtle">{minutesSince(c.created_at, now)}m ago</span>
            </div>
            <div className="flex items-center gap-1.5 sm:shrink-0">
              {c.status === 'open' ? (
                <Button size="sm" onClick={() => update.mutate({ callId: c.id, action: 'acknowledge' })} disabled={update.isPending}>
                  On my way
                </Button>
              ) : (
                <span className="text-xs text-text-muted">{c.acknowledged_by || 'Staff'} is on it</span>
              )}
              <Button size="sm" variant="primary" onClick={() => update.mutate({ callId: c.id, action: 'resolve' })} disabled={update.isPending}>
                Done
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ByTable({ orders, onOpen }) {
  const tables = React.useMemo(() => {
    const map = new Map();
    orders.forEach((o) => {
      // Parcel and phone orders have no table: each token gets its own card.
      const key = orderPlace(o);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(o);
    });
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  }, [orders]);

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {tables.map(([table, tableOrders]) => {
        const total = tableOrders.reduce((sum, o) => sum + o.total_paise, 0);
        const settled = tableOrders.every(isPaid);
        const guest = tableOrders.find((o) => o.customer_name)?.customer_name;
        return (
          <Card key={table} className="overflow-hidden">
            <CardHeader
              title={table}
              description={`${tableOrders.length} order${tableOrders.length === 1 ? '' : 's'}${guest ? ` · ${guest}` : ''}`}
              actions={
                <>
                  <span className="text-sm font-semibold tabular-nums text-text">{formatCurrency(total)}</span>
                  <Badge tone={settled ? 'green' : 'amber'} dot>
                    {settled ? 'Paid' : 'Bill open'}
                  </Badge>
                </>
              }
            />
            <ul className="divide-y divide-border">
              {tableOrders.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(o.id)}
                    className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 text-left transition-colors hover:bg-surface-alt/50"
                  >
                    <span className="font-mono text-xs text-text-subtle">{o.order_no || orderNo(o.id)}</span>
                    <OrderStatusBadge status={o.order_status} />
                    <span className={cn('min-w-0 flex-1 truncate text-[13px] text-text')}>
                      {(o.items ?? []).map((i) => `${i.quantity ?? 1}× ${i.name}`).join(', ')}
                    </span>
                    <PaymentStatusBadge status={o.payment_status} />
                    <span className="w-16 text-right text-[13px] font-medium tabular-nums text-text">{formatCurrency(o.total_paise)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}

export default LiveOrdersView;
