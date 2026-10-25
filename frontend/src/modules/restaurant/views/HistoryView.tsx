'use client';

import * as React from 'react';
import { Download, History } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { formatDateTimeIST, todayIST } from '@/shared/lib/formatTime';
import { useOrders, type OrderFilters } from '../api/hooks';
import { ORDER_STATUS_META, PAYMENT_STATUS_META, itemCount, orderNo } from '../lib/order-flow';
import { OrderDetailDrawer } from '../components/OrderDetailDrawer';
import { EmptyState, OrderStatusBadge, PageHeader, PaymentStatusBadge, Select, TextField, downloadCsv } from '../components/ui';

const PAGE = 50;

export function HistoryView() {
  const [filters, setFilters] = React.useState<OrderFilters>(() => ({
    date_from: todayIST(),
    date_to: todayIST(),
    skip: 0,
    limit: PAGE,
  }));
  const [search, setSearch] = React.useState('');
  const { data, isLoading, isFetching } = useOrders(filters);
  const [openId, setOpenId] = React.useState<string | null>(null);

  // Debounce free-text search so typing does not fire a request per key.
  React.useEffect(() => {
    const id = setTimeout(() => setFilters((f) => (f.q === search ? f : { ...f, q: search || undefined, skip: 0 })), 350);
    return () => clearTimeout(id);
  }, [search]);

  const set = (patch: Partial<OrderFilters>) => setFilters((f) => ({ ...f, ...patch, skip: 0 }));
  const orders = data?.orders ?? [];
  const total = data?.total ?? 0;
  const page = Math.floor((filters.skip ?? 0) / PAGE);

  const exportCsv = () =>
    downloadCsv(`orders-${filters.date_from}-to-${filters.date_to}.csv`, [
      ['Order', 'Placed (IST)', 'Table', 'Customer', 'Phone', 'Items', 'Subtotal', 'Discount', 'Tax', 'Total', 'Order status', 'Payment status'],
      ...orders.map((o) => [
        orderNo(o.id),
        formatDateTimeIST(o.created_at),
        o.table_number,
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
    <>
      <PageHeader
        title="Order history"
        subtitle="Every order with its full timeline. Open one to reprint the bill or record a late payment."
        actions={
          <Button size="sm" variant="secondary" onClick={exportCsv} disabled={!orders.length}>
            <Download className="w-4 h-4" /> Export page (CSV)
          </Button>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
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
        <TextField label="Customer" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or phone" />
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : orders.length === 0 ? (
        <EmptyState icon={<History className="w-10 h-10" />} title="No orders match these filters" />
      ) : (
        <>
          <div className={`overflow-x-auto rounded-card border border-border bg-surface ${isFetching ? 'opacity-70' : ''}`}>
            <table className="w-full text-sm">
              <thead className="bg-surface-alt text-left text-xs uppercase tracking-wider text-text-muted">
                <tr>
                  <th className="px-3 py-2">Order</th>
                  <th className="px-3 py-2">Placed</th>
                  <th className="px-3 py-2">Table</th>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2">Items</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {orders.map((o) => (
                  <tr key={o.id} onClick={() => setOpenId(o.id)} className="cursor-pointer hover:bg-surface-alt/60">
                    <td className="px-3 py-2 font-mono font-semibold">{orderNo(o.id)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{formatDateTimeIST(o.created_at)}</td>
                    <td className="px-3 py-2 font-bold">T{o.table_number}</td>
                    <td className="px-3 py-2">{o.customer_name || o.customer_phone || <span className="text-text-subtle">—</span>}</td>
                    <td className="px-3 py-2 tabular-nums">{itemCount(o)}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1">
                        <OrderStatusBadge status={o.order_status} />
                        <PaymentStatusBadge status={o.payment_status} />
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums">{formatCurrency(o.total_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center justify-between text-sm text-text-muted">
            <span>
              {page * PAGE + 1}–{page * PAGE + orders.length} of {total}
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setFilters((f) => ({ ...f, skip: (page - 1) * PAGE }))}>
                Previous
              </Button>
              <Button size="sm" variant="secondary" disabled={(page + 1) * PAGE >= total} onClick={() => setFilters((f) => ({ ...f, skip: (page + 1) * PAGE }))}>
                Next
              </Button>
            </div>
          </div>
        </>
      )}

      <OrderDetailDrawer orderId={openId} onClose={() => setOpenId(null)} />
    </>
  );
}
