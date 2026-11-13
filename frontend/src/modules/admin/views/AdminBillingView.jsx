import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, CreditCard, FileText, RefreshCw, Settings2, Store, Webhook } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { errorMessage } from '@/modules/restaurant/api/client';
import { adminBilling, day, rupees, STATUS_META } from '../services/adminBilling';
import { useAdminPermission } from '../services/adminSecurity';
import { Modal } from './AdminAdminsView';
import { Notice, card, inputClass, primaryBtn, secondaryBtn } from './AdminSecurityView';

const TABS = [
  { key: 'restaurants', label: 'Restaurants', icon: Store },
  { key: 'invoices', label: 'Invoices', icon: FileText },
  { key: 'setup', label: 'Setup & rules', icon: Settings2 },
  { key: 'webhooks', label: 'Razorpay events', icon: Webhook },
];

const FILTERS = ['', 'active', 'trialing', 'past_due', 'unpaid', 'manual', 'cancelled', 'free'];

function StatusPill({ status }) {
  const meta = STATUS_META[status] || STATUS_META.free;
  return <span className={cn('inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-bold', meta.cls)}>{meta.label}</span>;
}

function Stat({ label, value, sub, tone }) {
  return (
    <div className={card}>
      <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">{label}</p>
      <p className={cn('mt-1 text-2xl font-bold tracking-tight text-zinc-900 dark:text-white', tone)}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-zinc-500">{sub}</p>}
    </div>
  );
}

