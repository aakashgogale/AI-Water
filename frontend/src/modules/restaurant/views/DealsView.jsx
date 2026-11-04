'use client';

import * as React from 'react';
import { Pencil, Plus, Tag, Trash2 } from 'lucide-react';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { formatDateTimeIST, parseServerDate } from '@/shared/lib/formatTime';
import { usePanelAuth } from '../api/client';
import { useDeleteDeal, useFullMenu, useSaveDeal } from '../api/hooks';
import { paiseToRupeesInput, rupeesToPaise } from '../lib/order-flow';
import {
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  IconButton,
  PageHeader,
  Select,
  Skeleton,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  TextField,
  Textarea,
  Toggle,
} from '../components/ui';

function discountLabel(d) {
  const off = d.discount_type === 'percentage' ? `${d.discount_value}% off` : `${formatCurrency(d.discount_value)} off`;
  const cap = d.discount_type === 'percentage' && d.max_discount_paise ? ` · up to ${formatCurrency(d.max_discount_paise)}` : '';
  return `${off}${cap}`;
}

/** Where a deal stands right now: off, scheduled, live or expired. */
function dealState(d, now = Date.now()) {
  if (!d.is_active) return { label: 'Off', tone: 'gray' };
  const from = parseServerDate(d.valid_from ?? null);
  const until = parseServerDate(d.valid_until ?? null);
  if (from && from.getTime() > now) return { label: 'Scheduled', tone: 'gray' };
  if (until && until.getTime() < now) return { label: 'Expired', tone: 'gray' };
  return { label: 'Live', tone: 'green' };
}

function validityLabel(d) {
  if (!d.valid_from && !d.valid_until) return 'No end date';
  if (d.valid_from && d.valid_until) return `${formatDateTimeIST(d.valid_from)} – ${formatDateTimeIST(d.valid_until)}`;
  if (d.valid_from) return `From ${formatDateTimeIST(d.valid_from)}`;
  return `Until ${formatDateTimeIST(d.valid_until)}`;
}

