import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeftRight, CheckCircle2, Percent, Repeat, RefreshCw, Wallet } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { panelFetch, errorMessage } from '@/modules/restaurant/api/client';
import { day, rupees } from '../services/adminBilling';
import { useAdminPermission } from '../services/adminSecurity';
import { Modal } from './AdminAdminsView';
import { Notice, card, inputClass, primaryBtn, secondaryBtn } from './AdminSecurityView';

const ADMIN = { noMock: true, admin: true };
const api = {
  load: () => panelFetch('/v1/admin/money-model', ADMIN),
  setPlatform: (model) => panelFetch('/v1/admin/money-model', { ...ADMIN, method: 'PUT', body: { model } }),
  setCafe: (id, body) => panelFetch(`/v1/admin/money-model/cafes/${id}`, { ...ADMIN, method: 'PUT', body }),
  verify: (id) => panelFetch(`/v1/admin/money-model/cafes/${id}/verify-route`, { ...ADMIN, method: 'POST' }),
  payments: () => panelFetch('/v1/admin/money-model/payments', ADMIN),
};

const MODELS = {
  subscription: {
    icon: Repeat,
    title: 'Subscription only',
    tagline: 'Restaurants pay a monthly plan fee.',
    points: [
      'Diners pay the restaurant directly: its own UPI, cash or card.',
      'The platform never holds diner money. No commission, no payouts.',
      'You earn from plan fees (Subscriptions & Billing).',
    ],
  },
  commission: {
    icon: Percent,
    title: 'Commission on online payments',
    tagline: 'Diners pay through the platform; Razorpay Route splits each payment.',
    points: [
      'Diners pay online (UPI, cards, net banking) through your Razorpay account.',
      'Your commission stays with you; the rest goes to the restaurant automatically.',
      'Settlements and commission reports show real money. No monthly plan fee.',
      'Cash or card at the counter still goes to the restaurant, commission-free.',
    ],
  },
};

const ROUTE_TONE = {
  activated: 'text-emerald-600',
  not_found: 'text-rose-600',
  suspended: 'text-rose-600',
};

