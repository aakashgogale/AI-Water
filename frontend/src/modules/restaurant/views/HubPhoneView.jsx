'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bike, Copy, Phone, Repeat, Trash2 } from 'lucide-react';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { panelFetch, usePanelAuth } from '../api/client';
import { usePanelMutationLike } from './hubHooks';
import { Badge, Button, Card, CardHeader, EmptyState, Input, PageHeader, Segmented, Skeleton, TextField } from '../components/ui';

/**
 * Online orders → Phone & delivery: look the caller up (past orders, favourites, saved addresses), repeat an order in
 * one tap, and manage your own riders (each gets a link, no login).
 */
const newKey = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;

export function HubPhoneView() {
  const [tab, setTab] = React.useState('phone');
  return (
    <div className="space-y-4">
      <PageHeader title="Phone & delivery · फ़ोन और डिलीवरी" description="Who is calling, what they usually order, where to deliver, and your riders." />
      <Segmented value={tab} onChange={setTab} label="Section" options={[{ value: 'phone', label: 'Phone orders', icon: Phone }, { value: 'riders', label: 'Riders', icon: Bike }]} />
      {tab === 'phone' ? <Caller /> : <Riders />}
    </div>
  );
}

function Caller() {
  const [typed, setTyped] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const info = useQuery({ queryKey: ['panel', 'hub', 'caller', phone], queryFn: () => panelFetch(`/v1/hub/callers/${phone}`, { noMock: true }), enabled: phone.length >= 10, retry: false });
  const [addr, setAddr] = React.useState({ address: '', landmark: '', label: 'Home', consent: false });
  const [chosen, setChosen] = React.useState(null);
  const saveAddr = usePanelMutationLike((body) => panelFetch(`/v1/hub/callers/${phone}/addresses`, { method: 'POST', body }), ['panel', 'hub', 'caller'], 'Address saved');
  const dropAddr = usePanelMutationLike((id) => panelFetch(`/v1/hub/callers/${phone}/addresses/${id}`, { method: 'DELETE' }), ['panel', 'hub', 'caller']);
  const repeat = usePanelMutationLike((body) => panelFetch('/v1/pos/orders', { method: 'POST', body }), ['panel'], 'Order placed: it is in the kitchen');
  const c = info.data;
  const address = c?.addresses?.find((a) => a.id === chosen) || null;
  const placeRepeat = (o) => repeat.mutate({
    order_type: 'phone', customer_name: c.name || 'Guest', customer_phone: c.phone, idempotency_key: newKey(),
    delivery_address: address?.address, delivery_landmark: address?.landmark,
    items: o.items.filter((i) => i.item_id && !String(i.item_id).startsWith('ext:')).map((i) => ({ id: i.item_id, variant_id: i.variant_id || undefined, add_on_ids: i.add_on_ids, quantity: i.quantity })),
  });
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
      <Card>
        <CardHeader title="Caller" description="Type or paste the number (caller ID later)." />
        <form className="flex gap-2 px-5 pb-5" onSubmit={(e) => { e.preventDefault(); setPhone(typed.replace(/\D/g, '').slice(-10)); setChosen(null); }}>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="98765 43210" inputMode="tel" className="h-10 text-lg" autoFocus />
          <Button type="submit" variant="primary" disabled={typed.replace(/\D/g, '').length < 10}>Look up</Button>
        </form>
        {info.isLoading && phone && <Skeleton className="mx-5 mb-5 h-24" />}
        {c && (
          <div className="space-y-4 px-5 pb-5">
            <p className="text-[15px] font-semibold">{c.name || 'New caller'} <span className="font-normal text-text-muted">· {c.orders_count} past order{c.orders_count === 1 ? '' : 's'}</span></p>
            {c.favourites.length > 0 && <div className="flex flex-wrap gap-1.5">{c.favourites.map((f) => <Badge key={f.name} tone="blue">{f.name} ×{f.quantity}</Badge>)}</div>}
            <div>
              <p className="mb-1.5 text-[13px] font-medium">Deliver to</p>
              <div className="space-y-1.5">
                {c.addresses.map((a) => (
                  <label key={a.id} className="flex items-start gap-2 rounded-md border border-border px-3 py-2 text-[13px]">
                    <input type="radio" name="addr" checked={chosen === a.id} onChange={() => setChosen(a.id)} className="mt-0.5" />
                    <span className="flex-1"><b>{a.label}</b> · {a.address}{a.landmark && <span className="block text-xs text-text-muted">{a.landmark}</span>}</span>
                    <button type="button" aria-label="Remove address" onClick={() => dropAddr.mutate(a.id)} className="text-text-subtle hover:text-tone-red-fg"><Trash2 className="size-4" /></button>
                  </label>
                ))}
                <label className="flex items-center gap-2 text-[13px]"><input type="radio" name="addr" checked={chosen === null} onChange={() => setChosen(null)} /> Pickup / no address</label>
              </div>
            </div>
            <div className="grid gap-2 rounded-md border border-dashed border-border p-3">
              <TextField label="New address" value={addr.address} onChange={(e) => setAddr({ ...addr, address: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <TextField label="Landmark" value={addr.landmark} onChange={(e) => setAddr({ ...addr, landmark: e.target.value })} />
                <TextField label="Label" value={addr.label} onChange={(e) => setAddr({ ...addr, label: e.target.value })} />
              </div>
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={addr.consent} onChange={(e) => setAddr({ ...addr, consent: e.target.checked })} /> The guest said OK to saving this address</label>
              <Button size="sm" disabled={!addr.consent || addr.address.trim().length < 5} loading={saveAddr.isPending}
                onClick={() => saveAddr.mutate(addr, { onSuccess: () => setAddr({ address: '', landmark: '', label: 'Home', consent: false }) })}>Save address</Button>
            </div>
          </div>
        )}
      </Card>
      <Card>
        <CardHeader title="Past orders" description="Repeat places the same dishes at today's prices, as a phone order." />
        {!c ? <EmptyState icon={<Phone />} title="Look a caller up" description="Their past orders appear here." /> : c.orders.length === 0 ? (
          <p className="px-5 pb-5 text-[13px] text-text-muted">No orders yet. Take it on the New order screen.</p>
        ) : (
          <ul className="divide-y divide-border">
            {c.orders.map((o) => (
              <li key={o.id} className="flex items-center gap-3 px-5 py-3 text-[13px]">
                <span className="min-w-0 flex-1">
                  <span className="block">{o.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}</span>
                  <span className="text-xs text-text-muted">{new Date(o.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })} · {formatCurrency((o.total_paise || 0) / 100)}</span>
                </span>
                <Button size="sm" variant="primary" loading={repeat.isPending} onClick={() => placeRepeat(o)}><Repeat /> Repeat</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Riders() {
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const riders = useQuery({ queryKey: ['panel', 'hub', 'riders'], queryFn: () => panelFetch('/v1/hub/riders', { noMock: true }), retry: false });
  const [form, setForm] = React.useState({ name: '', phone: '' });
  const [link, setLink] = React.useState(null);
  const add = usePanelMutationLike((body) => panelFetch('/v1/hub/riders', { method: 'POST', body }), ['panel', 'hub', 'riders'], 'Rider added');
  const remove = usePanelMutationLike((id) => panelFetch(`/v1/hub/riders/${id}`, { method: 'DELETE' }), ['panel', 'hub', 'riders'], 'Rider removed: their link stops working');
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return (
    <Card>
      <CardHeader title="Your riders" description="Each rider gets a link (no app, no login) with their orders, the address, and buttons for picked up / delivered." />
      {isOwner && (
        <form className="flex flex-wrap items-end gap-2 px-5 pb-4" onSubmit={(e) => { e.preventDefault(); add.mutate(form, { onSuccess: (r) => { setLink({ name: r.name, url: origin + r.link_path, phone: r.phone }); setForm({ name: '', phone: '' }); } }); }}>
          <TextField label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} wrapperClassName="w-48" />
          <TextField label="Mobile" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} inputMode="tel" wrapperClassName="w-40" />
          <Button type="submit" variant="primary" disabled={form.name.trim().length < 2}>Add rider</Button>
        </form>
      )}
      {link && (
        <div className="mx-5 mb-4 rounded-md border border-tone-amber/40 p-3 text-[13px]">
          <p className="font-semibold">Send {link.name} this link now (shown only once)</p>
          <div className="mt-1 flex items-center gap-2"><code className="min-w-0 flex-1 truncate rounded bg-surface-alt px-2 py-1 text-xs">{link.url}</code>
            <Button size="icon-sm" variant="ghost" aria-label="Copy" onClick={() => navigator.clipboard?.writeText(link.url)}><Copy /></Button>
            {link.phone && <a className="text-xs font-semibold text-tone-green-fg" href={`https://wa.me/91${link.phone}?text=${encodeURIComponent(`Your delivery link: ${link.url}`)}`} target="_blank" rel="noreferrer">WhatsApp</a>}
          </div>
        </div>
      )}
      {(riders.data ?? []).length === 0 ? <p className="px-5 pb-5 text-[13px] text-text-muted">No riders yet.</p> : (
        <ul className="divide-y divide-border">
          {riders.data.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
              <span className="flex-1 font-medium">{r.name}<span className="ml-2 text-xs text-text-muted">{r.phone}</span></span>
              <Badge tone={r.open_orders ? 'amber' : 'gray'}>{r.open_orders} open</Badge>
              {isOwner && <Button size="sm" variant="danger-ghost" onClick={() => window.confirm(`Remove ${r.name}? Their link stops working.`) && remove.mutate(r.id)}>Remove</Button>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default HubPhoneView;
