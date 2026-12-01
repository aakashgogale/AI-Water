'use client';

import * as React from 'react';
import { Camera, CheckCircle2, Plus, Send, Trash2, Truck, Wallet, XCircle } from 'lucide-react';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { errorMessage, usePanelAuth } from '../api/client';
import { scanPurchaseBill, useIngredients, useInventoryData, useInventoryReport, useInventoryWrite } from '../api/hooks';
import { useToast } from '@/shared/ui/toast';
import { Badge, Button, Callout, Card, CardHeader, Drawer, EmptyState, Select, Table, TBody, TD, TH, THead, TR, TextField } from '../components/ui';

/** Purchasing (M5b): vendors and what is owed, purchase orders, goods received (with bill scan), reports. */

const UNITS = { g: ['g', 'kg'], ml: ['ml', 'l'], pcs: ['pcs', 'dozen'] };
const PO_STATUS = { draft: ['Draft', 'gray'], sent: ['Sent', 'blue'], partly_received: ['Part received', 'amber'], received: ['Received', 'green'], cancelled: ['Cancelled', 'red'] };
const newRef = () => (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`);
const rupees = (paise) => (paise ? String(paise / 100) : '');
const paise = (text) => Math.round(Number(String(text || '0').replace(/[^\d.]/g, '')) * 100) || 0;

function Lines({ lines, setLines, ingredients }) {
  const byId = new Map(ingredients.map((i) => [i.id, i]));
  const set = (n, patch) => setLines((ls) => ls.map((l, i) => (i === n ? { ...l, ...patch } : l)));
  return (
    <div className="grid gap-2">
      {lines.map((l, n) => {
        const ing = byId.get(l.ingredient_id);
        return (
          <div key={n} className="grid grid-cols-[1fr_80px_80px_100px_auto] items-end gap-2">
            <Select label={n === 0 ? 'Ingredient' : undefined} value={l.ingredient_id || ''} onChange={(e) => set(n, { ingredient_id: e.target.value, unit: UNITS[byId.get(e.target.value)?.base || 'g'][1] })}>
              <option value="">{l.hint ? `Choose for "${l.hint}"` : 'Choose…'}</option>
              {ingredients.filter((i) => i.kind === 'raw' && !i.archived).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </Select>
            <TextField label={n === 0 ? 'Qty' : undefined} value={l.quantity} onChange={(e) => set(n, { quantity: e.target.value })} inputMode="decimal" />
            <Select label={n === 0 ? 'Unit' : undefined} value={l.unit} onChange={(e) => set(n, { unit: e.target.value })}>
              {UNITS[ing?.base || 'g'].map((u) => <option key={u} value={u}>{u}</option>)}
            </Select>
            <TextField label={n === 0 ? 'Amount ₹' : undefined} value={l.amount} onChange={(e) => set(n, { amount: e.target.value })} inputMode="decimal" />
            <Button aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((_, i) => i !== n))}><Trash2 /></Button>
            {l.problems?.length > 0 && <p className="col-span-5 -mt-1 text-[11px] text-tone-amber-fg">{l.problems.join(' · ')}</p>}
          </div>
        );
      })}
      <Button onClick={() => setLines((ls) => [...ls, { ingredient_id: '', quantity: '', unit: 'kg', amount: '' }])}><Plus /> Add line</Button>
    </div>
  );
}

const toBody = (lines) => lines.filter((l) => l.ingredient_id && l.quantity).map((l) => ({ ingredient_id: l.ingredient_id, quantity: String(l.quantity), unit: l.unit, amount_paise: paise(l.amount) }));

// ------------------------------------------------------------------------------------------------ purchases

export function Purchases() {
  const { data: orders } = useInventoryData('/purchase-orders');
  const { data: receipts } = useInventoryData('/receipts');
  const { data: vendors } = useInventoryData('/vendors');
  const write = useInventoryWrite();
  const { toast } = useToast();
  const [newPo, setNewPo] = React.useState(false);
  const [receiving, setReceiving] = React.useState(null); // {po?} or {}
  const vendorName = new Map((vendors ?? []).map((v) => [v.id, v.name]));
  const send = (po) => write.mutate({ path: `/purchase-orders/${po.id}/send` }, {
    onSuccess: (res) => {
      navigator.clipboard?.writeText(res.share_text).catch(() => {});
      toast('Purchase order sent: the message is copied, paste it on WhatsApp', 'success', 3500);
    },
  });
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader title="Purchase orders" description="Order from a vendor, send it, then receive the goods (in one go or in parts)."
          actions={<><Button onClick={() => setReceiving({})}><Truck /> Receive goods</Button><Button variant="primary" onClick={() => setNewPo(true)}><Plus /> New order</Button></>} />
        {(orders ?? []).length === 0 ? <EmptyState icon={<Truck />} title="No purchase orders yet" description="Or record what arrived with Receive goods." /> : (
          <Table><THead><TR><TH>Order</TH><TH>Vendor</TH><TH>Items</TH><TH>Total</TH><TH>Status</TH><TH /></TR></THead><TBody>
            {orders.map((po) => {
              const [label, tone] = PO_STATUS[po.status] || [po.status, 'gray'];
              return (
                <TR key={po.id}>
                  <TD className="font-mono text-xs">{po.po_no}</TD>
                  <TD className="font-semibold">{vendorName.get(po.vendor_id) || '—'}</TD>
                  <TD className="text-xs text-text-muted">{po.lines.map((l) => `${l.name} ${l.received_milli ? `${l.received_text}/` : ''}${l.qty_text}`).join(', ')}</TD>
                  <TD className="tabular-nums">{formatCurrency(po.total_paise)}</TD>
                  <TD><Badge tone={tone}>{label}</Badge></TD>
                  <TD className="whitespace-nowrap text-right">
                    {po.status === 'draft' && <Button size="sm" onClick={() => send(po)}><Send /> Send</Button>}
                    {['sent', 'partly_received'].includes(po.status) && <Button size="sm" className="ml-1" onClick={() => setReceiving({ po })}><CheckCircle2 /> Receive</Button>}
                    {['draft', 'sent', 'partly_received'].includes(po.status) && <Button size="sm" className="ml-1" onClick={() => write.mutate({ path: `/purchase-orders/${po.id}/cancel` })}><XCircle /></Button>}
                  </TD>
                </TR>
              );
            })}
          </TBody></Table>
        )}
      </Card>
      <Card>
        <CardHeader title="Goods received" description="Each delivery with its bill: stock goes up at the price paid and the vendor's balance goes up." />
        {(receipts ?? []).length === 0 ? <p className="px-5 pb-5 text-sm text-text-muted">Nothing received yet.</p> : (
          <Table><THead><TR><TH>Receipt</TH><TH>Vendor</TH><TH>Bill</TH><TH>Items</TH><TH>Total</TH></TR></THead><TBody>
            {receipts.map((g) => (
              <TR key={g.id}>
                <TD className="font-mono text-xs">{g.grn_no}</TD>
                <TD className="font-semibold">{vendorName.get(g.vendor_id) || '—'}</TD>
                <TD className="text-xs">{g.invoice_no || '—'}</TD>
                <TD className="text-xs text-text-muted">{g.lines.map((l) => `${l.name} ${l.qty_text}`).join(', ')}</TD>
                <TD className="tabular-nums">{formatCurrency(g.total_paise)}</TD>
              </TR>
            ))}
          </TBody></Table>
        )}
      </Card>
      <NewPurchaseOrder open={newPo} vendors={vendors ?? []} onClose={() => setNewPo(false)} />
      <ReceiveGoods target={receiving} vendors={vendors ?? []} onClose={() => setReceiving(null)} />
    </div>
  );
}

function NewPurchaseOrder({ open, vendors, onClose }) {
  const { data: ingredients } = useIngredients(open);
  const write = useInventoryWrite('Purchase order saved as a draft');
  const [vendor, setVendor] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [lines, setLines] = React.useState([{ ingredient_id: '', quantity: '', unit: 'kg', amount: '' }]);
  const [ref] = React.useState(newRef);
  const save = () => write.mutate({ path: '/purchase-orders', body: { vendor_id: vendor, lines: toBody(lines), notes, client_ref: ref } }, { onSuccess: onClose });
  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()} wide title="New purchase order" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={write.isPending} disabled={!vendor || !toBody(lines).length} onClick={save}>Save draft</Button></>}>
      <div className="grid gap-4">
        <Select label="Vendor" value={vendor} onChange={(e) => setVendor(e.target.value)}>
          <option value="">Choose…</option>
          {vendors.filter((v) => !v.archived).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </Select>
        <Lines lines={lines} setLines={setLines} ingredients={ingredients ?? []} />
        <TextField label="Notes" optional value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
    </Drawer>
  );
}

function ReceiveGoods({ target, vendors, onClose }) {
  const open = Boolean(target);
  const { data: ingredients } = useIngredients(open);
  const write = useInventoryWrite('Goods received: stock updated');
  const { toast } = useToast();
  const [form, setForm] = React.useState({ vendor: '', invoice_no: '', invoice_date: '', tax: '' });
  const [lines, setLines] = React.useState([]);
  const [ref, setRef] = React.useState(newRef);
  const [scanning, setScanning] = React.useState(false);
  const [notes, setNotes] = React.useState([]);
  const fileRef = React.useRef(null);
  React.useEffect(() => {
    if (!target) return;
    const po = target.po;
    setForm({ vendor: po?.vendor_id || '', invoice_no: '', invoice_date: '', tax: '' });
    setLines(po ? po.lines.filter((l) => l.received_milli < l.qty_milli).map((l) => ({ ingredient_id: l.ingredient_id, quantity: String((l.qty_milli - l.received_milli) / 1000), unit: '', amount: rupees(Math.round(l.amount_paise * (1 - l.received_milli / l.qty_milli))) }))
      : [{ ingredient_id: '', quantity: '', unit: 'kg', amount: '' }]);
    setRef(newRef());
    setNotes([]);
  }, [target]);
  // Lines from a PO are in base units; show them in the ingredient's base unit.
  React.useEffect(() => {
    if (!ingredients) return;
    const byId = new Map(ingredients.map((i) => [i.id, i]));
    setLines((ls) => ls.map((l) => (l.unit ? l : { ...l, unit: byId.get(l.ingredient_id)?.base || 'g' })));
  }, [ingredients]);
  const scan = async (file) => {
    if (!file) return;
    setScanning(true);
    try {
      const draft = await scanPurchaseBill(file);
      setForm((f) => ({ ...f, vendor: draft.vendor_id || f.vendor, invoice_no: draft.invoice_no || '', invoice_date: draft.invoice_date || '', tax: rupees(draft.tax_paise) }));
      setLines(draft.lines.map((l) => ({ ingredient_id: l.ingredient_id || '', quantity: l.quantity ? String(l.quantity) : '', unit: l.unit || 'kg', amount: rupees(l.amount_paise), hint: l.name, problems: l.problems })));
      setNotes([...(draft.notes || []), ...(draft.vendor_name && !draft.vendor_id ? [`Vendor on the bill: ${draft.vendor_name}. Choose or add them.`] : [])]);
      toast('Bill read: check every line against the paper bill before saving', 'success', 3500);
    } catch (err) {
      toast(errorMessage(err), 'danger');
    } finally {
      setScanning(false);
    }
  };
  const save = () => write.mutate({ path: '/receipts', body: {
    vendor_id: form.vendor, po_id: target?.po?.id, invoice_no: form.invoice_no || undefined, invoice_date: form.invoice_date || undefined,
    lines: toBody(lines), tax_paise: paise(form.tax), client_ref: ref } }, { onSuccess: onClose });
  if (!open) return null;
  return (
    <Drawer open onOpenChange={(o) => !o && onClose()} wide title={target.po ? `Receive ${target.po.po_no}` : 'Receive goods'}
      description="What arrived and what the bill says. Stock and the vendor's balance update when you save."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={write.isPending} disabled={!form.vendor || !toBody(lines).length} onClick={save}>Save receipt</Button></>}>
      <div className="grid gap-4">
        <div className="flex items-end gap-2">
          <Select label="Vendor" value={form.vendor} disabled={Boolean(target.po)} onChange={(e) => setForm({ ...form, vendor: e.target.value })}>
            <option value="">Choose…</option>
            {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </Select>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => scan(e.target.files?.[0])} />
          <Button loading={scanning} onClick={() => fileRef.current?.click()}><Camera /> Scan bill photo</Button>
        </div>
        {notes.length > 0 && <Callout tone="amber" title="Check before saving">{notes.join(' ')}</Callout>}
        <div className="grid grid-cols-3 gap-2">
          <TextField label="Bill number" optional value={form.invoice_no} onChange={(e) => setForm({ ...form, invoice_no: e.target.value })} />
          <TextField label="Bill date" optional type="date" value={form.invoice_date} onChange={(e) => setForm({ ...form, invoice_date: e.target.value })} />
          <TextField label="Tax on the bill ₹" optional value={form.tax} onChange={(e) => setForm({ ...form, tax: e.target.value })} inputMode="decimal" />
        </div>
        <Lines lines={lines} setLines={setLines} ingredients={ingredients ?? []} />
      </div>
    </Drawer>
  );
}

// ------------------------------------------------------------------------------------------------ vendors

export function Vendors() {
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const { data: vendors } = useInventoryData('/vendors');
  const write = useInventoryWrite('Vendor added');
  const pay = useInventoryWrite('Payment recorded');
  const [adding, setAdding] = React.useState(false);
  const [form, setForm] = React.useState({ name: '', phone: '', gstin: '' });
  const [paying, setPaying] = React.useState(null);
  const [payForm, setPayForm] = React.useState({ amount: '', method: 'bank', reference: '', ref: '' });
  const owed = (vendors ?? []).reduce((s, v) => s + Math.max(0, v.outstanding_paise), 0);
  return (
    <Card>
      <CardHeader title="Vendors" description={`What you owe in total: ${formatCurrency(owed)}`} actions={<Button variant="primary" onClick={() => setAdding(true)}><Plus /> Add vendor</Button>} />
      {(vendors ?? []).length === 0 ? <EmptyState icon={<Truck />} title="No vendors yet" /> : (
        <Table><THead><TR><TH>Vendor</TH><TH>Phone</TH><TH>GSTIN</TH><TH>You owe</TH><TH /></TR></THead><TBody>
          {vendors.map((v) => (
            <TR key={v.id}>
              <TD className="font-semibold">{v.name}</TD>
              <TD>{v.phone || '—'}</TD>
              <TD className="font-mono text-xs">{v.gstin || '—'}</TD>
              <TD className="tabular-nums">{formatCurrency(v.outstanding_paise)}</TD>
              <TD className="text-right">{isOwner && v.outstanding_paise > 0 && <Button size="sm" onClick={() => { setPaying(v); setPayForm({ amount: rupees(v.outstanding_paise), method: 'bank', reference: '', ref: newRef() }); }}><Wallet /> Pay</Button>}</TD>
            </TR>
          ))}
        </TBody></Table>
      )}
      <Drawer open={adding} onOpenChange={(o) => !o && setAdding(false)} title="Add vendor"
        footer={<><Button onClick={() => setAdding(false)}>Cancel</Button><Button variant="primary" loading={write.isPending} disabled={!form.name.trim()}
          onClick={() => write.mutate({ path: '/vendors', body: { name: form.name, phone: form.phone || undefined, gstin: form.gstin || undefined } }, { onSuccess: () => { setAdding(false); setForm({ name: '', phone: '', gstin: '' }); } })}>Add</Button></>}>
        <div className="grid gap-4">
          <TextField label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <TextField label="Phone" optional value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <TextField label="GSTIN" optional value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} className="font-mono" />
        </div>
      </Drawer>
      <Drawer open={Boolean(paying)} onOpenChange={(o) => !o && setPaying(null)} title={paying ? `Pay ${paying.name}` : 'Pay'}
        footer={<><Button onClick={() => setPaying(null)}>Cancel</Button><Button variant="primary" loading={pay.isPending} disabled={!paise(payForm.amount)}
          onClick={() => pay.mutate({ path: `/vendors/${paying.id}/payments`, body: { amount_paise: paise(payForm.amount), method: payForm.method, reference: payForm.reference || undefined, client_ref: payForm.ref } }, { onSuccess: () => setPaying(null) })}>Record payment</Button></>}>
        <div className="grid gap-4">
          <TextField label="Amount ₹" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} inputMode="decimal" />
          <Select label="Paid by" value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}>
            {['bank', 'upi', 'cash', 'cheque', 'card'].map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}
          </Select>
          <TextField label="Reference" optional value={payForm.reference} onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })} placeholder="UTR / cheque no." />
        </div>
      </Drawer>
    </Card>
  );
}

// ------------------------------------------------------------------------------------------------ extra reports

export function PurchasingReports() {
  const { data: variance } = useInventoryReport('variance', undefined);
  const { data: dead } = useInventoryReport('dead-stock', { days: 14 });
  const { data: bought } = useInventoryReport('purchases', undefined);
  return (
    <>
      <Card>
        <CardHeader title="Count differences today" description="What counts found against what the system expected: a negative value is stock that went missing." />
        {(variance ?? []).length === 0 ? <p className="px-5 pb-5 text-sm text-text-muted">No counts today.</p> : (
          <Table><THead><TR><TH>Ingredient</TH><TH>Difference</TH><TH>Value</TH></TR></THead><TBody>
            {variance.map((r) => <TR key={r.ingredient_id}><TD className="font-semibold">{r.name}</TD><TD>{r.variance_text}</TD><TD className={r.variance_paise < 0 ? 'text-tone-red-fg' : ''}>{formatCurrency(r.variance_paise)}</TD></TR>)}
          </TBody></Table>
        )}
      </Card>
      <Card>
        <CardHeader title="Dead stock" description="In stock, but no order has used it in 14 days: money sitting on the shelf." />
        {(dead ?? []).length === 0 ? <p className="px-5 pb-5 text-sm text-text-muted">Everything in stock is being used.</p> : (
          <Table><THead><TR><TH>Ingredient</TH><TH>In stock</TH><TH>Value</TH></TR></THead><TBody>
            {dead.map((r) => <TR key={r.ingredient_id}><TD className="font-semibold">{r.name}</TD><TD>{r.on_hand_text}</TD><TD>{formatCurrency(r.value_paise)}</TD></TR>)}
          </TBody></Table>
        )}
      </Card>
      <Card>
        <CardHeader title="Bought today, by vendor" />
        {(bought ?? []).length === 0 ? <p className="px-5 pb-5 text-sm text-text-muted">No deliveries today.</p> : (
          <Table><THead><TR><TH>Vendor</TH><TH>Deliveries</TH><TH>Total</TH><TH>Still owed</TH></TR></THead><TBody>
            {bought.map((r) => <TR key={r.vendor_id}><TD className="font-semibold">{r.name}</TD><TD>{r.receipts}</TD><TD>{formatCurrency(r.total_paise)}</TD><TD>{formatCurrency(r.outstanding_paise)}</TD></TR>)}
          </TBody></Table>
        )}
      </Card>
    </>
  );
}

