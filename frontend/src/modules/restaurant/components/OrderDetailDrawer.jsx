'use client';

import * as React from 'react';
import { Banknote, Check, ChefHat, Copy, CreditCard, ExternalLink, Printer, Smartphone } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { formatDateTimeIST, formatTimeIST } from '@/shared/lib/formatTime';
import { useKotPrinting, useMarkPaid, useOrder, usePrintJobs, useReprintKot, useTransitionOrder, useVerifyPayment } from '../api/hooks';
import { WhatsAppBillButton } from './WhatsAppBillButton';
import { OrderNote, usePrintKot } from './OrderCard';
import {
  CANCELLABLE,
  NEXT_STEP,
  PAYMENT_METHOD_LABEL,
  isPaid,
  latestPayment,
  needsVerification,
  orderNo,
  orderPlace,
} from '../lib/order-flow';
import { Button, Drawer, IconButton, OrderStatusBadge, PaymentStatusBadge, Skeleton, TextField } from './ui';
import { PrintBillButton } from './PrintBillButton';

export function OrderDetailDrawer({ orderId, onClose }) {
  const { data: order, isLoading } = useOrder(orderId);

  return (
    <Drawer
      open={Boolean(orderId)}
      onOpenChange={(open) => !open && onClose()}
      title={
        order ? (
          <span className="flex flex-wrap items-center gap-2">
            {orderPlace(order)}
            <span className="font-mono text-xs font-normal text-text-subtle">{order.order_no || orderNo(order.id)}</span>
            <OrderStatusBadge status={order.order_status} />
          </span>
        ) : (
          'Order details'
        )
      }
      description={order ? `Placed ${formatDateTimeIST(order.created_at)}` : undefined}
      footer={order ? <OrderActions order={order} onDone={onClose} /> : null}
    >
      {isLoading || !order ? (
        <div className="space-y-4">
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-32 w-full rounded-lg" />
          <Skeleton className="h-24 w-full rounded-lg" />
        </div>
      ) : (
        <OrderBody order={order} />
      )}
    </Drawer>
  );
}

