'use client';

import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, CreditCard, FileText, Printer, Receipt, ShieldCheck, Sparkles } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { PRODUCT_NAME } from '@/shared/brand';
import { errorMessage, panelFetch, usePanelAuth } from '../api/client';
import {
  billingCheckout,
  billingVerify,
  useBilling,
  useCancelSubscription,
  useSaveBillingDetails,
  useStartTrial,
  useMyPayouts,
} from '../api/hooks';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  OwnerOnly,
  PageHeader,
  Select,
  Skeleton,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  TextField,
} from '../components/ui';
import { useToast } from '@/shared/ui/toast';
import { FEATURE_TEXT, usePlan } from '../components/PlanGate';

export const BILLING_STATUS = {
  free: { label: 'Free plan', tone: 'gray' },
  trialing: { label: 'Free trial', tone: 'blue' },
  active: { label: 'Active', tone: 'green' },
  past_due: { label: 'Payment failed', tone: 'amber' },
  unpaid: { label: 'Unpaid', tone: 'red' },
  paused: { label: 'Billing paused', tone: 'gray' },
  cancelled: { label: 'Cancelled', tone: 'gray' },
  manual: { label: 'Arranged by HelloTable', tone: 'violet' },
};

const fmtDate = (ts) =>
  ts ? new Date(ts).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }) : '—';

export const daysLeft = (ts) => (ts ? Math.max(0, Math.ceil((new Date(ts).getTime() - Date.now()) / 86_400_000)) : 0);

/** Loads Razorpay's Checkout script once, on demand. */
function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Razorpay did not load')));
    s.onerror = () => reject(new Error('Could not load Razorpay. Check your internet connection and try again.'));
    document.body.appendChild(s);
  });
}

async function openInvoice(id) {
  const win = window.open('', '_blank');
  try {
    const htmlText = await panelFetch(`/v1/billing/invoices/${id}/print`, { asText: true, noMock: true });
    if (win) {
      win.document.write(htmlText);
      win.document.close();
    }
  } catch (err) {
    win?.close();
    throw err;
  }
}

export function BillingView() {
  const role = usePanelAuth((s) => s.session?.role);
  const { data, isLoading, error } = useBilling();
  if (role === 'staff') return <OwnerOnly />;
  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }
  if (error || !data) return <EmptyState title="Could not load billing" description={errorMessage(error)} />;
  if (data.money?.model === 'commission') return <CommissionScreen data={data} />;
  return <BillingScreen data={data} />;
}