export function DealsView() {
  const { data, isLoading } = useFullMenu();
  const save = useSaveDeal();
  const remove = useDeleteDeal();
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const [editing, setEditing] = React.useState(null);
  const deals = data?.deals ?? [];
  const liveCount = deals.filter((d) => dealState(d).label === 'Live').length;

  return (
    <div>
      <PageHeader
        title="Deals"
        description="Coupon codes diners can apply at checkout or ask the AI waiter about."
        meta={liveCount > 0 ? <Badge tone="green" dot>{liveCount} live</Badge> : null}
        actions={
          <Button variant="primary" onClick={() => setEditing('new')}>
            <Plus />
            Create deal
          </Button>
        }
      />

      {isLoading ? (
        <Skeleton className="h-64 rounded-card" />
      ) : deals.length === 0 ? (
        <EmptyState
          icon={<Tag />}
          title="No deals yet"
          description="Create a code like FIRST50 or CHAI10 to reward larger orders."
          action={
            <Button variant="primary" onClick={() => setEditing('new')}>
              <Plus />
              Create deal
            </Button>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <THead>
              <tr>
                <TH>Code</TH>
                <TH>Deal</TH>
                <TH className="hidden md:table-cell">Discount</TH>
                <TH align="right" className="hidden sm:table-cell">Min. order</TH>
                <TH className="hidden lg:table-cell">Validity</TH>
                <TH>Status</TH>
                <TH>Active</TH>
                <TH align="right">
                  <span className="sr-only">Actions</span>
                </TH>
              </tr>
            </THead>
            <TBody>
              {deals.map((d) => {
                const state = dealState(d);
                return (
                  <TR key={d.id}>
                    <TD>
                      <span className="font-mono text-xs font-medium text-text">{d.code}</span>
                    </TD>
                    <TD>
                      <p className="min-w-[160px] text-[13px] font-medium text-text">{d.title}</p>
                      {d.description && <p className="max-w-xs truncate text-xs text-text-muted">{d.description}</p>}
                      <p className="text-xs text-text-muted md:hidden">{discountLabel(d)}</p>
                    </TD>
                    <TD className="hidden whitespace-nowrap text-[13px] md:table-cell">{discountLabel(d)}</TD>
                    <TD align="right" className="hidden whitespace-nowrap text-[13px] sm:table-cell">
                      {d.condition?.min_cart_total_paise ? formatCurrency(d.condition.min_cart_total_paise) : '—'}
                    </TD>
                    <TD className="hidden whitespace-nowrap text-xs text-text-muted lg:table-cell">{validityLabel(d)}</TD>
                    <TD>
                      <Badge tone={state.tone} dot>
                        {state.label}
                      </Badge>
                    </TD>
                    <TD>
                      <Toggle
                        size="sm"
                        label={d.is_active ? `Turn off ${d.code}` : `Turn on ${d.code}`}
                        checked={d.is_active}
                        onChange={(v) => save.mutate({ id: d.id, data: { is_active: v } })}
                      />
                    </TD>
                    <TD align="right">
                      <div className="flex items-center justify-end gap-0.5">
                        <IconButton label={`Edit ${d.code}`} size="icon-sm" onClick={() => setEditing(d)}>
                          <Pencil />
                        </IconButton>
                        {isOwner && (
                          <IconButton
                            label={`Delete ${d.code}`}
                            size="icon-sm"
                            variant="danger-ghost"
                            onClick={() =>
                              window.confirm(`Delete coupon "${d.code}"? Customers will no longer be able to use it.`) && remove.mutate(d.id)
                            }
                          >
                            <Trash2 />
                          </IconButton>
                        )}
                      </div>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </Card>
      )}

      {editing && <DealEditor deal={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function toLocalInput(value) {
  const d = parseServerDate(value ?? null);
  if (!d) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function DealEditor({ deal, onClose }) {
  const save = useSaveDeal();
  const [form, setForm] = React.useState({
    title: deal?.title ?? '',
    description: deal?.description ?? '',
    code: deal?.code ?? '',
    discount_type: deal?.discount_type ?? 'percentage',
    value: deal ? (deal.discount_type === 'percentage' ? String(deal.discount_value) : paiseToRupeesInput(deal.discount_value)) : '',
    max: paiseToRupeesInput(deal?.max_discount_paise),
    min: paiseToRupeesInput(deal?.condition?.min_cart_total_paise),
    from: toLocalInput(deal?.valid_from),
    until: toLocalInput(deal?.valid_until),
    is_active: deal?.is_active ?? true,
  });
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const pct = form.discount_type === 'percentage';

  const submit = (e) => {
    e.preventDefault();
    const data = {
      title: form.title.trim(),
      description: form.description.trim(),
      code: form.code.trim().toUpperCase(),
      discount_type: form.discount_type,
      discount_value: pct ? Math.min(100, Math.max(0, Math.round(Number(form.value) || 0))) : rupeesToPaise(form.value),
      max_discount_paise: pct && form.max ? rupeesToPaise(form.max) : null,
      condition: { min_cart_total_paise: rupeesToPaise(form.min), required_item_ids: deal?.condition?.required_item_ids ?? [] },
      is_active: form.is_active,
      valid_from: form.from ? new Date(form.from).toISOString() : null,
      valid_until: form.until ? new Date(form.until).toISOString() : null,
    };
    save.mutate({ id: deal?.id, data }, { onSuccess: onClose });
  };

  return (
    <Drawer
      open
      onOpenChange={(o) => !o && onClose()}
      title={deal ? `Edit ${deal.code}` : 'Create deal'}
      description="Diners enter the code in their cart, or the AI waiter suggests it."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form="deal-form" variant="primary" loading={save.isPending}>
            {deal ? 'Save changes' : 'Create deal'}
          </Button>
        </>
      }
    >
      <form id="deal-form" onSubmit={submit} className="space-y-4">
        <TextField
          label="Code"
          required
          value={form.code}
          onChange={(e) => set('code', e.target.value.toUpperCase())}
          placeholder="MONSOON20"
          className="font-mono"
        />
        <TextField label="Title" required value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="20% off hot beverages" />
        <Textarea
          label="Terms"
          optional
          rows={2}
          value={form.description}
          onChange={(e) => set('description', e.target.value)}
          placeholder="Valid on dine-in orders above ₹300."
        />
        <div className="grid grid-cols-2 gap-3">
          <Select label="Discount type" value={form.discount_type} onChange={(e) => set('discount_type', e.target.value)}>
            <option value="percentage">Percentage</option>
            <option value="flat_paise">Flat amount</option>
          </Select>
          <TextField
            label={pct ? 'Percent off' : 'Amount off (₹)'}
            required
            inputMode="decimal"
            value={form.value}
            onChange={(e) => set('value', e.target.value)}
            placeholder={pct ? '20' : '100'}
          />
        </div>
        {pct && (
          <TextField
            label="Maximum discount (₹)"
            optional
            inputMode="decimal"
            value={form.max}
            onChange={(e) => set('max', e.target.value)}
            placeholder="150"
            hint="Caps the saving on a single order."
          />
        )}
        <TextField
          label="Minimum order (₹)"
          optional
          inputMode="decimal"
          value={form.min}
          onChange={(e) => set('min', e.target.value)}
          placeholder="400"
          hint="The cart subtotal must reach this before the discount applies."
        />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Starts" optional type="datetime-local" value={form.from} onChange={(e) => set('from', e.target.value)} />
          <TextField label="Ends" optional type="datetime-local" value={form.until} onChange={(e) => set('until', e.target.value)} />
        </div>
        <div className="flex items-center justify-between gap-4 rounded-lg border border-border px-3 py-2.5">
          <div>
            <p className="text-[13px] font-medium text-text">Active</p>
            <p className="mt-0.5 text-xs text-text-muted">Diners can use the code within its dates.</p>
          </div>
          <Toggle label="Deal active" checked={form.is_active} onChange={(v) => set('is_active', v)} />
        </div>
      </form>
    </Drawer>
  );
}

export default DealsView;
