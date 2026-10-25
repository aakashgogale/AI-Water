'use client';

import * as React from 'react';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  QrCode,
  Receipt,
  Search,
  ShieldCheck,
  Smartphone,
  Wallet,
  XCircle,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { Badge } from '@/shared/ui/badge';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { formatTimeIST, todayIST } from '@/shared/lib/formatTime';
import { useMarkPaid, useOrders, useVerifyPayment } from '../api/hooks';
import type { Order } from '../api/types';
import { latestPayment, orderNo } from '../lib/order-flow';
import { OrderDetailDrawer } from '../components/OrderDetailDrawer';
import { EmptyState, OrderStatusBadge, PageHeader, PaymentStatusBadge } from '../components/ui';

export function PaymentsView() {
  const { data, isLoading } = useOrders({
    payment_status: 'unpaid,submitted,rejected,bill_requested',
    order_status: 'awaiting_payment,new,preparing,ready,served,completed',
    date_from: todayIST(-1),
    date_to: todayIST(),
    limit: 200,
  });
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState('');
  const [activeTab, setActiveTab] = React.useState<'all' | 'verify' | 'collect'>('all');

  const orders = data?.orders ?? [];
  const toVerify = orders.filter((o) => o.payment_status === 'submitted');
  const toCollect = orders.filter((o) => o.payment_status !== 'submitted');
  const outstandingPaise = toCollect.reduce((sum, o) => sum + o.total_paise, 0);

  const filteredCollect = toCollect.filter((o) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      o.id.toLowerCase().includes(q) ||
      `t${o.table_number}`.toLowerCase().includes(q) ||
      o.customer_name?.toLowerCase().includes(q) ||
      o.customer_phone?.toLowerCase().includes(q)
    );
  });

  return (
    <>
      <PageHeader
        title="Payments & Cashier Desk"
        subtitle="Verify digital UPI reference numbers (UTRs) and collect counter settlements for dine-in tables."
      />

      {/* Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <div className="p-4 rounded-xl border border-border/80 bg-surface shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400">UPI Awaiting Verification</p>
            <p className="text-2xl font-black text-text mt-0.5 tabular-nums">{toVerify.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
            <Smartphone className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border/80 bg-surface shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-amber-600 dark:text-amber-400">Tables to Collect</p>
            <p className="text-2xl font-black text-text mt-0.5 tabular-nums">{toCollect.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
            <Receipt className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border/80 bg-surface shadow-xs flex items-center justify-between col-span-2">
          <div>
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">Outstanding Table Dues</p>
            <p className="text-2xl font-black text-text mt-0.5 tabular-nums">
              {formatCurrency(outstandingPaise)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
            <Wallet className="w-5 h-5" />
          </div>
        </div>
      </div>

      {isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : (
        <div className="space-y-8">
          {/* Section 1: UPI Verification */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-text text-lg flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-blue-600" />
                  UPI Verification Queue ({toVerify.length})
                </h3>
                <p className="text-xs text-text-muted mt-0.5">
                  Confirm UTR match in your UPI bank app before approving. Approving sends the ticket to the kitchen.
                </p>
              </div>
            </div>

            {toVerify.length === 0 ? (
              <div className="p-8 bg-surface rounded-2xl border border-border/80 shadow-xs">
                <EmptyState
                  icon={<CheckCircle2 className="w-10 h-10 text-emerald-500" />}
                  title="No pending UPI verifications"
                  body="When customers submit 12-digit UTR numbers after scanning the table QR, they appear here."
                />
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {toVerify.map((o) => (
                  <VerifyCard key={o.id} order={o} onOpen={() => setOpenId(o.id)} />
                ))}
              </div>
            )}
          </section>

          {/* Section 2: Dine-in Table Collections */}
          <section className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-text text-lg flex items-center gap-2">
                  <Banknote className="w-5 h-5 text-emerald-600" />
                  Counter Collection & Pay-After Tables ({toCollect.length})
                </h3>
                <p className="text-xs text-text-muted mt-0.5">
                  Record payments received at counter via Cash, UPI QR standee, or Card EDC machine.
                </p>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
                <input
                  type="text"
                  placeholder="Filter by table or ID..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-border bg-surface text-text focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>
            </div>

            {filteredCollect.length === 0 ? (
              <div className="p-8 bg-surface rounded-2xl border border-border/80 shadow-xs">
                <EmptyState
                  icon={<Wallet className="w-10 h-10 text-emerald-500" />}
                  title="All active table bills settled"
                  body="Orders appear here when diners request the bill or orders are marked as pay-after dine-in."
                />
              </div>
            ) : (
              <CollectTable orders={filteredCollect} onOpen={setOpenId} />
            )}
          </section>
        </div>
      )}

      <OrderDetailDrawer orderId={openId} onClose={() => setOpenId(null)} />
    </>
  );
}