/** Commission model: no monthly fee; the platform keeps a share of each online payment and Route pays the rest. */
function CommissionScreen({ data }) {
  const money = data.money;
  const { data: payouts, isLoading } = useMyPayouts(true);
  const plan = data.plans.find((p) => p.key === data.billing.plan);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Plan & payouts"
        description={`How ${PRODUCT_NAME} is paid at your restaurant, and the money paid out to you.`}
        meta={<Badge tone="violet" dot>Commission model</Badge>}
      />
      {!money.online_ready && (
        <Callout tone="amber" icon={<AlertTriangle />} title="Online payments are being set up">
          Until the {PRODUCT_NAME} team finishes connecting your payout account, guests pay you directly and no commission is taken.
        </Callout>
      )}
      <Card>
        <CardBody className="grid gap-5 sm:grid-cols-3">
          <div>
            <p className="text-xs text-text-subtle">Monthly fee</p>
            <p className="mt-1 text-lg font-semibold text-text">None</p>
            <p className="text-xs text-text-muted">You pay only when guests pay online.</p>
          </div>
          <div>
            <p className="text-xs text-text-subtle">Commission</p>
            <p className="mt-1 text-lg font-semibold text-text">{money.commission_rate}% per online payment</p>
            <p className="text-xs text-text-muted">Cash or card at the counter: no commission.</p>
          </div>
          <div>
            <p className="text-xs text-text-subtle">Payout account</p>
            <p className="mt-1 text-lg font-semibold text-text">{money.online_ready ? money.route.name || 'Connected' : 'Not connected yet'}</p>
            <p className="text-xs text-text-muted">Your share reaches your bank automatically, usually in 2 working days.</p>
          </div>
        </CardBody>
        {plan && (
          <div className="border-t border-border px-5 py-3 text-xs text-text-muted">
            Features: {plan.name} · up to {plan.max_tables} tables
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Payouts" description="Online payments per month: what guests paid, the commission, and what was sent to your bank." />
        {isLoading ? (
          <CardBody><Skeleton className="h-24 rounded-lg" /></CardBody>
        ) : !payouts?.length ? (
          <CardBody>
            <EmptyState bare icon={<Receipt />} title="No payouts yet" description="They appear here after your guests pay online." />
          </CardBody>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Month</TH>
                <TH align="right">Guests paid</TH>
                <TH align="right">Commission</TH>
                <TH align="right">Sent to you</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {payouts.map((p) => (
                <TR key={p.id}>
                  <TD className="font-medium">{p.cycle_period || p.period}<span className="block text-xs text-text-subtle">{p.orders_count} payments</span></TD>
                  <TD align="right" className="tabular-nums">{formatCurrency(p.gross_paise)}</TD>
                  <TD align="right" className="tabular-nums text-text-muted">−{formatCurrency(p.commission_paise)}</TD>
                  <TD align="right" className="tabular-nums font-semibold">{formatCurrency(p.net_payable_paise)}</TD>
                  <TD>
                    {p.status === 'settled' ? (
                      <Badge tone="green">Paid out</Badge>
                    ) : p.transfers_failed ? (
                      <Badge tone="red">{p.transfers_failed} transfer failed</Badge>
                    ) : (
                      <Badge tone="amber">{p.transfers_processed}/{p.orders_count} sent</Badge>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}

function BillingScreen({ data }) {
  const b = data.billing;
  const plans = data.plans;
  const current = plans.find((p) => p.key === b.plan) || plans.find((p) => p.key === 'free');
  const status = BILLING_STATUS[b.status] || BILLING_STATUS.free;
  const detailsReady = Boolean(b.details?.legal_name && b.details?.state_code);
  const [busyPlan, setBusyPlan] = React.useState(null);
  const qc = useQueryClient();
  const { toast } = useToast();
  const startTrial = useStartTrial();
  const cancel = useCancelSubscription();
  const [confirmCancel, setConfirmCancel] = React.useState(false);
  const detailsRef = React.useRef(null);

  const subscribe = async (plan) => {
    if (!detailsReady) {
      toast('Add your billing details first. They go on your GST invoices.', 'warning', 5000);
      detailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    setBusyPlan(plan.key);
    try {
      const [Razorpay, checkout] = await Promise.all([loadRazorpay(), billingCheckout(plan.key)]);
      const rz = new Razorpay({
        key: checkout.key_id,
        subscription_id: checkout.subscription_id,
        name: PRODUCT_NAME,
        description: `${checkout.plan_name} · monthly`,
        prefill: checkout.prefill,
        notes: { plan: checkout.plan_key },
        theme: { color: '#111111' },
        handler: async (res) => {
          try {
            await billingVerify(res);
            toast(checkout.starts_at ? `Payment set up. First charge on ${fmtDate(checkout.starts_at)}.` : 'Payment received. Your plan is active.', 'success', 5000);
          } catch (err) {
            toast(errorMessage(err), 'warning', 8000);
          } finally {
            qc.invalidateQueries({ queryKey: ['panel', 'billing'] });
            qc.invalidateQueries({ queryKey: ['panel', 'cafe'] });
            setBusyPlan(null);
          }
        },
        modal: { ondismiss: () => setBusyPlan(null) },
      });
      rz.on('payment.failed', (r) => toast(r?.error?.description || 'The payment did not go through. Try another method.', 'danger', 7000));
      rz.open();
    } catch (err) {
      toast(errorMessage(err), 'danger', 7000);
      setBusyPlan(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Plan & billing"
        description={`Your ${PRODUCT_NAME} plan, payments and GST invoices.`}
        meta={<Badge tone={status.tone} dot>{status.label}</Badge>}
      />

      <StatusCallout data={data} onPickPlan={() => document.getElementById('plans')?.scrollIntoView({ behavior: 'smooth' })} />

      <Card>
        <CardBody className="grid gap-5 sm:grid-cols-3">
          <div>
            <p className="text-xs text-text-subtle">Current plan</p>
            <p className="mt-1 text-lg font-semibold text-text">{current?.name ?? b.plan}</p>
            <p className="text-xs text-text-muted">
              Up to {current?.max_tables} tables · {current?.commission_rate}% commission on online orders
            </p>
          </div>
          <div>
            <p className="text-xs text-text-subtle">
              {b.status === 'trialing' ? 'Trial ends' : b.cancel_at_period_end ? 'Plan ends' : 'Next charge'}
            </p>
            <p className="mt-1 text-lg font-semibold text-text">
              {b.status === 'trialing' ? fmtDate(b.trial_ends_at) : fmtDate(b.cancel_at_period_end ? b.current_period_end : b.next_charge_at)}
            </p>
            <p className="text-xs text-text-muted">
              {b.status === 'trialing'
                ? b.mandate
                  ? 'Payment is set up; the first charge is on this date.'
                  : `${daysLeft(b.trial_ends_at)} days left. Then the free plan unless you subscribe.`
                : b.status === 'active' && !b.cancel_at_period_end
                ? `${formatCurrency(plans.find((p) => p.key === b.plan)?.price_with_gst_paise)} incl. GST, charged automatically`
                : b.cancel_at_period_end
                ? 'Cancelled: no further charges.'
                : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-text-subtle">Last payment</p>
            <p className="mt-1 text-lg font-semibold text-text">{b.last_payment_paise ? formatCurrency(b.last_payment_paise) : '—'}</p>
            <p className="text-xs text-text-muted">{b.last_payment_at ? fmtDate(b.last_payment_at) : 'No payments yet'}</p>
          </div>
        </CardBody>
        {(b.status === 'active' || b.status === 'past_due' || (b.status === 'trialing' && b.mandate)) && !b.cancel_at_period_end && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3">
            {confirmCancel ? (
              <>
                <span className="text-sm text-text-muted">
                  {b.status === 'trialing' ? 'Stop the payment set-up? You move to the free plan when the trial ends.' : 'Stop renewing? The plan runs until the paid month ends, then the free plan.'}
                </span>
                <Button size="sm" onClick={() => setConfirmCancel(false)}>Keep my plan</Button>
                <Button size="sm" variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate(undefined, { onSuccess: () => setConfirmCancel(false) })}>
                  Yes, cancel
                </Button>
              </>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setConfirmCancel(true)}>Cancel subscription</Button>
            )}
          </div>
        )}
      </Card>

      <UsageCard />

      <section id="plans" className="scroll-mt-20">
        <h2 className="mb-3 text-[15px] font-semibold text-text">Plans</h2>
        {!data.online_billing && (
          <Callout tone="amber" icon={<AlertTriangle />} title="Online payments are not switched on yet" className="mb-4">
            The {PRODUCT_NAME} team is setting up payments. You can still start a free trial.
          </Callout>
        )}
        <div className="grid gap-4 md:grid-cols-3">
          {plans.map((p) => (
            <PlanCard
              key={p.key}
              plan={p}
              billing={b}
              data={data}
              busy={busyPlan === p.key}
              anyBusy={Boolean(busyPlan)}
              onSubscribe={() => subscribe(p)}
              onTrial={() => startTrial.mutate(p.key)}
              trialBusy={startTrial.isPending}
            />
          ))}
        </div>
        <p className="mt-3 text-xs text-text-subtle">
          Prices are per month, plus {data.gst_rate}% GST. Payments are taken by Razorpay (UPI AutoPay, cards, net banking); {PRODUCT_NAME} never
          sees your card. If a charge fails, Razorpay retries it and you have {data.grace_days} days to sort it out before the{' '}
          {data.unpaid_action === 'pause' ? 'online ordering is paused' : 'restaurant moves to the free plan'}.
        </p>
      </section>

      <div ref={detailsRef} className="scroll-mt-20">
        <BillingDetailsCard data={data} />
      </div>

      <InvoicesCard invoices={data.invoices} />
    </div>
  );
}

const INCLUDED = ['ai_menu_tools', 'storefront_design', 'deals', 'guest_crm', 'advanced_analytics', 'whatsapp_daily_report'];

/** This month's use against the plan's limits. */
function UsageCard() {
  const plan = usePlan();
  if (!plan.loaded) return null;
  const e = plan.entitlements;
  const u = plan.usage;
  const rows = [
    { label: 'Active tables', used: u.active_tables, limit: e.max_tables },
    { label: 'Staff logins', used: u.staff, limit: e.max_staff },
    ...(e.ai_waiter ? [{ label: 'AI waiter replies this month', used: u.ai_messages_this_month, limit: e.ai_messages_per_month }] : []),
  ];
  return (
    <Card>
      <CardHeader title="Your usage" description="Against what your plan includes. Limits reset for AI replies on the 1st of each month." />
      <CardBody className="grid gap-4 sm:grid-cols-3">
        {rows.map((r) => {
          const pct = r.limit ? Math.min(100, Math.round(((r.used || 0) * 100) / r.limit)) : 0;
          return (
            <div key={r.label}>
              <p className="text-xs text-text-subtle">{r.label}</p>
              <p className="mt-1 text-lg font-semibold text-text">{(r.used || 0).toLocaleString('en-IN')}<span className="text-sm font-normal text-text-muted"> / {r.limit ? r.limit.toLocaleString('en-IN') : 'no limit'}</span></p>
              {r.limit > 0 && (
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-strong">
                  <div className={cn('h-full rounded-full', pct >= 100 ? 'bg-tone-red' : pct >= 80 ? 'bg-tone-amber' : 'bg-accent')} style={{ width: `${pct}%` }} />
                </div>
              )}
            </div>
          );
        })}
      </CardBody>
    </Card>
  );
}

function StatusCallout({ data, onPickPlan }) {
  const b = data.billing;
  if (b.status === 'past_due') {
    return (
      <Callout tone="amber" icon={<AlertTriangle />} title="Your last payment failed">
        Razorpay will try again. Make sure your UPI AutoPay or card has funds. If it still fails by {fmtDate(b.grace_ends_at)}, the{' '}
        {data.unpaid_action === 'pause' ? 'online ordering will be paused' : 'restaurant moves to the free plan'}.
      </Callout>
    );
  }
  if (b.status === 'unpaid') {
    return (
      <Callout
        tone="red"
        icon={<AlertTriangle />}
        title={b.ordering_paused ? 'Online ordering is paused: the subscription is unpaid' : 'Moved to the free plan: the subscription is unpaid'}
        actions={<Button size="sm" variant="primary" onClick={onPickPlan}>Pay and restore</Button>}
      >
        Subscribe again below to start a fresh payment. Everything comes back as soon as it goes through.
      </Callout>
    );
  }
  if (b.status === 'trialing' && !b.mandate) {
    return (
      <Callout
        tone="blue"
        icon={<Sparkles />}
        title={`Free trial: ${daysLeft(b.trial_ends_at)} day${daysLeft(b.trial_ends_at) === 1 ? '' : 's'} left`}
        actions={<Button size="sm" variant="primary" onClick={onPickPlan}>Choose a plan</Button>}
      >
        Set up payment now and nothing is charged until {fmtDate(b.trial_ends_at)}. Otherwise you move to the free plan when the trial ends.
      </Callout>
    );
  }
  if (b.pending_plan_key && b.pending_starts_at) {
    return (
      <Callout tone="blue" icon={<Check />} title="Plan change scheduled">
        You move to the {data.plans.find((p) => p.key === b.pending_plan_key)?.name ?? b.pending_plan_key} plan on {fmtDate(b.pending_starts_at)}.
      </Callout>
    );
  }
  return null;
}

function PlanCard({ plan, billing: b, data, busy, anyBusy, onSubscribe, onTrial, trialBusy }) {
  const isCurrent = b.plan === plan.key && ['active', 'past_due', 'manual'].includes(b.status);
  const isTrialPlan = b.status === 'trialing' && b.plan === plan.key;
  const paid = plan.price_paise > 0;
  const currentPlan = data.plans.find((p) => p.key === b.plan);
  const paying = ['active', 'past_due'].includes(b.status);
  const cheaper = paying && currentPlan && plan.price_paise < currentPlan.price_paise;

  let action = null;
  if (!paid) {
    action = <p className="text-center text-xs text-text-subtle">{b.plan === 'free' ? 'Your current plan' : 'Where you land without a paid plan'}</p>;
  } else if (isCurrent) {
    action = <Button fullWidth disabled><Check /> Current plan</Button>;
  } else if (b.pending_plan_key === plan.key) {
    action = <Button fullWidth disabled>Scheduled</Button>;
  } else {
    action = (
      <div className="space-y-2">
        <Button fullWidth variant="primary" loading={busy} disabled={!data.online_billing || (anyBusy && !busy)} onClick={onSubscribe}>
          <CreditCard />
          {isTrialPlan ? 'Set up payment' : paying ? (cheaper ? 'Switch at month end' : 'Upgrade now') : 'Subscribe'}
        </Button>
        {!b.trial_used && !paying && b.status !== 'trialing' && data.trial_days > 0 && (
          <Button fullWidth variant="ghost" loading={trialBusy} onClick={onTrial}>
            Try free for {data.trial_days} days
          </Button>
        )}
      </div>
    );
  }

  return (
    <Card className={cn('flex flex-col', (isCurrent || isTrialPlan) && 'ring-2 ring-accent')}>
      <CardBody className="flex flex-1 flex-col">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-semibold text-text">{plan.name}</p>
            {plan.badge && <p className="text-xs text-text-subtle">{plan.badge}</p>}
          </div>
          {isTrialPlan && <Badge tone="blue">On trial</Badge>}
        </div>
        <p className="mt-3 text-2xl font-semibold tracking-tight text-text">
          {paid ? formatCurrency(plan.price_paise) : 'Free'}
          {paid && <span className="text-sm font-normal text-text-muted"> /month + GST</span>}
        </p>
        {paid && <p className="text-xs text-text-subtle">{formatCurrency(plan.price_with_gst_paise)} charged monthly incl. GST</p>}
        <ul className="mt-4 flex-1 space-y-1.5 text-sm text-text-muted">
          <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-accent" />Up to {plan.max_tables} tables</li>
          {plan.entitlements?.ai_waiter && (
            <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-accent" />
              AI waiter · {plan.entitlements.ai_messages_per_month ? `${Number(plan.entitlements.ai_messages_per_month).toLocaleString('en-IN')} replies a month` : 'unlimited replies'}
            </li>
          )}
          {INCLUDED.filter((k) => plan.entitlements?.[k]).map((k) => (
            <li key={k} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-accent" />{FEATURE_TEXT[k].title}</li>
          ))}
          <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-accent" />{plan.commission_rate}% commission on online orders</li>
          {plan.features.map((f) => (
            <li key={f} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-accent" />{f}</li>
          ))}
        </ul>
        <div className="mt-5">{action}</div>
        {paid && !isCurrent && cheaper && <p className="mt-2 text-center text-[11px] text-text-subtle">Your current plan runs to the end of the paid month first.</p>}
        {paid && !isCurrent && paying && !cheaper && <p className="mt-2 text-center text-[11px] text-text-subtle">Starts today; the rest of this month on the old plan is not refunded.</p>}
      </CardBody>
    </Card>
  );
}

function BillingDetailsCard({ data }) {
  const d = data.billing.details || {};
  const [form, setForm] = React.useState(() => ({
    legal_name: d.legal_name || data.cafe.name || '',
    gstin: d.gstin || data.cafe.gstin || '',
    address: d.address || data.cafe.address || '',
    state_code: d.state_code || (data.cafe.gstin || '').slice(0, 2) || '',
    email: d.email || data.cafe.email || '',
    phone: d.phone || data.cafe.phone || '',
  }));
  const save = useSaveBillingDetails();
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const gstin = form.gstin.trim().toUpperCase();
  const gstMismatch = gstin.length >= 2 && form.state_code && gstin.slice(0, 2) !== form.state_code;

  return (
    <Card>
      <CardHeader title="Billing details" description="Printed on your GST invoices. Add your GSTIN to claim input tax credit." />
      <CardBody>
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ ...form, gstin: gstin || null, email: form.email || null, phone: form.phone || null });
          }}
        >
          <TextField label="Business (legal) name" required value={form.legal_name} onChange={(e) => set({ legal_name: e.target.value })} />
          <TextField
            label="GSTIN"
            optional
            maxLength={15}
            value={form.gstin}
            onChange={(e) => {
              const v = e.target.value.toUpperCase();
              set({ gstin: v, ...(v.length >= 2 && /^\d{2}/.test(v) ? { state_code: v.slice(0, 2) } : {}) });
            }}
            placeholder="29ABCDE1234F1Z5"
            hint="Leave empty if you are not registered for GST."
          />
          <TextField label="Billing address" required wrapperClassName="sm:col-span-2" value={form.address} onChange={(e) => set({ address: e.target.value })} />
          <Select label="State" required value={form.state_code} onChange={(e) => set({ state_code: e.target.value })} error={gstMismatch ? 'Does not match your GSTIN' : undefined}>
            <option value="">Choose your state</option>
            {data.states.map((s) => (
              <option key={s.code} value={s.code}>{s.name} ({s.code})</option>
            ))}
          </Select>
          <TextField label="Invoice email" optional type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} />
          <div className="flex items-end justify-end sm:col-span-2">
            <Button type="submit" variant="primary" loading={save.isPending} disabled={gstMismatch}>
              Save billing details
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

function InvoicesCard({ invoices }) {
  const { toast } = useToast();
  return (
    <Card>
      <CardHeader title="Invoices" description="A GST tax invoice for every payment." />
      {invoices.length === 0 ? (
        <CardBody>
          <EmptyState bare icon={<Receipt />} title="No invoices yet" description="They appear here after your first payment." />
        </CardBody>
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Invoice</TH>
              <TH>Date</TH>
              <TH>Period</TH>
              <TH align="right">Amount</TH>
              <TH align="right" />
            </TR>
          </THead>
          <TBody>
            {invoices.map((inv) => (
              <TR key={inv.id}>
                <TD className="font-medium"><span className="inline-flex items-center gap-1.5"><FileText className="size-4 text-text-subtle" />{inv.number}</span></TD>
                <TD>{fmtDate(inv.issued_at)}</TD>
                <TD className="text-text-muted">{fmtDate(inv.period_start)} – {fmtDate(inv.period_end)}</TD>
                <TD align="right" className="tabular-nums">{formatCurrency(inv.total_paise)}</TD>
                <TD align="right">
                  <Button size="sm" variant="ghost" onClick={() => openInvoice(inv.id).catch((err) => toast(errorMessage(err), 'danger'))}>
                    <Printer /> View
                  </Button>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <div className="flex items-center gap-2 border-t border-border px-5 py-3 text-xs text-text-subtle">
        <ShieldCheck className="size-3.5" /> Payments by Razorpay. Your card or UPI details are never stored by {PRODUCT_NAME}.
      </div>
    </Card>
  );
}

export default BillingView;
