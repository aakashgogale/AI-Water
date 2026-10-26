'use client';

import * as React from 'react';
import { Banknote, CheckCircle2, CreditCard, Printer, Smartphone, XCircle, User, Phone, Clock, FileText, AlertTriangle, ShieldCheck } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { useToast } from '@/shared/ui/toast';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { formatDateTimeIST, formatTimeIST } from '@/shared/lib/formatTime';
import { errorMessage } from '../api/client';
import { printBill, useMarkPaid, useOrder, useTransitionOrder, useVerifyPayment } from '../api/hooks';
import type { Order, PaymentMethod } from '../api/types';
import {
  CANCELLABLE,
  NEXT_STEP,
  PAYMENT_METHOD_LABEL,
  isPaid,
  latestPayment,
  needsVerification,
  orderNo,
} from '../lib/order-flow';
import { Drawer, OrderStatusBadge, PaymentStatusBadge, TextField } from './ui';

export function OrderDetailDrawer({ orderId, onClose }: { orderId: string | null; onClose: () => void }) {
  const { data: order, isLoading } = useOrder(orderId);

  return (
    <Drawer
      open={Boolean(orderId)}
      onOpenChange={(open) => !open && onClose()}
      title={order ? `${orderNo(order.id)} · Table ${order.table_number}` : 'Order Details'}
      description={order ? `Placed ${formatDateTimeIST(order.created_at)}` : undefined}
      footer={order ? <OrderActions order={order} onDone={onClose} /> : null}
    >
      {isLoading || !order ? (
        <div className="space-y-4 p-2">
          <Skeleton className="h-8 w-2/3 rounded-xl" />
          <Skeleton className="h-32 w-full rounded-2xl" />
          <Skeleton className="h-28 w-full rounded-2xl" />
        </div>
      ) : (
        <OrderBody order={order} />
      )}
    </Drawer>
  );
}

