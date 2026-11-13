import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Mail, Megaphone, MessageCircle, MonitorSmartphone, Plus, RefreshCw, Send, X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { panelFetch, errorMessage } from '@/modules/restaurant/api/client';
import { useAdminPermission } from '../services/adminSecurity';
import { Modal } from './AdminAdminsView';
import { Notice, card, inputClass, primaryBtn, secondaryBtn } from './AdminSecurityView';

const ADMIN = { noMock: true, admin: true };
const call = (path, method = 'GET', body) => panelFetch(path, { ...ADMIN, method, body });
const api = {
  list: () => call('/v1/admin/announcements'),
  detail: (id) => call(`/v1/admin/announcements/${id}`),
  options: () => call('/v1/admin/announcements/options'),
  channels: () => call('/v1/admin/announcements/channels'),
  preview: (audience) => call('/v1/admin/announcements/audience-preview', 'POST', audience),
  create: (body) => call('/v1/admin/announcements', 'POST', body),
  update: (id, body) => call(`/v1/admin/announcements/${id}`, 'PATCH', body),
  remove: (id) => call(`/v1/admin/announcements/${id}`, 'DELETE'),
  send: (id) => call(`/v1/admin/announcements/${id}/send`, 'POST'),
  schedule: (id, starts_at) => call(`/v1/admin/announcements/${id}/schedule`, 'POST', { starts_at }),
  unschedule: (id) => call(`/v1/admin/announcements/${id}/unschedule`, 'POST'),
  withdraw: (id) => call(`/v1/admin/announcements/${id}/withdraw`, 'POST'),
  retry: (id) => call(`/v1/admin/announcements/${id}/retry`, 'POST'),
  test: (channel, to) => call('/v1/admin/announcements/test', 'POST', { channel, to }),
};

