'use client';

import * as React from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Percent,
  Plus,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { Skeleton } from '@/shared/ui/skeleton';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { formatDateTimeIST, parseServerDate } from '@/shared/lib/formatTime';
import { usePanelAuth } from '../api/client';
import { useDeleteDeal, useFullMenu, useSaveDeal } from '../api/hooks';
import type { Deal, DealInput } from '../api/types';
import { paiseToRupeesInput, rupeesToPaise } from '../lib/order-flow';
import { Drawer, EmptyState, PageHeader, Select, TextField, Textarea, Toggle } from '../components/ui';

function dealSummary(d: Pick<Deal, 'discount_type' | 'discount_value' | 'max_discount_paise' | 'condition'>) {
  const off = d.discount_type === 'percentage' ? `${d.discount_value}% off` : `${formatCurrency(d.discount_value)} off`;
  const cap = d.discount_type === 'percentage' && d.max_discount_paise ? ` (up to ${formatCurrency(d.max_discount_paise)})` : '';
  const min = d.condition?.min_cart_total_paise ? ` on orders above ${formatCurrency(d.condition.min_cart_total_paise)}` : '';
  return `${off}${cap}${min}`;
}

function isLive(d: Deal, now = Date.now()) {
  const from = parseServerDate(d.valid_from ?? null);
  const until = parseServerDate(d.valid_until ?? null);
  return d.is_active && (!from || from.getTime() <= now) && (!until || until.getTime() >= now);
}