function VerifyCard({ order, onOpen }: { order: Order; onOpen: () => void }) {
  const verify = useVerifyPayment();
  const p = latestPayment(order);
  const [copied, setCopied] = React.useState(false);

  const copyUtr = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (p?.utr) {
      navigator.clipboard.writeText(p.utr);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="relative rounded-2xl border-2 border-blue-500/50 bg-surface p-5 shadow-xs flex flex-col justify-between">
      <div>
        <div className="flex items-start justify-between">
          <button onClick={onOpen} className="text-left group">
            <span className="inline-block px-2.5 py-1 rounded-lg bg-text text-bg font-black text-sm group-hover:opacity-85 transition-opacity">
              Table {order.table_number}
            </span>
            <p className="text-xs font-semibold text-text-muted mt-1.5">
              {orderNo(order.id)} · {formatTimeIST(p?.submitted_at ?? order.created_at)}
            </p>
          </button>
          <div className="text-right">
            <span className="text-xl font-black text-text tabular-nums">
              {formatCurrency(order.total_paise)}
            </span>
            <span className="block text-[10px] uppercase font-bold text-blue-600">UPI Submitted</span>
          </div>
        </div>

        {/* UTR Box */}
        <div className="mt-4 p-3 rounded-xl bg-surface-alt/70 border border-border/70 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted block">
              Reference / UTR
            </span>
            <span className="font-mono text-base font-black tracking-wider text-text select-all">
              {p?.utr || '—'}
            </span>
          </div>
          {p?.utr && (
            <button
              type="button"
              onClick={copyUtr}
              title="Copy UTR number"
              className="p-1.5 rounded-lg bg-surface hover:bg-surface-alt text-text-muted hover:text-text border border-border/60 transition-colors"
            >
              <Copy className="w-4 h-4" />
            </button>
          )}
        </div>
        {copied && (
          <p className="text-[10px] font-bold text-emerald-600 mt-1">Copied to clipboard!</p>
        )}
      </div>

      <div className="mt-5 pt-3 border-t border-border/60 flex gap-2">
        <Button
          size="sm"
          className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs text-xs"
          isLoading={verify.isPending}
          onClick={() => verify.mutate({ orderId: order.id, approve: true })}
        >
          <CheckCircle2 className="w-4 h-4 mr-1.5" /> Approve Payment
        </Button>
        <Button
          size="sm"
          variant="outlineDanger"
          className="text-xs font-bold"
          onClick={onOpen}
        >
          Reject…
        </Button>
      </div>
    </div>
  );
}

function CollectTable({ orders, onOpen }: { orders: Order[]; onOpen: (id: string) => void }) {
  const markPaid = useMarkPaid();

  return (
    <div className="overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-xs">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-surface-alt/70 text-left text-xs uppercase tracking-wider text-text-muted">
            <tr>
              <th className="px-4 py-3">Table</th>
              <th className="px-4 py-3">Order Details</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Bill Amount</th>
              <th className="px-4 py-3 text-right">Record Payment</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {orders.map((o) => (
              <tr key={o.id} className="hover:bg-surface-alt/40 transition-colors">
                <td className="px-4 py-3">
                  <span className="font-black text-text text-base">T{o.table_number}</span>
                </td>
                <td className="px-4 py-3">
                  <button
                    onClick={() => onOpen(o.id)}
                    className="font-bold text-text hover:text-brand-600 underline-offset-2 hover:underline transition-colors"
                  >
                    {orderNo(o.id)}
                  </button>
                  <p className="text-xs text-text-muted mt-0.5">
                    {formatTimeIST(o.created_at)}
                    {o.items?.length > 0 && ` · ${o.items.length} items`}
                    {o.customer_name && ` · ${o.customer_name}`}
                  </p>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1.5">
                    <OrderStatusBadge status={o.order_status} />
                    <PaymentStatusBadge status={o.payment_status} />
                  </div>
                </td>
                <td className="px-4 py-3 text-right font-black text-text tabular-nums text-base">
                  {formatCurrency(o.total_paise)}
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="text-xs font-bold h-8"
                      disabled={markPaid.isPending}
                      onClick={() => markPaid.mutate({ orderId: o.id, method: 'cash' })}
                    >
                      <Banknote className="w-3.5 h-3.5 mr-1 text-emerald-600" /> Cash
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="text-xs font-bold h-8"
                      disabled={markPaid.isPending}
                      onClick={() => markPaid.mutate({ orderId: o.id, method: 'manual_upi' })}
                    >
                      <QrCode className="w-3.5 h-3.5 mr-1 text-blue-600" /> UPI
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="text-xs font-bold h-8"
                      disabled={markPaid.isPending}
                      onClick={() => markPaid.mutate({ orderId: o.id, method: 'card' })}
                    >
                      <CreditCard className="w-3.5 h-3.5 mr-1 text-purple-600" /> Card
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
