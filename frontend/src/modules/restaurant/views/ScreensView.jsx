'use client';

import * as React from 'react';
import { MonitorSmartphone, Plus, Trash2 } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { useFullMenu, useScreens, useScreenWrite, useTables } from '../api/hooks';
import {
  Badge, Button, Callout, Card, CardHeader, Drawer, EmptyState, FormSection, Input, PageHeader, Segmented, Select, Skeleton,
  Table, TBody, TD, TH, THead, TR, TextField, Toggle,
} from '../components/ui';

/**
 * Screens (M15), owner only: TVs and tablets paired to this restaurant. A device opens /screen, shows a code, and the
 * owner types it here; the device then shows the token display, the menu board, the kiosk or the table-button tester.
 */

const KIND_HELP = {
  token_board: 'Parcel and phone tokens: preparing and ready, with a chime. For a TV near the pickup counter.',
  menu_board: 'Your menu with live prices; sold-out dishes and sections outside their hours disappear by themselves.',
  kiosk: 'Guests order parcel themselves on a touch screen and get a token. They pay at the counter or by UPI.',
  button_hub: 'Wireless table buttons: a press becomes a table request (waiter, water, bill) on the panel.',
};
const ago = (at) => {
  if (!at) return 'never';
  const m = Math.round((Date.now() - new Date(at).getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

export function ScreensView() {
  const { data, isLoading, isError, error } = useScreens();
  const [adding, setAdding] = React.useState(false);
  const [editing, setEditing] = React.useState(null);
  const remove = useScreenWrite('Screen removed');
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  if (isLoading) return <Skeleton className="h-64 rounded-card" />;
  if (isError) {
    return (
      <div>
        <PageHeader title="Screens" />
        <EmptyState icon={<MonitorSmartphone />} title={error?.status === 402 ? 'Screens are not on your plan' : 'Screens are not available'}
          description="Token display, menu board, kiosk and table buttons come with Growth Pro." />
      </div>
    );
  }
  const items = data?.items ?? [];
  const kinds = data?.kinds ?? [];
  return (
    <div>
      <PageHeader title="Screens" description="TVs and tablets for the front of house. Each one is paired once and can be removed at any time."
        actions={<Button variant="primary" onClick={() => setAdding(true)}><Plus /> Add screen</Button>} />
      <Callout tone="blue" className="mb-4" title="To pair a screen">
        Open <code className="rounded bg-surface-alt px-1">{origin}/screen</code> on the TV or tablet, then press <b>Add screen</b> and type the code it shows.
      </Callout>
      <Card>
        {items.length === 0 ? (
          <EmptyState icon={<MonitorSmartphone />} title="No screens yet" description="Pair a TV for tokens or the menu, a tablet as a kiosk, or a table-button hub." />
        ) : (
          <Table>
            <THead><TR><TH>Screen</TH><TH>Shows</TH><TH>Status</TH><TH className="text-right">Actions</TH></TR></THead>
            <TBody>
              {items.map((s) => (
                <TR key={s.id}>
                  <TD className="font-medium">{s.name}</TD>
                  <TD>
                    {s.kind_label}
                    {s.unknown_buttons?.length > 0 && <Badge tone="amber" className="ml-2">{s.unknown_buttons.length} new button{s.unknown_buttons.length > 1 ? 's' : ''}</Badge>}
                  </TD>
                  <TD><Badge tone={s.online ? 'green' : 'gray'} dot>{s.online ? 'Online' : `Seen ${ago(s.last_seen_at)}`}</Badge></TD>
                  <TD className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" onClick={() => setEditing(s)}>Settings</Button>
                      <Button size="sm" variant="danger-ghost" aria-label={`Remove ${s.name}`}
                        onClick={() => window.confirm(`Remove ${s.name}? It goes back to showing a pairing code.`) && remove.mutate({ path: `/${s.id}`, method: 'DELETE' })}><Trash2 /></Button>
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      {adding && <AddScreen kinds={kinds} onClose={() => setAdding(false)} />}
      {editing && <EditScreen screen={items.find((s) => s.id === editing.id) || editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function AddScreen({ kinds, onClose }) {
  const [form, setForm] = React.useState({ code: '', name: '', kind: 'token_board' });
  const pair = useScreenWrite('Screen paired');
  return (
    <Drawer open onOpenChange={(o) => !o && onClose()} title="Add screen" description="Type the 6-digit code the device shows at /screen."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={pair.isPending} disabled={form.code.length !== 6}
        onClick={() => pair.mutate({ path: '', body: form }, { onSuccess: onClose })}>Pair</Button></>}>
      <div className="grid gap-4">
        <TextField label="Code on the screen" value={form.code} inputMode="numeric" maxLength={6} autoFocus
          onChange={(e) => setForm({ ...form, code: e.target.value.replace(/\D/g, '').slice(0, 6) })} className="text-lg tracking-[0.4em]" />
        <div>
          <p className="mb-1.5 text-[13px] font-medium">It shows</p>
          <div className="grid gap-2">
            {kinds.map((k) => (
              <button key={k.key} type="button" onClick={() => setForm({ ...form, kind: k.key })}
                className={cn('rounded-lg border px-3 py-2.5 text-left', form.kind === k.key ? 'border-accent ring-1 ring-accent' : 'border-border')}>
                <span className="block text-[13px] font-semibold">{k.label}</span>
                <span className="block text-xs text-text-muted">{KIND_HELP[k.key]}</span>
              </button>
            ))}
          </div>
        </div>
        <TextField label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Pickup TV, Kiosk 1" maxLength={40} />
      </div>
    </Drawer>
  );
}

function EditScreen({ screen, onClose }) {
  const save = useScreenWrite('Screen saved');
  const [name, setName] = React.useState(screen.name);
  const [cfg, setCfg] = React.useState(screen.config);
  const set = (k, v) => setCfg({ ...cfg, [k]: v });
  const submit = () => save.mutate({ path: `/${screen.id}`, method: 'PATCH', body: { name, config: cfg } }, { onSuccess: onClose });
  return (
    <Drawer open wide onOpenChange={(o) => !o && onClose()} title={`${screen.name} · ${screen.kind_label}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={submit}>Save</Button></>}>
      <div className="divide-y divide-border">
        <div className="pb-4"><TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></div>
        {screen.kind === 'token_board' && <TokenBoardSettings cfg={cfg} set={set} />}
        {screen.kind === 'menu_board' && <MenuBoardSettings cfg={cfg} set={set} />}
        {screen.kind === 'kiosk' && <KioskSettings cfg={cfg} set={set} />}
        {screen.kind === 'button_hub' && <ButtonSettings cfg={cfg} set={set} unknown={screen.unknown_buttons || []} />}
      </div>
    </Drawer>
  );
}

function Row({ label, hint, children }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2.5">
      <span className="text-[13px]">{label}{hint && <span className="block text-xs text-text-muted">{hint}</span>}</span>
      {children}
    </div>
  );
}

const num = (v) => String(v ?? '').replace(/\D/g, '');

function TokenBoardSettings({ cfg, set }) {
  const toggleType = (t) => set('order_types', cfg.order_types.includes(t) ? cfg.order_types.filter((x) => x !== t) : [...cfg.order_types, t]);
  return (
    <FormSection title="Token display">
      <div className="grid gap-2">
        <Row label="Parcel and kiosk tokens"><Toggle checked={cfg.order_types.includes('takeaway')} onChange={() => toggleType('takeaway')} label="Parcel" /></Row>
        <Row label="Phone order tokens"><Toggle checked={cfg.order_types.includes('phone')} onChange={() => toggleType('phone')} label="Phone" /></Row>
        <Row label="Chime when a token is ready"><Toggle checked={cfg.chime} onChange={(v) => set('chime', v)} label="Chime" /></Row>
        <TextField label="Ready tokens stay for (minutes)" value={String(cfg.ready_minutes)} inputMode="numeric" onChange={(e) => set('ready_minutes', Number(num(e.target.value)) || 0)} />
        <TextField label="Title" value={cfg.title} onChange={(e) => set('title', e.target.value)} placeholder="Your restaurant's name" />
      </div>
    </FormSection>
  );
}

function MenuBoardSettings({ cfg, set }) {
  const { data: menu } = useFullMenu();
  const names = (menu?.categories ?? []).map((c) => c.name).filter(Boolean);
  const toggle = (n) => set('categories', cfg.categories.includes(n) ? cfg.categories.filter((x) => x !== n) : [...cfg.categories, n]);
  return (
    <FormSection title="Menu board">
      <div className="grid gap-2">
        <div>
          <p className="mb-1.5 text-[13px] font-medium">Sections <span className="font-normal text-text-muted">(none ticked = all)</span></p>
          <div className="flex flex-wrap gap-1.5">
            {names.map((n) => (
              <button key={n} type="button" onClick={() => toggle(n)} className={cn('rounded-lg border px-2.5 py-1.5 text-xs', cfg.categories.includes(n) ? 'border-accent bg-accent text-accent-fg' : 'border-border')}>{n}</button>
            ))}
          </div>
        </div>
        <Row label="Photos"><Toggle checked={cfg.show_images} onChange={(v) => set('show_images', v)} label="Photos" /></Row>
        <Row label="Descriptions"><Toggle checked={cfg.show_descriptions} onChange={(v) => set('show_descriptions', v)} label="Descriptions" /></Row>
        <Row label="Theme">
          <Segmented size="sm" value={cfg.theme} onChange={(v) => set('theme', v)} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} label="Theme" />
        </Row>
        <TextField label="Next page every (seconds)" value={String(cfg.rotate_seconds)} inputMode="numeric" onChange={(e) => set('rotate_seconds', Number(num(e.target.value)) || 0)} />
        <TextField label="Title" value={cfg.title} onChange={(e) => set('title', e.target.value)} placeholder="Menu" />
      </div>
    </FormSection>
  );
}

function KioskSettings({ cfg, set }) {
  return (
    <FormSection title="Kiosk">
      <div className="grid gap-2">
        <Row label="Pay at the counter"><Toggle checked={cfg.pay_counter} onChange={(v) => set('pay_counter', v)} label="Pay at the counter" /></Row>
        <Row label="Pay by UPI" hint="Shows your UPI QR for the amount; staff verify the payment as usual."><Toggle checked={cfg.pay_upi} onChange={(v) => set('pay_upi', v)} label="Pay by UPI" /></Row>
        <Row label="Ask for a mobile number" hint="Optional for the guest; for loyalty and the bill."><Toggle checked={cfg.ask_phone} onChange={(v) => set('ask_phone', v)} label="Ask for mobile" /></Row>
        <TextField label="Start again after (seconds without a touch)" value={String(cfg.idle_seconds)} inputMode="numeric" onChange={(e) => set('idle_seconds', Number(num(e.target.value)) || 0)} />
        <TextField label="Welcome line" value={cfg.welcome} onChange={(e) => set('welcome', e.target.value)} placeholder="Order here, collect at the counter" />
      </div>
    </FormSection>
  );
}

function ButtonSettings({ cfg, set, unknown }) {
  const { data: tables } = useTables();
  const numbers = (tables ?? []).filter((t) => t.is_active !== false).map((t) => String(t.number));
  const buttons = cfg.buttons || {};
  const assign = (button, table) => set('buttons', { ...buttons, [button]: { table } });
  const drop = (button) => set('buttons', Object.fromEntries(Object.entries(buttons).filter(([b]) => b !== button)));
  const [manual, setManual] = React.useState({ button: '', table: numbers[0] || '' });
  const tableSelect = (value, onChange) => (
    <Select value={value} onChange={(e) => onChange(e.target.value)} wrapperClassName="w-32" aria-label="Table">
      <option value="">Table…</option>
      {numbers.map((n) => <option key={n} value={n}>Table {n}</option>)}
    </Select>
  );
  return (
    <FormSection title="Table buttons" description="Press a new button once: it shows here to assign. Mock adapter until a hardware partner is chosen.">
      <div className="grid gap-3">
        {unknown.length > 0 && (
          <div className="rounded-md border border-tone-amber/40 p-3">
            <p className="mb-2 text-[13px] font-semibold">New buttons</p>
            {unknown.filter((u) => !buttons[u.button]).map((u) => (
              <div key={u.button} className="flex items-center justify-between gap-2 py-1 text-[13px]">
                <span className="font-mono">{u.button}</span>
                {tableSelect('', (t) => t && assign(u.button, t))}
              </div>
            ))}
          </div>
        )}
        {Object.entries(buttons).map(([b, spec]) => (
          <div key={b} className="flex items-center justify-between gap-2 text-[13px]">
            <span className="font-mono">{b}</span>
            <div className="flex items-center gap-1">
              {tableSelect(spec.table, (t) => t && assign(b, t))}
              <Button size="icon-sm" variant="danger-ghost" aria-label={`Remove ${b}`} onClick={() => drop(b)}><Trash2 /></Button>
            </div>
          </div>
        ))}
        <div className="flex items-end gap-2">
          <Input value={manual.button} onChange={(e) => setManual({ ...manual, button: e.target.value })} placeholder="Button id (e.g. B12)" className="h-8" />
          {tableSelect(manual.table, (t) => setManual({ ...manual, table: t }))}
          <Button size="sm" disabled={!manual.button.trim() || !manual.table} onClick={() => { assign(manual.button.trim(), manual.table); setManual({ button: '', table: manual.table }); }}>Add</Button>
        </div>
      </div>
    </FormSection>
  );
}

export default ScreensView;
