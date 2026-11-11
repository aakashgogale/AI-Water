"use client";
import * as React from "react";
import { cn } from "@/shared/lib/cn";
import { usePanelAuth } from "../api/client";
import { useCafe, useUpdateCafe } from "../api/hooks";
import { CUISINE_GROUPS, OTHER_CUISINE, isListedCuisine } from "@/shared/constants/cuisines";
import { Button, Card, CardHeader, FormSection, OwnerOnly, PageHeader, Select, Skeleton, TextField, Textarea, Toggle } from "../components/ui";

export function SettingsView() {
  const role = usePanelAuth((s) => s.session?.role);
  const { data: cafe, isLoading } = useCafe();
  if (role === "staff") return <OwnerOnly />;
  if (isLoading || !cafe) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-72 rounded-card" />
        <Skeleton className="h-72 rounded-card" />
      </div>
    );
  }
  return <SettingsForm cafe={cafe} />;
}

function formFromCafe(cafe) {
  return {
    name: cafe.name,
    tagline: cafe.tagline ?? "",
    cuisine: cafe.cuisine ?? "",
    phone: cafe.phone ?? "",
    address: cafe.address ?? "",
    city: cafe.city ?? "",
    pincode: cafe.pincode ?? "",
    opening_time: cafe.opening_time ?? "",
    closing_time: cafe.closing_time ?? "",
    upi_id: cafe.upi_id,
    payment_mode: cafe.payment_mode,
    auto_expire_unpaid_minutes: cafe.auto_expire_unpaid_minutes,
    upsell_level: cafe.upsell_level,
    tax_config: { ...cafe.tax_config, gstin: cafe.tax_config.gstin ?? "" },
    feedback_settings: {
      enabled: cafe.feedback_settings?.enabled ?? true,
      google_threshold: cafe.feedback_settings?.google_threshold ?? 4,
      google_review_url: cafe.feedback_settings?.google_review_url ?? "",
    },
  };
}

const OPTIONAL_TEXT = ["tagline", "cuisine", "phone", "address", "city", "pincode", "opening_time", "closing_time"];

/** Trimmed values as the API expects them: empty optional text becomes null. */
function normalise(form) {
  const out = { ...form, name: form.name.trim(), upi_id: form.upi_id.trim() };
  OPTIONAL_TEXT.forEach((k) => {
    out[k] = (form[k] ?? "").trim() || null;
  });
  out.tax_config = { ...form.tax_config, gstin: form.tax_config.gstin?.trim() || null };
  out.feedback_settings = { ...form.feedback_settings, google_review_url: form.feedback_settings.google_review_url.trim() || null };
  return out;
}

/** Only the fields that actually changed, so a save never overwrites settings edited elsewhere. */
function changedFields(form, baseline) {
  const next = normalise(form);
  const prev = normalise(baseline);
  return Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(prev[k])));
}

const PAYMENT_MODES = [
  {
    id: "pay_now",
    label: "Pay first",
    desc: "Diners pay by UPI and submit the UTR before the kitchen starts. Suits counter service and cafés.",
  },
  {
    id: "pay_after",
    label: "Pay after the meal",
    desc: "Orders go straight to the kitchen. Collect cash, UPI or card at the end of the meal.",
  },
];

const UPSELL_LEVELS = [
  { id: "off", label: "Off", desc: "Only answers questions" },
  { id: "light", label: "Light", desc: "One suggestion, after they choose" },
  { id: "normal", label: "Balanced", desc: "Occasional pairings and deals" },
  { id: "aggressive", label: "Proactive", desc: "Suggests pairings whenever it fits" },
];

