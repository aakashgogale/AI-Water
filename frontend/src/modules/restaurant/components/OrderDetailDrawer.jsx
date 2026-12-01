'use client';

import * as React from 'react';
import { Banknote, BadgePercent, Check, ChefHat, Copy, CreditCard, ExternalLink, Minus, PackageX, Plus, Printer, Smartphone, Undo2 } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { formatDateTimeIST, formatTimeIST } from '@/shared/lib/formatTime';
import {
  useAccess,
  useCompleteRefund,
  useKeepLatePayment,
  useKotPrinting,
  useMarkPaid,
  useManualDiscount,
  useMarkUnavailable,
  useOrder,
  usePrintJobs,
  useReprintKot,
  useTransitionOrder,
  useVerifyPayment,
} from '../api/hooks';
import { panelFetch, usePanelAuth } from '../api/client';
import { env } from '@/shared/config/env';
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
import { Button, Drawer, IconButton, OrderStatusBadge, PaymentStatusBadge, Segmented, Skeleton, TextField } from './ui';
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

/**
 * The diner's UPI payment screenshot, shown where staff verify the payment. It is stored privately: the server
 * hands out a link that works for 5 minutes, fetched when the drawer opens (and again on "Reload").
 */
function PaymentScreenshot({ orderId, attemptId }) {
  const [state, setState] = React.useState({ url: null, loading: true, error: '' });

  const load = React.useCallback(async () => {
    setState({ url: null, loading: true, error: '' });
    try {
      const res = await panelFetch(`/v1/orders/${orderId}/payments/${attemptId}/screenshot`, { noMock: true });
      // Local development stores files on the API server (/uploads/...); R2 gives a full signed link.
      const url = res.url?.startsWith('/') ? `${env.NEXT_PUBLIC_API_BASE_URL || ''}${res.url}` : res.url;
      setState({ url, loading: false, error: '' });
    } catch (err) {
      setState({ url: null, loading: false, error: err?.message || "Couldn't load the screenshot." });
    }
  }, [orderId, attemptId]);

  React.useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="mt-3 rounded-md border border-border bg-surface p-2">
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <span className="text-xs font-medium text-text">Payment screenshot</span>
        <div className="flex items-center gap-3">
          {state.url && (
            <a href={state.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-text-muted hover:text-text">
              Full size <ExternalLink className="size-3" />
            </a>
          )}
          {!state.loading && (
            <button type="button" onClick={load} className="text-xs font-medium text-text-muted hover:text-text">
              Reload
            </button>
          )}
        </div>
      </div>
      {state.loading && <div className="h-48 animate-pulse rounded bg-surface-alt" />}
      {state.error && <p className="px-1 pb-1 text-xs text-tone-red-fg">{state.error}</p>}
      {state.url && (
        <img
          src={state.url}
          alt="Diner's UPI payment screenshot"
          onError={() => setState((s) => ({ ...s, url: null, error: 'The link expired. Tap Reload.' }))}
          className="max-h-96 w-full rounded bg-surface-alt object-contain"
        />
      )}
      <p className="mt-2 px-1 text-[11px] leading-4 text-text-muted">
        A screenshot can be edited: confirm the amount has actually reached your bank or UPI app before approving.
      </p>
    </div>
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
            <span className="font-mono text-sm tracking-wide text-text">
              {payment.utr || (payment.screenshot_key ? 'No UTR · screenshot sent' : 'No UTR entered')}
            </span>
            <div className="flex items-center gap-1">
              {payment.utr && <CopyButton value={payment.utr} />}
            </div>
          </div>
          {payment.screenshot_key && payment.attempt_id && (
            <PaymentScreenshot orderId={order.id} attemptId={payment.attempt_id} />
          )}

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
                  {item.combo_parts?.length > 0 && (
                    <p className="mt-0.5 pl-6 text-xs text-text-muted">
                      {item.combo_parts.map((p) => ((p.quantity || 1) > 1 ? `${p.quantity} × ${p.name}` : p.name)).join(' + ')}
                    </p>
                  )}
                  {addOns.length > 0 && <p className="mt-0.5 pl-6 text-xs text-text-subtle">+ {addOns.map((a) => a.name || a).join(', ')}</p>}
                  {note && <p className="ml-6 mt-1 inline-block rounded bg-tone-amber-soft px-1.5 py-0.5 text-xs font-medium text-tone-amber-fg">» {note}</p>}
                </div>
                <span className="shrink-0 text-[13px] tabular-nums text-text">{formatCurrency(lineTotal)}</span>
              </li>
            );
          })}
        </ul>
        {(order.unavailable_items ?? []).length > 0 && (
          <div className="mt-2.5 rounded-lg border border-dashed border-tone-red-line px-3 py-2.5">
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-tone-red-fg">
              <PackageX className="size-3.5" /> Not available, taken off
            </p>
            <ul className="space-y-1">
              {order.unavailable_items.map((u, i) => (
                <li key={i} className="flex justify-between gap-3 text-[13px]">
                  <span className="min-w-0 text-text-muted">
                    <span className="mr-1.5 tabular-nums">{u.quantity}×</span>
                    <span className="line-through">{u.name}</span>
                    {u.reason && <span className="text-text-subtle"> · {u.reason}</span>}
                  </span>
                  <span className="shrink-0 tabular-nums text-text-muted line-through">{formatCurrency(u.amount_paise ?? 0)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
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
        <Refunds order={order} />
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
                {h.status === 'items:unavailable' ? 'dish not available' : h.status.replace(/^(order|payment|items):/, '').replace(/_/g, ' ')}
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
  const [pickUnavailable, setPickUnavailable] = React.useState(false);
  const [discounting, setDiscounting] = React.useState(false);
  const { can } = useAccess();

  const next = NEXT_STEP[order.order_status];
  // A UPI payment waiting for the staff's check has to be settled before the order's total can change.
  const canTakeOff = CANCELLABLE.includes(order.order_status) && order.payment_status !== 'submitted';

  if (pickUnavailable) {
    return <UnavailableForm order={order} onClose={() => setPickUnavailable(false)} />;
  }
  if (discounting) {
    return <DiscountForm order={order} onClose={() => setDiscounting(false)} />;
  }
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
        {canTakeOff && (
          <Button variant="ghost" onClick={() => setPickUnavailable(true)}>
            <PackageX /> Item not available
          </Button>
        )}
        {canTakeOff && !isPaid(order) && can('discounts') && (
          <Button variant="ghost" onClick={() => setDiscounting(true)}>
            <BadgePercent /> {order.manual_discount ? 'Change discount' : 'Discount'}
          </Button>
        )}
        <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:ml-auto sm:w-auto">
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

const SOLD_OUT_OPTIONS = [
  { value: 'today', label: 'Sold out today' },
  { value: 'until_back', label: 'Sold out until I switch it on' },
  { value: 'keep', label: 'Keep on menu' },
];
const REFUND_HOW = { cash: 'cash', manual_upi: 'UPI', card: 'card', online: 'online' };

const unitOf = (item) => item.unit_price_paise ?? Math.round((item.line_total_paise ?? 0) / Math.max(item.quantity ?? 1, 1));

/** The order's new total if these portions come off (same rule as the server: original rates, discount in proportion). */
function previewTotal(order, picks) {
  const items = order.items ?? [];
  const sub = order.subtotal_paise ?? 0;
  const disc = order.discount_paise ?? 0;
  const taxable = Math.max(0, sub - disc);
  const newSub = items.reduce((s, it, i) => s + unitOf(it) * ((it.quantity ?? 1) - (picks[i] ?? 0)), 0);
  const scale = (part, n, o) => (o ? Math.round((part * n) / o) : 0);
  const newDisc = Math.min(newSub, scale(disc, newSub, sub));
  const newTaxable = Math.max(0, newSub - newDisc);
  return newTaxable + scale(order.tax_paise ?? 0, newTaxable, taxable) + scale(order.service_charge_paise ?? 0, newTaxable, taxable);
}

/**
 * "Item not available": pick the portions the kitchen can't make. They come off the order, the guest gets back
 * what they paid for them (online straight to their account; cash / UPI / card noted for you to hand back), the
 * guest is told on their phone, and the dish can be switched off on the menu at the same time.
 */
function UnavailableForm({ order, onClose }) {
  const markUnavailable = useMarkUnavailable();
  const items = order.items ?? [];
  const [picks, setPicks] = React.useState({});
  const [reason, setReason] = React.useState('');
  const [soldOut, setSoldOut] = React.useState('today');

  const set = (i, n) => setPicks((p) => ({ ...p, [i]: Math.max(0, Math.min(items[i].quantity ?? 1, n)) }));
  const chosen = Object.entries(picks).filter(([, n]) => n > 0);
  const portions = chosen.reduce((s, [, n]) => s + n, 0);
  const allOff = items.length > 0 && items.every((it, i) => (picks[i] ?? 0) >= (it.quantity ?? 1));
  const total = order.total_paise ?? 0;
  const newTotal = allOff ? 0 : previewTotal(order, picks);
  const paid = isPaid(order);
  const back = total - newTotal;
  const how = order.payment_method === 'online' ? 'back to their account, automatically' : `by ${REFUND_HOW[order.payment_method] ?? 'hand'} (you hand it back)`;

  const submit = () =>
    markUnavailable.mutate(
      {
        orderId: order.id,
        lines: chosen.map(([i, n]) => ({ index: Number(i), quantity: n })),
        reason: reason.trim(),
        soldOut: soldOut === 'keep' ? null : soldOut,
      },
      { onSuccess: onClose }
    );

  return (
    <div className="w-full space-y-3">
      <div>
        <p className="text-sm font-semibold text-text">Which dishes can't the kitchen make?</p>
        <p className="text-xs text-text-muted">They come off the order and the guest is told on their phone.</p>
      </div>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {items.map((item, i) => {
          const n = picks[i] ?? 0;
          const qty = item.quantity ?? 1;
          return (
            <li key={`${item.item_id}-${i}`} className={cn('flex items-center justify-between gap-3 px-3 py-2', n > 0 && 'bg-tone-red-soft/50')}>
              <span className="min-w-0 text-[13px] text-text">
                <span className="mr-1.5 tabular-nums text-text-muted">{qty}×</span>
                {item.name}
                {item.variant_name && <span className="text-text-subtle"> · {item.variant_name}</span>}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <IconButton label={`One less ${item.name} off`} onClick={() => set(i, n - 1)} disabled={n === 0}>
                  <Minus />
                </IconButton>
                <span className="w-12 text-center text-xs tabular-nums text-text">
                  {n} of {qty}
                </span>
                <IconButton label={`One more ${item.name} off`} onClick={() => set(i, n + 1)} disabled={n >= qty}>
                  <Plus />
                </IconButton>
              </span>
            </li>
          );
        })}
      </ul>
      <TextField
        label="Reason (the guest sees it)"
        placeholder="e.g. Paneer finished for today"
        value={reason}
        maxLength={120}
        onChange={(e) => setReason(e.target.value)}
      />
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-text-muted">On the menu</p>
        <Segmented label="On the menu" size="sm" value={soldOut} onChange={setSoldOut} options={SOLD_OUT_OPTIONS} className="flex-wrap" />
      </div>
      {portions > 0 && (
        <p className={cn('rounded-lg px-3 py-2 text-[13px]', allOff ? 'bg-tone-red-soft text-tone-red-fg' : 'bg-surface-alt text-text')}>
          {allOff ? 'Nothing left to make: the order will be cancelled. ' : `New total about ${formatCurrency(newTotal)}. `}
          {paid && back > 0 ? `About ${formatCurrency(back)} goes back to the guest ${how}.` : !paid ? 'Nothing was paid yet, so there is no refund.' : ''}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Back
        </Button>
        <Button variant="danger" disabled={portions === 0} loading={markUnavailable.isPending} onClick={submit}>
          {allOff ? 'Cancel order and tell guest' : `Take ${portions} off and tell guest`}
        </Button>
      </div>
    </div>
  );
}

/** Money going back to the guest (dishes taken off, or paid after the order closed), and what is left to do. */
function Refunds({ order }) {
  const complete = useCompleteRefund();
  const keep = useKeepLatePayment();
  const isOwner = usePanelAuth((st) => st.session?.role) === 'owner';
  const refunds = order.refunds ?? [];
  if (!refunds.length && !order.paid_after_close) return null;
  const lateRefund = refunds.find((r) => r.reason === 'paid_after_close');
  const lateState = !lateRefund
    ? 'failed'
    : ['processed', 'pending', 'done'].includes(lateRefund.status)
      ? 'refunded'
      : lateRefund.status === 'kept'
        ? 'kept'
        : lateRefund.status === 'held'
          ? 'held'
          : lateRefund.status === 'processing'
            ? 'sending'
            : 'failed';
  const lateText = {
    refunded: 'The money was refunded to them.',
    kept: 'The owner kept the payment.',
    held: isOwner
      ? 'Automatic refunds are off: refund it, or keep it if you are serving the guest.'
      : 'Automatic refunds are off: refund it, or ask the owner to keep it if you are serving the guest.',
    sending: 'The refund is being sent.',
    failed: 'The refund did not go through: retry it below.',
  }[lateState];
  const quiet = ['refunded', 'kept', 'sending'].includes(lateState);
  const label = {
    due: 'To hand back',
    held: 'Waiting for you',
    processing: 'Sending',
    pending: 'On its way (Razorpay)',
    processed: 'Refunded (Razorpay)',
    done: 'Handed back',
    failed: 'Refund failed',
    kept: 'Kept (no refund)',
  };
  return (
    <>
      {order.paid_after_close && (
        <p
          role={quiet ? undefined : 'alert'}
          className={cn(
            'mt-2 rounded-lg px-3 py-2 text-xs font-medium',
            quiet ? 'bg-tone-gray-soft text-text-muted' : lateState === 'held' ? 'bg-tone-amber-soft text-tone-amber-fg' : 'bg-tone-red-soft text-tone-red-fg',
          )}
        >
          The guest paid online after this order was {order.order_status}. {lateText}
        </p>
      )}
      {refunds.length > 0 && (
        <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
          {refunds.map((r) => {
            const busy = (m) => m.isPending && m.variables?.refundId === r.refund_id;
            const canKeep = isOwner && r.reason === 'paid_after_close' && (r.status === 'held' || r.status === 'failed');
            return (
              <li key={r.refund_id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-[13px]">
                <span className="flex min-w-0 items-center gap-2 text-text">
                  <Undo2 className="size-3.5 shrink-0 text-text-muted" />
                  Refund {formatCurrency(r.amount_paise)} · {REFUND_HOW[r.method] ?? r.method}
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      'text-xs',
                      r.status === 'failed' ? 'text-tone-red-fg' : r.status === 'due' || r.status === 'held' ? 'text-tone-amber-fg' : 'text-text-muted',
                    )}
                  >
                    {label[r.status] ?? r.status}
                  </span>
                  {canKeep && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy(complete)}
                      loading={busy(keep)}
                      onClick={() => {
                        if (window.confirm(`Keep the ${formatCurrency(r.amount_paise)} and send no refund? Only do this if you are serving the guest.`)) {
                          keep.mutate({ orderId: order.id, refundId: r.refund_id });
                        }
                      }}
                    >
                      Keep payment
                    </Button>
                  )}
                  {(r.status === 'due' || r.status === 'failed' || r.status === 'held') && (
                    <Button
                      size="sm"
                      variant={r.status === 'due' ? 'secondary' : 'primary'}
                      disabled={busy(keep)}
                      loading={busy(complete)}
                      onClick={() => complete.mutate({ orderId: order.id, refundId: r.refund_id })}
                    >
                      {r.status === 'failed' ? 'Retry refund' : r.status === 'held' ? 'Refund now' : 'Mark refunded'}
                    </Button>
                  )}
                </span>
                {(r.error || r.note) && <p className="w-full text-xs text-text-subtle">{r.error || r.note}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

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
  // A KOT still on its way blocks Reprint: pressing it again only queues a duplicate that comes out together.
  const inFlight = jobs.find((j) => j.kind === 'kot' && (j.status === 'queued' || j.status === 'sent'));
  const kot = inFlight ?? jobs.find((j) => j.kind === 'kot' && !j.reprint) ?? jobs.find((j) => j.kind === 'kot');
  const label =
    kot?.status === 'printed' ? `KOT #${kot.kot_no} printed`
    : kot?.status === 'failed' ? `KOT #${kot.kot_no} didn't print`
    : kot?.status === 'queued' && kot.attempts > 0 ? `KOT #${kot.kot_no} retrying…`
    : kot ? `KOT #${kot.kot_no} printing…`
    : null;
  return (
    <div className="flex items-center gap-2">
      {label && (
        <span className={cn('text-xs', kot.status === 'failed' ? 'text-tone-red-fg' : 'text-text-muted')}>{label}</span>
      )}
      <Button loading={reprint.isPending} disabled={Boolean(inFlight)} onClick={() => reprint.mutate(order.id)}>
        <Printer /> {kot ? 'Reprint KOT' : 'Print KOT'}
      </Button>
    </div>
  );
}

/** A discount on this unpaid bill, with a reason (staff up to 20%; the server checks). Recorded with who gave it. */
function DiscountForm({ order, onClose }) {
  const current = order.manual_discount;
  const [kind, setKind] = React.useState(current?.kind || 'percent');
  const [value, setValue] = React.useState(current ? String(current.kind === 'percent' ? current.value / 100 : current.value / 100) : '');
  const [reason, setReason] = React.useState('');
  const apply = useManualDiscount();
  const n = Number(String(value).replace(/[^\d.]/g, '')) || 0;
  const send = (v) => apply.mutate({ orderId: order.id, kind, value: v, reason: reason.trim() }, { onSuccess: onClose });
  return (
    <div className="w-full space-y-3">
      <Segmented size="sm" value={kind} onChange={setKind} options={[{ value: 'percent', label: '%' }, { value: 'amount', label: '₹' }]} label="Discount type" />
      <TextField label={kind === 'percent' ? 'Discount %' : 'Discount ₹'} value={value} inputMode="decimal" onChange={(e) => setValue(e.target.value)} autoFocus />
      <TextField label="Reason" hint="Saved on the order and in staff activity." value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Regular guest, late food" />
      <div className="flex justify-end gap-2">
        {current && <Button variant="danger-ghost" disabled={reason.trim().length < 3} loading={apply.isPending} onClick={() => send(0)}>Remove discount</Button>}
        <Button variant="ghost" onClick={onClose}>Back</Button>
        <Button variant="primary" disabled={!n || reason.trim().length < 3} loading={apply.isPending}
          onClick={() => send(Math.round(n * 100))}>Apply</Button>
      </div>
    </div>
  );
}
