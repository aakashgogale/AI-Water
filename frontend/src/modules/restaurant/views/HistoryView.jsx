'use client';

import * as React from 'react';
import { Download, History, Search } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { formatDateTimeIST, todayIST } from '@/shared/lib/formatTime';
import { useOrders } from '../api/hooks';
import { ORDER_STATUS_META, PAYMENT_STATUS_META, itemCount, orderNo, orderPlace } from '../lib/order-flow';
import { OrderDetailDrawer } from '../components/OrderDetailDrawer';
import {
  Button,
  Card,
  EmptyState,
  Input,
  OrderStatusBadge,
  PageHeader,
  PaymentStatusBadge,
  Select,
  Skeleton,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
  TextField,
  downloadCsv,
} from '../components/ui';

const PAGE = 50;

export function HistoryView() {
  const [filters, setFilters] = React.useState(() => ({
    date_from: todayIST(),
    date_to: todayIST(),
    skip: 0,
    limit: PAGE,
  }));
  const [search, setSearch] = React.useState('');
  const { data, isLoading, isFetching } = useOrders(filters);
  const [openId, setOpenId] = React.useState(null);

  React.useEffect(() => {
    const id = setTimeout(() => setFilters((f) => (f.q === search ? f : { ...f, q: search || undefined, skip: 0 })), 350);
    return () => clearTimeout(id);
  }, [search]);

  const set = (patch) => setFilters((f) => ({ ...f, ...patch, skip: 0 }));
  const orders = data?.orders ?? [];
  const total = data?.total ?? 0;
  const page = Math.floor((filters.skip ?? 0) / PAGE);

  const exportCsv = () =>
    downloadCsv(`orders-${filters.date_from}-to-${filters.date_to}.csv`, [
      ['Order', 'Placed (IST)', 'Table', 'Customer', 'Phone', 'Items', 'Subtotal', 'Discount', 'Tax', 'Total', 'Order status', 'Payment status'],
      ...orders.map((o) => [
        o.order_no || orderNo(o.id),
        formatDateTimeIST(o.created_at),
        orderPlace(o),
        o.customer_name ?? '',
        o.customer_phone ?? '',
        o.items.map((i) => `${i.quantity}x ${i.name}`).join('; '),
        o.subtotal_paise / 100,
        o.discount_paise / 100,
        (o.tax_paise + o.service_charge_paise) / 100,
        o.total_paise / 100,
        o.order_status,
        o.payment_status,
      ]),
    ]);

  return (
    <div>
      <PageHeader
        title="Order history"
        description="Every order with its full timeline. Open one to reprint the bill or record a late payment."
        actions={
          <Button onClick={exportCsv} disabled={!orders.length}>
            <Download /> Export CSV
          </Button>
        }
      />

      <Card className="overflow-hidden">
        <div className="grid gap-3 border-b border-border p-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
          <TextField label="From" type="date" value={filters.date_from} max={filters.date_to} onChange={(e) => set({ date_from: e.target.value })} />
          <TextField label="To" type="date" value={filters.date_to} min={filters.date_from} onChange={(e) => set({ date_to: e.target.value })} />
          <Select label="Order status" value={filters.order_status ?? ''} onChange={(e) => set({ order_status: e.target.value || undefined })}>
            <option value="">All</option>
            {Object.entries(ORDER_STATUS_META).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </Select>
          <Select label="Payment" value={filters.payment_status ?? ''} onChange={(e) => set({ payment_status: e.target.value || undefined })}>
            <option value="">All</option>
            <option value="verified,paid">Paid</option>
            {Object.entries(PAYMENT_STATUS_META)
              .filter(([k]) => !['verified', 'paid'].includes(k))
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
          </Select>
          <TextField label="Table" value={filters.table_number ?? ''} onChange={(e) => set({ table_number: e.target.value || undefined })} placeholder="Any" />
          <div>
            <label htmlFor="history-search" className="mb-1.5 block text-[13px] font-medium text-text">
              Search
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-text-subtle" />
              <Input
                id="history-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Guest, phone or order"
                className="pl-8"
              />
            </div>
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : orders.length === 0 ? (
          <EmptyState bare icon={<History />} title="No orders match these filters" description="Try widening the date range or clearing a filter." />
        ) : (
          <>
            <Table className={cn('transition-opacity', isFetching && 'opacity-60')}>
              <THead>
                <tr>
                  <TH>Order</TH>
                  <TH>Placed</TH>
                  <TH>Table</TH>
                  <TH>Guest</TH>
                  <TH>Items</TH>
                  <TH>Status</TH>
                  <TH align="right">Total</TH>
                </tr>
              </THead>
              <TBody>
                {orders.map((o) => (
                  <TR key={o.id} onClick={() => setOpenId(o.id)}>
                    <TD className="font-mono text-xs text-text-muted">{o.order_no || orderNo(o.id)}</TD>
                    <TD className="whitespace-nowrap tabular-nums text-text-muted">{formatDateTimeIST(o.created_at)}</TD>
                    <TD className="font-medium">{orderPlace(o)}</TD>
                    <TD>{o.customer_name || o.customer_phone || <span className="text-text-subtle">—</span>}</TD>
                    <TD>
                      <span className="block max-w-[260px] truncate text-[13px]" title={o.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}>
                        <span className="tabular-nums text-text-muted">{itemCount(o)} · </span>
                        {o.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                      </span>
                    </TD>
                    <TD>
                      <div className="flex flex-wrap gap-1.5">
                        <OrderStatusBadge status={o.order_status} />
                        <PaymentStatusBadge status={o.payment_status} />
                      </div>
                    </TD>
                    <TD align="right" className="font-medium">
                      {formatCurrency(o.total_paise)}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-[13px] text-text-muted">
              <span className="tabular-nums">
                {page * PAGE + 1}–{page * PAGE + orders.length} of {total}
              </span>
              <div className="flex gap-2">
                <Button size="sm" disabled={page === 0} onClick={() => setFilters((f) => ({ ...f, skip: (page - 1) * PAGE }))}>
                  Previous
                </Button>
                <Button size="sm" disabled={(page + 1) * PAGE >= total} onClick={() => setFilters((f) => ({ ...f, skip: (page + 1) * PAGE }))}>
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      <OrderDetailDrawer orderId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}

export default HistoryView;