function SettingsForm({ cafe }) {
  const update = useUpdateCafe();
  const [baseline, setBaseline] = React.useState(() => formFromCafe(cafe));
  const [form, setForm] = React.useState(baseline);
  const [savedAt, setSavedAt] = React.useState(null);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  // A cuisine typed under "Other" (or saved before the list existed) shows as Other with its text.
  const [cuisineOther, setCuisineOther] = React.useState(() => Boolean(cafe.cuisine) && !isListedCuisine(cafe.cuisine));
  const pickCuisine = (value) => {
    setCuisineOther(value === OTHER_CUISINE);
    if (value === OTHER_CUISINE) set("cuisine", isListedCuisine(form.cuisine) ? "" : form.cuisine);
    else set("cuisine", value);
  };
  const setTax = (patch) => setForm((f) => ({ ...f, tax_config: { ...f.tax_config, ...patch } }));
  const setFeedback = (patch) => setForm((f) => ({ ...f, feedback_settings: { ...f.feedback_settings, ...patch } }));
  const reviewUrl = form.feedback_settings.google_review_url.trim();
  const reviewUrlValid = !reviewUrl || /^https://S+$/i.test(reviewUrl);

  const dirty = JSON.stringify(form) !== JSON.stringify(baseline);
  const upiValid = /^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(form.upi_id.trim());
  const nameValid = form.name.trim().length >= 2;

  const handleSave = (e) => {
    e.preventDefault();
    if (!upiValid || !nameValid || !reviewUrlValid) return;
    const patch = changedFields(form, baseline);
    if (!Object.keys(patch).length) return;
    update.mutate(
      patch,
      {
        onSuccess: () => {
          setBaseline(form);
          setSavedAt(Date.now());
        },
      }
    );
  };

  return (
    <form onSubmit={handleSave} className="pb-24">
      <PageHeader
        title="Settings"
        description="How your restaurant appears on bills, how diners pay, tax on bills, guest ratings and how the AI waiter suggests dishes."
        meta={!dirty && savedAt ? <span className="text-xs text-tone-green-fg">Saved</span> : null}
      />

      <div className="max-w-4xl space-y-6">
        <Card>
          <CardHeader title="Restaurant profile" description="Shown on the diner menu, table bills and receipts." />
          <div className="divide-y divide-border px-5">
            <FormSection title="Identity" description="Your name and tagline appear on the diner menu; cuisine describes your food for the platform.">
              <TextField
                label="Restaurant name"
                required
                maxLength={120}
                value={form.name}
                onChange={(e) => set("name", e.target.value)}
                error={!nameValid ? "Enter at least 2 characters." : undefined}
              />
              <TextField
                label="Tagline"
                optional
                maxLength={160}
                value={form.tagline}
                onChange={(e) => set("tagline", e.target.value)}
                placeholder="Wood-fired pizzas and slow coffee"
                hint="Shown under your name on the diner menu."
              />
              <Select label="Cuisine" optional value={cuisineOther ? OTHER_CUISINE : form.cuisine} onChange={(e) => pickCuisine(e.target.value)}>
                <option value="">Not set</option>
                {CUISINE_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.options.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <option value={OTHER_CUISINE}>Other (type your own)</option>
              </Select>
              {cuisineOther && (
                <TextField
                  label="Your cuisine"
                  maxLength={60}
                  value={form.cuisine}
                  onChange={(e) => set("cuisine", e.target.value)}
                  placeholder="e.g. Kashmiri or Naga"
                />
              )}
            </FormSection>
            <FormSection title="Contact and location" description="Printed on bills and used when diners call.">
              <TextField
                label="Support phone"
                optional
                maxLength={20}
                value={form.phone}
                onChange={(e) => set("phone", e.target.value)}
                placeholder="+91 98765 43210"
              />
              <Textarea
                label="Street address and locality"
                optional
                rows={2}
                maxLength={300}
                value={form.address}
                onChange={(e) => set("address", e.target.value)}
                placeholder="Shop 12, High Street, Indiranagar"
              />
              <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
                <TextField label="City" optional maxLength={80} value={form.city} onChange={(e) => set("city", e.target.value)} placeholder="Bengaluru" />
                <TextField
                  label="Pincode"
                  optional
                  inputMode="numeric"
                  maxLength={10}
                  value={form.pincode}
                  onChange={(e) => set("pincode", e.target.value)}
                  placeholder="560038"
                />
              </div>
            </FormSection>
            <FormSection title="Opening hours" description="Shown to diners on the menu.">
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField label="Opens at" optional maxLength={20} value={form.opening_time} onChange={(e) => set("opening_time", e.target.value)} placeholder="10:00 AM" />
                <TextField label="Closes at" optional maxLength={20} value={form.closing_time} onChange={(e) => set("closing_time", e.target.value)} placeholder="11:00 PM" />
              </div>
            </FormSection>
          </div>
        </Card>

        <Card>
          <CardHeader title="Ordering and payments" description="When diners pay and where UPI payments land." />
          <div className="divide-y divide-border px-5">
            <FormSection title="When diners pay">
              <ChoiceGroup name="payment_mode" value={form.payment_mode} onChange={(v) => set("payment_mode", v)} options={PAYMENT_MODES} columns={2} />
            </FormSection>
            <FormSection title="UPI ID" description="Diners get a one-tap payment link for the exact bill amount.">
              <TextField
                label="Merchant UPI ID"
                required
                value={form.upi_id}
                onChange={(e) => set("upi_id", e.target.value)}
                placeholder="yourcafe@okhdfcbank"
                error={!upiValid ? "Use the name@bank format, for example yourcafe@okhdfcbank." : undefined}
                hint="Payments go directly to this account."
              />
            </FormSection>
            {form.payment_mode === "pay_now" && (
              <FormSection title="Unpaid orders" description="Orders with no payment submitted are cancelled after this time.">
                <TextField
                  label="Expire after (minutes)"
                  type="number"
                  min={5}
                  max={120}
                  value={form.auto_expire_unpaid_minutes}
                  onChange={(e) => set("auto_expire_unpaid_minutes", Number(e.target.value) || 15)}
                  className="max-w-[160px]"
                />
              </FormSection>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Tax and service charge" description="Added to bills as itemised lines." />
          <div className="divide-y divide-border px-5">
            <FormSection title="GST" description="Turn on if your restaurant is registered for GST.">
              <ToggleRow label="Charge GST on bills" checked={form.tax_config.gst_enabled} onChange={(v) => setTax({ gst_enabled: v })} />
              {form.tax_config.gst_enabled && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    label="GST rate (%)"
                    type="number"
                    step="0.5"
                    min={0}
                    value={form.tax_config.gst_rate_percent}
                    onChange={(e) => setTax({ gst_rate_percent: Number(e.target.value) || 0 })}
                    hint={`Split as ${form.tax_config.gst_rate_percent / 2}% CGST and ${form.tax_config.gst_rate_percent / 2}% SGST.`}
                  />
                  <TextField
                    label="GSTIN"
                    optional
                    value={form.tax_config.gstin ?? ""}
                    onChange={(e) => setTax({ gstin: e.target.value.toUpperCase() })}
                    placeholder="22AAAAA0000A1Z5"
                    className="font-mono"
                  />
                </div>
              )}
            </FormSection>
            <FormSection title="Composition scheme" description="For small food businesses paying a flat composition tax.">
              <ToggleRow
                label="Registered under the composition scheme"
                checked={form.tax_config.is_composition_scheme}
                onChange={(v) => setTax({ is_composition_scheme: v })}
              />
            </FormSection>
            <FormSection title="Service charge" description="Added before GST. Use 0 for no service charge.">
              <TextField
                label="Service charge (%)"
                type="number"
                step="0.5"
                min={0}
                max={20}
                value={form.tax_config.service_charge_percent}
                onChange={(e) => setTax({ service_charge_percent: Number(e.target.value) || 0 })}
                className="max-w-[160px]"
              />
            </FormSection>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Guest ratings"
            description="Guests rate their meal from their phone once it is served. You see every rating under Guest reviews."
          />
          <div className="divide-y divide-border px-5">
            <FormSection title="Ask for a rating" description="Low ratings (3★ or less) ring the panel at once so you can fix it at the table. Guests never see them.">
              <ToggleRow label="Ask guests to rate their meal" checked={form.feedback_settings.enabled} onChange={(v) => setFeedback({ enabled: v })} />
            </FormSection>
            {form.feedback_settings.enabled && (
              <FormSection
                title="Google reviews"
                description="Happy guests are asked to post the same rating on Google. Unhappy ones are not, so your Google rating only gains."
              >
                <TextField
                  label="Your Google review link"
                  optional
                  maxLength={500}
                  value={form.feedback_settings.google_review_url}
                  onChange={(e) => setFeedback({ google_review_url: e.target.value })}
                  placeholder="https://g.page/r/XXXXXXXX/review"
                  error={!reviewUrlValid ? "Paste the full link, starting with https://" : undefined}
                  hint="In Google Business Profile, open “Ask for reviews” and copy the link."
                />
                <ChoiceGroup
                  name="google_threshold"
                  value={String(form.feedback_settings.google_threshold)}
                  onChange={(v) => setFeedback({ google_threshold: Number(v) })}
                  options={[
                    { id: "4", label: "4★ and 5★", desc: "More guests reach Google" },
                    { id: "5", label: "Only 5★", desc: "Only your happiest guests" },
                  ]}
                  columns={2}
                />
              </FormSection>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="AI waiter" description="How readily the AI waiter suggests extra dishes and deals." />
          <div className="divide-y divide-border px-5">
            <FormSection title="Suggestions" description="The platform can switch suggestions off for every restaurant, which overrides this.">
              <ChoiceGroup name="upsell_level" value={form.upsell_level} onChange={(v) => set("upsell_level", v)} options={UPSELL_LEVELS} columns={2} />
            </FormSection>
          </div>
        </Card>
      </div>

      {dirty && (
        <div className="sticky bottom-4 z-10 mt-6 max-w-4xl">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-surface px-4 py-3 shadow-pop">
            <p className="text-[13px] text-text-muted">You have unsaved changes.</p>
            <div className="flex items-center gap-2">
              <Button onClick={() => setForm(baseline)} disabled={update.isPending}>
                Discard
              </Button>
              <Button type="submit" variant="primary" loading={update.isPending} disabled={!upiValid || !nameValid || !reviewUrlValid}>
                Save changes
              </Button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}

function ToggleRow({ label, checked, onChange }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-md border border-border px-3 py-2.5">
      <span className="text-[13px] text-text">{label}</span>
      <Toggle label={label} checked={checked} onChange={onChange} />
    </label>
  );
}

/** Radio cards for choices that need a sentence of explanation each. */
function ChoiceGroup({ name, value, onChange, options, columns = 2 }) {
  return (
    <div role="radiogroup" aria-label={name} className={cn("grid gap-2", columns === 2 ? "sm:grid-cols-2" : "")}>
      {options.map((o) => {
        const selected = value === o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(o.id)}
            className={cn(
              "flex items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors",
              selected ? "border-text bg-surface ring-1 ring-text" : "border-border hover:border-border-strong hover:bg-surface-alt/50"
            )}
          >
            <span
              className={cn(
                "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                selected ? "border-text" : "border-border-strong"
              )}
            >
              {selected && <span className="size-2 rounded-full bg-text" />}
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-medium text-text">{o.label}</span>
              <span className="mt-0.5 block text-xs leading-5 text-text-muted">{o.desc}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