const KINDS = { feature: 'New feature', downtime: 'Planned downtime', policy: 'Policy change', billing: 'Billing', general: 'Update' };
const STATUS = {
  draft: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
  scheduled: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  sent: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  withdrawn: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
};
const SEVERITY = { info: 'Info', warning: 'Important', critical: 'Urgent' };
const when = (ts) => (ts ? new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const toLocalInput = (ts) => {
  if (!ts) return '';
  const d = new Date(ts);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const EMPTY = {
  title: '', body: '', kind: 'feature', severity: 'info', banner: false, ends_at: '',
  audience: { plans: [], cities: [], billing_statuses: [], money_model: null, cafe_ids: [] },
  channels: { panel: true, email: false, whatsapp: false },
};

export function AdminAnnouncementsView() {
  const canManage = useAdminPermission('announcements.manage');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [openId, setOpenId] = useState(null);

  const load = useCallback(async () => {
    try {
      setRows(await api.list());
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
            <Megaphone className="size-5 text-zinc-400" /> Announcements
          </h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Tell every restaurant, or one plan, city or group, about new features, downtime or policy changes: in their panel, by email and on WhatsApp.
          </p>
        </div>
        {canManage && (
          <button type="button" className={primaryBtn} onClick={() => setEditing({ ...EMPTY })}>
            <Plus className="size-3.5" /> New announcement
          </button>
        )}
      </div>
      <Notice>{error}</Notice>

      <section className={cn(card, 'p-0')}>
        {!rows ? (
          <div className="m-5 h-40 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
        ) : rows.length === 0 ? (
          <p className="py-12 text-center text-sm text-zinc-500">No announcements yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                <tr><th className="px-5 py-2">Announcement</th><th className="px-3 py-2">To</th><th className="px-3 py-2">Channels</th><th className="px-3 py-2">Status</th><th className="px-5 py-2">Reach</th></tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {rows.map((a) => {
                  const s = a.stats || {};
                  return (
                    <tr key={a.id} onClick={() => (a.status === 'draft' || a.status === 'scheduled') && canManage ? setEditing(a) : setOpenId(a.id)}
                      className="cursor-pointer align-top hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40">
                      <td className="px-5 py-3">
                        <p className="font-semibold text-zinc-900 dark:text-white">{a.title}</p>
                        <p className="text-xs text-zinc-500">{KINDS[a.kind]} · {SEVERITY[a.severity]}{a.banner ? ' · banner' : ''} · by {a.created_by}</p>
                      </td>
                      <td className="px-3 py-3 text-xs text-zinc-600 dark:text-zinc-300">{a.audience_label}</td>
                      <td className="px-3 py-3">
                        <span className="flex gap-1.5 text-zinc-500">
                          {a.channels?.panel && <MonitorSmartphone className="size-4" title="Panel" />}
                          {a.channels?.email && <Mail className="size-4" title="Email" />}
                          {a.channels?.whatsapp && <MessageCircle className="size-4" title="WhatsApp" />}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span className={cn('rounded-md px-2 py-0.5 text-[11px] font-bold capitalize', STATUS[a.status])}>{a.status}</span>
                        <p className="mt-1 text-[11px] text-zinc-500">{a.status === 'scheduled' ? `for ${when(a.starts_at)}` : a.sent_at ? when(a.sent_at) : when(a.created_at)}</p>
                      </td>
                      <td className="px-5 py-3 text-xs text-zinc-600 dark:text-zinc-300">
                        {a.status === 'sent' || a.status === 'withdrawn' ? (
                          <>
                            <p>{s.read ?? 0}/{s.recipients ?? 0} read in panel</p>
                            {a.channels?.email && <p>{s.email_sent ?? 0} emails{s.email_failed ? ` · ${s.email_failed} failed` : ''}{s.email_pending ? ' · sending…' : ''}</p>}
                            {a.channels?.whatsapp && <p>{s.whatsapp_sent ?? 0} WhatsApp{s.whatsapp_failed ? ` · ${s.whatsapp_failed} failed` : ''}{s.whatsapp_pending ? ' · sending…' : ''}</p>}
                          </>
                        ) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing && <Composer initial={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); }} />}
      {openId && <Detail id={openId} canManage={canManage} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
}

function Chips({ options, value, onChange, labels = {} }) {
  const toggle = (v) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={o} type="button" onClick={() => toggle(o)}
          className={cn('rounded-lg border px-2.5 py-1 text-xs font-semibold capitalize', value.includes(o)
            ? 'border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900'
            : 'border-zinc-200 text-zinc-600 hover:border-zinc-400 dark:border-zinc-700 dark:text-zinc-300')}>
          {labels[o] || o.replace(/_/g, ' ')}
        </button>
      ))}
    </div>
  );
}

function Composer({ initial, onClose, onDone }) {
  const [form, setForm] = useState(() => ({ ...EMPTY, ...initial, audience: { ...EMPTY.audience, ...(initial.audience || {}) }, ends_at: toLocalInput(initial.ends_at) }));
  const [options, setOptions] = useState(null);
  const [channels, setChannels] = useState(null);
  const [preview, setPreview] = useState(null);
  const [mode, setMode] = useState(initial.audience?.cafe_ids?.length ? 'pick' : 'filter');
  const [search, setSearch] = useState('');
  const [scheduleAt, setScheduleAt] = useState(toLocalInput(initial.starts_at));
  const [confirmSend, setConfirmSend] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setAud = (patch) => setForm((f) => ({ ...f, audience: { ...f.audience, ...patch } }));

  useEffect(() => {
    api.options().then(setOptions).catch(() => {});
    api.channels().then(setChannels).catch(() => {});
  }, []);

  const audience = useMemo(() => (mode === 'pick'
    ? { cafe_ids: form.audience.cafe_ids }
    : { plans: form.audience.plans, cities: form.audience.cities, billing_statuses: form.audience.billing_statuses, money_model: form.audience.money_model || null }),
  [mode, form.audience]);

  useEffect(() => {
    const t = setTimeout(() => api.preview(audience).then(setPreview).catch(() => setPreview(null)), 250);
    return () => clearTimeout(t);
  }, [audience]);

  const payload = () => ({
    title: form.title.trim(), body: form.body.trim(), kind: form.kind, severity: form.severity, banner: form.banner,
    audience, channels: form.channels, ends_at: form.ends_at ? new Date(form.ends_at).toISOString() : null,
  });

  const save = async () => (initial.id ? api.update(initial.id, payload()) : api.create(payload()));

  const run = async (key, fn) => {
    setBusy(key);
    setError('');
    try {
      await fn();
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy('');
    }
  };

  const restaurants = (options?.restaurants || []).filter((r) => !search || `${r.name} ${r.city || ''}`.toLowerCase().includes(search.toLowerCase()));
  const valid = form.title.trim().length >= 3 && form.body.trim().length >= 3 && (form.channels.panel || form.channels.email || form.channels.whatsapp);
  const field = 'mb-1 block text-xs font-semibold text-zinc-500';

  return (
    <Modal wide title={initial.id ? 'Edit announcement' : 'New announcement'} onClose={onClose}>
      <div className="max-h-[75vh] space-y-5 overflow-y-auto pr-1">
        <section className="grid gap-3 sm:grid-cols-3">
          <label className="sm:col-span-3"><span className={field}>Title</span>
            <input className={inputClass} maxLength={120} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Planned maintenance on Sunday, 2 to 3 am" />
          </label>
          <label className="sm:col-span-3"><span className={field}>Message</span>
            <textarea className={cn(inputClass, 'h-auto py-2')} rows={6} maxLength={5000} value={form.body} onChange={(e) => set({ body: e.target.value })}
              placeholder="What is changing, when, and what the restaurant should do. Leave a blank line between paragraphs." />
            <span className="mt-0.5 block text-right text-[11px] text-zinc-400">{form.body.length}/5000 · WhatsApp shows the first ~900 characters</span>
          </label>
          <label><span className={field}>Type</span>
            <select className={inputClass} value={form.kind} onChange={(e) => set({ kind: e.target.value })}>
              {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label><span className={field}>Importance</span>
            <select className={inputClass} value={form.severity} onChange={(e) => set({ severity: e.target.value })}>
              {Object.entries(SEVERITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label><span className={field}>Hide from panels after (optional)</span>
            <input type="datetime-local" className={inputClass} value={form.ends_at} onChange={(e) => set({ ends_at: e.target.value })} />
          </label>
        </section>

        <section>
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">Who gets it</p>
          <div className="mb-3 inline-flex rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800">
            {[['filter', 'All, or a group'], ['pick', 'Pick restaurants']].map(([k, v]) => (
              <button key={k} type="button" onClick={() => setMode(k)} className={cn('rounded-md px-3 py-1 text-xs font-semibold', mode === k ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-700 dark:text-white' : 'text-zinc-500')}>{v}</button>
            ))}
          </div>
          {mode === 'filter' ? (
            <div className="space-y-3">
              <p className="text-xs text-zinc-500">Nothing chosen = every live restaurant. Choices narrow it down.</p>
              <div><span className={field}>Plan</span><Chips options={(options?.plans || []).map((p) => p.key)} labels={Object.fromEntries((options?.plans || []).map((p) => [p.key, p.name]))} value={form.audience.plans} onChange={(v) => setAud({ plans: v })} /></div>
              {options?.cities?.length > 0 && <div><span className={field}>City</span><Chips options={options.cities} value={form.audience.cities} onChange={(v) => setAud({ cities: v })} /></div>}
              <div><span className={field}>Billing status</span><Chips options={options?.billing_statuses || []} value={form.audience.billing_statuses} onChange={(v) => setAud({ billing_statuses: v })} /></div>
              <div><span className={field}>Money model</span>
                <Chips options={['subscription', 'commission']} value={form.audience.money_model ? [form.audience.money_model] : []}
                  onChange={(v) => setAud({ money_model: v.filter((x) => x !== form.audience.money_model)[0] || null })} />
              </div>
            </div>
          ) : (
            <div>
              <input className={cn(inputClass, 'mb-2')} placeholder="Search restaurants" value={search} onChange={(e) => setSearch(e.target.value)} />
              <ul className="max-h-48 divide-y divide-zinc-100 overflow-y-auto rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-700">
                {restaurants.map((r) => (
                  <li key={r.id}>
                    <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm">
                      <input type="checkbox" checked={form.audience.cafe_ids.includes(r.id)}
                        onChange={(e) => setAud({ cafe_ids: e.target.checked ? [...form.audience.cafe_ids, r.id] : form.audience.cafe_ids.filter((x) => x !== r.id) })} />
                      <span className="font-medium text-zinc-800 dark:text-zinc-100">{r.name}</span>
                      <span className="text-xs capitalize text-zinc-500">{[r.city, r.plan].filter(Boolean).join(' · ')}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className={cn('mt-3 rounded-xl px-3 py-2 text-xs font-semibold', preview?.count ? 'bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-100' : 'bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300')}>
            {preview ? `${preview.count} restaurant${preview.count === 1 ? '' : 's'} right now · ${preview.with_email} with an email · ${preview.with_whatsapp} with a WhatsApp number` : 'Counting…'}
            {preview?.sample?.length > 0 && <span className="block font-normal text-zinc-500">{preview.sample.join(', ')}{preview.count > preview.sample.length ? '…' : ''}</span>}
          </p>
        </section>

        <section>
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">How</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <ChannelBox icon={MonitorSmartphone} label="In their panel" hint="Updates page, plus a toast if they are online" checked={form.channels.panel} onChange={(v) => set({ channels: { ...form.channels, panel: v } })} ready />
            <ChannelBox icon={Mail} label="Email the owner" hint={channels?.email ? `From ${channels.email_from}` : 'Email is not set up on the server (SMTP)'} checked={form.channels.email} onChange={(v) => set({ channels: { ...form.channels, email: v } })} ready={channels?.email} />
            <ChannelBox icon={MessageCircle} label="WhatsApp" hint={channels?.whatsapp ? `Template “${channels.whatsapp_template}”` : 'WhatsApp is not set up on the server'} checked={form.channels.whatsapp} onChange={(v) => set({ channels: { ...form.channels, whatsapp: v } })} ready={channels?.whatsapp} />
          </div>
          {form.channels.panel && (
            <label className="mt-2 flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-200">
              <input type="checkbox" checked={form.banner} onChange={(e) => set({ banner: e.target.checked })} />
              Also show it as a banner on every panel page until they dismiss it (for downtime and must-read changes)
            </label>
          )}
          <TestSend />
        </section>

        <Notice>{error}</Notice>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-4 dark:border-zinc-800">
          <div className="flex gap-2">
            {initial.id && <button type="button" className={cn(secondaryBtn, 'text-rose-600')} disabled={!!busy} onClick={() => window.confirm('Delete this draft?') && run('del', () => api.remove(initial.id))}>Delete</button>}
            <button type="button" className={secondaryBtn} disabled={!valid || !!busy} onClick={() => run('save', save)}>Save draft</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input type="datetime-local" className={cn(inputClass, 'h-9 w-auto')} value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} aria-label="Send at" />
            <button type="button" className={secondaryBtn} disabled={!valid || !scheduleAt || !!busy}
              onClick={() => run('schedule', async () => { const a = await save(); await api.schedule(a.id, new Date(scheduleAt).toISOString()); })}>
              <CalendarClock className="size-3.5" /> Schedule
            </button>
            {confirmSend ? (
              <button type="button" className={cn(primaryBtn, 'bg-rose-600 hover:bg-rose-700 dark:bg-rose-600 dark:text-white')} disabled={!!busy}
                onClick={() => run('send', async () => { const a = await save(); await api.send(a.id); })}>
                {busy === 'send' ? 'Sending…' : `Yes, send to ${preview?.count ?? 0}`}
              </button>
            ) : (
              <button type="button" className={primaryBtn} disabled={!valid || !preview?.count || !!busy} onClick={() => setConfirmSend(true)}>
                <Send className="size-3.5" /> Send now
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function ChannelBox({ icon: Icon, label, hint, checked, onChange, ready }) {
  return (
    <label className={cn('flex cursor-pointer gap-2 rounded-xl border p-3', checked ? 'border-zinc-900 dark:border-white' : 'border-zinc-200 dark:border-zinc-700', !ready && 'opacity-60')}>
      <input type="checkbox" checked={checked} disabled={!ready && !checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5" />
      <span>
        <span className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900 dark:text-white"><Icon className="size-4" />{label}</span>
        <span className="block text-[11px] text-zinc-500">{hint}</span>
      </span>
    </label>
  );
}

function TestSend() {
  const [channel, setChannel] = useState('email');
  const [to, setTo] = useState('');
  const [msg, setMsg] = useState({ error: '', done: '' });
  return (
    <details className="mt-3 text-xs">
      <summary className="cursor-pointer font-semibold text-zinc-600 dark:text-zinc-300">Send a test to yourself first</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        <select className={cn(inputClass, 'h-9 w-auto')} value={channel} onChange={(e) => setChannel(e.target.value)}>
          <option value="email">Email</option>
          <option value="whatsapp">WhatsApp</option>
        </select>
        <input className={cn(inputClass, 'h-9 w-64')} placeholder={channel === 'email' ? 'you@example.com' : '98765 43210'} value={to} onChange={(e) => setTo(e.target.value)} />
        <button type="button" className={secondaryBtn} disabled={to.length < 5}
          onClick={() => api.test(channel, to).then(() => setMsg({ error: '', done: 'Test sent.' })).catch((err) => setMsg({ error: errorMessage(err), done: '' }))}>
          Send test
        </button>
      </div>
      <div className="mt-2"><Notice>{msg.error}</Notice><Notice tone="success">{msg.done}</Notice></div>
    </details>
  );
}

const DELIVERY = { sent: 'text-emerald-600', failed: 'text-rose-600', pending: 'text-zinc-500', no_address: 'text-amber-600', no_number: 'text-amber-600' };
const DELIVERY_LABEL = { sent: 'sent', failed: 'failed', pending: 'sending', no_address: 'no email', no_number: 'no number' };

function Detail({ id, canManage, onClose, onChanged }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const load = useCallback(() => api.detail(id).then((x) => { setD(x); setEndsAt(toLocalInput(x.ends_at)); }).catch((err) => setError(errorMessage(err))), [id]);
  useEffect(() => {
    load();
    const t = setInterval(load, 5000); // email / WhatsApp results come in over a few seconds
    return () => clearInterval(t);
  }, [load]);
  const act = async (key, fn) => {
    setBusy(key);
    setError('');
    try {
      await fn();
      await load();
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy('');
    }
  };
  const s = d?.stats || {};
  return (
    <Modal wide title={d ? d.title : 'Announcement'} onClose={onClose}>
      <Notice>{error}</Notice>
      {!d ? <div className="h-48 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" /> : (
        <div className="max-h-[75vh] space-y-4 overflow-y-auto pr-1">
          <p className="text-xs text-zinc-500">{KINDS[d.kind]} · {SEVERITY[d.severity]} · {d.audience_label} · sent {when(d.sent_at)} by {d.created_by}</p>
          <div className="whitespace-pre-line rounded-xl bg-zinc-50 p-3 text-sm text-zinc-800 dark:bg-zinc-800/60 dark:text-zinc-100">{d.body}</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Box label="Restaurants" value={s.recipients ?? 0} />
            <Box label="Read in panel" value={`${s.read ?? 0}`} />
            {d.channels?.email && <Box label="Emails" value={`${s.email_sent ?? 0} sent`} sub={`${s.email_failed ?? 0} failed · ${s.email_missing ?? 0} no address`} />}
            {d.channels?.whatsapp && <Box label="WhatsApp" value={`${s.whatsapp_sent ?? 0} sent`} sub={`${s.whatsapp_failed ?? 0} failed · ${s.whatsapp_missing ?? 0} no number`} />}
          </div>
          {canManage && d.status === 'sent' && (
            <div className="flex flex-wrap items-center gap-2">
              {(s.email_failed || s.whatsapp_failed) > 0 && (
                <button type="button" className={secondaryBtn} disabled={!!busy} onClick={() => act('retry', () => api.retry(id))}>
                  <RefreshCw className={cn('size-3.5', busy === 'retry' && 'animate-spin')} /> Retry failed
                </button>
              )}
              <input type="datetime-local" className={cn(inputClass, 'h-9 w-auto')} value={endsAt} onChange={(e) => setEndsAt(e.target.value)} aria-label="Hide after" />
              <button type="button" className={secondaryBtn} disabled={!!busy} onClick={() => act('ends', () => api.update(id, { ends_at: endsAt ? new Date(endsAt).toISOString() : null }))}>Set end date</button>
              <button type="button" className={cn(secondaryBtn, 'text-rose-600')} disabled={!!busy} onClick={() => window.confirm('Hide this from every panel?') && act('withdraw', () => api.withdraw(id))}>
                <X className="size-3.5" /> Withdraw
              </button>
            </div>
          )}
          <table className="w-full text-left text-xs">
            <thead className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              <tr><th className="py-2 pr-3">Restaurant</th><th className="py-2 pr-3">Panel</th>{d.channels?.email && <th className="py-2 pr-3">Email</th>}{d.channels?.whatsapp && <th className="py-2">WhatsApp</th>}</tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {d.deliveries.map((r) => (
                <tr key={r.cafe_id} className="align-top">
                  <td className="py-2 pr-3 font-semibold text-zinc-800 dark:text-zinc-100">{r.cafe_name}</td>
                  <td className="py-2 pr-3">{r.read_at ? <span className="inline-flex items-center gap-1 text-emerald-600"><CheckCircle2 className="size-3.5" />read {when(r.read_at)}</span> : <span className="text-zinc-500">not read yet</span>}</td>
                  {d.channels?.email && <td className={cn('py-2 pr-3', DELIVERY[r.email?.status])} title={r.email?.detail}>{DELIVERY_LABEL[r.email?.status] || '—'}{r.email?.to ? ` · ${r.email.to}` : ''}</td>}
                  {d.channels?.whatsapp && <td className={cn('py-2', DELIVERY[r.whatsapp?.status])} title={r.whatsapp?.detail}>{DELIVERY_LABEL[r.whatsapp?.status] || '—'}{r.whatsapp?.status === 'failed' && r.whatsapp?.detail ? `: ${r.whatsapp.detail.slice(0, 60)}` : ''}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

function Box({ label, value, sub }) {
  return (
    <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800/60">
      <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">{label}</p>
      <p className="text-base font-bold text-zinc-900 dark:text-white">{value}</p>
      {sub && <p className="text-[11px] text-zinc-500">{sub}</p>}
    </div>
  );
}

export default AdminAnnouncementsView;