function Section({ title, aside, children }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function CopyButton({ value }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <IconButton
      label={copied ? 'Copied' : 'Copy UTR'}
      size="icon-sm"
      onClick={() => {
        navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <Check /> : <Copy />}
    </IconButton>
  );
}

function OrderBody({ order }) {
  const verify = useVerifyPayment();
  const [rejectReason, setRejectReason] = React.useState('');
  const [showReject, setShowReject] = React.useState(false);
  const payment = latestPayment(order);
  const itemCount = (order.items ?? []).reduce((s, i) => s + (i.quantity ?? 1), 0);

  return (
    <div className="space-y-6 text-text">
      {needsVerification(order) && payment && (
        <section className="rounded-lg border border-tone-amber-line bg-tone-amber-soft p-4">
          <p className="text-sm font-semibold text-tone-amber-fg">Verify UPI payment</p>
          <p className="mt-0.5 text-[13px] text-tone-amber-fg">
            Check your bank app for a credit of {formatCurrency(payment.amount_paise)} with this reference.
          </p>
          <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2">
            <span className="font-mono text-sm tracking-wide text-text">{payment.utr || 'No UTR entered'}</span>
            <div className="flex items-center gap-1">
              {payment.screenshot_url && (
                <a
                  href={payment.screenshot_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-text-muted hover:text-text"
                >
                  Screenshot <ExternalLink className="size-3" />
                </a>
              )}
              {payment.utr && <CopyButton value={payment.utr} />}
            </div>
          </div>

          {showReject ? (
            <div className="mt-3 space-y-3">
              <TextField
                label="Reason shown to the diner"
                placeholder="e.g. UTR not found in bank statement"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                autoFocus
              />
              <div className="flex gap-2">
                <Button
                  variant="danger"
                  disabled={!rejectReason.trim()}
                  loading={verify.isPending}
                  onClick={() => verify.mutate({ orderId: order.id, approve: false, reason: rejectReason.trim() })}
                >
                  Reject payment
                </Button>
                <Button variant="ghost" onClick={() => setShowReject(false)}>
                  Back
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex gap-2">
              <Button
                variant="primary"
                className="flex-1"
                loading={verify.isPending}
                onClick={() => verify.mutate({ orderId: order.id, approve: true })}
              >
                Approve and send to kitchen
              </Button>
              <Button variant="secondary" onClick={() => setShowReject(true)}>
                Reject
              </Button>
            </div>
          )}
        </section>
      )}

      <Section title="Items" aside={<span className="text-xs tabular-nums text-text-subtle">{itemCount} item{itemCount === 1 ? '' : 's'}</span>}>
        <OrderNote note={order.special_instructions} className="mb-2.5" />
        <ul className="divide-y divide-border rounded-lg border border-border">
          {(order.items ?? []).map((item, i) => {
            const addOns = item.selected_add_ons ?? item.add_ons ?? [];
            const note = item.special_instructions ?? item.notes;
            const lineTotal = item.line_total_paise ?? (item.price_paise ? item.price_paise * (item.quantity ?? 1) : 0);
            return (
              <li key={`${item.item_id || item.id || 'item'}-${i}`} className="flex justify-between gap-3 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-[13px] text-text">
                    <span className="mr-1.5 tabular-nums text-text-muted">{item.quantity}×</span>
                    {item.name}
                  </p>
                  {addOns.length > 0 && <p className="mt-0.5 pl-6 text-xs text-text-subtle">+ {addOns.map((a) => a.name || a).join(', ')}</p>}
                  {note && <p className="ml-6 mt-1 inline-block rounded bg-tone-amber-soft px-1.5 py-0.5 text-xs font-medium text-tone-amber-fg">» {note}</p>}
                </div>
                <span className="shrink-0 text-[13px] tabular-nums text-text">{formatCurrency(lineTotal)}</span>
              </li>
            );
          })}
        </ul>
      </Section>

      <section className="space-y-1.5 rounded-lg bg-surface-alt/60 px-3 py-3 text-[13px]">
        <Row label="Subtotal" value={formatCurrency(order.subtotal_paise ?? 0)} />
        {(order.discount_paise ?? 0) > 0 && <Row label="Discount" value={`−${formatCurrency(order.discount_paise)}`} />}
        {(order.tax_paise ?? 0) > 0 && <Row label="GST" value={formatCurrency(order.tax_paise)} />}
        {(order.service_charge_paise ?? 0) > 0 && <Row label="Service charge" value={formatCurrency(order.service_charge_paise)} />}
        <div className="flex justify-between border-t border-border pt-2 text-sm font-semibold text-text">
          <span>Total</span>
          <span className="tabular-nums">{formatCurrency(order.total_paise ?? 0)}</span>
        </div>
      </section>

      <Section title="Payment" aside={<PaymentStatusBadge status={order.payment_status} />}>
        {(order.payments ?? []).length > 0 ? (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {(order.payments ?? []).map((p) => (
              <li key={p.attempt_id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-[13px]">
                <span className="flex items-center gap-2 text-text">
                  {PAYMENT_METHOD_LABEL[p.method] ?? p.method}
                  {p.utr && <span className="font-mono text-xs text-text-muted">{p.utr}</span>}
                </span>
                <span className={cn('text-xs', p.rejection_reason ? 'text-tone-red-fg' : 'text-text-muted')}>
                  {p.rejection_reason
                    ? `Rejected · ${p.rejection_reason}`
                    : p.verified_at
                      ? `Confirmed ${formatTimeIST(p.verified_at)}`
                      : 'Awaiting verification'}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-text-muted">No payment recorded yet.</p>
        )}
      </Section>

      <Section title="Guest">
        <dl className="grid grid-cols-[96px_1fr] gap-y-1.5 text-[13px]">
          <dt className="text-text-muted">Name</dt>
          <dd className="text-text">{order.customer_name || 'Not provided'}</dd>
          <dt className="text-text-muted">Phone</dt>
          <dd className="tabular-nums text-text">{order.customer_phone ? `+91 ${order.customer_phone}` : 'Not provided'}</dd>
        </dl>
      </Section>

      <Section title="Timeline">
        <ol className="relative space-y-3 pl-5 before:absolute before:bottom-1 before:left-[3px] before:top-1 before:w-px before:bg-border">
          {(order.status_history ?? []).map((h, i) => (
            <li key={i} className="relative">
              <span className="absolute -left-5 top-1.5 size-[7px] rounded-full border border-surface bg-text-subtle" />
              <p className="text-[13px] text-text first-letter:uppercase">
                {h.status.replace(/^(order|payment):/, '').replace(/_/g, ' ')}
              </p>
              <p className="text-xs text-text-muted">
                {formatTimeIST(h.timestamp)} · {h.actor_name || h.actor_type}
              </p>
              {h.notes && <p className="mt-0.5 text-xs text-text-subtle">{h.notes}</p>}
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}

function Row({ label, value }) {
  return (
    <div className="flex justify-between text-text-muted">
      <span>{label}</span>
      <span className="tabular-nums text-text">{value}</span>
    </div>
  );
}

function OrderActions({ order, onDone }) {
  const transition = useTransitionOrder();
  const markPaid = useMarkPaid();
  const [confirmCancel, setConfirmCancel] = React.useState(false);
  const [cancelReason, setCancelReason] = React.useState('');

  const next = NEXT_STEP[order.order_status];
  const canCollect = !isPaid(order) && !['cancelled', 'expired'].includes(order.order_status);
  const canPrint = !['awaiting_payment', 'cancelled', 'expired'].includes(order.order_status);
  const inKitchen = ['new', 'preparing', 'ready'].includes(order.order_status);
  const kot = usePrintKot();
  const collect = (method) => markPaid.mutate({ orderId: order.id, method });

  if (confirmCancel) {
    return (
      <div className="w-full space-y-3">
        <TextField
          label="Why is this order being cancelled?"
          hint="Saved in the order timeline."
          placeholder="e.g. Diner changed their mind, item out of stock"
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
          autoFocus
        />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmCancel(false)}>
            Keep order
          </Button>
          <Button
            variant="danger"
            disabled={!cancelReason.trim()}
            loading={transition.isPending}
            onClick={() => transition.mutate({ orderId: order.id, to: 'cancelled', notes: cancelReason.trim() }, { onSuccess: onDone })}
          >
            Cancel order
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full space-y-3">
      {canCollect && !needsVerification(order) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] text-text-muted">
            Collect <span className="font-semibold tabular-nums text-text">{formatCurrency(order.total_paise)}</span>
          </p>
          <div className="flex gap-1.5">
            <Button size="sm" loading={markPaid.isPending} onClick={() => collect('cash')}>
              <Banknote /> Cash
            </Button>
            <Button size="sm" loading={markPaid.isPending} onClick={() => collect('manual_upi')}>
              <Smartphone /> UPI
            </Button>
            <Button size="sm" loading={markPaid.isPending} onClick={() => collect('card')}>
              <CreditCard /> Card
            </Button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {CANCELLABLE.includes(order.order_status) && (
          <Button variant="danger-ghost" onClick={() => setConfirmCancel(true)}>
            Cancel order
          </Button>
        )}
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          <KotButton order={order} inKitchen={inKitchen} onBrowserPrint={() => kot(order)} />
          {canPrint && <WhatsAppBillButton orderId={order.id} size="md" />}
          {canPrint && <PrintBillButton orderId={order.id} />}
          {next && (
            <Button
              variant="primary"
              loading={transition.isPending}
              onClick={() => {
                // Accepting sends it to the kitchen: the KOT prints in the same tap (see usePrintKot for which printer).
                if (next.to === 'preparing') kot.onAccept(order);
                transition.mutate({ orderId: order.id, to: next.to });
              }}
            >
              {next.label}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export default OrderDetailDrawer;

const KOT_STATUSES = ['new', 'preparing', 'ready', 'served'];

/**
 * With a KOT printer set up: "KOT #12 printed" and a button to print it again through the print device.
 * Without one: the browser KOT slip, as before.
 */
function KotButton({ order, inKitchen, onBrowserPrint }) {
  const { ready } = useKotPrinting();
  const show = ready && KOT_STATUSES.includes(order.order_status);
  const { data: jobs = [] } = usePrintJobs(order.id, { enabled: show });
  const reprint = useReprintKot();
  if (!ready) {
    return inKitchen ? (
      <Button onClick={onBrowserPrint}>
        <ChefHat /> Print KOT
      </Button>
    ) : null;
  }
  if (!show) return null;
  const kot = jobs.find((j) => j.kind === 'kot' && !j.reprint) ?? jobs.find((j) => j.kind === 'kot');
  const label = kot?.status === 'printed' ? `KOT #${kot.kot_no} printed` : kot?.status === 'failed' ? `KOT #${kot.kot_no} didn't print` : kot ? `KOT #${kot.kot_no} printing…` : null;
  return (
    <div className="flex items-center gap-2">
      {label && (
        <span className={cn('text-xs', kot.status === 'failed' ? 'text-tone-red-fg' : 'text-text-muted')}>{label}</span>
      )}
      <Button loading={reprint.isPending} onClick={() => reprint.mutate(order.id)}>
        <Printer /> {kot ? 'Reprint KOT' : 'Print KOT'}
      </Button>
    </div>
  );
}
