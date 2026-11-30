"use client";
import * as React from "react";
import { cn } from "@/shared/lib/cn";
import { usePanelAuth } from "../api/client";
import { useCafe, usePaymentGateway, useUpdateCafe } from "../api/hooks";
import { OnlinePaymentsSection } from "../components/OnlinePaymentsSection";
import { CUISINE_GROUPS, OTHER_CUISINE, isListedCuisine } from "@/shared/constants/cuisines";
import { Button, Callout, Card, CardHeader, FormSection, OwnerOnly, PageHeader, Select, Skeleton, TextField, Textarea, Toggle } from "../components/ui";
import { MERCHANT_UPI_SOURCES, looksPersonalUpi } from "@/shared/lib/upi";
import { ImageInput } from "./StorefrontDesignerView";
import { UpgradeAction, usePlan } from "../components/PlanGate";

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
    // One logo for the restaurant (also the storefront's): older ones may only have the storefront logo.
    logo_url: cafe.logo_url ?? cafe.storefront?.logo_url ?? null,
    tagline: cafe.tagline ?? "",
    cuisine: cafe.cuisine ?? "",
    food_type: cafe.food_type ?? "both",
    phone: cafe.phone ?? "",
    address: cafe.address ?? "",
    city: cafe.city ?? "",
    pincode: cafe.pincode ?? "",
    ordering_hours: {
      enabled: cafe.ordering_hours?.enabled ?? false,
      // Before hours were enforced they were free text ("10:00 AM"); start from that when nothing is set yet.
      open: cafe.ordering_hours?.open ?? toHHMM(cafe.opening_time) ?? "10:00",
      close: cafe.ordering_hours?.close ?? toHHMM(cafe.closing_time) ?? "23:00",
      closed_days: cafe.ordering_hours?.closed_days ?? [],
    },
    // "cafe@upi" was a sign-up placeholder, nobody's account: show it as not set.
    upi_id: cafe.upi_id && cafe.upi_id !== "cafe@upi" ? cafe.upi_id : "",
    upi_qr_url: cafe.upi_qr_url ?? null,
    upi_pay_with: cafe.upi_pay_with ?? "link",
    payment_mode: cafe.payment_mode,
    auto_expire_unpaid_minutes: cafe.auto_expire_unpaid_minutes,
    upsell_level: cafe.upsell_level,
    combos_enabled: cafe.combos_enabled !== false,
    tax_config: { ...cafe.tax_config, gstin: cafe.tax_config.gstin ?? "" },
    feedback_settings: {
      enabled: cafe.feedback_settings?.enabled ?? true,
      google_threshold: cafe.feedback_settings?.google_threshold ?? 4,
      google_review_url: cafe.feedback_settings?.google_review_url ?? "",
    },
  };
}

const OPTIONAL_TEXT = ["tagline", "cuisine", "phone", "address", "city", "pincode"];

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]; // index = API day (0 = Monday)

/** "10:00 AM" / "11 pm" -> "10:00" / "23:00"; null when it can't be read. */
function toHHMM(text) {
  const m = String(text ?? "").trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m?\.?$/i);
  if (!m) return null;
  let h = Number(m[1]) % 12;
  if (m[3].toLowerCase() === "p") h += 12;
  return `${String(h).padStart(2, "0")}:${m[2] ?? "00"}`;
}

