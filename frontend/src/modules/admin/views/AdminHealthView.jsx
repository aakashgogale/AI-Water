import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  Bot,
  Bug,
  CheckCircle2,
  ChevronDown,
  Info,
  Radio,
  RefreshCw,
  Send,
  Server,
  Settings2,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { panelFetch, errorMessage } from '@/modules/restaurant/api/client';
import { useAdminPermission } from '../services/adminSecurity';
import { Notice, card, inputClass, primaryBtn, secondaryBtn } from './AdminSecurityView';

const ADMIN = { noMock: true, admin: true };
const api = {
  dashboard: () => panelFetch('/v1/admin/health', ADMIN),
  checkNow: () => panelFetch('/v1/admin/health/check-now', { ...ADMIN, method: 'POST' }),
  ack: (key) => panelFetch(`/v1/admin/health/alerts/${encodeURIComponent(key)}/acknowledge`, { ...ADMIN, method: 'POST' }),
  history: () => panelFetch('/v1/admin/health/alerts', { ...ADMIN, query: { days: 7 } }),
  errors: (show) => panelFetch('/v1/admin/health/errors', { ...ADMIN, query: { show } }),
  resolveError: (id) => panelFetch(`/v1/admin/health/errors/${id}/resolve`, { ...ADMIN, method: 'POST' }),
  saveSettings: (body) => panelFetch('/v1/admin/health/settings', { ...ADMIN, method: 'PUT', body }),
  testAlert: () => panelFetch('/v1/admin/health/test-alert', { ...ADMIN, method: 'POST' }),
  usage: (cafe_id) => panelFetch('/v1/admin/health/ai-usage', { ...ADMIN, query: { days: 30, cafe_id } }),
};

