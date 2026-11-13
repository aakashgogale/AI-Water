import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Eye, FileLock2, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { panelFetch, errorMessage } from '@/modules/restaurant/api/client';
import { useAdminPermission } from '../services/adminSecurity';
import { Modal } from './AdminAdminsView';
import { Notice, card, inputClass, primaryBtn, secondaryBtn } from './AdminSecurityView';

const ADMIN = { noMock: true, admin: true };
const call = (path, method = 'GET', body, query) => panelFetch(path, { ...ADMIN, method, body, query });

const STATUS = {
  received: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  verifying: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  completed: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  rejected: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
};
const ACTIONS = { list: 'Viewed guest list', reveal: 'Revealed a phone number', export: 'Exported data', erase: 'Erased data', request_view: 'Opened a request' };
const when = (ts) => (ts ? new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

export function AdminPrivacyView() {
  const [tab, setTab] = useState('requests');
  return (
    <div className="space-y-5">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
          <FileLock2 className="size-5 text-zinc-400" /> Diner privacy (DPDP Act 2023)
        </h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Diners&apos; requests to see, correct or delete their data, who looked at diner data and why, and how long it is kept.
        </p>
      </div>
      <div className="inline-flex rounded-xl bg-zinc-100 p-0.5 dark:bg-zinc-800" role="tablist">
        {[['requests', 'Requests'], ['log', 'Who viewed diner data'], ['settings', 'Masking & retention']].map(([k, v]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={cn('rounded-lg px-3 py-1.5 text-xs font-semibold', tab === k ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-700 dark:text-white' : 'text-zinc-500')}>
            {v}
          </button>
        ))}
      </div>
      {tab === 'requests' && <Requests />}
      {tab === 'log' && <AccessLog />}
      {tab === 'settings' && <Settings />}
    </div>
  );
}

function Requests() {
  const [filter, setFilter] = useState('open');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);
  const load = useCallback(() => call('/v1/admin/privacy/requests', 'GET', undefined, { status: filter || undefined }).then(setData).catch((e) => setError(errorMessage(e))), [filter]);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <section className={cn(card, 'p-0')}>
      <div className="flex flex-wrap gap-1.5 border-b border-zinc-100 p-3 dark:border-zinc-800">
        {[['open', 'Open'], ['received', 'New'], ['verifying', 'Verifying'], ['completed', 'Done'], ['rejected', 'Rejected'], ['', 'All']].map(([k, v]) => (
          <button key={k || 'all'} type="button" onClick={() => setFilter(k)}
            className={cn('rounded-lg px-2.5 py-1 text-xs font-semibold', filter === k ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800')}>
            {v}{data?.counts?.[k] != null ? ` ${data.counts[k]}` : ''}
          </button>
        ))}
      </div>
      <Notice>{error}</Notice>
      {!data ? <div className="m-5 h-32 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" /> : data.requests.length === 0 ? (
        <p className="py-10 text-center text-sm text-zinc-500">No requests here. Diners send them from the privacy page linked on the ordering screens.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              <tr><th className="px-5 py-2">Request</th><th className="px-3 py-2">Diner</th><th className="px-3 py-2">From</th><th className="px-3 py-2">Status</th><th className="px-5 py-2">Due</th></tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {data.requests.map((r) => (
                <tr key={r.id} onClick={() => setOpenId(r.id)} className="cursor-pointer hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40">
                  <td className="px-5 py-3"><p className="font-semibold text-zinc-900 dark:text-white">{r.type_label}</p><p className="text-xs text-zinc-500">{r.number} · {when(r.created_at)}</p></td>
                  <td className="px-3 py-3 text-xs text-zinc-700 dark:text-zinc-200">{r.name || '—'}<span className="block font-mono text-zinc-500">{r.phone_masked}</span></td>
                  <td className="px-3 py-3 text-xs capitalize text-zinc-500">{r.source}</td>
                  <td className="px-3 py-3"><span className={cn('rounded-md px-2 py-0.5 text-[11px] font-bold capitalize', STATUS[r.status])}>{r.status}</span>{r.verified && <span className="ml-1 text-[11px] text-emerald-600">verified</span>}</td>
                  <td className={cn('px-5 py-3 text-xs', r.overdue ? 'font-bold text-rose-600' : 'text-zinc-500')}>{r.overdue ? 'Overdue · ' : ''}{when(r.due_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {openId && <RequestDetail id={openId} onClose={() => setOpenId(null)} onChanged={load} />}
    </section>
  );
}

function RequestDetail({ id, onClose, onChanged }) {
  const canManage = useAdminPermission('privacy.manage');
  const [r, setR] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [method, setMethod] = useState('Called the number and confirmed a recent order');
  const [note, setNote] = useState('');
  const [name, setName] = useState('');
  const [confirmErase, setConfirmErase] = useState(false);
  const load = useCallback(() => call(`/v1/admin/privacy/requests/${id}`).then(setR).catch((e) => setError(errorMessage(e))), [id]);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (key, fn) => {
    setBusy(key);
    setError('');
    try {
      await fn();
      await load();
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy('');
    }
  };

  const download = async () => {
    const data = await call(`/v1/admin/privacy/requests/${id}/export`, 'POST');
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${r.number}-diner-data.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const open = r && ['received', 'verifying'].includes(r.status);
  return (
    <Modal wide title={r ? `${r.number} · ${r.type_label}` : 'Request'} onClose={onClose}>
      <Notice>{error}</Notice>
      {!r ? <div className="h-40 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" /> : (
        <div className="max-h-[75vh] space-y-4 overflow-y-auto pr-1">
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <p><span className="text-zinc-500">Diner:</span> {r.name || '—'} · <span className="font-mono">{r.phone_masked}</span>{r.email ? ` · ${r.email}` : ''}</p>
            <p><span className="text-zinc-500">From:</span> {r.source}{r.raised_by ? ` (${r.raised_by})` : ''} · due {when(r.due_at)}</p>
          </div>
          {r.message && <p className="rounded-xl bg-zinc-50 p-3 text-sm text-zinc-800 dark:bg-zinc-800/60 dark:text-zinc-100">{r.message}</p>}

          <section>
            <h4 className="mb-1 text-xs font-bold uppercase tracking-wider text-zinc-400">Data held for this number</h4>
            {r.data_held.restaurants.length === 0 ? <p className="text-sm text-zinc-500">No orders with this number.</p> : (
              <ul className="space-y-1 text-sm">
                {r.data_held.restaurants.map((x) => (
                  <li key={x.cafe_id}>{x.name}: {x.orders} order{x.orders === 1 ? '' : 's'}, {when(x.first)} – {when(x.last)}{x.names_used.length ? ` · names: ${x.names_used.join(', ')}` : ''}</li>
                ))}
              </ul>
            )}
            <p className="mt-1 text-xs text-zinc-500">{r.data_held.guest_records} guest records · {r.data_held.consent_records} consent records · {r.data_held.feedback} feedback</p>
          </section>

          {canManage && open && (
            <section className="space-y-3 rounded-xl border border-zinc-200 p-3 dark:border-zinc-700">
              {!r.verified ? (
                <div>
                  <p className="text-sm font-semibold text-zinc-900 dark:text-white">1. Check it is really them</p>
                  <p className="text-xs text-zinc-500">Call the number, or ask for a recent order number and amount. Note how you checked.</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input className={cn(inputClass, 'flex-1')} value={method} onChange={(e) => setMethod(e.target.value)} />
                    <button type="button" className={primaryBtn} disabled={!!busy} onClick={() => act('verify', () => call(`/v1/admin/privacy/requests/${id}`, 'PATCH', { verified: true, verification_method: method }))}>
                      <ShieldCheck className="size-3.5" /> Mark verified
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <p className="text-sm font-semibold text-emerald-600">Verified{r.verification_method ? `: ${r.verification_method}` : ''}</p>
                  <p className="mt-2 text-sm font-semibold text-zinc-900 dark:text-white">2. Do what they asked</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(r.type === 'access' || r.type === 'grievance') && (
                      <button type="button" className={primaryBtn} disabled={!!busy} onClick={() => act('export', download)}>
                        <Download className="size-3.5" /> Download their data (JSON)
                      </button>
                    )}
                    {r.type === 'erasure' && (confirmErase ? (
                      <button type="button" className={cn(primaryBtn, 'bg-rose-600 hover:bg-rose-700 dark:bg-rose-600 dark:text-white')} disabled={!!busy}
                        onClick={() => act('erase', () => call(`/v1/admin/privacy/requests/${id}/erase`, 'POST', { reason: note }))}>
                        <Trash2 className="size-3.5" /> Yes, erase now
                      </button>
                    ) : (
                      <button type="button" className={secondaryBtn} onClick={() => setConfirmErase(true)}><Trash2 className="size-3.5" /> Erase their data</button>
                    ))}
                    {r.type === 'correction' && (
                      <>
                        <input className={cn(inputClass, 'w-56')} placeholder="Correct name" value={name} onChange={(e) => setName(e.target.value)} />
                        <button type="button" className={primaryBtn} disabled={!!busy || !name.trim()} onClick={() => act('correct', () => call(`/v1/admin/privacy/requests/${id}/correct`, 'POST', { corrected_name: name }))}>Save correction</button>
                      </>
                    )}
                  </div>
                  {r.type === 'erasure' && (
                    <p className="mt-2 text-xs text-zinc-500">
                      Their name and number are removed from every order, guest record and feedback; orders and bills stay for tax records, anonymous. Consent proofs keep only a one-way code. This cannot be undone.
                    </p>
                  )}
                </div>
              )}
              <div className="flex flex-wrap gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                <input className={cn(inputClass, 'flex-1')} placeholder="Note, or the reason when rejecting" value={note} onChange={(e) => setNote(e.target.value)} />
                <button type="button" className={secondaryBtn} disabled={!!busy || !note.trim()} onClick={() => act('note', () => call(`/v1/admin/privacy/requests/${id}`, 'PATCH', { note }).then(() => setNote('')))}>Add note</button>
                <button type="button" className={cn(secondaryBtn, 'text-rose-600')} disabled={!!busy || !note.trim()} onClick={() => act('reject', () => call(`/v1/admin/privacy/requests/${id}`, 'PATCH', { status: 'rejected', note }))}>Reject</button>
                {r.type === 'grievance' && (
                  <button type="button" className={secondaryBtn} disabled={!!busy} onClick={() => act('done', () => call(`/v1/admin/privacy/requests/${id}`, 'PATCH', { status: 'completed', note: note || 'Resolved' }))}>
                    <CheckCircle2 className="size-3.5" /> Mark resolved
                  </button>
                )}
              </div>
            </section>
          )}
          {r.result && <p className="text-sm text-emerald-600">Result: {Object.entries(r.result).map(([k, v]) => `${v} ${k.replace(/_/g, ' ')}`).join(', ')}</p>}
          {r.rejection_reason && <p className="text-sm text-zinc-600 dark:text-zinc-300">Rejected: {r.rejection_reason}</p>}
          <section>
            <h4 className="mb-1 text-xs font-bold uppercase tracking-wider text-zinc-400">History</h4>
            <ul className="space-y-1 text-xs text-zinc-600 dark:text-zinc-300">
              {r.history.map((h, i) => <li key={i}>{when(h.at)} · {h.event}</li>)}
            </ul>
          </section>
        </div>
      )}
    </Modal>
  );
}

function AccessLog() {
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => call('/v1/admin/privacy/access-log', 'GET', undefined, { action: action || undefined, actor: actor.trim() || undefined })
    .then(setData).catch((e) => setError(errorMessage(e))), [action, actor]);
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <select className={cn(inputClass, 'w-auto')} value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">Every kind of access</option>
          {Object.entries(ACTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input className={cn(inputClass, 'w-64')} placeholder="Who (email)" value={actor} onChange={(e) => setActor(e.target.value)} />
      </div>
      <p className="mt-2 text-xs text-zinc-500">Kept for 3 years. Includes restaurant owners viewing their own guest lists and admins in a support view.</p>
      <Notice>{error}</Notice>
      {!data ? <div className="mt-3 h-32 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" /> : data.entries.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">Nothing logged yet.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              <tr><th className="py-2 pr-3">When</th><th className="py-2 pr-3">Who</th><th className="py-2 pr-3">What</th><th className="py-2 pr-3">Restaurant</th><th className="py-2 pr-3">Diner</th><th className="py-2">Why</th></tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {data.entries.map((e) => (
                <tr key={e.id} className="align-top">
                  <td className="py-2 pr-3 text-zinc-500">{when(e.at)}</td>
                  <td className="py-2 pr-3"><span className="font-semibold text-zinc-800 dark:text-zinc-100">{e.actor}</span><span className="block capitalize text-zinc-400">{(e.role || '').replace('_', ' ')}{e.support_view ? ' · support view' : ''}</span></td>
                  <td className={cn('py-2 pr-3', ['reveal', 'export', 'erase'].includes(e.action) && 'font-semibold text-amber-700 dark:text-amber-400')}>{ACTIONS[e.action] || e.action}{e.count != null ? ` (${e.count})` : ''}</td>
                  <td className="py-2 pr-3">{e.restaurant}</td>
                  <td className="py-2 pr-3 font-mono">{e.subject || '—'}</td>
                  <td className="py-2 text-zinc-600 dark:text-zinc-300">{e.reason || e.detail || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Settings() {
  const canManage = useAdminPermission('privacy.manage');
  const [d, setD] = useState(null);
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState({ error: '', done: '' });
  const [busy, setBusy] = useState('');
  const [confirmRun, setConfirmRun] = useState(false);
  const load = useCallback(() => call('/v1/admin/privacy/settings').then((x) => { setD(x); setForm(x.settings); }).catch((e) => setMsg({ error: errorMessage(e), done: '' })), []);
  useEffect(() => {
    load();
  }, [load]);
  if (!d || !form) return <div className="h-48 animate-pulse rounded-2xl bg-zinc-100 dark:bg-zinc-800" />;
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const field = 'mb-1 block text-xs font-semibold text-zinc-500';
  const p = d.preview;
  const run = async (key, fn, done) => {
    setBusy(key);
    setMsg({ error: '', done: '' });
    try {
      const res = await fn();
      if (res?.settings) { setD(res); setForm(res.settings); } else await load();
      setMsg({ error: '', done });
    } catch (e) {
      setMsg({ error: errorMessage(e), done: '' });
    } finally {
      setBusy('');
      setConfirmRun(false);
    }
  };
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <section className={card}>
        <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white"><Eye className="size-4 text-zinc-400" /> Masking and requests</h3>
        <fieldset disabled={!canManage} className="mt-3 space-y-3">
          <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-200">
            <input type="checkbox" checked={form.privacy_mask_for_admins} onChange={(e) => set({ privacy_mask_for_admins: e.target.checked })} />
            Mask diner phone numbers and emails for platform admins (full number only with “Reveal”, a reason and a log entry)
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label><span className={field}>Answer requests within (days)</span><input type="number" min={1} max={90} className={inputClass} value={form.privacy_request_sla_days} onChange={(e) => set({ privacy_request_sla_days: Number(e.target.value) })} /></label>
            <label><span className={field}>Grievance officer (shown to diners)</span><input className={inputClass} value={form.privacy_officer_name || ''} onChange={(e) => set({ privacy_officer_name: e.target.value })} /></label>
            <label className="sm:col-span-2"><span className={field}>Privacy contact email (shown to diners)</span><input type="email" className={inputClass} value={form.privacy_contact_email || ''} onChange={(e) => set({ privacy_contact_email: e.target.value })} /></label>
          </div>
        </fieldset>
      </section>

      <section className={card}>
        <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white"><Trash2 className="size-4 text-zinc-400" /> Retention: how long diner data is kept</h3>
        <fieldset disabled={!canManage} className="mt-3 space-y-3">
          <label className="flex items-center gap-2 text-sm font-semibold text-zinc-800 dark:text-zinc-100">
            <input type="checkbox" checked={form.retention_enabled} onChange={(e) => set({ retention_enabled: e.target.checked })} />
            Apply these rules automatically every day
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label><span className={field}>Names and numbers on orders (months)</span><input type="number" min={3} max={120} className={inputClass} value={form.retention_personal_months} onChange={(e) => set({ retention_personal_months: Number(e.target.value) })} /></label>
            <label><span className={field}>Guests with no visit for (months)</span><input type="number" min={3} max={120} className={inputClass} value={form.retention_inactive_customer_months} onChange={(e) => set({ retention_inactive_customer_months: Number(e.target.value) })} /></label>
            <label><span className={field}>AI waiter chats (days)</span><input type="number" min={7} max={3650} className={inputClass} value={form.retention_ai_chat_days} onChange={(e) => set({ retention_ai_chat_days: Number(e.target.value) })} /></label>
          </div>
        </fieldset>
        <div className="mt-3 rounded-xl bg-zinc-50 p-3 text-xs text-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-200">
          <p className="font-semibold">With the saved rules, a run now would:</p>
          <ul className="mt-1 space-y-0.5">
            <li>remove names and numbers from {p.orders_to_anonymize} orders and {p.feedback_to_anonymize} feedback entries (amounts stay for tax records)</li>
            <li>delete {p.guests_to_delete} inactive guest records</li>
            <li>delete {p.ai_chats_to_delete} AI waiter chats</li>
          </ul>
          <p className="mt-2 text-zinc-500">{d.last_run ? `Last run ${when(d.last_run.at)} by ${d.last_run.by}: ${d.last_run.orders_anonymized} orders, ${d.last_run.guests_deleted} guests, ${d.last_run.ai_chats_deleted} chats.` : 'Never run yet.'} {form.retention_enabled ? '' : 'Automatic runs are off.'}</p>
        </div>
      </section>

      <div className="space-y-2 xl:col-span-2">
        <Notice>{msg.error}</Notice>
        <Notice tone="success">{msg.done}</Notice>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryBtn} disabled={!!busy} onClick={() => run('save', () => call('/v1/admin/privacy/settings', 'PUT', form), 'Saved.')}>Save</button>
            {confirmRun ? (
              <button type="button" className={cn(primaryBtn, 'bg-rose-600 hover:bg-rose-700 dark:bg-rose-600 dark:text-white')} disabled={!!busy}
                onClick={() => run('run', () => call('/v1/admin/privacy/retention/run', 'POST'), 'Retention applied.')}>
                <AlertTriangle className="size-3.5" /> Yes, apply the saved rules now
              </button>
            ) : (
              <button type="button" className={secondaryBtn} disabled={!!busy} onClick={() => setConfirmRun(true)}><RefreshCw className="size-3.5" /> Run retention now</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default AdminPrivacyView;
