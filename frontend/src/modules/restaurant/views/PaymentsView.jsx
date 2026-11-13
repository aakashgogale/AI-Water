'use client';

import * as React from 'react';
import { Banknote, Check, CheckCircle2, Copy, CreditCard, Search, Smartphone, Wallet } from 'lucide-react';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { formatTimeIST, minutesSince, todayIST } from '@/shared/lib/formatTime';
import { useMarkPaid, useOrders, useVerifyPayment } from '../api/hooks';
import { latestPayment, orderNo, orderPlace } from '../lib/order-flow';
import { OrderDetailDrawer } from '../components/OrderDetailDrawer';
import { useNow } from '../components/OrderCard';
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  IconButton,
  Input,
  OrderStatusBadge,
  PageHeader,
  PaymentStatusBadge,
  Skeleton,
  Stat,
  StatGroup,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
} from '../components/ui';

export function PaymentsView() {
  const { data, isLoading } = useOrders({
    payment_status: 'unpaid,submitted,rejected,bill_requested',
    order_status: 'awaiting_payment,new,preparing,ready,served,completed',
    date_from: todayIST(-1),
    date_to: todayIST(),
    limit: 200,
  });
  const [openId, setOpenId] = React.useState(null);
  const [search, setSearch] = React.useState('');
  const now = useNow();

  const orders = data?.orders ?? [];
  const toVerify = orders.filter((o) => o.payment_status === 'submitted');
  const toCollect = orders.filter((o) => o.payment_status !== 'submitted');
  const outstandingPaise = toCollect.reduce((sum, o) => sum + o.total_paise, 0);
  const filteredCollect = toCollect.filter((o) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      o.id.toLowerCase().includes(q) ||
      (o.order_no ?? '').toLowerCase().includes(q) ||
      `t${o.table_number}`.toLowerCase().includes(q) ||
      String(o.table_number).toLowerCase() === q ||
      orderPlace(o).toLowerCase().includes(q) ||
      o.customer_name?.toLowerCase().includes(q) ||
      o.customer_phone?.toLowerCase().includes(q)
    );
  });

  return (
    <div>
      <PageHeader
        title="Payments"
        description="Verify UPI references from diners and record payments taken at the counter."
      />

      <StatGroup className="mb-6">
        <Stat label="UPI to verify" tone="amber" value={toVerify.length} sub="Check against your bank app" />
        <Stat label="Bills to collect" value={toCollect.length} sub="Today and yesterday" />
        <Stat label="Outstanding" value={formatCurrency(outstandingPaise)} sub="Across open bills" />
      </StatGroup>

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-40 rounded-card" />
          <Skeleton className="h-64 rounded-card" />
        </div>
      ) : (
        <div className="space-y-6">
          <section>
            <div className="mb-3">
              <h2 className="text-sm font-semibold text-text">
                Verification queue <span className="font-normal tabular-nums text-text-subtle">{toVerify.length}</span>
              </h2>
              <p className="mt-0.5 text-[13px] text-text-muted">
                Approve only after the UTR shows up in your bank app. Approving sends the order to the kitchen.
              </p>
            </div>
            {toVerify.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 />}
                title="Nothing to verify"
                description="When a diner submits a UPI reference number, it appears here."
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {toVerify.map((o) => (
                  <VerifyCard key={o.id} order={o} now={now} onOpen={() => setOpenId(o.id)} />
                ))}
              </div>
            )}
          </section>

          <Card className="overflow-hidden">
            <CardHeader
              title={
                <span>
                  Open bills <span className="font-normal tabular-nums text-text-subtle">{toCollect.length}</span>
                </span>
              }
              description="Record cash, UPI or card payments taken at the counter."
              actions={
                <div className="relative w-56">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-text-subtle" />
                  <Input
                    placeholder="Table, order or guest"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="h-8 pl-8 text-[13px]"
                    aria-label="Filter open bills"
                  />
                </div>
              }
            />
            {filteredCollect.length === 0 ? (
              <EmptyState
                bare
                icon={<Wallet />}
                title={search.trim() ? 'No bills match' : 'All bills are settled'}
                description={search.trim() ? 'Try a table number, order number or guest name.' : 'Unpaid orders appear here until a payment is recorded.'}
              />
            ) : (
              <CollectTable orders={filteredCollect} onOpen={setOpenId} />
            )}
          </Card>
        </div>
      )}

      <OrderDetailDrawer orderId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}