/** "23:00" -> "11:00 pm". */
function clock12(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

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

// How guests pay the restaurant's UPI. The one-tap link only works with a merchant UPI ID.
const UPI_PAY_WITH = [
  {
    id: "link",
    label: "Payment link",
    desc: "Needs a merchant UPI ID. Guests tap their UPI app and the amount is filled in.",
  },
  {
    id: "qr",
    label: "Our QR code",
    desc: "For a personal UPI ID (no merchant ID). Guests save your QR and scan it from their UPI app.",
  },
];

const PAYMENT_MODES = [
  {
    id: "pay_now",
    label: "Pay first",
    desc: "Diners pay before the kitchen starts: online in the menu, or by UPI. Suits counter service and cafés.",
  },
  {
    id: "pay_after",
    label: "Pay after the meal",
    desc: "Orders go straight to the kitchen. Collect cash, UPI or card at the end of the meal.",
  },
];

// What the kitchen serves. Guests' pages follow it: Veg Mode and veg marks only where both are served.
const FOOD_TYPES = [
  { id: "veg", label: "Pure veg", desc: "Everything is vegetarian. Guests see a Pure Veg badge, no veg filter and no veg marks." },
  { id: "both", label: "Veg and non-veg", desc: "Each dish shows its veg / non-veg mark and guests can switch on Veg Mode." },
  { id: "non_veg", label: "Non-veg", desc: "A non-veg kitchen. No Veg Mode filter; dishes keep their marks, as drinks and sides are veg." },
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
  const reviewUrlValid = !reviewUrl || /^https:\/\/\S+$/i.test(reviewUrl);
  const hours = form.ordering_hours;
  const setHours = (patch) => setForm((f) => ({ ...f, ordering_hours: { ...f.ordering_hours, ...patch } }));
  const hoursError = !hours.open || !hours.close
    ? "Set both times."
    : hours.open === hours.close
      ? "Opening and closing time can't be the same."
      : hours.closed_days.length === 7
        ? "Keep at least one day open."
        : "";
  const hoursValid = !hoursError;

  const dirty = JSON.stringify(form) !== JSON.stringify(baseline);
  // Empty is fine until one is saved (pay after needs none); once given it must be a real name@bank ID.
  const upiEmpty = !form.upi_id.trim();
  const qrMode = form.upi_pay_with === "qr";
  // With "Our QR code" the UPI ID is optional (shown under the QR to copy); the QR itself is required.
  const upiValid = upiEmpty ? qrMode || !baseline.upi_id : /^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(form.upi_id.trim());
  const qrValid = !qrMode || Boolean(form.upi_qr_url);
  const nameValid = form.name.trim().length >= 2;
  // With Razorpay connected, guests pay inside the menu and the UPI ID is only a backup.
  const onlineActive = Boolean(usePaymentGateway().data?.active);

  const handleSave = (e) => {
    e.preventDefault();
    if (!upiValid || !qrValid || !nameValid || !reviewUrlValid || !hoursValid) return;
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
            <FormSection title="Identity" description="Your logo, name and tagline appear on the diner menu; cuisine describes your food for the platform.">
              <ImageInput
                label="Restaurant logo"
                hint="Square image. Shown in your panel, on the diner menu and browser tab, and on bills."
                value={form.logo_url}
                onChange={(url) => set("logo_url", url)}
                square
              />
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
            <FormSection
              title="Food served"
              description="Pure veg, non-veg or both. The diner menu, the AI waiter and new dishes follow this."
            >
              <ChoiceGroup name="food_type" value={form.food_type} onChange={(v) => set("food_type", v)} options={FOOD_TYPES} columns={1} />
              {form.food_type === "veg" && cafe.food_type !== "veg" && (
                <p className="mt-2 text-xs text-text-muted">
                  Every dish must be marked veg first; saving tells you if any is marked non-veg or egg.
                </p>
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
            <FormSection
              title="Opening hours"
              description="Shown to diners. Turn on automatic closing and the diner menu stops taking orders outside these hours; your staff can still enter orders from New order."
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField label="Opens at" type="time" value={hours.open} onChange={(e) => setHours({ open: e.target.value })} />
                <TextField
                  label="Closes at"
                  type="time"
                  value={hours.close}
                  onChange={(e) => setHours({ close: e.target.value })}
                  hint={hours.open && hours.close && hours.close < hours.open ? `Closes after midnight (next day, ${clock12(hours.close)}).` : undefined}
                />
              </div>
              <div>
                <p className="mb-1.5 text-[13px] font-medium text-text">Weekly off</p>
                <div className="flex flex-wrap gap-1.5">
                  {WEEK.map((day, i) => {
                    const off = hours.closed_days.includes(i);
                    return (
                      <button
                        key={day}
                        type="button"
                        aria-pressed={off}
                        onClick={() => setHours({ closed_days: off ? hours.closed_days.filter((d) => d !== i) : [...hours.closed_days, i].sort() })}
                        className={cn(
                          "h-8 min-w-[52px] rounded-full border px-3 text-[13px] font-medium transition-colors",
                          off ? "border-transparent bg-tone-red-soft text-tone-red-fg" : "border-border bg-surface text-text-muted hover:text-text"
                        )}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-xs text-text-subtle">Tap the days the restaurant is closed.</p>
              </div>
              <ToggleRow
                label="Close ordering automatically outside these hours"
                checked={hours.enabled}
                onChange={(v) => setHours({ enabled: v })}
              />
              {hoursError ? (
                <p className="text-xs text-tone-red-fg">{hoursError}</p>
              ) : (
                <HoursStatus state={cafe.ordering_state} hours={hours} dirty={JSON.stringify(hours) !== JSON.stringify(baseline.ordering_hours)} />
              )}
            </FormSection>
          </div>
        </Card>

        <Card>
          <CardHeader title="Ordering and payments" description="When diners pay, and how: online in the menu, or by UPI." />
          <div className="divide-y divide-border px-5">
            <FormSection title="When diners pay">
              <ChoiceGroup name="payment_mode" value={form.payment_mode} onChange={(v) => set("payment_mode", v)} options={PAYMENT_MODES} columns={2} />
            </FormSection>
            <OnlinePaymentsSection />
            <FormSection
              title="UPI"
              description={
                onlineActive
                  ? "Used when online payment is paused. While it is on, guests pay through Razorpay instead."
                  : "Payments go straight to your account. Guests send the UTR or a screenshot, and staff confirm it."
              }
            >
              <ChoiceGroup name="upi_pay_with" value={form.upi_pay_with} onChange={(v) => set("upi_pay_with", v)} options={UPI_PAY_WITH} columns={2} />
              {qrMode ? (
                <div className="mt-4 space-y-4">
                  <ImageInput
                    label="UPI QR code"
                    hint="The QR your bank or UPI app gave you, for any UPI ID (a personal one works). Guests see it when they pay, save it and scan it from their UPI app."
                    value={form.upi_qr_url}
                    onChange={(url) => set("upi_qr_url", url)}
                    square
                  />
                  {!form.upi_qr_url && (
                    <Callout tone="red" title="Upload your QR code">
                      Until you do, guests can't pay by UPI{form.payment_mode === "pay_now" ? " and orders go straight to the kitchen, to be paid after the meal" : ""}.
                    </Callout>
                  )}
                  <TextField
                    label="UPI ID (optional)"
                    value={form.upi_id}
                    onChange={(e) => set("upi_id", e.target.value)}
                    placeholder="name@okaxis"
                    error={!upiValid ? "Use the name@bank format, for example name@okaxis." : undefined}
                    hint="Shown under your QR so guests can copy it. It must be the UPI ID of the QR above."
                  />
                </div>
              ) : (
                <div className="mt-4">
                  <TextField
                    label="Merchant UPI ID"
                    required={form.payment_mode === "pay_now" && !onlineActive}
                    value={form.upi_id}
                    onChange={(e) => set("upi_id", e.target.value)}
                    placeholder="Q123456789@ybl"
                    error={!upiValid ? (upiEmpty ? "Enter your UPI ID." : "Use the name@bank format, for example Q123456789@ybl.") : undefined}
                    hint={
                      upiEmpty && form.payment_mode === "pay_now" && !onlineActive
                        ? "Pay first needs online payment or a UPI ID: until you add one, orders go straight to the kitchen and are paid after the meal."
                        : "Payments go directly to this account."
                    }
                  />
                  <div className="mt-4">
                    <ImageInput
                      label="UPI QR code (optional)"
                      hint="Also shown to guests next to the payment link, for anyone who prefers to scan."
                      value={form.upi_qr_url}
                      onChange={(url) => set("upi_qr_url", url)}
                      square
                    />
                  </div>
                  {upiValid && !upiEmpty && looksPersonalUpi(form.upi_id) ? (
                    <Callout tone="red" title="This looks like a personal UPI ID" className="mt-3">
                      UPI apps refuse payment links to personal UPI IDs, so guests won't be able to pay with the link. Choose{" "}
                      <b>Our QR code</b> above and upload your QR, or use a merchant UPI ID. You can get one free from{" "}
                      {MERCHANT_UPI_SOURCES}.
                    </Callout>
                  ) : (
                    <Callout tone="amber" title="Only merchant UPI IDs are supported" className="mt-3">
                      The payment link works only with a business (merchant) UPI ID. UPI apps refuse links to personal UPI IDs after the
                      guest enters their PIN. No merchant ID? Choose <b>Our QR code</b> above. Or get a merchant UPI ID free from{" "}
                      {MERCHANT_UPI_SOURCES}: it's printed under the QR they give you.
                    </Callout>
                  )}
                </div>
              )}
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

        <CombosCard enabled={form.combos_enabled} onChange={(v) => set("combos_enabled", v)} />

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
              <Button type="submit" variant="primary" loading={update.isPending} disabled={!upiValid || !qrValid || !nameValid || !reviewUrlValid || !hoursValid}>
                Save changes
              </Button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}

/** The saved hours as diners experience them right now ("Open now · closes 11:00 pm"). */
function HoursStatus({ state, hours, dirty }) {
  if (dirty) return <p className="text-xs text-text-muted">Save to apply the new hours.</p>;
  if (!hours.enabled || !state) {
    return <p className="text-xs text-text-muted">Automatic closing is off: diners can order whenever “Accepting orders” is on.</p>;
  }
  const time = (iso) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", hour: "numeric", minute: "2-digit" });
  if (state.open) {
    return (
      <p className="flex items-center gap-1.5 text-xs font-medium text-tone-green-fg">
        <span className="size-1.5 rounded-full bg-tone-green" /> Open for orders now{state.closes_at ? ` · closes ${time(state.closes_at)}` : ""}
      </p>
    );
  }
  return (
    <p className="flex items-center gap-1.5 text-xs font-medium text-tone-amber-fg">
      <span className="size-1.5 rounded-full bg-tone-amber" />
      {state.reason === "paused" ? "Paused with the Accepting orders switch" : `Closed now${state.next_open ? ` · opens ${time(state.next_open)}` : ""}`}
    </p>
  );
}

/**
 * Combo meals on or off for this restaurant. Off hides every combo from the diner menu, the AI waiter and the
 * POS (they stay saved, ready for when combos are switched back on). Locked when the plan has no combos.
 */
function CombosCard({ enabled, onChange }) {
  const plan = usePlan();
  const included = plan.has("combos");
  return (
    <Card>
      <CardHeader
        title="Combo meals"
        description="Sell dishes together at one price, like Burger + Fries + a drink of the guest's choice."
      />
      <div className="divide-y divide-border px-5">
        <FormSection title="Combos" description={included ? "Create combos on the Menu page with “New combo”." : "Not part of your current plan."}>
          {included ? (
            <>
              <ToggleRow label="Offer combos to guests" checked={enabled} onChange={onChange} />
              <p className="mt-2 text-xs text-text-muted">
                {enabled
                  ? "Combos show on the diner menu with what they save, the AI waiter suggests them, and staff can sell them from New order."
                  : "Off: no combo is shown or sold anywhere. Your combos stay saved and come back when you switch this on."}
              </p>
            </>
          ) : (
            <UpgradeAction planName={plan.upgrades?.combos?.name} />
          )}
        </FormSection>
      </div>
    </Card>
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
    <div role="radiogroup" aria-label={name} className={cn("grid gap-2", columns === 2 ? "sm:grid-cols-2" : columns === 3 ? "sm:grid-cols-3" : "")}>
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
