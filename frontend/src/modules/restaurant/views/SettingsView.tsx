'use client';

import * as React from 'react';
import {
  AlertCircle,
  Bot,
  Building2,
  Check,
  CreditCard,
  Percent,
  Receipt,
  Save,
  ShieldCheck,
  Sparkles,
  Store,
  Wallet,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { cn } from '@/shared/lib/cn';
import { usePanelAuth } from '../api/client';
import { useCafe, useUpdateCafe } from '../api/hooks';
import type { Cafe, UpsellLevel } from '../api/types';
import { OwnerOnly, PageHeader, TextField, Textarea, Toggle } from '../components/ui';

type Form = Pick<
  Cafe,
  | 'name'
  | 'phone'
  | 'address'
  | 'upi_id'
  | 'payment_mode'
  | 'auto_expire_unpaid_minutes'
  | 'upsell_level'
  | 'tax_config'
>;

export function SettingsView() {
  const role = usePanelAuth((s) => s.session?.role);
  const { data: cafe, isLoading } = useCafe();
  if (role === 'staff') return <OwnerOnly />;
  if (isLoading || !cafe) return <Skeleton className="h-96 rounded-2xl" />;
  return <SettingsForm cafe={cafe} />;
}

function SettingsForm({ cafe }: { cafe: Cafe }) {
  const update = useUpdateCafe();
  const [form, setForm] = React.useState<Form>({
    name: cafe.name,
    phone: cafe.phone ?? '',
    address: cafe.address ?? '',
    upi_id: cafe.upi_id,
    payment_mode: cafe.payment_mode,
    auto_expire_unpaid_minutes: cafe.auto_expire_unpaid_minutes,
    upsell_level: cafe.upsell_level,
    tax_config: { ...cafe.tax_config, gstin: cafe.tax_config.gstin ?? '' },
  });
  const [savedSuccess, setSavedSuccess] = React.useState(false);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setTax = (patch: Partial<Form['tax_config']>) => setForm((f) => ({ ...f, tax_config: { ...f.tax_config, ...patch } }));

  const upiValid = /^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(form.upi_id.trim());

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!upiValid) return;
    update.mutate(
      {
        ...form,
        name: form.name.trim(),
        upi_id: form.upi_id.trim(),
        phone: form.phone?.trim() || null,
        address: form.address?.trim() || null,
        tax_config: { ...form.tax_config, gstin: form.tax_config.gstin?.trim() || null },
      },
      {
        onSuccess: () => {
          setSavedSuccess(true);
          setTimeout(() => setSavedSuccess(false), 3000);
        },
      }
    );
  };

  return (
    <>
      <PageHeader
        title="Restaurant Settings"
        subtitle="Configure billing structure, tax rates, payment collection modes, and the AI waiter's upselling behavior."
        actions={
          <Button
            type="submit"
            form="settings-form"
            isLoading={update.isPending}
            disabled={!upiValid}
            className="shadow-sm font-bold"
          >
            {savedSuccess ? (
              <span className="flex items-center gap-1.5 text-emerald-100">
                <Check className="w-4 h-4" /> Changes Saved!
              </span>
            ) : (
              <span className="flex items-center gap-1.5">
                <Save className="w-4 h-4" /> Save Settings
              </span>
            )}
          </Button>
        }
      />

      <form id="settings-form" className="grid gap-6 xl:grid-cols-2 max-w-6xl" onSubmit={handleSave}>
        {/* Section 1: Business Profile */}
        <section className="rounded-2xl border border-border/80 bg-surface p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5 pb-2 border-b border-border/60">
            <div className="p-2 rounded-xl bg-brand-50 text-brand-600">
              <Store className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-text text-base">Restaurant Profile</h3>
              <p className="text-xs text-text-muted">Appears on customer table bills, QR header, and receipts</p>
            </div>
          </div>

          <TextField
            label="Restaurant / Brand Name"
            required
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="e.g. Royal Spice Bistro"
          />

          <TextField
            label="Support Phone Number"
            value={form.phone ?? ''}
            onChange={(e) => set('phone', e.target.value)}
            placeholder="+91 98765 43210"
          />

          <Textarea
            label="Physical Address & Locality"
            rows={2}
            value={form.address ?? ''}
            onChange={(e) => set('address', e.target.value)}
            placeholder="Shop 12, Ground Floor, High Street Mall, Indiranagar"
          />
        </section>

        {/* Section 2: Payments & Collection */}
        <section className="rounded-2xl border border-border/80 bg-surface p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5 pb-2 border-b border-border/60">
            <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-text text-base">Payments & Settlement Workflow</h3>
              <p className="text-xs text-text-muted">Choose when diners settle bills and where UPI payments land</p>
            </div>
          </div>

          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-text-muted mb-2">When do customers pay?</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => set('payment_mode', 'pay_now')}
                className={cn(
                  'rounded-xl border-2 p-3.5 text-left transition-all',
                  form.payment_mode === 'pay_now'
                    ? 'border-brand-500 bg-brand-50/60 shadow-xs'
                    : 'border-border/80 hover:bg-surface-alt'
                )}
              >
                <div className="flex items-center justify-between mb-1">
                  <p className="font-bold text-sm text-text">Pay First (QSR / Fast Food)</p>
                  {form.payment_mode === 'pay_now' && (
                    <span className="w-2 h-2 rounded-full bg-brand-500" />
                  )}
                </div>
                <p className="text-xs text-text-muted leading-relaxed">
                  Customer pays by UPI and enters UTR before food is cooked. Ideal for counter service & cafés.
                </p>
              </button>

              <button
                type="button"
                onClick={() => set('payment_mode', 'pay_after')}
                className={cn(
                  'rounded-xl border-2 p-3.5 text-left transition-all',
                  form.payment_mode === 'pay_after'
                    ? 'border-brand-500 bg-brand-50/60 shadow-xs'
                    : 'border-border/80 hover:bg-surface-alt'
                )}
              >
                <div className="flex items-center justify-between mb-1">
                  <p className="font-bold text-sm text-text">Pay After Eating (Dine-in)</p>
                  {form.payment_mode === 'pay_after' && (
                    <span className="w-2 h-2 rounded-full bg-brand-500" />
                  )}
                </div>
                <p className="text-xs text-text-muted leading-relaxed">
                  Orders route immediately to kitchen. Counter collects Cash, UPI, or Card at the end of the meal.
                </p>
              </button>
            </div>
          </div>

          <div className="pt-2">
            <TextField
              label="Merchant UPI ID (VPA) for Collections"
              required
              value={form.upi_id}
              onChange={(e) => set('upi_id', e.target.value)}
              placeholder="e.g. yourcafe@okhdfcbank"
              hint={
                upiValid ? (
                  <span className="text-emerald-600 font-semibold flex items-center gap-1 mt-1">
                    <Check className="w-3.5 h-3.5" /> Valid UPI ID. Customers get instant one-tap pay link for exact bill amount.
                  </span>
                ) : (
                  <span className="text-rose-600 font-semibold flex items-center gap-1 mt-1">
                    <AlertCircle className="w-3.5 h-3.5" /> Invalid UPI format. Should look like name@bank
                  </span>
                )
              }
            />
          </div>

          {form.payment_mode === 'pay_now' && (
            <TextField
              label="Auto-expire unpaid orders after (minutes)"
              type="number"
              min={5}
              max={120}
              value={form.auto_expire_unpaid_minutes}
              onChange={(e) => set('auto_expire_unpaid_minutes', Number(e.target.value) || 15)}
              hint="Orders abandoned without submitting payment UTR are cancelled automatically after this time."
            />
          )}
        </section>

        {/* Section 3: Tax (GST) & Invoicing */}
        <section className="rounded-2xl border border-border/80 bg-surface p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5 pb-2 border-b border-border/60">
            <div className="p-2 rounded-xl bg-purple-50 text-purple-600">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-text text-base">Taxes (GST) & Surcharges</h3>
              <p className="text-xs text-text-muted">Itemized tax breakdowns added to checkout bills</p>
            </div>
          </div>

          <div className="p-3.5 rounded-xl border border-border/80 bg-surface-alt/40 flex items-center justify-between">
            <div>
              <p className="text-sm font-bold text-text">Charge GST on Dining Bills</p>
              <p className="text-xs text-text-muted">Enable if registered for GST</p>
            </div>
            <Toggle checked={form.tax_config.gst_enabled} onChange={(v) => setTax({ gst_enabled: v })} />
          </div>

          {form.tax_config.gst_enabled && (
            <div className="grid gap-3 sm:grid-cols-2 p-3.5 rounded-xl border border-purple-200/60 bg-purple-50/20">
              <TextField
                label="GST Rate %"
                type="number"
                step="0.5"
                min={0}
                value={form.tax_config.gst_rate_percent}
                onChange={(e) => setTax({ gst_rate_percent: Number(e.target.value) || 0 })}
                hint={`Splits into ${form.tax_config.gst_rate_percent / 2}% CGST + ${form.tax_config.gst_rate_percent / 2}% SGST`}
              />
              <TextField
                label="GSTIN Identification Number"
                value={form.tax_config.gstin ?? ''}
                onChange={(e) => setTax({ gstin: e.target.value.toUpperCase() })}
                placeholder="22AAAAA0000A1Z5"
              />
            </div>
          )}

          <div className="p-3.5 rounded-xl border border-border/80 bg-surface-alt/40 flex items-center justify-between">
            <div>
              <p className="text-sm font-bold text-text">GST Composition Scheme</p>
              <p className="text-xs text-text-muted">For small food businesses paying flat 5% composition tax</p>
            </div>
            <Toggle checked={form.tax_config.is_composition_scheme} onChange={(v) => setTax({ is_composition_scheme: v })} />
          </div>

          <TextField
            label="Service Charge % (0 = No charge)"
            type="number"
            step="0.5"
            min={0}
            max={20}
            value={form.tax_config.service_charge_percent}
            onChange={(e) => setTax({ service_charge_percent: Number(e.target.value) || 0 })}
            hint="Optional restaurant service gratuity added before GST"
          />
        </section>

        {/* Section 4: AI Waiter Intelligence */}
        <section className="rounded-2xl border border-border/80 bg-surface p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5 pb-2 border-b border-border/60">
            <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-text text-base">AI Waiter Upselling Behavior</h3>
              <p className="text-xs text-text-muted">Controls how proactively the AI suggests add-ons and chef specials</p>
            </div>
          </div>

          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-text-muted mb-2">Upsell Recommendation Intensity</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  { id: 'off', label: 'Off', desc: 'Only answers questions' },
                  { id: 'light', label: 'Gentle', desc: 'Subtle side suggestions' },
                  { id: 'normal', label: 'Balanced', desc: 'Standard recommendations' },
                  { id: 'aggressive', label: 'Proactive', desc: 'Max upsell pairings' },
                ] as const
              ).map((lvl) => (
                <button
                  type="button"
                  key={lvl.id}
                  onClick={() => set('upsell_level', lvl.id as UpsellLevel)}
                  className={cn(
                    'p-3 rounded-xl border text-left transition-all',
                    form.upsell_level === lvl.id
                      ? 'border-amber-500 bg-amber-50/60 dark:bg-amber-950/40 shadow-xs'
                      : 'border-border/80 hover:bg-surface-alt'
                  )}
                >
                  <p className="font-bold text-sm text-text capitalize">{lvl.label}</p>
                  <p className="text-[11px] text-text-muted mt-0.5 leading-snug">{lvl.desc}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="p-3.5 rounded-xl border border-amber-200/70 bg-amber-50/40 text-xs text-amber-900 dark:text-amber-300 leading-relaxed">
            <span className="font-bold flex items-center gap-1.5 mb-1">
              <Sparkles className="w-4 h-4 text-amber-600" /> How AI recommendations work:
            </span>
            Dishes marked with <b>Waiter&apos;s Pick</b> in your menu catalog and pairings with verified allergens are prioritized when diners ask &ldquo;What should I order?&rdquo; or add items to their table cart.
          </div>
        </section>
      </form>
    </>
  );
}
