'use client';

import * as React from 'react';
import { Banknote, CheckCircle2, CreditCard, Minus, Plus, Smartphone, Trash2, TriangleAlert } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { useClearTable, useSettleTable, useTableBill } from '../api/hooks';
import { Badge, Button, Callout, Drawer, Input, OrderStatusBadge, Segmented, Skeleton } from '../components/ui';
import { WhatsAppBillButton } from '../components/WhatsAppBillButton';
import { PrintTableBillButton } from '../components/PrintBillButton';

const METHODS = [
  { value: 'cash', label: 'Cash', icon: Banknote },
  { value: 'manual_upi', label: 'UPI', icon: Smartphone },
  { value: 'card', label: 'Card', icon: CreditCard },
];
const MODES = [
  { value: 'one', label: 'One payment' },
  { value: 'equal', label: 'Equal' },
  { value: 'dish', label: 'By dish' },
  { value: 'custom', label: 'Custom' },
];
const LETTERS = 'ABCDEFGH';

const rupeesText = (paise) => (paise / 100).toFixed(2).replace(/\.00$/, '');
const toPaise = (text) => {
  const n = Number(String(text).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

/** n equal parts of `total` paise that add up exactly (the first parts take the leftover paise). */
function equalParts(total, n) {
  const base = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => base + (i < total - base * n ? 1 : 0));
}

function MethodPicker({ value, onChange }) {
  return <Segmented size="sm" value={value} onChange={onChange} options={METHODS} label="Payment method" />;
}

/**
 * The table's bill: every open order as one total, paid in one go or split between guests
 * (equal shares, by dish, or any amounts), each part by cash, UPI or card.
 */
export function TableBillDrawer({ number, onClose }) {
  const { data: bill, isLoading } = useTableBill(number);
  const settle = useSettleTable();
  const clear = useClearTable();

  const [mode, setMode] = React.useState('one');
  const [oneMethod, setOneMethod] = React.useState('cash');
  const [oneUtr, setOneUtr] = React.useState('');
  const [people, setPeople] = React.useState(2);
  const [methods, setMethods] = React.useState({}); // person index -> method
  const [assign, setAssign] = React.useState({}); // line key -> person index
  const [custom, setCustom] = React.useState([{ label: 'Guest 1', amount: '', method: 'cash' }]);

  const due = bill?.due_paise ?? 0;
  const methodOf = (i) => methods[i] ?? 'cash';

  // ------------------------------------------------------------------ what each guest pays
  let parts = [];
  let problem = '';
  if (mode === 'one') {
    parts = [{ label: null, amount_paise: due, method: oneMethod, utr: oneMethod === 'manual_upi' ? oneUtr.trim() || undefined : undefined }];
  } else if (mode === 'equal') {
    parts = equalParts(due, people).map((amount, i) => ({ label: `Guest ${i + 1}`, amount_paise: amount, method: methodOf(i) }));
  } else if (mode === 'dish') {
    const totals = Array.from({ length: people }, () => 0);
    let unassigned = 0;
    (bill?.lines ?? []).forEach((l) => {
      const who = assign[l.key];
      if (who == null || who >= people) unassigned += 1;
      else totals[who] += l.share_paise;
    });
    if (unassigned) problem = `Choose who pays for ${unassigned} more dish${unassigned === 1 ? '' : 'es'}`;
    parts = totals.map((amount, i) => ({ label: `Guest ${LETTERS[i]}`, amount_paise: amount, method: methodOf(i) })).filter((p) => p.amount_paise > 0);
  } else {
    parts = custom.map((c) => ({ label: c.label.trim() || null, amount_paise: toPaise(c.amount), method: c.method })).filter((p) => p.amount_paise > 0);
  }
  const sum = parts.reduce((s, p) => s + p.amount_paise, 0);
  if (!problem && due > 0 && sum !== due) {
    problem = sum < due ? `${formatCurrency(due - sum)} still to assign` : `${formatCurrency(sum - due)} more than the bill`;
  }

  const record = () => {
    if (problem || !parts.length) return;
    settle.mutate({ number, payments: parts.map((p) => ({ method: p.method, amount_paise: p.amount_paise, utr: p.utr, label: p.label || undefined })) });
  };

  const paidUp = bill && bill.orders.length > 0 && due === 0;

  return (
    <Drawer
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title={`Bill · Table ${number}`}
      description={bill ? `${bill.orders.length} order${bill.orders.length === 1 ? '' : 's'} at this table` : undefined}
      footer={
        paidUp ? (
          <>
            <PrintTableBillButton number={number} className="w-full sm:w-auto sm:mr-auto" />
            <Button onClick={onClose} className="flex-1 sm:flex-initial">Close</Button>
            <Button variant="primary" loading={clear.isPending} disabled={bill.not_served > 0} onClick={() => clear.mutate(number, { onSuccess: onClose })} className="flex-1 sm:flex-initial">
              <CheckCircle2 /> Guests left · free the table
            </Button>
          </>
        ) : due > 0 ? (
          <>
            <PrintTableBillButton number={number} />
            <span className={cn('order-first w-full text-xs sm:order-none sm:w-auto sm:mr-auto sm:text-[13px]', problem ? 'text-tone-amber-fg' : 'text-text-muted')}>{problem || 'Adds up to the bill'}</span>
            <WhatsAppBillButton tableNumber={number} size="md" />
            <Button variant="primary" loading={settle.isPending} disabled={Boolean(problem) || bill?.waiting_verification?.length > 0} onClick={record}>
              Record {formatCurrency(sum)}
            </Button>
          </>
        ) : null
      }
    >
      {isLoading || !bill ? (
        <div className="space-y-3">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-48 rounded-xl" />
        </div>
      ) : bill.orders.length === 0 ? (
        <p className="py-10 text-center text-[13px] text-text-muted">Nothing open at this table.</p>
      ) : (
        <div className="space-y-5">
          {/* orders + totals */}
          <section className="rounded-xl border border-border/80">
            <ul className="divide-y divide-border/70">
              {bill.orders.map((o) => (
                <li key={o.id} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                  <span className="font-mono text-xs text-text-muted">{o.order_no}</span>
                  <OrderStatusBadge status={o.order_status} />
                  <span className="min-w-0 flex-1 truncate text-text-muted">{o.customer_name}</span>
                  {o.paid && <Badge tone="green">Paid</Badge>}
                  <span className="font-semibold tabular-nums text-text">{formatCurrency(o.total_paise)}</span>
                </li>
              ))}
            </ul>
            <dl className="space-y-1 border-t border-border/80 bg-surface-alt/40 px-4 py-3 text-[13px]">
              <Row label="Subtotal" value={bill.subtotal_paise} />
              {bill.discount_paise > 0 && <Row label="Discount" value={-bill.discount_paise} />}
              {bill.tax_paise > 0 && <Row label="GST" value={bill.tax_paise} />}
              {bill.service_charge_paise > 0 && <Row label="Service charge" value={bill.service_charge_paise} />}
              {bill.paid_paise > 0 && <Row label="Already paid" value={-bill.paid_paise} />}
              <div className="flex items-center justify-between border-t border-border/70 pt-1.5 text-[16px] font-bold text-text">
                <dt>Due</dt>
                <dd className="tabular-nums">{formatCurrency(due)}</dd>
              </div>
            </dl>
          </section>

          {bill.waiting_verification?.length > 0 && (
            <Callout tone="amber" icon={<TriangleAlert />} title="A UPI payment is waiting">
              Approve or reject the UPI reference on {bill.waiting_verification.join(', ')} (Payments page) before taking the rest.
            </Callout>
          )}

          {paidUp ? (
            <Callout tone="green" icon={<CheckCircle2 />} title="Paid in full">
              {bill.not_served > 0
                ? `${bill.not_served} order${bill.not_served === 1 ? ' is' : 's are'} still with the kitchen. Free the table once everything is served.`
                : 'When the guests leave, free the table so it shows as available.'}
            </Callout>
          ) : (
            <section>
              <Segmented value={mode} onChange={setMode} options={MODES} label="How to pay" className="mb-4 flex w-full [&>button]:flex-1 [&>button]:justify-center" />

              {mode === 'one' && (
                <div className="space-y-3">
                  <MethodPicker value={oneMethod} onChange={setOneMethod} />
                  {oneMethod === 'manual_upi' && (
                    <Input value={oneUtr} onChange={(e) => setOneUtr(e.target.value.replace(/\s/g, ''))} placeholder="UTR (optional)" maxLength={22} />
                  )}
                </div>
              )}

              {(mode === 'equal' || mode === 'dish') && (
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-[13px] font-medium text-text">Guests paying</span>
                  <div className="flex items-center gap-1 rounded-full bg-surface-alt p-0.5">
                    <button type="button" className="flex size-7 items-center justify-center rounded-full hover:bg-surface" onClick={() => setPeople((p) => Math.max(2, p - 1))} aria-label="Fewer guests">
                      <Minus className="size-3.5" />
                    </button>
                    <span className="w-6 text-center text-[14px] font-bold tabular-nums">{people}</span>
                    <button
                      type="button"
                      className="flex size-7 items-center justify-center rounded-full hover:bg-surface"
                      onClick={() => setPeople((p) => Math.min(mode === 'dish' ? LETTERS.length : 20, p + 1))}
                      aria-label="More guests"
                    >
                      <Plus className="size-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {mode === 'dish' && (
                <ul className="mb-4 space-y-1.5">
                  {bill.lines.map((l) => (
                    <li key={l.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 px-3 py-2">
                      <span className="min-w-0 flex-1 text-[13px] text-text">
                        {l.quantity}× {l.name}
                        {l.variant_name ? ` (${l.variant_name})` : ''}
                        <span className="ml-1.5 text-xs tabular-nums text-text-muted">{formatCurrency(l.share_paise)}</span>
                      </span>
                      <span className="flex gap-1">
                        {Array.from({ length: people }, (_, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setAssign((a) => ({ ...a, [l.key]: i }))}
                            className={cn(
                              'size-7 rounded-full text-[12px] font-bold transition-colors',
                              assign[l.key] === i ? 'bg-accent text-accent-fg' : 'bg-surface-alt text-text-muted hover:text-text'
                            )}
                            aria-label={`Guest ${LETTERS[i]} pays for ${l.name}`}
                          >
                            {LETTERS[i]}
                          </button>
                        ))}
                      </span>
                    </li>
                  ))}
                  <p className="pt-1 text-[11px] text-text-subtle">Each dish’s amount includes its share of tax, service charge and discount.</p>
                </ul>
              )}

              {(mode === 'equal' || mode === 'dish') && (
                <ul className="space-y-1.5">
                  {parts.map((p, i) => (
                    <li key={p.label} className="flex items-center gap-3 rounded-lg bg-surface-alt/50 px-3 py-2">
                      <span className="w-16 text-[13px] font-semibold text-text">{p.label}</span>
                      <span className="flex-1 text-[15px] font-bold tabular-nums text-text">{formatCurrency(p.amount_paise)}</span>
                      <MethodPicker value={p.method} onChange={(m) => setMethods((x) => ({ ...x, [mode === 'dish' ? LETTERS.indexOf(p.label.slice(-1)) : i]: m }))} />
                    </li>
                  ))}
                </ul>
              )}

              {mode === 'custom' && (
                <div className="space-y-2">
                  {custom.map((c, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <Input value={c.label} onChange={(e) => setCustom((rows) => rows.map((r, j) => (j === i ? { ...r, label: e.target.value } : r)))} className="w-28" aria-label="Who pays" />
                      <Input
                        value={c.amount}
                        onChange={(e) => setCustom((rows) => rows.map((r, j) => (j === i ? { ...r, amount: e.target.value } : r)))}
                        placeholder="₹ amount"
                        inputMode="decimal"
                        className="w-28 text-right tabular-nums"
                        aria-label="Amount"
                      />
                      <MethodPicker value={c.method} onChange={(m) => setCustom((rows) => rows.map((r, j) => (j === i ? { ...r, method: m } : r)))} />
                      {custom.length > 1 && (
                        <button type="button" onClick={() => setCustom((rows) => rows.filter((_, j) => j !== i))} className="text-text-subtle hover:text-tone-red-fg" aria-label="Remove">
                          <Trash2 className="size-4" />
                        </button>
                      )}
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => setCustom((rows) => [...rows, { label: `Guest ${rows.length + 1}`, amount: '', method: 'cash' }])}>
                      <Plus /> Add payer
                    </Button>
                    {sum < due && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setCustom((rows) => {
                            const last = rows.length - 1;
                            return rows.map((r, j) => (j === last ? { ...r, amount: rupeesText(toPaise(r.amount) + due - sum) } : r));
                          })
                        }
                      >
                        Put the rest on the last payer
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </Drawer>
  );
}

function Row({ label, value }) {
  return (
    <div className="flex items-center justify-between text-text-muted">
      <dt>{label}</dt>
      <dd className="tabular-nums">{value < 0 ? `−${formatCurrency(-value)}` : formatCurrency(value)}</dd>
    </div>
  );
}

export default TableBillDrawer;
