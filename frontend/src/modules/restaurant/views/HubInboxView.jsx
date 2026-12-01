'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bike, Settings2 } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { panelFetch, usePanelAuth } from '../api/client';
import { usePanelMutationLike } from './hubHooks';
import { Badge, Button, Callout, Drawer, EmptyState, Input, PageHeader, Segmented, Skeleton, TextField, Toggle } from '../components/ui';

/**
 * Online orders → Inbox (Aggregator Hub): every channel on one screen. New orders chime; accept with a prep time in one
 * tap, mark ready, hand over with the rider's OTP, or reject with a reason. Each change goes to the kitchen like any
 * order and back to the platform.
 */
const COLS = [['new', 'New · नए'], ['preparing', 'Preparing · बन रहा'], ['ready', 'Ready · तैयार'], ['done', 'Done']];
const TONE = { swiggy: 'amber', zomato: 'red', ondc: 'blue' };
const mins = (from) => Math.max(0, Math.round((Date.now() - new Date(from).getTime()) / 60000));
const left = (to) => Math.round((new Date(to).getTime() - Date.now()) / 60000);

function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [660, 990, 660].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.25, ctx.currentTime + i * 0.2);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.2 + 0.18);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.2);
      o.stop(ctx.currentTime + i * 0.2 + 0.2);
    });
  } catch {
    // no sound on this device
  }
}

export function HubInboxView() {
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const [channel, setChannel] = React.useState('');
  const [rules, setRules] = React.useState(false);
  const box = useQuery({
    queryKey: ['panel', 'hub', 'inbox', channel],
    queryFn: () => panelFetch('/v1/hub/inbox', { noMock: true, query: { channel: channel || undefined } }),
    refetchInterval: 5000,
    retry: false,
  });
  const act = usePanelMutationLike((v) => panelFetch(`/v1/hub/orders/${v.id}/${v.action}`, { method: 'POST', body: v.body || {} }), ['panel', 'hub']);
  const riders = useQuery({ queryKey: ['panel', 'hub', 'riders'], queryFn: () => panelFetch('/v1/hub/riders', { noMock: true }), retry: false });
  const seen = React.useRef(null);
  const newCount = box.data?.stages?.new?.length ?? 0;
  React.useEffect(() => {
    if (seen.current !== null && newCount > seen.current) chime();
    seen.current = newCount;
  }, [newCount]);

  if (box.isLoading) return <Skeleton className="h-64 rounded-card" />;
  if (box.isError) {
    return <EmptyState title={box.error?.status === 402 ? 'Online orders are not on your plan' : 'Online orders are not available'} description="Swiggy, Zomato and ONDC in one inbox: Growth Pro." />;
  }
  const { stages, busy, open } = box.data;
  const paused = busy?.paused_until && new Date(busy.paused_until) > new Date();
  return (
    <div>
      <PageHeader title="Online orders · ऑनलाइन ऑर्डर" description={`${open} open in the kitchen. New orders chime; accept them before the platform's timer runs out.`}
        actions={isOwner && <Button onClick={() => setRules(true)}><Settings2 /> Rules</Button>} />
      {(busy?.extra_minutes > 0 || paused) && (
        <Callout tone="amber" className="mb-3" title="Kitchen is busy">
          {busy.extra_minutes > 0 && `Prep times are raised by ${busy.extra_minutes} min. `}
          {paused && `Platforms are paused until ${new Date(busy.paused_until).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}. `}
          It goes back to normal by itself.
        </Callout>
      )}
      <Segmented className="mb-3" value={channel} onChange={setChannel} label="Channel"
        options={[{ value: '', label: 'All' }, { value: 'swiggy', label: 'Swiggy' }, { value: 'zomato', label: 'Zomato' }, { value: 'ondc', label: 'ONDC' }, { value: 'kiosk', label: 'Kiosk' }]} />
      <div className="grid gap-3 lg:grid-cols-4">
        {COLS.map(([key, title]) => (
          <section key={key} className="min-w-0 rounded-card bg-surface-alt/60 p-2">
            <p className="mb-2 flex items-center justify-between px-1 text-[13px] font-semibold">{title}<Badge tone={key === 'new' && stages[key].length ? 'red' : 'gray'}>{stages[key].length}</Badge></p>
            <div className="space-y-2">
              {stages[key].map((o) => <Ticket key={o.id} o={o} act={act} riders={riders.data ?? []} />)}
              {stages[key].length === 0 && <p className="px-1 py-6 text-center text-xs text-text-subtle">Nothing here</p>}
            </div>
          </section>
        ))}
      </div>
      {rules && <RulesDrawer onClose={() => setRules(false)} />}
    </div>
  );
}