export function AdminBillingView() {
  const [tab, setTab] = useState('restaurants');
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState('');

  const loadOverview = useCallback(async () => {
    try {
      setOverview(await adminBilling.overview());
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const c = overview?.counts || {};
  const provider = overview?.provider;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
          <CreditCard className="size-5 text-zinc-400" />
          Subscriptions & billing
        </h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Restaurants pay for their plan monthly through Razorpay. Trials, failed payments and GST invoices are handled here.
        </p>
      </div>
      <Notice>{error}</Notice>

      {provider && !provider.configured && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" />
          <div>
            <p className="font-semibold">Online billing is switched off: Razorpay keys are not set on the server.</p>
            <p className="mt-1">
              Add <code className="font-mono">RAZORPAY_KEY_ID</code>, <code className="font-mono">RAZORPAY_KEY_SECRET</code> and{' '}
              <code className="font-mono">RAZORPAY_WEBHOOK_SECRET</code> to the backend .env and restart. Trials and manual plans still work.
              See <button type="button" className="font-semibold underline" onClick={() => setTab('setup')}>Setup & rules</button>.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Monthly recurring" value={rupees(overview?.mrr_paise)} sub="Paying plans, before GST" />
        <Stat label="Collected this month" value={rupees(overview?.collected_this_month_paise)} sub="Incl. GST, from invoices" />
        <Stat label="Paying" value={(c.active || 0) + (c.past_due || 0)} sub={`${c.past_due || 0} with a failed payment`} />
        <Stat label="On trial" value={c.trialing || 0} sub={`${overview?.trials_ending_7d || 0} ending within 7 days`} />
        <Stat label="Unpaid" value={c.unpaid || 0} sub="Downgraded or paused" tone={c.unpaid ? 'text-rose-600' : undefined} />
      </div>

      <div className="inline-flex flex-wrap rounded-xl bg-zinc-100 p-0.5 dark:bg-zinc-800" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold',
              tab === t.key ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-700 dark:text-white' : 'text-zinc-500'
            )}
          >
            <t.icon className="size-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'restaurants' && <RestaurantsTab onChanged={loadOverview} />}
      {tab === 'invoices' && <InvoicesTab />}
      {tab === 'setup' && overview && <SetupTab overview={overview} onSaved={loadOverview} />}
      {tab === 'webhooks' && <WebhooksTab />}
    </div>
  );
}

function RestaurantsTab({ onChanged }) {
  const [filter, setFilter] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);

  const load = useCallback(async () => {
    try {
      setRows(await adminBilling.cafes(filter || undefined));
      setError('');
    } catch (err) {
      setError(errorMessage(err));
      setRows([]);
    }
  }, [filter]);

  useEffect(() => {
    setRows(null);
    load();
  }, [load]);

  return (
    <section className={cn(card, 'p-0')}>
      <div className="flex flex-wrap gap-1.5 border-b border-zinc-100 p-3 dark:border-zinc-800">
        {FILTERS.map((f) => (
          <button
            key={f || 'all'}
            type="button"
            onClick={() => setFilter(f)}
            className={cn(
              'rounded-lg px-2.5 py-1 text-xs font-semibold',
              filter === f ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            )}
          >
            {f ? STATUS_META[f].label : 'All'}
          </button>
        ))}
      </div>
      <div className="p-3">
        <Notice>{error}</Notice>
      </div>
      {!rows ? (
        <div className="m-5 h-40 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
      ) : rows.length === 0 ? (
        <p className="pb-8 text-center text-sm text-zinc-500">No restaurants here.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              <tr>
                <th className="px-5 py-2">Restaurant</th>
                <th className="px-3 py-2">Plan</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Next date</th>
                <th className="px-3 py-2">Last payment</th>
                <th className="px-5 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40">
                  <td className="px-5 py-3">
                    <p className="font-semibold text-zinc-900 dark:text-white">{r.name}</p>
                    <p className="text-xs text-zinc-500">{r.owner_email}</p>
                  </td>
                  <td className="px-3 py-3 capitalize text-zinc-700 dark:text-zinc-200">
                    {r.plan}
                    {r.pending_plan_key && <span className="block text-[11px] text-zinc-500">→ {r.pending_plan_key} next</span>}
                  </td>
                  <td className="px-3 py-3">
                    <StatusPill status={r.status} />
                    {r.ordering_paused && <p className="mt-1 text-[11px] font-semibold text-rose-600">Ordering paused</p>}
                    {r.cancel_at_period_end && <p className="mt-1 text-[11px] text-zinc-500">Ends at period end</p>}
                  </td>
                  <td className="px-3 py-3 text-xs text-zinc-600 dark:text-zinc-300">
                    {r.status === 'trialing' ? `Trial ends ${day(r.trial_ends_at)}` : r.status === 'past_due' ? `Grace until ${day(r.grace_ends_at)}` : r.next_charge_at ? `Charge ${day(r.next_charge_at)}` : '—'}
                  </td>
                  <td className="px-3 py-3 text-xs text-zinc-600 dark:text-zinc-300">
                    {r.last_payment_paise ? `${rupees(r.last_payment_paise)} · ${day(r.last_payment_at)}` : '—'}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button type="button" className={secondaryBtn} onClick={() => setOpenId(r.id)}>Manage</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {openId && (
        <CafeBilling
          id={openId}
          onClose={() => setOpenId(null)}
          onChanged={() => {
            load();
            onChanged();
          }}
        />
      )}
    </section>
  );
}

function CafeBilling({ id, onClose, onChanged }) {
  const canManage = useAdminPermission('billing.manage');
  const [data, setData] = useState(null);
  const [plans, setPlans] = useState([]);
  const [msg, setMsg] = useState({ error: '', done: '' });
  const [busy, setBusy] = useState('');
  const [trial, setTrial] = useState({ plan_key: 'pro', days: 14 });
  const [manualPlan, setManualPlan] = useState('free');
  const [graceDays, setGraceDays] = useState(3);

  const load = useCallback(async () => {
    try {
      const [detail, planList] = await Promise.all([adminBilling.cafe(id), adminBilling.plans()]);
      setData(detail);
      setPlans(planList);
      setManualPlan(detail.plan);
    } catch (err) {
      setMsg({ error: errorMessage(err), done: '' });
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (key, fn, done) => {
    setBusy(key);
    setMsg({ error: '', done: '' });
    try {
      await fn();
      await load();
      onChanged();
      setMsg({ error: '', done });
    } catch (err) {
      setMsg({ error: errorMessage(err), done: '' });
    } finally {
      setBusy('');
    }
  };

  const paidPlans = plans.filter((p) => p.price_monthly_paise > 0);
  const hasSub = Boolean(data?.subscription_id);
  const trialing = data?.status === 'trialing';

  return (
    <Modal wide title={data ? `${data.name}: billing` : 'Billing'} onClose={onClose}>
      {!data ? (
        <div className="h-48 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
      ) : (
        <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
          <div className="grid gap-3 sm:grid-cols-4">
            <Info label="Status"><StatusPill status={data.status} /></Info>
            <Info label="Plan"><span className="capitalize">{data.plan}</span></Info>
            <Info label={trialing ? 'Trial ends' : 'Next charge'}>{day(trialing ? data.trial_ends_at : data.next_charge_at)}</Info>
            <Info label="Razorpay">{data.subscription_id ? <span className="font-mono text-xs">{data.subscription_id} · {data.provider_status}</span> : 'No subscription'}</Info>
          </div>
          {data.details?.legal_name && (
            <p className="text-xs text-zinc-500">
              Invoices to {data.details.legal_name}
              {data.details.gstin ? ` · GSTIN ${data.details.gstin}` : ' · no GSTIN'}
            </p>
          )}

          <Notice>{msg.error}</Notice>
          <Notice tone="success">{msg.done}</Notice>

          {canManage ? (
            <div className="grid gap-3 lg:grid-cols-2">
              <ActionBox title={trialing ? 'Trial' : 'Start a free trial'} hint={trialing ? 'Give more days, or restart on another plan.' : 'Uses the plan’s features with no charge until it ends.'}>
                <div className="flex flex-wrap gap-2">
                  <select className={cn(inputClass, 'w-auto')} value={trial.plan_key} onChange={(e) => setTrial({ ...trial, plan_key: e.target.value })} aria-label="Trial plan">
                    {paidPlans.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
                  </select>
                  <input type="number" min={1} max={90} className={cn(inputClass, 'w-20')} value={trial.days} onChange={(e) => setTrial({ ...trial, days: Number(e.target.value) })} aria-label="Days" />
                  {trialing && (
                    <button type="button" className={secondaryBtn} disabled={!!busy} onClick={() => run('extend', () => adminBilling.trial(id, { days: trial.days }), `Trial extended by ${trial.days} days.`)}>
                      Add {trial.days} days
                    </button>
                  )}
                  <button type="button" className={primaryBtn} disabled={!!busy || ['active', 'past_due'].includes(data.status)} onClick={() => run('trial', () => adminBilling.trial(id, trial), 'Trial started.')}>
                    {trialing ? 'Restart trial' : 'Start trial'}
                  </button>
                </div>
              </ActionBox>

              <ActionBox title="Plan without billing" hint="For an offline deal or a partner. Not possible while a subscription is paying.">
                <div className="flex flex-wrap gap-2">
                  <select className={cn(inputClass, 'w-auto')} value={manualPlan} onChange={(e) => setManualPlan(e.target.value)} aria-label="Plan">
                    {plans.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
                  </select>
                  <button type="button" className={secondaryBtn} disabled={!!busy} onClick={() => run('manual', () => adminBilling.manualPlan(id, manualPlan), 'Plan changed.')}>
                    Apply
                  </button>
                </div>
              </ActionBox>

              {['past_due', 'unpaid'].includes(data.status) && (
                <ActionBox title="Payment problem" hint="Give the restaurant more days, or apply the unpaid rule now.">
                  <div className="flex flex-wrap gap-2">
                    <input type="number" min={1} max={30} className={cn(inputClass, 'w-20')} value={graceDays} onChange={(e) => setGraceDays(Number(e.target.value))} aria-label="Grace days" />
                    <button type="button" className={primaryBtn} disabled={!!busy} onClick={() => run('restore', () => adminBilling.restoreOrdering(id, graceDays), `${graceDays} more days given.`)}>
                      Give {graceDays} more days
                    </button>
                    {data.status === 'past_due' && (
                      <button type="button" className={secondaryBtn} disabled={!!busy} onClick={() => run('unpaid', () => adminBilling.markUnpaid(id), 'Unpaid rule applied.')}>
                        Mark unpaid now
                      </button>
                    )}
                  </div>
                </ActionBox>
              )}

              {hasSub && (
                <ActionBox title="Subscription" hint="Changes are made in Razorpay and reflected here.">
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={secondaryBtn} disabled={!!busy} onClick={() => run('sync', () => adminBilling.sync(id), 'Synced with Razorpay.')}>
                      <RefreshCw className="size-3.5" /> Sync
                    </button>
                    {data.status === 'paused' ? (
                      <button type="button" className={secondaryBtn} disabled={!!busy} onClick={() => run('resume', () => adminBilling.resume(id), 'Billing resumed.')}>Resume billing</button>
                    ) : (
                      <button type="button" className={secondaryBtn} disabled={!!busy} onClick={() => run('pause', () => adminBilling.pause(id), 'Billing paused.')}>Pause billing</button>
                    )}
                    {!data.cancel_at_period_end && (
                      <button type="button" className={secondaryBtn} disabled={!!busy} onClick={() => run('cancel-end', () => adminBilling.cancel(id, true), 'Cancels at the end of the paid month.')}>
                        Cancel at month end
                      </button>
                    )}
                    <button type="button" className={cn(secondaryBtn, 'text-rose-600')} disabled={!!busy} onClick={() => run('cancel-now', () => adminBilling.cancel(id, false), 'Cancelled now: moved to free.')}>
                      Cancel now
                    </button>
                  </div>
                </ActionBox>
              )}
            </div>
          ) : (
            <p className="text-xs text-zinc-500">Your role can view billing but not change it.</p>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">Timeline</h4>
              {data.activity.length === 0 ? (
                <p className="text-sm text-zinc-500">Nothing yet.</p>
              ) : (
                <ol className="space-y-2">
                  {data.activity.map((a, i) => (
                    <li key={i} className="text-xs">
                      <p className="text-zinc-800 dark:text-zinc-200">{a.message}</p>
                      <p className="text-zinc-400">{new Date(a.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">Invoices</h4>
              <InvoiceList invoices={data.invoices} compact />
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

function Info({ label, children }) {
  return (
    <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800/60">
      <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">{label}</p>
      <div className="mt-1 text-sm font-semibold text-zinc-900 dark:text-white">{children}</div>
    </div>
  );
}

function ActionBox({ title, hint, children }) {
  return (
    <div className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-700">
      <p className="text-sm font-semibold text-zinc-900 dark:text-white">{title}</p>
      <p className="mb-2.5 text-xs text-zinc-500">{hint}</p>
      {children}
    </div>
  );
}

function InvoiceList({ invoices, compact }) {
  const [error, setError] = useState('');
  if (!invoices.length) return <p className="text-sm text-zinc-500">No invoices yet.</p>;
  return (
    <div className="overflow-x-auto">
      <Notice>{error}</Notice>
      <table className="w-full text-left text-xs">
        <thead className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
          <tr>
            <th className="py-2 pr-3">Invoice</th>
            {!compact && <th className="py-2 pr-3">Restaurant</th>}
            <th className="py-2 pr-3">Date</th>
            {!compact && <th className="py-2 pr-3">GST</th>}
            <th className="py-2 pr-3 text-right">Total</th>
            <th className="py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {invoices.map((inv) => (
            <tr key={inv.id}>
              <td className="py-2 pr-3 font-mono text-zinc-800 dark:text-zinc-200">{inv.number}</td>
              {!compact && (
                <td className="py-2 pr-3">
                  <p className="font-semibold text-zinc-800 dark:text-zinc-100">{inv.cafe_name}</p>
                  <p className="text-zinc-500">{inv.buyer?.gstin || 'No GSTIN'}</p>
                </td>
              )}
              <td className="py-2 pr-3 text-zinc-600 dark:text-zinc-300">{day(inv.issued_at)}</td>
              {!compact && (
                <td className="py-2 pr-3 text-zinc-600 dark:text-zinc-300">
                  {inv.intra_state ? `CGST ${rupees(inv.cgst_paise)} + SGST ${rupees(inv.sgst_paise)}` : `IGST ${rupees(inv.igst_paise)}`}
                </td>
              )}
              <td className="py-2 pr-3 text-right font-semibold tabular-nums text-zinc-900 dark:text-white">{rupees(inv.total_paise)}</td>
              <td className="py-2 text-right">
                <button type="button" className="font-semibold text-zinc-700 underline-offset-2 hover:underline dark:text-zinc-200" onClick={() => adminBilling.openInvoice(inv.id).catch((err) => setError(errorMessage(err)))}>
                  View
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function InvoicesTab() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    adminBilling.invoices().then(setRows).catch((err) => {
      setError(errorMessage(err));
      setRows([]);
    });
  }, []);
  const total = (rows || []).reduce((s, i) => s + (i.total_paise || 0), 0);
  const tax = (rows || []).reduce((s, i) => s + (i.tax_paise || 0), 0);
  return (
    <section className={card}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold text-zinc-900 dark:text-white">GST invoices</h3>
        {rows && rows.length > 0 && (
          <p className="text-xs text-zinc-500">
            {rows.length} invoices · {rupees(total)} collected · {rupees(tax)} GST
          </p>
        )}
      </div>
      <Notice>{error}</Notice>
      {!rows ? <div className="h-40 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" /> : <InvoiceList invoices={rows} />}
    </section>
  );
}

function SetupTab({ overview, onSaved }) {
  const canManage = useAdminPermission('settings.manage');
  const s = overview.settings;
  const p = overview.provider;
  const [form, setForm] = useState(() => ({ ...s }));
  const [plans, setPlans] = useState([]);
  const [msg, setMsg] = useState({ error: '', done: '' });
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  useEffect(() => {
    adminBilling.plans().then(setPlans).catch(() => {});
  }, []);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMsg({ error: '', done: '' });
    try {
      const body = { ...form };
      if (!body.billing_gstin) delete body.billing_gstin;
      if (!body.billing_state_code) delete body.billing_state_code;
      await adminBilling.saveSettings(body);
      await onSaved();
      setMsg({ error: '', done: 'Billing settings saved.' });
    } catch (err) {
      setMsg({ error: errorMessage(err), done: '' });
    } finally {
      setSaving(false);
    }
  };

  const field = 'block text-xs font-semibold text-zinc-500 mb-1';

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <section className={card}>
        <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Razorpay connection</h3>
        <ul className="mt-3 space-y-2 text-sm">
          <Check ok={p.configured} label={p.configured ? `API keys set (${p.mode} mode)` : 'API keys not set'} />
          <Check ok={p.webhook_secret_set} label={p.webhook_secret_set ? 'Webhook secret set' : 'Webhook secret not set'} />
          <Check ok={Boolean(p.last_webhook_at)} label={p.last_webhook_at ? `Last event ${p.last_webhook_event} · ${day(p.last_webhook_at)}` : 'No events received yet'} />
          {p.failed_webhooks > 0 && <Check ok={false} label={`${p.failed_webhooks} event(s) failed to apply: see Razorpay events`} />}
        </ul>
        <div className="mt-4 rounded-xl bg-zinc-50 p-3 text-xs text-zinc-600 dark:bg-zinc-800/60 dark:text-zinc-300">
          <p className="font-semibold text-zinc-800 dark:text-zinc-100">How to connect</p>
          <ol className="mt-1.5 list-decimal space-y-1 pl-4">
            <li>Razorpay Dashboard → Account & Settings → API keys: create a key (test mode first).</li>
            <li>Put them in backend .env as RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.</li>
            <li>Dashboard → Webhooks → Add: the URL below, a secret of your choice (also RAZORPAY_WEBHOOK_SECRET), and all subscription.* events.</li>
            <li>Restart the backend. Subscriptions must be enabled on your Razorpay account.</li>
          </ol>
          <div className="mt-2 flex items-center gap-2">
            <code className="flex-1 break-all rounded bg-white px-2 py-1 font-mono text-[11px] dark:bg-zinc-900">{p.webhook_url}</code>
            <button
              type="button"
              className={secondaryBtn}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(p.webhook_url);
                  setCopied(true);
                } catch {
                  // copy by hand
                }
              }}
            >
              {copied ? <CheckCircle2 className="size-3.5" /> : <Copy className="size-3.5" />}
            </button>
          </div>
          <p className="mt-2 text-zinc-500">The URL must be reachable from the internet (your live domain, not localhost).</p>
        </div>
      </section>

      <form className={card} onSubmit={save}>
        <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Rules and invoice details</h3>
        <fieldset disabled={!canManage} className="mt-4 grid gap-3 sm:grid-cols-2">
          <label><span className={field}>Free trial (days, 0 = none)</span>
            <input type="number" min={0} max={90} className={inputClass} value={form.billing_trial_days} onChange={(e) => set({ billing_trial_days: Number(e.target.value) })} />
          </label>
          <label><span className={field}>Trial plan</span>
            <select className={inputClass} value={form.billing_trial_plan} onChange={(e) => set({ billing_trial_plan: e.target.value })}>
              {plans.filter((pl) => pl.price_monthly_paise > 0).map((pl) => <option key={pl.key} value={pl.key}>{pl.name}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-200 sm:col-span-2">
            <input type="checkbox" checked={form.billing_auto_trial} onChange={(e) => set({ billing_auto_trial: e.target.checked })} />
            Start the trial automatically when a restaurant is approved
          </label>
          <label><span className={field}>Grace after a failed payment (days)</span>
            <input type="number" min={0} max={30} className={inputClass} value={form.billing_grace_days} onChange={(e) => set({ billing_grace_days: Number(e.target.value) })} />
          </label>
          <label><span className={field}>When still unpaid</span>
            <select className={inputClass} value={form.billing_unpaid_action} onChange={(e) => set({ billing_unpaid_action: e.target.value })}>
              <option value="downgrade">Move to the free plan</option>
              <option value="pause">Pause online ordering</option>
            </select>
          </label>
          <label><span className={field}>GST rate (%)</span>
            <input type="number" min={0} max={28} step="0.01" className={inputClass} value={form.billing_gst_rate} onChange={(e) => set({ billing_gst_rate: Number(e.target.value) })} />
          </label>
          <label><span className={field}>SAC code</span>
            <input className={inputClass} value={form.billing_sac_code} onChange={(e) => set({ billing_sac_code: e.target.value })} />
          </label>
          <label className="sm:col-span-2"><span className={field}>Your legal name (on invoices)</span>
            <input className={inputClass} value={form.billing_legal_name} onChange={(e) => set({ billing_legal_name: e.target.value })} placeholder="HelloTable Technologies Pvt Ltd" />
          </label>
          <label><span className={field}>Your GSTIN</span>
            <input className={inputClass} maxLength={15} value={form.billing_gstin} onChange={(e) => set({ billing_gstin: e.target.value.toUpperCase() })} />
          </label>
          <label><span className={field}>Your state</span>
            <select className={inputClass} value={form.billing_state_code} onChange={(e) => set({ billing_state_code: e.target.value })}>
              <option value="">—</option>
              {overview.states.map((st) => <option key={st.code} value={st.code}>{st.name} ({st.code})</option>)}
            </select>
          </label>
          <label className="sm:col-span-2"><span className={field}>Registered address</span>
            <input className={inputClass} value={form.billing_address} onChange={(e) => set({ billing_address: e.target.value })} />
          </label>
          <label><span className={field}>Invoice number prefix</span>
            <input className={inputClass} maxLength={6} value={form.billing_invoice_prefix} onChange={(e) => set({ billing_invoice_prefix: e.target.value })} />
          </label>
          <label><span className={field}>Billing support email</span>
            <input type="email" className={inputClass} value={form.billing_support_email} onChange={(e) => set({ billing_support_email: e.target.value })} />
          </label>
        </fieldset>
        <p className="mt-3 text-xs text-zinc-500">
          Plan prices (set under SaaS Plans) are before GST; restaurants are charged the price plus this GST rate. A price change applies to new
          subscriptions.
        </p>
        <div className="mt-3 space-y-2">
          <Notice>{msg.error}</Notice>
          <Notice tone="success">{msg.done}</Notice>
        </div>
        {canManage ? (
          <button type="submit" className={cn(primaryBtn, 'mt-3')} disabled={saving}>{saving ? 'Saving…' : 'Save billing settings'}</button>
        ) : (
          <p className="mt-3 text-xs text-zinc-500">Your role can view these settings but not change them.</p>
        )}
      </form>
    </div>
  );
}

function Check({ ok, label }) {
  return (
    <li className={cn('flex items-center gap-2', ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400')}>
      {ok ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}
      {label}
    </li>
  );
}

function WebhooksTab() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    adminBilling.webhooks().then(setRows).catch((err) => {
      setError(errorMessage(err));
      setRows([]);
    });
  }, []);
  return (
    <section className={card}>
      <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Events from Razorpay</h3>
      <p className="mt-0.5 text-xs text-zinc-500">The last 100. Each event is applied once, even when Razorpay sends it again.</p>
      <Notice>{error}</Notice>
      {!rows ? (
        <div className="mt-3 h-32 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-500">No events yet.</p>
      ) : (
        <table className="mt-3 w-full text-left text-xs">
          <thead className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
            <tr><th className="py-2 pr-3">Received</th><th className="py-2 pr-3">Event</th><th className="py-2 pr-3">Result</th></tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="py-2 pr-3 text-zinc-600 dark:text-zinc-300">{new Date(r.received_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
                <td className="py-2 pr-3 font-mono text-zinc-800 dark:text-zinc-200">{r.event}</td>
                <td className="py-2 pr-3">
                  {r.processed ? <span className="font-semibold text-emerald-600">Applied</span> : <span className="font-semibold text-rose-600">Failed{r.error ? `: ${r.error}` : ''}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default AdminBillingView;
