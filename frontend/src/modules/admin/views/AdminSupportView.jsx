import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Eye, Headset, Lock, Mail, Phone, RefreshCw, Search, Send } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { errorMessage, useAdminAuth } from '@/modules/restaurant/api/client';
import { adminSupport } from '../services/adminSupport';
import { useAdminPermission } from '../services/adminSecurity';
import { RestaurantNotes, ViewAsButton } from '../components/SupportTools';
import { Notice, card, inputClass, primaryBtn, secondaryBtn } from './AdminSecurityView';

const STATUS = {
  open: { label: 'Needs a reply', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300' },
  waiting_on_restaurant: { label: 'Waiting on restaurant', cls: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300' },
  resolved: { label: 'Solved', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' },
  closed: { label: 'Closed', cls: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300' },
};
const CATEGORY = {
  orders: 'Orders', payments: 'Payments', menu: 'Menu', tables_qr: 'Tables & QR', billing: 'Billing', technical: 'Something broken', account: 'Logins & staff', other: 'Other',
};
const FILTERS = [['active', 'Active'], ['open', 'Needs a reply'], ['waiting_on_restaurant', 'Waiting on restaurant'], ['resolved', 'Solved'], ['closed', 'Closed'], ['', 'All']];
const when = (ts) => (ts ? new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const ago = (ts) => {
  if (!ts) return '';
  const m = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

function Pill({ status }) {
  const s = STATUS[status] || STATUS.closed;
  return <span className={cn('inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-bold', s.cls)}>{s.label}</span>;
}

export function AdminSupportView() {
  const [tab, setTab] = useState('tickets');
  return (
    <div className="space-y-5">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
          <Headset className="size-5 text-zinc-400" /> Support desk
        </h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Requests restaurants send from their panel&apos;s Help &amp; support page, internal notes, and read-only “view as restaurant” visits.
        </p>
      </div>
      <div className="inline-flex rounded-xl bg-zinc-100 p-0.5 dark:bg-zinc-800" role="tablist">
        {[['tickets', 'Tickets'], ['visits', 'View-as visits']].map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={cn('rounded-lg px-3 py-1.5 text-xs font-semibold', tab === k ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-700 dark:text-white' : 'text-zinc-500')}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'tickets' ? <Tickets /> : <Visits />}
    </div>
  );
}

function Tickets() {
  const [params, setParams] = useSearchParams();
  const selected = params.get('ticket');
  const [filter, setFilter] = useState('active');
  const [assigned, setAssigned] = useState('any');
  const [q, setQ] = useState(() => params.get('q') || ''); // e.g. from a restaurant's page: its tickets
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await adminSupport.tickets({ status: filter || undefined, assigned, q: q.trim() || undefined }));
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [filter, assigned, q]);

  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    const i = setInterval(load, 30_000);
    return () => {
      clearTimeout(t);
      clearInterval(i);
    };
  }, [load, q]);

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <section className={cn(card, 'self-start p-0')}>
        <div className="space-y-2 border-b border-zinc-100 p-3 dark:border-zinc-800">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
            <input className={cn(inputClass, 'pl-9')} placeholder="Search subject, restaurant or T-number" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-1">
            {FILTERS.map(([k, label]) => (
              <button key={k || 'all'} type="button" onClick={() => setFilter(k)}
                className={cn('rounded-lg px-2 py-1 text-[11px] font-semibold', filter === k ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800')}>
                {label}{data?.counts?.[k] != null ? ` ${data.counts[k]}` : ''}
              </button>
            ))}
          </div>
          <select className={cn(inputClass, 'h-8 text-xs')} value={assigned} onChange={(e) => setAssigned(e.target.value)} aria-label="Assigned">
            <option value="any">Anyone&apos;s</option>
            <option value="me">Assigned to me</option>
            <option value="none">Not assigned</option>
          </select>
        </div>
        <Notice>{error}</Notice>
        {!data ? (
          <div className="m-4 h-40 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
        ) : data.tickets.length === 0 ? (
          <p className="py-10 text-center text-sm text-zinc-500">No tickets here.</p>
        ) : (
          <ul className="max-h-[70vh] divide-y divide-zinc-100 overflow-y-auto dark:divide-zinc-800">
            {data.tickets.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => setParams({ ticket: t.id })}
                  className={cn('w-full px-4 py-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/50', selected === t.id && 'bg-zinc-50 dark:bg-zinc-800/60')}>
                  <div className="flex items-center gap-2">
                    {t.unread && <span className="size-2 shrink-0 rounded-full bg-sky-500" aria-label="New message" />}
                    <span className={cn('min-w-0 flex-1 truncate text-sm text-zinc-900 dark:text-white', t.unread ? 'font-bold' : 'font-semibold')}>{t.subject}</span>
                    {t.priority === 'urgent' && <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">URGENT</span>}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-zinc-500">{t.cafe_name} · {t.number} · {CATEGORY[t.category] || t.category}</p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <Pill status={t.status} />
                    <span className="text-[11px] text-zinc-400">{t.assigned_to ? t.assigned_to.name || t.assigned_to.email : 'Unassigned'} · {ago(t.last_message_at)}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {selected ? <TicketDetail key={selected} id={selected} onChanged={load} /> : (
        <section className={cn(card, 'flex min-h-[300px] items-center justify-center text-sm text-zinc-500')}>Pick a ticket to read and answer it.</section>
      )}
    </div>
  );
}

function TicketDetail({ id, onChanged }) {
  const canManage = useAdminPermission('support.manage');
  const me = useAdminAuth((s) => s.session);
  const [t, setT] = useState(null);
  const [admins, setAdmins] = useState([]);
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef(null);

  const load = useCallback(async () => {
    try {
      setT(await adminSupport.ticket(id));
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);

  useEffect(() => {
    load().then(onChanged);
    adminSupport.admins().then(setAdmins).catch(() => {});
    const i = setInterval(load, 20_000);
    return () => clearInterval(i);
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => endRef.current?.scrollIntoView({ block: 'end' }), [t?.messages?.length]);

  const update = async (patch) => {
    setError('');
    try {
      await adminSupport.update(id, patch);
      await load();
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (!t) return <section className={cn(card, 'h-64 animate-pulse')}><Notice>{error}</Notice></section>;
  const r = t.restaurant;
  return (
    <div className="space-y-5">
      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-zinc-500">{t.number} · {CATEGORY[t.category] || t.category} · from {t.created_by?.name} ({t.created_by?.role}) · {when(t.created_at)}</p>
            <h3 className="mt-0.5 text-lg font-bold text-zinc-900 dark:text-white">{t.subject}</h3>
            {t.page && <p className="text-xs text-zinc-500">Was on {t.page}</p>}
          </div>
          <Pill status={t.status} />
        </div>
        {canManage && (
          <div className="mt-3 flex flex-wrap gap-2">
            <select className={cn(inputClass, 'h-8 w-auto text-xs')} value={t.status} onChange={(e) => update({ status: e.target.value })} aria-label="Status">
              {Object.entries(STATUS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
            </select>
            <select className={cn(inputClass, 'h-8 w-auto text-xs')} value={t.priority} onChange={(e) => update({ priority: e.target.value })} aria-label="Priority">
              <option value="normal">Normal</option>
              <option value="urgent">Urgent</option>
            </select>
            <select className={cn(inputClass, 'h-8 w-auto text-xs')} value={t.assigned_to?.id || ''} onChange={(e) => update({ assigned_to: e.target.value })} aria-label="Assigned to">
              <option value="">Unassigned</option>
              {admins.map((a) => <option key={a.id} value={a.id}>{a.name || a.email}{a.email === me?.email ? ' (me)' : ''}</option>)}
            </select>
          </div>
        )}
        <Notice>{error}</Notice>

        <ul className="mt-4 max-h-[50vh] space-y-3 overflow-y-auto pr-1">
          {t.messages.map((m) =>
            m.author_type === 'system' ? (
              <li key={m.id} className="text-center text-[11px] text-zinc-400">{m.internal && '🔒 '}{m.body} · {when(m.created_at)}</li>
            ) : (
              <li key={m.id} className={cn('flex', m.author_type === 'support' ? 'justify-end' : 'justify-start')}>
                <div className={cn('max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm',
                  m.internal ? 'border border-dashed border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200'
                    : m.author_type === 'support' ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100')}>
                  {m.internal && <p className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider"><Lock className="size-3" /> Internal note</p>}
                  <p className="whitespace-pre-wrap">{m.body}</p>
                  <p className="mt-1 text-[11px] opacity-70">{m.author_name} · {when(m.created_at)}</p>
                </div>
              </li>
            )
          )}
          <li ref={endRef} />
        </ul>

        {canManage && (
          <form
            className="mt-3 space-y-2 border-t border-zinc-100 pt-3 dark:border-zinc-800"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!body.trim()) return;
              setBusy(true);
              try {
                await adminSupport.reply(id, body.trim(), internal);
                setBody('');
                await load();
                onChanged();
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <textarea className={cn(inputClass, 'h-auto py-2', internal && 'border-amber-300 bg-amber-50/60 dark:bg-amber-950/20')} rows={3} maxLength={5000}
              placeholder={internal ? 'Internal note: only admins see this' : `Reply to ${r.name}`} value={body} onChange={(e) => setBody(e.target.value)} aria-label="Reply" />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300">
                <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Internal note (the restaurant won&apos;t see it)
              </label>
              <button type="submit" className={primaryBtn} disabled={busy || !body.trim()}>
                <Send className="size-3.5" /> {internal ? 'Save note' : 'Send reply'}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className={cn(card, 'space-y-4')}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Restaurant</p>
            <p className="text-base font-bold text-zinc-900 dark:text-white">{r.name}</p>
            <p className="text-xs capitalize text-zinc-500">{[r.city, `${r.plan} plan`, `billing ${String(r.billing_status).replace('_', ' ')}`].filter(Boolean).join(' · ')}</p>
            <div className="mt-1 flex flex-wrap gap-3 text-xs">
              {r.owner_email && <a href={`mailto:${r.owner_email}?subject=${encodeURIComponent(`${t.number}: ${t.subject}`)}`} className="inline-flex items-center gap-1 font-semibold text-zinc-700 hover:underline dark:text-zinc-200"><Mail className="size-3.5" />{r.owner_email}</a>}
              {r.phone && <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1 font-semibold text-zinc-700 hover:underline dark:text-zinc-200"><Phone className="size-3.5" />{r.phone}</a>}
            </div>
          </div>
          <ViewAsButton cafeId={r.id} cafeName={r.name} ticketId={t.id} defaultReason={`Ticket ${t.number}: ${t.subject}`.slice(0, 300)} />
        </div>
        {t.other_tickets.length > 0 && (
          <div>
            <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-zinc-400">Their other requests</p>
            <ul className="space-y-1 text-xs">
              {t.other_tickets.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-2">
                  <span className="truncate text-zinc-700 dark:text-zinc-200">{o.number} · {o.subject}</span>
                  <Pill status={o.status} />
                </li>
              ))}
            </ul>
          </div>
        )}
        <RestaurantNotes cafeId={r.id} compact />
      </section>
    </div>
  );
}

function Visits() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => adminSupport.viewAsSessions().then(setRows).catch((err) => setError(errorMessage(err))), []);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <section className={card}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white"><Eye className="size-4 text-zinc-400" /> Read-only visits to restaurant panels</h3>
        <button type="button" className={secondaryBtn} onClick={load}><RefreshCw className="size-3.5" /> Refresh</button>
      </div>
      <p className="mt-1 text-xs text-zinc-500">Every “view as restaurant” session: who, why, how many requests and the last page. Each is also in the audit trail.</p>
      <Notice>{error}</Notice>
      {!rows ? (
        <div className="mt-3 h-32 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">No visits yet.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              <tr><th className="py-2 pr-3">When</th><th className="py-2 pr-3">Admin</th><th className="py-2 pr-3">Restaurant</th><th className="py-2 pr-3">Reason</th><th className="py-2 pr-3">Requests</th><th className="py-2">State</th></tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {rows.map((s) => (
                <tr key={s.id} className="align-top">
                  <td className="py-2 pr-3 text-zinc-600 dark:text-zinc-300">{when(s.started_at)}</td>
                  <td className="py-2 pr-3 font-semibold text-zinc-800 dark:text-zinc-100">{s.admin_name}</td>
                  <td className="py-2 pr-3">{s.cafe_name}</td>
                  <td className="py-2 pr-3 text-zinc-600 dark:text-zinc-300">{s.reason}</td>
                  <td className="py-2 pr-3">{s.requests}{s.last_path && <span className="block text-zinc-400">last: {s.last_path}</span>}</td>
                  <td className="py-2">
                    {s.active ? (
                      <button type="button" className="font-semibold text-rose-600 hover:underline" onClick={() => adminSupport.endViewAs(s.id).then(load).catch((err) => setError(errorMessage(err)))}>
                        Live · end now
                      </button>
                    ) : (
                      <span className="text-zinc-500">Ended {when(s.ended_at || s.expires_at)}</span>
                    )}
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

export default AdminSupportView;