function Ticket({ o, act, riders }) {
  const [otp, setOtp] = React.useState('');
  const run = (action, body) => act.mutate({ id: o.id, action, body });
  const late = o.ready_by && left(o.ready_by) < 0;
  return (
    <div className={cn('rounded-lg border bg-surface p-3 text-[13px] shadow-sm', o.status === 'new' ? 'border-tone-red/50' : 'border-border')}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-semibold">
          <Badge tone={TONE[o.channel] || 'gray'}>{o.channel_label}</Badge>#{o.token_no}
        </span>
        <span className={cn('text-xs tabular-nums', late ? 'font-semibold text-tone-red-fg' : 'text-text-muted')}>
          {o.ready_by && o.status === 'preparing' ? (late ? `${-left(o.ready_by)} min late` : `ready in ${left(o.ready_by)} min`) : `${mins(o.created_at)} min ago`}
        </span>
      </div>
      <ul className="mt-1.5 text-text">{o.items.map((i, k) => <li key={k}>{i.quantity} × {i.name}</li>)}</ul>
      {o.note && <p className="mt-1 text-xs italic text-text-muted">“{o.note}”</p>}
      {o.stock_short && <p className="mt-1 text-xs font-medium text-tone-red-fg">{o.stock_short}</p>}
      <p className="mt-1.5 flex justify-between text-xs text-text-muted">
        <span>{o.customer_name}{o.external_id ? ` · ${o.external_id}` : ''}</span>
        <span className="tabular-nums">{formatCurrency((o.total_paise || 0) / 100)} · {o.prepaid ? 'Paid' : 'COD'}</span>
      </p>
      {o.delivery_by === 'restaurant' && <p className="mt-1 flex items-center gap-1 text-xs text-text-muted"><Bike className="size-3.5" /> Your rider · {o.address}</p>}
      {o.delivery_by === 'restaurant' && ['preparing', 'ready'].includes(o.status) && riders.length > 0 && (
        <select className="mt-1.5 h-8 w-full rounded-md border border-border bg-surface px-2 text-xs" defaultValue="" aria-label="Give to rider"
          onChange={(e) => e.target.value && act.mutate({ id: o.id, action: 'rider', body: { rider_id: e.target.value } })}>
          <option value="">Give to a rider…</option>
          {riders.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.open_orders} open)</option>)}
        </select>
      )}
      <div className="mt-2 flex flex-wrap gap-1">
        {o.status === 'new' && [10, 15, 20, 30].map((m) => (
          <Button key={m} size="sm" variant={m === (o.prep_minutes || 15) ? 'primary' : 'secondary'} loading={act.isPending} onClick={() => run('accept', { prep_minutes: m })}>{m} min</Button>
        ))}
        {['new', 'preparing'].includes(o.status) && (
          <Button size="sm" variant="danger-ghost" onClick={() => { const r = window.prompt('Why reject? (sent to the platform)'); if (r && r.trim().length >= 3) run('reject', { reason: r.trim() }); }}>Reject</Button>
        )}
        {o.status === 'preparing' && <Button size="sm" variant="success" onClick={() => run('ready')}>Ready</Button>}
        {o.status === 'ready' && (
          <div className="flex w-full items-center gap-1">
            {o.needs_otp && <Input value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="Rider OTP" className="h-8 w-24" inputMode="numeric" />}
            <Button size="sm" variant="primary" disabled={o.needs_otp && otp.length < 4} onClick={() => run('picked-up', { otp })}>Picked up</Button>
          </div>
        )}
      </div>
    </div>
  );
}