export function AdminMoneyModelView() {
  const canSetPlatform = useAdminPermission('settings.manage');
  const canSetCafe = useAdminPermission('billing.manage');
  const canSeePayments = useAdminPermission('finance.view');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [switching, setSwitching] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.load());
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const switchPlatform = async (model) => {
    setSwitching(true);
    try {
      await api.setPlatform(model);
      setConfirm(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSwitching(false);
    }
  };

  const m = data?.this_month;
  const platformNet = m ? m.commission_paise - m.fees_paise : 0;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
          <Wallet className="size-5 text-zinc-400" />
          Money model
        </h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          How the platform earns: monthly plan fees, or a commission split off diners&apos; online payments. Pick the default here and change it for
          any restaurant below.
        </p>
      </div>
      <Notice>{error}</Notice>

      {data && !data.gateway_configured && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" />
          <p>
            Razorpay keys are not set on the server, so the commission model cannot take payments yet. Diners keep paying restaurants directly
            until it is set up (see Subscriptions & Billing → Setup).
          </p>
        </div>
      )}

      {/* Platform default */}
      <div className="grid gap-3 md:grid-cols-2">
        {Object.entries(MODELS).map(([key, info]) => {
          const active = data?.platform_model === key;
          return (
            <button
              key={key}
              type="button"
              disabled={!data || active || !canSetPlatform}
              onClick={() => setConfirm(key)}
              className={cn(
                card,
                'text-left transition',
                active ? 'ring-2 ring-emerald-500 border-transparent' : canSetPlatform && 'hover:border-zinc-400 dark:hover:border-zinc-600',
                !active && !canSetPlatform && 'cursor-not-allowed'
              )}
              aria-pressed={active}
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex size-10 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                  <info.icon className="size-5" />
                </span>
                {active ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                    <CheckCircle2 className="size-3.5" /> Platform default
                  </span>
                ) : (
                  canSetPlatform && <span className="text-[11px] font-semibold text-zinc-400">Click to make default</span>
                )}
              </div>
              <p className="mt-3 text-base font-bold text-zinc-900 dark:text-white">{info.title}</p>
              <p className="text-xs text-zinc-500">{info.tagline}</p>
              <ul className="mt-3 space-y-1.5">
                {info.points.map((p) => (
                  <li key={p} className="flex gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                    <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-zinc-400" />
                    {p}
                  </li>
                ))}
              </ul>
              {data && (
                <p className="mt-3 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                  {data.counts[key]} restaurant{data.counts[key] === 1 ? '' : 's'} on this model
                </p>
              )}
            </button>
          );
        })}
      </div>
      {!canSetPlatform && <p className="text-xs text-zinc-500">Only a super admin can change the platform default.</p>}

      {/* Real numbers from the split-payment ledger */}
      {data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Paid online this month" value={rupees(m.gross_paise)} sub={`${m.payments} payments`} />
          <Stat label="Commission kept" value={rupees(m.commission_paise)} />
          <Stat label="Razorpay fees" value={rupees(m.fees_paise)} sub="Paid from your share" />
          <Stat label="Platform net" value={rupees(platformNet)} tone={platformNet < 0 ? 'text-rose-600' : undefined} />
          <Stat
            label="Transfers"
            value={rupees(m.transfer_paise)}
            sub={`${data.pending_transfers} pending · ${data.failed_transfers} failed`}
            tone={data.failed_transfers ? 'text-rose-600' : undefined}
          />
        </div>
      )}

      {data && <RestaurantsTable data={data} canEdit={canSetCafe} onChanged={load} />}

      <RouteHelp />

      {canSeePayments && <PaymentsLog />}

      {confirm && (
        <Modal title={`Make “${MODELS[confirm].title}” the default?`} onClose={() => setConfirm(null)}>
          <div className="space-y-3 text-sm text-zinc-600 dark:text-zinc-300">
            <p>
              Every restaurant without its own choice switches on the next diner order. Restaurants you set individually below keep their
              choice.
            </p>
            {confirm === 'commission' ? (
              <p>
                Diners at those restaurants will pay online through your Razorpay account, and monthly plan fees stop being charged for new
                subscriptions. A restaurant only takes online payments once its Route linked account is activated; until then diners keep
                paying it directly.
              </p>
            ) : (
              <p>
                Diners will pay restaurants directly again and no commission is taken. Payouts already in progress still complete. Plan fees
                apply through Subscriptions & Billing.
              </p>
            )}
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={secondaryBtn} onClick={() => setConfirm(null)}>Cancel</button>
            <button type="button" className={primaryBtn} disabled={switching} onClick={() => switchPlatform(confirm)}>
              {switching ? 'Switching…' : 'Switch default'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Stat({ label, value, sub, tone }) {
  return (
    <div className={card}>
      <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">{label}</p>
      <p className={cn('mt-1 text-xl font-bold tracking-tight text-zinc-900 dark:text-white', tone)}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-zinc-500">{sub}</p>}
    </div>
  );
}

function RestaurantsTable({ data, canEdit, onChanged }) {
  return (
    <section className={cn(card, 'p-0')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-zinc-100 px-5 py-3 dark:border-zinc-800">
        <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Restaurants</h3>
        {data.not_ready > 0 && (
          <p className="text-xs font-semibold text-amber-600">
            {data.not_ready} on commission but not ready for online payments yet
          </p>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
            <tr>
              <th className="px-5 py-2">Restaurant</th>
              <th className="px-3 py-2">Model</th>
              <th className="px-3 py-2">Razorpay Route account</th>
              <th className="px-5 py-2">Online payments</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {data.cafes.map((c) => (
              <CafeRow key={c.id} cafe={c} platformModel={data.platform_model} canEdit={canEdit} onChanged={onChanged} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function CafeRow({ cafe, platformModel, canEdit, onChanged }) {
  const [account, setAccount] = useState(cafe.route?.account_id || '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => setAccount(cafe.route?.account_id || ''), [cafe.route?.account_id]);

  const run = async (key, fn) => {
    setBusy(key);
    setError('');
    try {
      await fn();
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy('');
    }
  };

  const route = cafe.route || {};
  return (
    <tr className="align-top">
      <td className="px-5 py-3">
        <p className="font-semibold text-zinc-900 dark:text-white">{cafe.name}</p>
        <p className="text-xs capitalize text-zinc-500">
          {cafe.plan} plan{cafe.model === 'commission' ? ` · ${cafe.commission_rate}% commission` : ''}
        </p>
      </td>
      <td className="px-3 py-3">
        <select
          className={cn(inputClass, 'h-9 w-auto text-xs font-semibold')}
          value={cafe.override || ''}
          disabled={!canEdit || !!busy}
          onChange={(e) => run('model', () => api.setCafe(cafe.id, { override: e.target.value || null }))}
          aria-label={`Money model for ${cafe.name}`}
        >
          <option value="">Platform default ({MODELS[platformModel].title})</option>
          <option value="subscription">Subscription only</option>
          <option value="commission">Commission on online payments</option>
        </select>
        <p className="mt-1 text-[11px] text-zinc-500">{cafe.override ? 'Set for this restaurant' : 'Follows the platform default'}</p>
      </td>
      <td className="px-3 py-3">
        <div className="flex gap-1.5">
          <input
            className={cn(inputClass, 'h-9 w-48 font-mono text-xs')}
            placeholder="acc_XXXXXXXXXXXXXX"
            value={account}
            disabled={!canEdit || !!busy}
            onChange={(e) => setAccount(e.target.value.trim())}
            aria-label={`Route account for ${cafe.name}`}
          />
          {canEdit && account !== (route.account_id || '') && (
            <button type="button" className={secondaryBtn} disabled={!!busy} onClick={() => run('acc', () => api.setCafe(cafe.id, { route_account_id: account || null }))}>
              {busy === 'acc' ? 'Checking…' : 'Save'}
            </button>
          )}
          {route.account_id && account === route.account_id && (
            <button type="button" className={secondaryBtn} disabled={!!busy} onClick={() => run('verify', () => api.verify(cafe.id))} title="Check again with Razorpay">
              <RefreshCw className={cn('size-3.5', busy === 'verify' && 'animate-spin')} />
            </button>
          )}
        </div>
        {route.account_id && (
          <p className={cn('mt-1 text-[11px] font-semibold', ROUTE_TONE[route.status] || 'text-amber-600')}>
            {route.status ? route.status.replace('_', ' ') : 'not checked'}
            {route.name ? ` · ${route.name}` : ''}
            {route.checked_at ? ` · checked ${day(route.checked_at)}` : ''}
          </p>
        )}
        {error && <p className="mt-1 text-[11px] font-semibold text-rose-600">{error}</p>}
      </td>
      <td className="px-5 py-3 text-xs">
        {cafe.model === 'subscription' ? (
          <span className="text-zinc-500">Diners pay the restaurant directly</span>
        ) : cafe.online_ready ? (
          <span className="inline-flex items-center gap-1 font-semibold text-emerald-600">
            <ArrowLeftRight className="size-3.5" /> Live: split by Route
          </span>
        ) : (
          <span className="inline-flex items-start gap-1 font-semibold text-amber-600">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            Not live: {cafe.problem} Diners pay directly meanwhile.
          </span>
        )}
      </td>
    </tr>
  );
}

function RouteHelp() {
  return (
    <details className={cn(card, 'text-sm')}>
      <summary className="cursor-pointer font-semibold text-zinc-900 dark:text-white">How to connect a restaurant for split payments</summary>
      <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-xs text-zinc-600 dark:text-zinc-300">
        <li>Ask Razorpay to enable Route on your account (Dashboard → Route).</li>
        <li>Route → Accounts → Create account: the restaurant&apos;s legal name, PAN and bank account. Razorpay verifies it (KYC).</li>
        <li>Copy the account ID (starts with acc_) and paste it in the restaurant&apos;s row above. It must show “activated”.</li>
        <li>Put the restaurant on the commission model (or make commission the default). Its diners now see “Pay online”.</li>
        <li>Add payment.captured, payment.failed and transfer.processed / transfer.failed to your Razorpay webhook (same URL as billing).</li>
      </ol>
      <p className="mt-2 text-xs text-zinc-500">
        The commission rate comes from the restaurant&apos;s plan (SaaS Plans). Razorpay settles the restaurant&apos;s share to its bank on its
        normal schedule (usually T+2 working days); the Payouts screen marks a month settled once every transfer in it is processed.
      </p>
    </details>
  );
}

function PaymentsLog() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.payments().then(setRows).catch((err) => {
      setError(errorMessage(err));
      setRows([]);
    });
  }, []);
  return (
    <section className={card}>
      <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Recent online payments</h3>
      <Notice>{error}</Notice>
      {!rows ? (
        <div className="mt-3 h-32 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-500">No online payments yet.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              <tr>
                <th className="py-2 pr-3">When</th>
                <th className="py-2 pr-3">Restaurant · order</th>
                <th className="py-2 pr-3 text-right">Paid</th>
                <th className="py-2 pr-3 text-right">Commission</th>
                <th className="py-2 pr-3 text-right">To restaurant</th>
                <th className="py-2 pr-3">Transfer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 pr-3 text-zinc-600 dark:text-zinc-300">{day(r.captured_at || r.created_at)}</td>
                  <td className="py-2 pr-3">
                    <p className="font-semibold text-zinc-800 dark:text-zinc-100">{r.cafe_name}</p>
                    <p className="text-zinc-500">{r.order_no} {r.method ? `· ${r.method}` : ''}</p>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{r.status === 'captured' ? rupees(r.amount_paise) : <span className="text-zinc-400">not paid</span>}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{rupees(r.commission_paise)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{rupees(r.transfer_paise)}</td>
                  <td className={cn('py-2 pr-3 font-semibold', r.transfer_status === 'processed' ? 'text-emerald-600' : ['failed', 'reversed'].includes(r.transfer_status) ? 'text-rose-600' : 'text-zinc-500')}>
                    {r.status !== 'captured' ? '—' : r.transfer_status || 'pending'}
                    {r.transfer_error && <span className="block font-normal text-rose-600">{r.transfer_error}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default AdminMoneyModelView;