function VerifyCard({ order, now, onOpen }) {
  const verify = useVerifyPayment();
  const p = latestPayment(order);
  const [copied, setCopied] = React.useState(false);
  const submitted = p?.submitted_at ?? order.created_at;

  const copyUtr = () => {
    if (!p?.utr) return;
    navigator.clipboard?.writeText(p.utr).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <Card className="flex flex-col p-4">
      <div className="flex items-start justify-between gap-3">
        <button type="button" onClick={onOpen} className="min-w-0 text-left">
          <p className="text-sm font-semibold text-text hover:underline">{orderPlace(order)}</p>
          <p className="mt-0.5 text-xs text-text-muted">
            <span className="font-mono">{order.order_no || orderNo(order.id)}</span> · {formatTimeIST(submitted)} ·{' '}
            <span className="tabular-nums">{minutesSince(submitted, now)}m ago</span>
          </p>
        </button>
        <span className="text-base font-semibold tabular-nums text-text">{formatCurrency(order.total_paise)}</span>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 rounded-md bg-surface-alt px-3 py-2">
        <div className="min-w-0">
          <p className="text-xs text-text-muted">UTR</p>
          <p className="truncate font-mono text-sm tracking-wide text-text select-all">{p?.utr || '—'}</p>
        </div>
        {p?.utr && (
          <IconButton label={copied ? 'Copied' : 'Copy UTR'} size="icon-sm" onClick={copyUtr}>
            {copied ? <Check /> : <Copy />}
          </IconButton>
        )}
      </div>

      <div className="mt-4 flex gap-2">
        <Button
          variant="primary"
          className="flex-1"
          loading={verify.isPending}
          onClick={() => verify.mutate({ orderId: order.id, approve: true })}
        >
          Approve payment
        </Button>
        <Button onClick={onOpen}>Reject…</Button>
      </div>
    </Card>
  );
}

function CollectTable({ orders, onOpen }) {
  const markPaid = useMarkPaid();
  return (
    <Table>
      <THead>
        <tr>
          <TH>Table</TH>
          <TH>Order</TH>
          <TH>Status</TH>
          <TH align="right">Amount</TH>
          <TH align="right">Record payment</TH>
        </tr>
      </THead>
      <TBody>
        {orders.map((o) => (
          <TR key={o.id}>
            <TD className="font-medium">{orderPlace(o)}</TD>
            <TD>
              <button type="button" onClick={() => onOpen(o.id)} className="font-mono text-xs text-text hover:underline">
                {o.order_no || orderNo(o.id)}
              </button>
              <p className="mt-0.5 text-xs text-text-muted">
                {formatTimeIST(o.created_at)}
                {o.items?.length > 0 && ` · ${o.items.length} item${o.items.length === 1 ? '' : 's'}`}
                {o.customer_name && ` · ${o.customer_name}`}
              </p>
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
            <TD align="right">
              <div className="flex justify-end gap-1.5">
                <Button size="sm" disabled={markPaid.isPending} onClick={() => markPaid.mutate({ orderId: o.id, method: 'cash' })}>
                  <Banknote /> Cash
                </Button>
                <Button size="sm" disabled={markPaid.isPending} onClick={() => markPaid.mutate({ orderId: o.id, method: 'manual_upi' })}>
                  <Smartphone /> UPI
                </Button>
                <Button size="sm" disabled={markPaid.isPending} onClick={() => markPaid.mutate({ orderId: o.id, method: 'card' })}>
                  <CreditCard /> Card
                </Button>
              </div>
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

export default PaymentsView;