const SEVERITY = {
  critical: { icon: AlertOctagon, cls: 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200', dot: 'bg-rose-500' },
  warning: { icon: AlertTriangle, cls: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200', dot: 'bg-amber-500' },
  info: { icon: Info, cls: 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200', dot: 'bg-sky-500' },
};

const rupees = (paise) => `₹${((Number(paise) || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const num = (n) => (Number(n) || 0).toLocaleString('en-IN');
const ago = (ts) => {
  if (!ts) return 'never';
  const s = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};
const when = (ts) => (ts ? new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

export function AdminHealthView() {
  const canManage = useAdminPermission('health.manage');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.dashboard());
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000); // the monitor checks every minute; keep the page current
    return () => clearInterval(t);
  }, [load]);

  const checkNow = async () => {
    setChecking(true);
    try {
      await api.checkNow();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setChecking(false);
    }
  };

  const alerts = data?.alerts || [];
  const worst = alerts.some((a) => a.severity === 'critical') ? 'critical' : alerts.some((a) => a.severity === 'warning') ? 'warning' : 'ok';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
            <Activity className="size-5 text-zinc-400" />
            Platform health
          </h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Checked every minute: uptime, errors, AI usage and quota, stuck orders, payments and live connections.
            {data?.checked_at && ` Last check ${ago(data.checked_at)}.`}
          </p>
        </div>
        {canManage && (
          <button type="button" className={secondaryBtn} onClick={checkNow} disabled={checking}>
            <RefreshCw className={cn('size-3.5', checking && 'animate-spin')} />
            Check now
          </button>
        )}
      </div>
      <Notice>{error}</Notice>

      {!data ? (
        <div className="h-64 animate-pulse rounded-2xl bg-zinc-100 dark:bg-zinc-800" />
      ) : (
        <>
          <StatusBanner worst={worst} count={alerts.length} monitor={data.monitor} />
          <AlertsCard alerts={alerts} canManage={canManage} onChanged={load} />
          <div className="grid gap-5 xl:grid-cols-2">
            <SystemCard data={data} />
            <RealtimeCard realtime={data.realtime} />
          </div>
          <AiCard ai={data.ai} />
          <ErrorsCard canManage={canManage} summary={data.errors} />
          <SettingsCard settings={data.settings} components={data.components} canManage={canManage} onSaved={load} />
          <HistoryCard />
        </>
      )}
    </div>
  );
}

function StatusBanner({ worst, count, monitor }) {
  const styles = {
    ok: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200',
    warning: SEVERITY.warning.cls,
    critical: SEVERITY.critical.cls,
  };
  const Icon = worst === 'ok' ? CheckCircle2 : worst === 'critical' ? AlertOctagon : AlertTriangle;
  return (
    <div className={cn('flex items-center gap-3 rounded-2xl border p-4', styles[worst])}>
      <Icon className="size-6 shrink-0" />
      <div>
        <p className="font-bold">
          {worst === 'ok' ? 'Everything is working' : `${count} problem${count === 1 ? '' : 's'} need${count === 1 ? 's' : ''} attention`}
        </p>
        {monitor?.error && <p className="text-xs">The last check itself failed: {monitor.error}</p>}
      </div>
    </div>
  );
}

function AlertsCard({ alerts, canManage, onChanged }) {
  const [busy, setBusy] = useState('');
  if (!alerts.length) return null;
  return (
    <section className="space-y-2">
      {alerts.map((a) => {
        const sev = SEVERITY[a.severity] || SEVERITY.info;
        return (
          <div key={a.key} className={cn('flex flex-wrap items-start gap-3 rounded-2xl border p-4', sev.cls, a.acknowledged_at && 'opacity-70')}>
            <sev.icon className="mt-0.5 size-5 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{a.title}</p>
              <p className="mt-0.5 text-sm">{a.detail}</p>
              <p className="mt-1 text-xs opacity-80">
                Since {when(a.first_seen)} · still true {ago(a.last_seen)}
                {a.acknowledged_at && ` · seen by ${a.acknowledged_by}`}
                {a.notify_error && ` · alert not delivered: ${a.notify_error}`}
              </p>
            </div>
            <div className="flex gap-2">
              {a.link && a.link !== '/admin/health' && (
                <Link to={a.link} className="rounded-lg bg-white/70 px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-white dark:bg-zinc-900/60 dark:text-zinc-100">
                  Open
                </Link>
              )}
              {canManage && !a.acknowledged_at && (
                <button
                  type="button"
                  disabled={busy === a.key}
                  onClick={async () => {
                    setBusy(a.key);
                    try {
                      await api.ack(a.key);
                      await onChanged();
                    } finally {
                      setBusy('');
                    }
                  }}
                  className="rounded-lg bg-white/70 px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-white dark:bg-zinc-900/60 dark:text-zinc-100"
                >
                  I&apos;m on it
                </button>
              )}
            </div>
          </div>
        );
      })}
      <p className="text-xs text-zinc-500">Alerts close by themselves once the problem is gone.</p>
    </section>
  );
}

/**
 * Image storage: logos and dish photos go to the public R2 bucket, documents to the private one. A bucket that
 * fails shows Cloudflare's reason and the setting to change, so a broken upload is fixed without reading logs.
 */
function StoragePills({ storage }) {
  if (!storage) return null;
  if (storage.mode === 'local') {
    return (
      <li className="sm:col-span-2">
        <Pill ok={false}>Images are saved on the server disk (lost on every deploy). Set the R2_ settings.</Pill>
      </li>
    );
  }
  const names = { public: 'Logos & photos bucket', private: 'Documents bucket' };
  return ['public', 'private'].map((label) => {
    const b = storage.buckets?.[label];
    return (
      <li key={label} className="sm:col-span-2">
        <Pill ok={b ? b.ok : true}>
          {names[label]}
          {b?.name ? ` '${b.name}'` : ''}: {b ? (b.ok ? 'ready' : 'not working') : 'not checked yet'}
        </Pill>
        {b && !b.ok && b.error && <p className="ml-3.5 mt-0.5 text-[11px] text-amber-700 dark:text-amber-400">{b.error}</p>}
      </li>
    );
  });
}

function Pill({ ok, children }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-semibold', ok ? 'text-emerald-600' : 'text-amber-600')}>
      <span className={cn('size-2 rounded-full', ok ? 'bg-emerald-500' : 'bg-amber-500')} />
      {children}
    </span>
  );
}

function SystemCard({ data }) {
  const u = data.uptime;
  const c = data.components;
  return (
    <section className={card}>
      <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white">
        <Server className="size-4 text-zinc-400" /> Uptime and services
      </h3>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {['24h', '7d', '30d'].map((k) => (
          <div key={k} className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800/60">
            <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Last {k}</p>
            <p className={cn('text-lg font-bold', u[k] == null ? 'text-zinc-400' : u[k] >= 99.5 ? 'text-emerald-600' : u[k] >= 97 ? 'text-amber-600' : 'text-rose-600')}>
              {u[k] == null ? '—' : `${u[k]}%`}
            </p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex h-8 items-end gap-0.5" aria-label="Uptime per hour, last 24 hours">
        {u.hours.map((h) => (
          <div
            key={h.hour_end}
            title={`${when(h.hour_end)}: ${h.pct}% of minutes checked OK`}
            className={cn('flex-1 rounded-sm', h.pct >= 95 ? 'bg-emerald-500' : h.pct >= 50 ? 'bg-amber-500' : h.pct > 0 ? 'bg-rose-500' : 'bg-zinc-200 dark:bg-zinc-700')}
            style={{ height: `${Math.max(15, h.pct)}%` }}
          />
        ))}
      </div>
      <p className="mt-1 text-[11px] text-zinc-500">
        Each bar is an hour. Grey or red means the server was down or asleep. Measured since {when(u.since)}; database answers in about {u.db_ms_avg ?? '—'} ms.
      </p>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        <li><Pill ok>Database</Pill></li>
        <li><Pill ok={c.ai.configured}>{c.ai.configured ? 'AI provider set' : 'AI provider not set'}</Pill></li>
        <li><Pill ok={c.payments.configured}>{c.payments.configured ? 'Razorpay connected' : 'Razorpay not set'}</Pill></li>
        <li><Pill ok={c.sentry.configured}>{c.sentry.configured ? 'Sentry on' : 'Sentry off (optional)'}</Pill></li>
        <li><Pill ok={c.alert_webhook.configured}>{c.alert_webhook.configured ? 'Alerts sent to webhook' : 'No alert webhook'}</Pill></li>
        <StoragePills storage={c.storage} />
      </ul>
      <h4 className="mt-4 text-xs font-bold uppercase tracking-wider text-zinc-400">Background jobs</h4>
      <ul className="mt-2 space-y-1">
        {data.tasks.length === 0 && <li className="text-xs text-zinc-500">Not reported by this server process.</li>}
        {data.tasks.map((t) => (
          <li key={t.name} className="flex items-center justify-between gap-2 text-xs">
            <span className="font-mono text-zinc-700 dark:text-zinc-300">{t.name}</span>
            <Pill ok={t.state === 'running'}>{t.state}{t.detail ? `: ${t.detail}` : ''}</Pill>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[11px] text-zinc-500">
        For alerts when the whole server is down, point a free uptime monitor (UptimeRobot, Better Stack) at your API&apos;s <code className="font-mono">/ready</code>.
      </p>
    </section>
  );
}

function RealtimeCard({ realtime }) {
  return (
    <section className={card}>
      <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white">
        <Radio className="size-4 text-zinc-400" /> Live connections
      </h3>
      <p className="mt-1 text-xs text-zinc-500">
        {realtime.staff_online} staff screen{realtime.staff_online === 1 ? '' : 's'} and {realtime.diners_online} diner{realtime.diners_online === 1 ? '' : 's'} connected right now.
      </p>
      {realtime.restaurants.length === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-500">No restaurant panel has connected yet.</p>
      ) : (
        <ul className="mt-3 max-h-80 divide-y divide-zinc-100 overflow-y-auto dark:divide-zinc-800">
          {realtime.restaurants.map((r) => (
            <li key={r.cafe_id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 truncate font-medium text-zinc-800 dark:text-zinc-100">{r.name}</span>
              <span className="shrink-0 text-xs">
                {r.staff > 0 ? (
                  <Pill ok>{r.staff} staff live{r.diners ? ` · ${r.diners} diners` : ''}</Pill>
                ) : (
                  <span className="text-zinc-500">offline · last seen {ago(r.last_staff_seen)}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AiCard({ ai }) {
  const [openCafe, setOpenCafe] = useState(null);
  const [days, setDays] = useState(null);
  const limit = ai.daily_call_limit;
  const pct = limit ? Math.min(100, Math.round((ai.today.calls * 100) / limit)) : null;
  useEffect(() => {
    api.usage(openCafe || undefined).then(setDays).catch(() => setDays([]));
  }, [openCafe]);
  const maxCalls = Math.max(1, ...(days || []).map((d) => d.calls));
  return (
    <section className={card}>
      <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white">
        <Bot className="size-4 text-zinc-400" /> AI usage, cost and quota
      </h3>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Mini label="Calls today" value={num(ai.today.calls)} sub={`${ai.today.failed} failed · ${ai.today.quota_errors} quota`} />
        <Mini label="Cost today" value={rupees(ai.today.cost_paise)} sub={`${num(ai.today.prompt_tokens + ai.today.completion_tokens)} tokens`} />
        <Mini label="Cost this month" value={rupees(ai.month.cost_paise)} sub={ai.monthly_budget_inr ? `Budget ₹${num(ai.monthly_budget_inr)}` : 'No budget set'} />
        <Mini label="Daily limit" value={limit ? `${pct}%` : 'Not set'} sub={limit ? `${num(ai.today.calls)} of ${num(limit)} calls` : 'Set it below to get a warning'} />
      </div>

      <h4 className="mt-5 text-xs font-bold uppercase tracking-wider text-zinc-400">Models (last 24 h)</h4>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-xs">
          <thead className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
            <tr><th className="py-1.5 pr-3">Model</th><th className="py-1.5 pr-3">Calls</th><th className="py-1.5 pr-3">Failed</th><th className="py-1.5 pr-3">Quota</th><th className="py-1.5 pr-3">Speed</th><th className="py-1.5">State</th></tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {ai.models.map((m) => (
              <tr key={m.model} className="align-top">
                <td className="py-2 pr-3 font-mono text-zinc-800 dark:text-zinc-200">{m.model}{!m.configured && <span className="ml-1 text-zinc-400">(old)</span>}</td>
                <td className="py-2 pr-3">{num(m.calls_24h)}</td>
                <td className="py-2 pr-3">{num(m.failed_24h)}</td>
                <td className={cn('py-2 pr-3', m.quota_24h && 'font-semibold text-rose-600')}>{num(m.quota_24h)}</td>
                <td className="py-2 pr-3">{m.avg_latency_ms ? `${(m.avg_latency_ms / 1000).toFixed(1)} s` : '—'}</td>
                <td className="py-2">
                  {m.cooling_down_s ? (
                    <span className="font-semibold text-amber-600">Resting {Math.ceil(m.cooling_down_s / 60)} min after a failure</span>
                  ) : (
                    <span className="text-emerald-600">Ready</span>
                  )}
                  {m.last_error && <span className="block text-zinc-500" title={m.last_error}>Last error {ago(m.last_error_at)}: {m.last_error.slice(0, 90)}</span>}
                </td>
              </tr>
            ))}
            {ai.models.length === 0 && <tr><td colSpan={6} className="py-4 text-center text-zinc-500">No AI model configured.</td></tr>}
          </tbody>
        </table>
      </div>

      <h4 className="mt-5 text-xs font-bold uppercase tracking-wider text-zinc-400">Per restaurant (this month)</h4>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-xs">
          <thead className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
            <tr><th className="py-1.5 pr-3">Restaurant</th><th className="py-1.5 pr-3">Calls</th><th className="py-1.5 pr-3">Tokens</th><th className="py-1.5 pr-3">Cost</th><th className="py-1.5 pr-3">Failed</th><th className="py-1.5">Used for</th></tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {ai.by_restaurant.map((r) => (
              <tr
                key={r.cafe_id || 'none'}
                onClick={() => setOpenCafe(openCafe === r.cafe_id ? null : r.cafe_id)}
                className={cn('cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/40', openCafe === r.cafe_id && 'bg-zinc-50 dark:bg-zinc-800/60')}
              >
                <td className="py-2 pr-3 font-semibold text-zinc-800 dark:text-zinc-100">{r.name}</td>
                <td className="py-2 pr-3">{num(r.calls)}</td>
                <td className="py-2 pr-3">{num(r.prompt_tokens + r.completion_tokens)}{r.estimated_share > 0 && <span className="text-zinc-400"> ({r.estimated_share}% est.)</span>}</td>
                <td className="py-2 pr-3 font-semibold">{rupees(r.cost_paise)}</td>
                <td className="py-2 pr-3">{num(r.failed)}{r.quota_errors ? ` (${r.quota_errors} quota)` : ''}</td>
                <td className="py-2 text-zinc-500">{r.features.join(', ').replace(/_/g, ' ')}</td>
              </tr>
            ))}
            {ai.by_restaurant.length === 0 && <tr><td colSpan={6} className="py-4 text-center text-zinc-500">No AI calls this month.</td></tr>}
          </tbody>
        </table>
      </div>

      <h4 className="mt-5 text-xs font-bold uppercase tracking-wider text-zinc-400">
        Calls per day, last 30 days{openCafe ? ` · ${ai.by_restaurant.find((r) => r.cafe_id === openCafe)?.name}` : ' · all restaurants'}
      </h4>
      <div className="mt-2 flex h-24 items-end gap-1">
        {(days || []).map((d) => (
          <div key={d.day} className="flex flex-1 flex-col justify-end" title={`${d.day}: ${d.calls} calls, ${d.failed} failed, ${rupees(d.cost_paise)}`}>
            <div className={cn('rounded-sm', d.quota_errors ? 'bg-rose-500' : 'bg-zinc-800 dark:bg-zinc-300')} style={{ height: `${Math.max(4, (d.calls * 100) / maxCalls)}%` }} />
          </div>
        ))}
        {days && days.length === 0 && <p className="text-xs text-zinc-500">No calls yet.</p>}
      </div>
      <p className="mt-2 text-[11px] text-zinc-500">
        Red days had quota errors. Cost uses the token prices in the settings below; “est.” means the provider did not report tokens and they were counted from the text.
      </p>
    </section>
  );
}

function Mini({ label, value, sub }) {
  return (
    <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800/60">
      <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">{label}</p>
      <p className="mt-0.5 text-lg font-bold text-zinc-900 dark:text-white">{value}</p>
      <p className="text-[11px] text-zinc-500">{sub}</p>
    </div>
  );
}

function ErrorsCard({ canManage, summary }) {
  const [show, setShow] = useState('open');
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  const load = useCallback(() => api.errors(show).then(setRows).catch(() => setRows([])), [show]);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white">
          <Bug className="size-4 text-zinc-400" /> Errors
          <span className="text-xs font-normal text-zinc-500">{summary.open} open · {summary.last_24h} in the last 24 h</span>
        </h3>
        <div className="inline-flex rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800">
          {['open', 'all'].map((k) => (
            <button key={k} type="button" onClick={() => setShow(k)} className={cn('rounded-md px-2.5 py-1 text-xs font-semibold capitalize', show === k ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-700 dark:text-white' : 'text-zinc-500')}>
              {k}
            </button>
          ))}
        </div>
      </div>
      {!rows ? (
        <div className="mt-3 h-24 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-500">No errors. Server errors and crashes on diners&apos; and staff phones show up here.</p>
      ) : (
        <ul className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800">
          {rows.map((e) => (
            <li key={e.id} className="py-2.5">
              <div className="flex flex-wrap items-start gap-2">
                <button type="button" onClick={() => setOpen(open === e.id ? null : e.id)} className="min-w-0 flex-1 text-left" aria-expanded={open === e.id}>
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900 dark:text-white">
                    <ChevronDown className={cn('size-3.5 shrink-0 transition-transform', open === e.id && 'rotate-180')} />
                    <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{e.source}</span>
                    <span className="truncate">{e.kind}: {e.message}</span>
                  </p>
                  <p className="mt-0.5 pl-5 text-xs text-zinc-500">
                    {e.count}× · last {ago(e.last_seen)} · first {when(e.first_seen)}{e.where ? ` · ${e.method ? `${e.method} ` : ''}${e.where}` : ''}
                    {e.resolved && ' · resolved'}
                  </p>
                </button>
                {canManage && !e.resolved && (
                  <button type="button" className={secondaryBtn} onClick={() => api.resolveError(e.id).then(load)}>Mark fixed</button>
                )}
              </div>
              {open === e.id && (
                <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-zinc-950 p-3 text-[11px] leading-relaxed text-zinc-200">
                  {e.last_stack || 'No stack trace.'}
                  {e.last_user_agent ? `\n\nDevice: ${e.last_user_agent}` : ''}
                </pre>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[11px] text-zinc-500">Same error, same place = one row. A fixed error that happens again reopens by itself.</p>
    </section>
  );
}

function SettingsCard({ settings, components, canManage, onSaved }) {
  const [form, setForm] = useState(settings);
  const [msg, setMsg] = useState({ error: '', done: '' });
  const [busy, setBusy] = useState('');
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const field = 'mb-1 block text-xs font-semibold text-zinc-500';

  const run = async (key, fn, done) => {
    setBusy(key);
    setMsg({ error: '', done: '' });
    try {
      await fn();
      setMsg({ error: '', done });
      await onSaved();
    } catch (err) {
      setMsg({ error: errorMessage(err), done: '' });
    } finally {
      setBusy('');
    }
  };

  return (
    <section className={card}>
      <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white">
        <Settings2 className="size-4 text-zinc-400" /> Alert rules
      </h3>
      <form
        className="mt-3"
        onSubmit={(e) => {
          e.preventDefault();
          run('save', () => api.saveSettings({
            alert_webhook_url: form.alert_webhook_url || '',
            stuck_order_minutes: Number(form.stuck_order_minutes),
            payment_verify_minutes: Number(form.payment_verify_minutes),
            ai_daily_call_limit: Number(form.ai_daily_call_limit) || 0,
            ai_monthly_budget_inr: Number(form.ai_monthly_budget_inr) || 0,
            ai_price_input_per_m_inr: Number(form.ai_price_input_per_m_inr) || 0,
            ai_price_output_per_m_inr: Number(form.ai_price_output_per_m_inr) || 0,
          }), 'Alert rules saved.');
        }}
      >
        <fieldset disabled={!canManage} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="sm:col-span-2 lg:col-span-4">
            <span className={field}>Send alerts to (Slack or Discord incoming webhook URL)</span>
            <input className={inputClass} placeholder="https://hooks.slack.com/services/…" value={form.alert_webhook_url || ''} onChange={(e) => set({ alert_webhook_url: e.target.value.trim() })} />
          </label>
          <label><span className={field}>Order not accepted after (min)</span>
            <input type="number" min={3} max={240} className={inputClass} value={form.stuck_order_minutes} onChange={(e) => set({ stuck_order_minutes: e.target.value })} />
          </label>
          <label><span className={field}>UPI payment not checked after (min)</span>
            <input type="number" min={2} max={240} className={inputClass} value={form.payment_verify_minutes} onChange={(e) => set({ payment_verify_minutes: e.target.value })} />
          </label>
          <label><span className={field}>AI calls per day limit (0 = off)</span>
            <input type="number" min={0} className={inputClass} value={form.ai_daily_call_limit} onChange={(e) => set({ ai_daily_call_limit: e.target.value })} />
          </label>
          <label><span className={field}>AI budget per month (₹, 0 = off)</span>
            <input type="number" min={0} className={inputClass} value={form.ai_monthly_budget_inr} onChange={(e) => set({ ai_monthly_budget_inr: e.target.value })} />
          </label>
          <label><span className={field}>AI input price (₹ per 1M tokens)</span>
            <input type="number" min={0} step="0.01" className={inputClass} value={form.ai_price_input_per_m_inr} onChange={(e) => set({ ai_price_input_per_m_inr: e.target.value })} />
          </label>
          <label><span className={field}>AI output price (₹ per 1M tokens)</span>
            <input type="number" min={0} step="0.01" className={inputClass} value={form.ai_price_output_per_m_inr} onChange={(e) => set({ ai_price_output_per_m_inr: e.target.value })} />
          </label>
        </fieldset>
        <p className="mt-2 text-[11px] text-zinc-500">
          Free Gemini keys have a daily request limit (see Google AI Studio → usage); put it in “AI calls per day” to be warned at 80%. The default prices
          match Gemini 2.5 Flash paid rates; change them for your provider.
          {components.sentry.configured ? ' Errors also go to Sentry.' : ' Set SENTRY_DSN on the server to also send errors to Sentry.'}
        </p>
        <div className="mt-3 space-y-2">
          <Notice>{msg.error}</Notice>
          <Notice tone="success">{msg.done}</Notice>
        </div>
        {canManage && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="submit" className={primaryBtn} disabled={!!busy}>{busy === 'save' ? 'Saving…' : 'Save alert rules'}</button>
            <button type="button" className={secondaryBtn} disabled={!!busy || !settings.alert_webhook_url} onClick={() => run('test', api.testAlert, 'Test alert sent. Check your channel.')}>
              <Send className="size-3.5" /> Send test alert
            </button>
          </div>
        )}
      </form>
    </section>
  );
}

function HistoryCard() {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    api.history().then(setRows).catch(() => setRows([]));
  }, []);
  return (
    <details className={card}>
      <summary className="cursor-pointer text-sm font-bold text-zinc-900 dark:text-white">Alert history (7 days)</summary>
      {!rows ? null : rows.length === 0 ? (
        <p className="py-4 text-sm text-zinc-500">No alerts in the last 7 days.</p>
      ) : (
        <ul className="mt-3 space-y-1.5">
          {rows.map((r, i) => (
            <li key={i} className="flex items-center gap-2 text-xs">
              <span className={cn('size-2 shrink-0 rounded-full', r.event === 'resolved' ? 'bg-emerald-500' : (SEVERITY[r.severity] || SEVERITY.info).dot)} />
              <span className="w-32 shrink-0 text-zinc-500">{when(r.at)}</span>
              <span className="font-semibold text-zinc-800 dark:text-zinc-100">{r.event === 'resolved' ? 'Resolved' : 'Opened'}</span>
              <span className="truncate text-zinc-600 dark:text-zinc-300">{r.title}</span>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

export default AdminHealthView;