export function DealsView() {
  const { data, isLoading } = useFullMenu();
  const save = useSaveDeal();
  const remove = useDeleteDeal();
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const [editing, setEditing] = React.useState<Deal | 'new' | null>(null);

  const deals = data?.deals ?? [];
  const activeDeals = deals.filter((d) => isLive(d));

  return (
    <>
      <PageHeader
        title="Promotions & Deals"
        subtitle={
          <span className="flex items-center gap-2">
            Discount vouchers and coupon codes. Diners can apply them during QR checkout or ask the AI waiter.
            {activeDeals.length > 0 && (
              <span className="inline-flex items-center gap-1 font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md text-xs border border-emerald-200">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                {activeDeals.length} active now
              </span>
            )}
          </span>
        }
        actions={
          <Button size="sm" onClick={() => setEditing('new')} className="shadow-xs font-semibold">
            <Plus className="w-4 h-4 mr-1.5" /> Create Offer
          </Button>
        }
      />

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-44 rounded-2xl" />
          ))}
        </div>
      ) : deals.length === 0 ? (
        <div className="py-16 bg-surface rounded-2xl border border-border/80 shadow-xs">
          <EmptyState
            icon={<Tag className="w-12 h-12 text-brand-500" />}
            title="No promotional offers yet"
            body="Create coupons like FIRST50, CHAI10, or FESTIVE20 to incentivize larger diner orders."
            action={
              <Button size="sm" onClick={() => setEditing('new')} className="mt-2 font-semibold">
                <Plus className="w-4 h-4 mr-1.5" /> Create First Coupon
              </Button>
            }
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {deals.map((d) => {
            const live = isLive(d);
            return (
              <div
                key={d.id}
                className={cn(
                  'relative rounded-2xl border bg-surface p-5 shadow-xs transition-all flex flex-col justify-between',
                  live ? 'border-brand-300 dark:border-brand-800' : 'border-border/80 opacity-80'
                )}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <div className="px-3 py-1.5 rounded-xl border-2 border-dashed border-brand-500/60 bg-brand-50/50 dark:bg-brand-950/40 font-mono text-base font-black tracking-wider text-brand-700 dark:text-brand-300">
                        {d.code}
                      </div>
                      {live && (
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" title="Live & redeemable" />
                      )}
                    </div>
                    <Toggle
                      checked={d.is_active}
                      onChange={(v) => save.mutate({ id: d.id, data: { is_active: v } })}
                    />
                  </div>

                  <h3 className="font-bold text-text text-base mt-3">{d.title}</h3>
                  <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {dealSummary(d)}
                  </p>

                  {d.description && (
                    <p className="text-xs text-text-muted mt-2 line-clamp-2 leading-relaxed">
                      {d.description}
                    </p>
                  )}

                  {(d.valid_from || d.valid_until) && (
                    <div className="mt-3 flex items-center gap-1.5 text-[11px] text-text-muted">
                      <Clock className="w-3.5 h-3.5" />
                      <span>
                        {d.valid_from ? `From ${formatDateTimeIST(d.valid_from)}` : ''}{' '}
                        {d.valid_until ? `until ${formatDateTimeIST(d.valid_until)}` : ''}
                      </span>
                    </div>
                  )}
                </div>

                <div className="mt-5 pt-3 border-t border-border/60 flex items-center justify-between">
                  {live ? (
                    <Badge variant="success" dot className="text-xs font-bold">
                      Live for Diners
                    </Badge>
                  ) : (
                    <Badge variant="neutral" className="text-xs">
                      Paused / Inactive
                    </Badge>
                  )}

                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="text-xs font-bold h-8"
                      onClick={() => setEditing(d)}
                    >
                      Edit Details
                    </Button>
                    {isOwner && (
                      <Button
                        size="sm"
                        variant="tertiary"
                        aria-label="Delete offer"
                        className="h-8 w-8 p-0"
                        onClick={() =>
                          window.confirm(`Delete coupon "${d.code}"? Customers will no longer be able to use it.`) &&
                          remove.mutate(d.id)
                        }
                      >
                        <Trash2 className="w-4 h-4 text-rose-500" />
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editing && <DealEditor deal={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function toLocalInput(value?: string | null) {
  const d = parseServerDate(value ?? null);
  if (!d) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function DealEditor({ deal, onClose }: { deal: Deal | null; onClose: () => void }) {
  const save = useSaveDeal();
  const [form, setForm] = React.useState({
    title: deal?.title ?? '',
    description: deal?.description ?? '',
    code: deal?.code ?? '',
    discount_type: deal?.discount_type ?? ('percentage' as DealInput['discount_type']),
    value: deal ? (deal.discount_type === 'percentage' ? String(deal.discount_value) : paiseToRupeesInput(deal.discount_value)) : '',
    max: paiseToRupeesInput(deal?.max_discount_paise),
    min: paiseToRupeesInput(deal?.condition?.min_cart_total_paise),
    from: toLocalInput(deal?.valid_from),
    until: toLocalInput(deal?.valid_until),
    is_active: deal?.is_active ?? true,
  });
  const set = (k: keyof typeof form, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const pct = form.discount_type === 'percentage';
    const data: DealInput = {
      title: form.title.trim(),
      description: form.description.trim(),
      code: form.code.trim().toUpperCase(),
      discount_type: form.discount_type as DealInput['discount_type'],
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
      title={deal ? `Edit Coupon "${deal.code}"` : 'Create New Promotional Offer'}
      description="Customers apply this discount code in their cart or ask the AI waiter for recommendations."
      footer={
        <Button type="submit" form="deal-form" fullWidth isLoading={save.isPending} className="font-bold shadow-sm">
          {deal ? 'Save Coupon Changes' : 'Launch Offer'}
        </Button>
      }
    >
      <form id="deal-form" onSubmit={submit} className="space-y-4">
        <TextField
          label="Coupon Code"
          required
          value={form.code}
          onChange={(e) => set('code', e.target.value.toUpperCase())}
          placeholder="e.g. MONSOON20"
        />

        <TextField
          label="Headline Title"
          required
          value={form.title}
          onChange={(e) => set('title', e.target.value)}
          placeholder="e.g. 20% Off on All Hot Beverages"
        />

        <Textarea
          label="Description / Terms"
          rows={2}
          value={form.description}
          onChange={(e) => set('description', e.target.value)}
          placeholder="Valid on dining orders above ₹300."
        />

        <div className="grid grid-cols-2 gap-3">
          <Select label="Discount Type" value={form.discount_type} onChange={(e) => set('discount_type', e.target.value)}>
            <option value="percentage">Percentage Off (%)</option>
            <option value="flat_paise">Flat Rupee Off (₹)</option>
          </Select>
          <TextField
            label={form.discount_type === 'percentage' ? 'Percentage %' : 'Flat Amount (₹)'}
            required
            inputMode="decimal"
            value={form.value}
            onChange={(e) => set('value', e.target.value)}
            placeholder={form.discount_type === 'percentage' ? '20' : '100'}
          />
        </div>

        {form.discount_type === 'percentage' && (
          <TextField
            label="Maximum Discount Cap (₹, optional)"
            inputMode="decimal"
            value={form.max}
            onChange={(e) => set('max', e.target.value)}
            placeholder="e.g. 150"
            hint="Limits max savings per order"
          />
        )}

        <TextField
          label="Minimum Order Subtotal (₹, optional)"
          inputMode="decimal"
          value={form.min}
          onChange={(e) => set('min', e.target.value)}
          placeholder="e.g. 400"
          hint="Cart must reach this amount before discount applies"
        />

        <div className="grid grid-cols-2 gap-3">
          <TextField label="Valid From" type="datetime-local" value={form.from} onChange={(e) => set('from', e.target.value)} />
          <TextField label="Valid Until" type="datetime-local" value={form.until} onChange={(e) => set('until', e.target.value)} />
        </div>

        <div className="p-3.5 rounded-xl border border-border/80 bg-surface-alt/40 flex items-center justify-between">
          <div>
            <p className="text-sm font-bold text-text">Offer Active</p>
            <p className="text-xs text-text-muted">Customers can apply this coupon immediately</p>
          </div>
          <Toggle checked={form.is_active} onChange={(v) => set('is_active', v)} />
        </div>
      </form>
    </Drawer>
  );
}