function OrderBody({ order }: { order: Order }) {
  const verify = useVerifyPayment();
  const [rejectReason, setRejectReason] = React.useState('');
  const [showReject, setShowReject] = React.useState(false);
  const payment = latestPayment(order);

  return (
    <div className="space-y-5 text-text">
      {/* Table & Customer Info Banner */}
      <div className="bg-surface-alt/70 border border-border/80 rounded-2xl p-4 flex items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-zinc-950 text-amber-300 dark:bg-white dark:text-zinc-950 flex items-center justify-center font-black text-xl shadow-xs">
            T{order.table_number}
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-sm text-text">
                {order.customer_name || 'Guest Diner'}
              </span>
            </div>
            <p className="text-xs text-text-muted mt-0.5">
              {order.customer_phone ? `+91 ${order.customer_phone}` : 'No phone provided'}
            </p>
          </div>
        </div>

        <div className="flex flex-col items-end gap-1">
          <OrderStatusBadge status={order.order_status} />
          <PaymentStatusBadge status={order.payment_status} />
        </div>
      </div>

      {/* UPI Verification Card */}
      {needsVerification(order) && payment && (
        <section className="rounded-2xl border-2 border-sky-400/80 bg-sky-50 dark:bg-sky-950/40 p-4 shadow-sm animate-in fade-in">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-sky-900 dark:text-sky-300">
            <ShieldCheck className="w-4 h-4 text-sky-600" />
            <span>Verify UPI Reference (UTR)</span>
          </div>

          <p className="text-xs text-sky-800 dark:text-sky-200 mt-1 font-medium">
            Confirm credit of <b className="font-black text-sm">{formatCurrency(payment.amount_paise)}</b> in your business UPI bank app:
          </p>

          <div className="my-2.5 p-3 rounded-xl bg-surface border border-sky-200 dark:border-sky-800/80 flex items-center justify-between">
            <span className="font-mono text-lg font-black tracking-widest text-text">
              {payment.utr || 'No UTR Entered'}
            </span>
            {payment.screenshot_url && (
              <a 
                href={payment.screenshot_url} 
                target="_blank" 
                rel="noreferrer" 
                className="text-xs font-bold text-brand-600 hover:underline"
              >
                View Screenshot ↗
              </a>
            )}
          </div>

          {showReject ? (
            <div className="mt-3 space-y-2.5">
              <TextField
                label="Reason shown to diner"
                placeholder="e.g. UTR not found in bank statement"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                autoFocus
              />
              <div className="flex gap-2">
                <Button
                  variant="danger"
                  size="sm"
                  disabled={!rejectReason.trim()}
                  isLoading={verify.isPending}
                  onClick={() => verify.mutate({ orderId: order.id, approve: false, reason: rejectReason.trim() })}
                  className="rounded-xl font-bold"
                >
                  Confirm Reject
                </Button>
                <Button 
                  variant="tertiary" 
                  size="sm" 
                  onClick={() => setShowReject(false)}
                  className="rounded-xl font-bold"
                >
                  Back
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex gap-2">
              <Button 
                size="sm" 
                isLoading={verify.isPending} 
                onClick={() => verify.mutate({ orderId: order.id, approve: true })}
                className="rounded-xl font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex-1"
              >
                <CheckCircle2 className="w-4 h-4 mr-1.5" /> Approved & Send to Kitchen
              </Button>
              <Button 
                variant="outlineDanger" 
                size="sm" 
                onClick={() => setShowReject(true)}
                className="rounded-xl font-bold"
              >
                <XCircle className="w-4 h-4 mr-1" /> Reject
              </Button>
            </div>
          )}
        </section>
      )}

      {/* Itemized Order List */}
      <section className="space-y-2">
        <h3 className="text-xs font-black uppercase tracking-wider text-text-subtle">
          Order Items ({(order.items ?? []).reduce((s, i) => s + (i.quantity ?? 1), 0)})
        </h3>
        <ul className="divide-y divide-border/60 rounded-2xl border border-border/80 bg-surface shadow-2xs overflow-hidden">
          {(order.items ?? []).map((item, i) => {
            const addOns = item.selected_add_ons ?? (item as any).add_ons ?? [];
            const note = item.special_instructions ?? (item as any).notes;
            const itemId = item.item_id || (item as any).id || `item_${i}`;
            const lineTotal = item.line_total_paise ?? ((item as any).price_paise ? (item as any).price_paise * (item.quantity ?? 1) : 0);
            return (
              <li key={`${itemId}-${i}`} className="flex justify-between gap-3 p-3.5 hover:bg-surface-alt/30 transition-colors">
                <div className="min-w-0">
                  <p className="font-bold text-sm text-text leading-tight">
                    <span className="font-extrabold text-brand-600 dark:text-brand-400 tabular-nums">{item.quantity}×</span> {item.name}
                  </p>
                  {addOns.length > 0 && (
                    <p className="text-xs text-text-muted mt-0.5">
                      + {addOns.map((a: any) => a.name).join(', ')}
                    </p>
                  )}
                  {note && (
                    <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded-md px-2 py-0.5 mt-1 inline-block">
                      Note: “{note}”
                    </p>
                  )}
                </div>
                <span className="tabular-nums font-extrabold text-sm text-text shrink-0">
                  {formatCurrency(lineTotal)}
                </span>
              </li>
            );
          })}
        </ul>

        {order.special_instructions && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-2 text-xs font-bold text-amber-800 dark:text-amber-200">
            Order Note: “{order.special_instructions}”
          </div>
        )}
      </section>

      {/* Price Summary Breakdown */}
      <section className="bg-surface-alt/40 border border-border/80 rounded-2xl p-4 space-y-2 text-xs">
        <Row label="Items Subtotal" value={formatCurrency(order.subtotal_paise ?? 0)} />
        {(order.discount_paise ?? 0) > 0 && (
          <Row label="Discount / Promo" value={`-${formatCurrency(order.discount_paise)}`} isGreen />
        )}
        {(order.tax_paise ?? 0) > 0 && <Row label="GST Tax" value={formatCurrency(order.tax_paise)} />}
        {(order.service_charge_paise ?? 0) > 0 && (
          <Row label="Service Charge" value={formatCurrency(order.service_charge_paise)} />
        )}
        
        <div className="flex justify-between border-t border-border/80 pt-2.5 text-base font-black text-text">
          <span>Final Bill Amount</span>
          <span className="tabular-nums">{formatCurrency(order.total_paise ?? 0)}</span>
        </div>
      </section>

      {/* Payment Records */}
      {(order.payments ?? []).length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-black uppercase tracking-wider text-text-subtle">
            Payment History
          </h3>
          <ul className="space-y-1.5 text-xs">
            {(order.payments ?? []).map((p) => (
              <li key={p.attempt_id} className="flex flex-wrap justify-between gap-2 rounded-xl bg-surface border border-border/70 px-3 py-2.5 shadow-2xs">
                <span className="font-bold text-text">
                  {PAYMENT_METHOD_LABEL[p.method]} {p.utr ? <span className="font-mono text-brand-600">· {p.utr}</span> : null}
                </span>
                <span className="text-text-muted font-medium">
                  {p.rejection_reason ? `Rejected: ${p.rejection_reason}` : p.verified_at ? `Verified ${formatTimeIST(p.verified_at)}` : 'Pending Verification'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Status History Timeline */}
      <section className="space-y-2">
        <h3 className="text-xs font-black uppercase tracking-wider text-text-subtle">
          Order Timeline
        </h3>
        <ol className="space-y-2.5 border-l-2 border-border/80 pl-4 py-1 text-xs">
          {(order.status_history ?? []).map((h, i) => (
            <li key={i} className="relative">
              <span className="absolute -left-[21px] top-1 w-2.5 h-2.5 rounded-full bg-brand-600 border-2 border-surface" />
              <p className="font-bold text-text capitalize">
                {h.status.replace(/^(order|payment):/, '').replace(/_/g, ' ')}
              </p>
              <p className="text-[11px] text-text-muted mt-0.5">
                {formatTimeIST(h.timestamp)} {h.actor_name ? `by ${h.actor_name}` : `(${h.actor_type})`}
              </p>
              {h.notes && <p className="text-[11px] text-text-muted mt-0.5 italic">{h.notes}</p>}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function Row({ label, value, isGreen = false }: { label: string; value: string; isGreen?: boolean }) {
  return (
    <div className="flex justify-between text-text-muted font-medium">
      <span>{label}</span>
      <span className={cn('tabular-nums font-bold', isGreen ? 'text-emerald-600' : 'text-text')}>
        {value}
      </span>
    </div>
  );
}

function OrderActions({ order, onDone }: { order: Order; onDone: () => void }) {
  const transition = useTransitionOrder();
  const markPaid = useMarkPaid();
  const { toast } = useToast();
  const [confirmCancel, setConfirmCancel] = React.useState(false);
  const [cancelReason, setCancelReason] = React.useState('');

  const next = NEXT_STEP[order.order_status];
  const canCollect = !isPaid(order) && !['cancelled', 'expired'].includes(order.order_status);
  const canPrint = !['awaiting_payment', 'cancelled', 'expired'].includes(order.order_status);

  const collect = (method: PaymentMethod) => markPaid.mutate({ orderId: order.id, method });

  if (confirmCancel) {
    return (
      <div className="space-y-2.5">
        <TextField
          label="Cancellation Reason (recorded in logs)"
          placeholder="e.g. Diner changed mind, item out of stock"
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
          autoFocus
        />
        <div className="flex gap-2">
          <Button
            variant="danger"
            size="sm"
            disabled={!cancelReason.trim()}
            isLoading={transition.isPending}
            onClick={() =>
              transition.mutate(
                { orderId: order.id, to: 'cancelled', notes: cancelReason.trim() },
                { onSuccess: onDone }
              )
            }
            className="rounded-xl font-bold flex-1"
          >
            Confirm Cancel Order
          </Button>
          <Button 
            variant="tertiary" 
            size="sm" 
            onClick={() => setConfirmCancel(false)}
            className="rounded-xl font-bold"
          >
            Keep Order
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {canCollect && !needsVerification(order) && (
        <div className="p-3 bg-surface-alt/70 border border-border/80 rounded-2xl">
          <p className="text-xs font-black text-text mb-2">
            Collect Bill: {formatCurrency(order.total_paise)}
          </p>
          <div className="grid grid-cols-3 gap-2">
            <Button 
              variant="secondary" 
              size="sm" 
              isLoading={markPaid.isPending} 
              onClick={() => collect('cash')}
              className="rounded-xl font-bold shadow-2xs"
            >
              <Banknote className="w-4 h-4 mr-1 text-emerald-600" /> Cash
            </Button>
            <Button 
              variant="secondary" 
              size="sm" 
              isLoading={markPaid.isPending} 
              onClick={() => collect('manual_upi')}
              className="rounded-xl font-bold shadow-2xs"
            >
              <Smartphone className="w-4 h-4 mr-1 text-brand-600" /> UPI
            </Button>
            <Button 
              variant="secondary" 
              size="sm" 
              isLoading={markPaid.isPending} 
              onClick={() => collect('card')}
              className="rounded-xl font-bold shadow-2xs"
            >
              <CreditCard className="w-4 h-4 mr-1 text-sky-600" /> Card
            </Button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {next && (
          <Button
            className="flex-1 rounded-xl font-bold shadow-xs bg-zinc-900 hover:bg-black text-white dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200 border-0"
            isLoading={transition.isPending}
            onClick={() => transition.mutate({ orderId: order.id, to: next.to })}
          >
            {next.label}
          </Button>
        )}
        {canPrint && (
          <Button
            variant="secondary"
            onClick={() => printBill(order.id).catch((e) => toast(errorMessage(e), 'danger'))}
            className="rounded-xl font-bold"
          >
            <Printer className="w-4 h-4 mr-1.5" /> Print Bill
          </Button>
        )}
        {CANCELLABLE.includes(order.order_status) && (
          <Button 
            variant="outlineDanger" 
            onClick={() => setConfirmCancel(true)}
            className="rounded-xl font-bold"
          >
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}

export default OrderDetailDrawer;