function RulesDrawer({ onClose }) {
  const over = useQuery({ queryKey: ['panel', 'hub', 'overload'], queryFn: () => panelFetch('/v1/hub/overload', { noMock: true }), retry: false });
  const saveOver = usePanelMutationLike((body) => panelFetch('/v1/hub/overload', { method: 'PUT', body }), ['panel', 'hub'], 'Saved');
  const saveAuto = usePanelMutationLike((v) => panelFetch(`/v1/hub/channels/${v.key}/auto-accept`, { method: 'PUT', body: v.body }), ['panel', 'hub'], 'Saved');
  const [auto, setAuto] = React.useState({ key: 'swiggy', enabled: false, from: '11:00', to: '23:00', max_open: '12' });
  const [form, setForm] = React.useState(null);
  React.useEffect(() => { if (over.data && !form) setForm(over.data); }, [over.data, form]);
  return (
    <Drawer open wide onOpenChange={(o) => !o && onClose()} title="Inbox rules" description="Auto-accept per platform, and what happens when the kitchen gets busy.">
      <div className="space-y-6">
        <section className="space-y-3">
          <p className="text-[13px] font-semibold">Auto-accept</p>
          <Segmented size="sm" value={auto.key} onChange={(k) => setAuto({ ...auto, key: k })} label="Platform" options={[{ value: 'swiggy', label: 'Swiggy' }, { value: 'zomato', label: 'Zomato' }, { value: 'ondc', label: 'ONDC' }]} />
          <div className="flex items-center justify-between rounded-md border border-border px-3 py-2.5 text-[13px]">Accept new orders by themselves<Toggle checked={auto.enabled} onChange={(v) => setAuto({ ...auto, enabled: v })} label="Auto-accept" /></div>
          <div className="grid grid-cols-3 gap-2">
            <TextField label="From" type="time" value={auto.from} onChange={(e) => setAuto({ ...auto, from: e.target.value })} />
            <TextField label="To" type="time" value={auto.to} onChange={(e) => setAuto({ ...auto, to: e.target.value })} />
            <TextField label="Only below (open)" inputMode="numeric" value={auto.max_open} onChange={(e) => setAuto({ ...auto, max_open: e.target.value.replace(/\D/g, '') })} />
          </div>
          <Button variant="primary" loading={saveAuto.isPending} onClick={() => saveAuto.mutate({ key: auto.key, body: { enabled: auto.enabled, from: auto.from, to: auto.to, max_open: Number(auto.max_open) || 12 } })}>Save for {auto.key}</Button>
        </section>
        {form && (
          <section className="space-y-3">
            <p className="text-[13px] font-semibold">When the kitchen is busy</p>
            <div className="flex items-center justify-between rounded-md border border-border px-3 py-2.5 text-[13px]">Add to prep time<Toggle checked={form.raise_enabled} onChange={(v) => setForm({ ...form, raise_enabled: v })} label="Raise prep time" /></div>
            <div className="grid grid-cols-2 gap-2">
              <TextField label="From this many open orders" inputMode="numeric" value={String(form.raise_at_open)} onChange={(e) => setForm({ ...form, raise_at_open: Number(e.target.value) || 1 })} />
              <TextField label="Extra minutes" inputMode="numeric" value={String(form.extra_minutes)} onChange={(e) => setForm({ ...form, extra_minutes: Number(e.target.value) || 0 })} />
            </div>
            <div className="flex items-center justify-between rounded-md border border-border px-3 py-2.5 text-[13px]">
              <span>Pause the platforms<span className="block text-xs text-text-muted">Off by default: pausing loses sales and can lower your ranking.</span></span>
              <Toggle checked={form.pause_enabled} onChange={(v) => setForm({ ...form, pause_enabled: v })} label="Pause platforms" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <TextField label="From this many open orders" inputMode="numeric" value={String(form.pause_at_open)} onChange={(e) => setForm({ ...form, pause_at_open: Number(e.target.value) || 1 })} />
              <TextField label="For (minutes)" inputMode="numeric" value={String(form.pause_minutes)} onChange={(e) => setForm({ ...form, pause_minutes: Number(e.target.value) || 5 })} />
            </div>
            <Button variant="primary" loading={saveOver.isPending} onClick={() => saveOver.mutate({ raise_enabled: form.raise_enabled, raise_at_open: form.raise_at_open, extra_minutes: form.extra_minutes,
              pause_enabled: form.pause_enabled, pause_at_open: form.pause_at_open, pause_minutes: form.pause_minutes })}>Save</Button>
          </section>
        )}
      </div>
    </Drawer>
  );
}

export default HubInboxView;
