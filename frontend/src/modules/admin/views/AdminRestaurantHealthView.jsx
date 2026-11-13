import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  HeartHandshake,
  Image as ImageIcon,
  LifeBuoy,
  Mail,
  Phone,
  QrCode,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { panelFetch, errorMessage } from '@/modules/restaurant/api/client';
import { useAdminPermission } from '../services/adminSecurity';
import { Modal } from './AdminAdminsView';
import { RestaurantNotes, ViewAsButton } from '../components/SupportTools';
import { Notice, card, inputClass, primaryBtn, secondaryBtn } from './AdminSecurityView';

const ADMIN = { noMock: true, admin: true };
const api = {
  list: () => panelFetch('/v1/admin/restaurant-health', ADMIN),
  detail: (id) => panelFetch(`/v1/admin/restaurant-health/${id}`, ADMIN),
  followup: (id, body) => panelFetch(`/v1/admin/restaurant-health/${id}/followups`, { ...ADMIN, method: 'POST', body }),
};

const LEVEL = {
  at_risk: { label: 'At risk', cls: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300', bar: 'bg-rose-500' },
  needs_help: { label: 'Needs help', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300', bar: 'bg-amber-500' },
  healthy: { label: 'Healthy', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300', bar: 'bg-emerald-500' },
};
const SIGNAL_TONE = { risk: 'text-rose-600', help: 'text-amber-600', info: 'text-sky-600' };
const OUTCOMES = {
  called: 'Called',
  messaged: 'Messaged',
  visited: 'Visited',
  fixed_together: 'Fixed it together',
  no_answer: 'No answer',
  not_interested: 'Not interested',
  note: 'Note',
};

const rupees = (paise) => `₹${((Number(paise) || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const daysAgo = (ts) => {
  if (!ts) return 'never';
  const d = Math.floor((Date.now() - new Date(ts).getTime()) / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};
const when = (ts) => (ts ? new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const pct = (v) => (v == null ? '—' : `${v}%`);

export function AdminRestaurantHealthView() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [level, setLevel] = useState('');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.list());
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.restaurants || []).filter(
      (r) => (!level || r.level === level) && (!q || `${r.name} ${r.city || ''} ${r.owner_email || ''}`.toLowerCase().includes(q))
    );
  }, [data, level, query]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
            <HeartHandshake className="size-5 text-zinc-400" />
            Restaurant health
          </h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Every live restaurant, from its own orders, menu, tables, QR visits and payments. Restaurants at risk of leaving come first, with what
            support can do about it.
          </p>
        </div>
        <button type="button" className={secondaryBtn} onClick={load} disabled={loading}>
          <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} /> Refresh
        </button>
      </div>
      <Notice>{error}</Notice>

      {!data ? (
        <div className="h-64 animate-pulse rounded-2xl bg-zinc-100 dark:bg-zinc-800" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {Object.entries(LEVEL).map(([key, l]) => (
              <button
                key={key}
                type="button"
                onClick={() => setLevel(level === key ? '' : key)}
                className={cn(card, 'text-left transition', level === key && 'ring-2 ring-zinc-900 dark:ring-white')}
              >
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">{l.label}</p>
                <p className="mt-1 text-2xl font-bold text-zinc-900 dark:text-white">{data.counts[key] || 0}</p>
                <span className={cn('mt-1 block h-1 rounded-full', l.bar)} />
              </button>
            ))}
            <div className={card}>
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Served, not paid</p>
              <p className="mt-1 text-2xl font-bold text-zinc-900 dark:text-white">{rupees(data.totals.unpaid_served_paise)}</p>
              <p className="text-xs text-zinc-500">Last 90 days, all restaurants</p>
            </div>
            <div className={card}>
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Average menu health</p>
              <p className="mt-1 text-2xl font-bold text-zinc-900 dark:text-white">{data.totals.avg_menu_score ?? '—'}/100</p>
              <p className="text-xs text-zinc-500">{data.totals.orders_30d} orders in 30 days</p>
            </div>
          </div>

          <section className={cn(card, 'p-0')}>
            <div className="flex flex-wrap items-center gap-2 border-b border-zinc-100 p-3 dark:border-zinc-800">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
                <input className={cn(inputClass, 'pl-9')} placeholder="Search restaurant, city or owner email" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              {level && (
                <button type="button" className={secondaryBtn} onClick={() => setLevel('')}>
                  Showing {LEVEL[level].label} · show all
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-left text-sm">
                <thead className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  <tr>
                    <th className="px-5 py-2">Restaurant</th>
                    <th className="px-3 py-2">Health</th>
                    <th className="px-3 py-2">What&apos;s wrong</th>
                    <th className="px-3 py-2">Last order</th>
                    <th className="px-3 py-2">Orders 30d</th>
                    <th className="px-3 py-2">Menu</th>
                    <th className="px-3 py-2">QR → order</th>
                    <th className="px-3 py-2">Unpaid</th>
                    <th className="px-5 py-2">Last contact</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {rows.map((r) => {
                    const m = r.metrics;
                    const trendUp = m.orders_30d >= m.orders_prev_30d;
                    return (
                      <tr key={r.id} onClick={() => setOpenId(r.id)} className="cursor-pointer align-top hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40">
                        <td className="px-5 py-3">
                          <p className="font-semibold text-zinc-900 dark:text-white">{r.name}</p>
                          <p className="text-xs capitalize text-zinc-500">{[r.city, `${r.plan} plan`].filter(Boolean).join(' · ')}</p>
                        </td>
                        <td className="px-3 py-3">
                          <span className={cn('inline-block rounded-md px-2 py-0.5 text-[11px] font-bold', LEVEL[r.level].cls)}>{LEVEL[r.level].label}</span>
                          <p className="mt-1 text-xs text-zinc-500">{r.score}/100</p>
                        </td>
                        <td className="max-w-[260px] px-3 py-3">
                          {r.signals.length === 0 ? (
                            <span className="inline-flex items-center gap-1 text-xs text-emerald-600"><CheckCircle2 className="size-3.5" /> Nothing</span>
                          ) : (
                            <ul className="space-y-0.5">
                              {r.signals.slice(0, 2).map((s) => (
                                <li key={s.key} className={cn('text-xs font-medium', SIGNAL_TONE[s.level])}>{s.title}</li>
                              ))}
                              {r.signals.length > 2 && <li className="text-[11px] text-zinc-400">+{r.signals.length - 2} more</li>}
                            </ul>
                          )}
                        </td>
                        <td className="px-3 py-3 text-xs text-zinc-600 dark:text-zinc-300">{daysAgo(m.last_order_at)}</td>
                        <td className="px-3 py-3 text-xs">
                          <span className="font-semibold text-zinc-900 dark:text-white">{m.orders_30d}</span>
                          <span className={cn('ml-1 inline-flex items-center gap-0.5', trendUp ? 'text-emerald-600' : 'text-rose-600')}>
                            {trendUp ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
                            {m.orders_prev_30d}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-xs">
                          <span className={cn('font-semibold', r.menu.score >= 80 ? 'text-emerald-600' : r.menu.score >= 60 ? 'text-amber-600' : 'text-rose-600')}>
                            {r.menu.score}/100
                          </span>
                          <span className="block text-zinc-500">{pct(r.menu.photos_pct)} photos</span>
                        </td>
                        <td className="px-3 py-3 text-xs text-zinc-600 dark:text-zinc-300">
                          {m.qr_visitors_30d ? `${pct(m.conversion_pct)} of ${m.qr_visitors_30d}` : 'No visits'}
                        </td>
                        <td className={cn('px-3 py-3 text-xs', m.unpaid_served ? 'font-semibold text-rose-600' : 'text-zinc-400')}>
                          {m.unpaid_served ? `${m.unpaid_served} · ${rupees(m.unpaid_served_paise)}` : '—'}
                        </td>
                        <td className="px-5 py-3 text-xs text-zinc-500">
                          {r.last_followup ? `${OUTCOMES[r.last_followup.outcome] || r.last_followup.outcome?.replace('_', ' ')} ${daysAgo(r.last_followup.at)}` : 'Not yet'}
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && (
                    <tr><td colSpan={9} className="px-5 py-10 text-center text-sm text-zinc-500">No restaurants match.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {openId && <Detail id={openId} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
}

function Stat({ icon: Icon, label, value, sub, tone }) {
  return (
    <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800/60">
      <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
        {Icon && <Icon className="size-3" />} {label}
      </p>
      <p className={cn('mt-0.5 text-base font-bold text-zinc-900 dark:text-white', tone)}>{value}</p>
      {sub && <p className="text-[11px] text-zinc-500">{sub}</p>}
    </div>
  );
}

function Detail({ id, onClose, onChanged }) {
  const canLog = useAdminPermission('restaurants.manage');
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ outcome: 'called', note: '' });
  const [saving, setSaving] = useState(false);
  const [problemType, setProblemType] = useState('');

  const load = useCallback(() => api.detail(id).then(setD).catch((err) => setError(errorMessage(err))), [id]);
  useEffect(() => {
    load();
  }, [load]);

  const problems = (d?.menu_problems || []).filter((p) => !problemType || p.type === problemType);
  const problemTypes = Array.from(new Set((d?.menu_problems || []).map((p) => p.type)));
  const typeLabel = { diet: 'Veg tag', price: '₹0 price', section: 'No section', photo: 'No photo', description: 'No description', duplicate: 'Duplicate' };

  return (
    <Modal wide title={d ? d.name : 'Restaurant health'} onClose={onClose}>
      <Notice>{error}</Notice>
      {!d ? (
        <div className="h-48 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
      ) : (
        <div className="max-h-[72vh] space-y-5 overflow-y-auto pr-1">
          <div className="flex flex-wrap items-center gap-3">
            <span className={cn('rounded-md px-2 py-0.5 text-xs font-bold', LEVEL[d.level].cls)}>{LEVEL[d.level].label} · {d.score}/100</span>
            {d.owner_email && <a href={`mailto:${d.owner_email}`} className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-700 hover:underline dark:text-zinc-200"><Mail className="size-3.5" />{d.owner_email}</a>}
            {d.phone && <a href={`tel:${d.phone}`} className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-700 hover:underline dark:text-zinc-200"><Phone className="size-3.5" />{d.phone}</a>}
            <span className="text-xs text-zinc-500">Live since {when(d.live_since)} · billing {d.billing_status.replace('_', ' ')}</span>
            <ViewAsButton cafeId={d.id} cafeName={d.name} className="ml-auto" />
          </div>

          {d.signals.length > 0 && (
            <section>
              <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-400"><LifeBuoy className="size-3.5" /> What to do</h4>
              <ul className="space-y-2">
                {d.signals.map((s) => (
                  <li key={s.key} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-700">
                    <p className={cn('flex items-center gap-1.5 text-sm font-semibold', SIGNAL_TONE[s.level])}>
                      {s.level === 'risk' && <AlertOctagon className="size-4" />}
                      {s.title}
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-300">{s.detail}</p>
                    <p className="mt-1 text-xs font-semibold text-zinc-800 dark:text-zinc-100">→ {s.action}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Last order" value={daysAgo(d.metrics.last_order_at)} sub={d.metrics.first_order_at ? `First ${when(d.metrics.first_order_at)}` : 'No orders yet'} />
            <Stat label="Orders 30 days" value={d.metrics.orders_30d} sub={`${d.metrics.orders_prev_30d} the 30 before · ${rupees(d.metrics.sales_30d_paise)} paid`} />
            <Stat label="Tables" value={`${d.metrics.active_tables} set up`} sub={`${d.metrics.tables_used_30d} took orders in 30 days`} />
            <Stat icon={QrCode} label="QR → order" value={pct(d.metrics.conversion_pct)} sub={`${d.metrics.qr_orders_30d} of ${d.metrics.qr_visitors_30d} guests · ${d.metrics.qr_sessions_30d} QR scans`} />
            <Stat icon={ImageIcon} label="Menu" value={`${d.menu.score}/100`} sub={`${d.menu.items} dishes · ${pct(d.menu.photos_pct)} photos · ${pct(d.menu.descriptions_pct)} descriptions`} />
            <Stat label="Veg tags wrong" value={d.menu.wrong_veg_tags} tone={d.menu.wrong_veg_tags ? 'text-rose-600' : undefined} sub={`${d.menu.zero_price} at ₹0 · ${d.menu.no_section} without section`} />
            <Stat icon={Wallet} label="Served, not paid" value={rupees(d.metrics.unpaid_served_paise)} tone={d.metrics.unpaid_served ? 'text-rose-600' : undefined} sub={`${d.metrics.unpaid_served} order${d.metrics.unpaid_served === 1 ? '' : 's'}`} />
            <Stat label="Panel use" value={d.metrics.staff_live_now ? 'Live now' : daysAgo(d.metrics.last_panel_live_at || d.metrics.last_login_at)} sub={`Last sign-in ${daysAgo(d.metrics.last_login_at)}`} />
          </section>

          {d.menu_problems.length > 0 && (
            <section>
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                <h4 className="mr-2 text-xs font-bold uppercase tracking-wider text-zinc-400">Menu problems ({d.menu_problems.length})</h4>
                <button type="button" onClick={() => setProblemType('')} className={cn('rounded-md px-2 py-0.5 text-[11px] font-semibold', !problemType ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'text-zinc-500')}>All</button>
                {problemTypes.map((t) => (
                  <button key={t} type="button" onClick={() => setProblemType(t)} className={cn('rounded-md px-2 py-0.5 text-[11px] font-semibold', problemType === t ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'text-zinc-500')}>
                    {typeLabel[t] || t}
                  </button>
                ))}
              </div>
              <ul className="max-h-56 divide-y divide-zinc-100 overflow-y-auto rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-700">
                {problems.map((p, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                    <span className="min-w-0 truncate"><span className="font-semibold text-zinc-800 dark:text-zinc-100">{p.dish}</span> <span className="text-zinc-400">· {p.section || 'no section'}</span></span>
                    <span className={cn('shrink-0', p.severity === 'high' ? 'font-semibold text-rose-600' : 'text-zinc-500')}>{p.title}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {d.unpaid_orders.length > 0 && (
            <section>
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">Served but not paid</h4>
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {d.unpaid_orders.map((o) => (
                    <tr key={o.order_no}>
                      <td className="py-1.5 pr-3 font-mono">{o.order_no}</td>
                      <td className="py-1.5 pr-3">Table {o.table}</td>
                      <td className="py-1.5 pr-3">{o.guest}</td>
                      <td className="py-1.5 pr-3 text-zinc-500">{when(o.created_at)} · {o.method} · {o.payment_status}</td>
                      <td className="py-1.5 text-right font-semibold">{rupees(o.total_paise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <RestaurantNotes cafeId={d.id} compact />

          <section>
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">Support log</h4>
            {canLog && (
              <form
                className="mb-3 flex flex-wrap gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setSaving(true);
                  try {
                    await api.followup(id, form);
                    setForm({ outcome: 'called', note: '' });
                    await load();
                    onChanged();
                  } catch (err) {
                    setError(errorMessage(err));
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                <select className={cn(inputClass, 'w-auto')} value={form.outcome} onChange={(e) => setForm({ ...form, outcome: e.target.value })} aria-label="What happened">
                  {Object.entries(OUTCOMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <input className={cn(inputClass, 'min-w-[200px] flex-1')} placeholder="What was agreed or what's next" maxLength={1000} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
                <button type="submit" className={primaryBtn} disabled={saving}>{saving ? 'Saving…' : 'Log'}</button>
              </form>
            )}
            {d.followups.length === 0 ? (
              <p className="text-xs text-zinc-500">Nobody has contacted this restaurant yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {d.followups.map((f) => (
                  <li key={f.id} className="text-xs">
                    <span className="font-semibold text-zinc-800 dark:text-zinc-100">{OUTCOMES[f.outcome] || f.outcome}</span>
                    <span className="text-zinc-500"> · {f.by} · {when(f.at)}</span>
                    {f.note && <p className="text-zinc-600 dark:text-zinc-300">{f.note}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}

export default AdminRestaurantHealthView;
