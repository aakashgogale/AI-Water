"use client";
import * as React from "react";
import { ArrowDownRight, ArrowUpRight, Info, Minus, Sparkles, Tag, TrendingUp, Users, Wand2 } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { formatCurrency } from "@/shared/lib/formatCurrency";
import { usePanelAuth } from "../api/client";
import { useClearBaseline, useGrowth, useSaveBaseline } from "../api/hooks";
import { BarChart } from "../components/BarChart";
import { Button, Callout, Card, CardHeader, EmptyState, OwnerOnly, PageHeader, Skeleton, Stat, StatGroup, TextField } from "../components/ui";

const dateLabel = (iso, opts = { day: "numeric", month: "short", year: "numeric" }) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { ...opts, timeZone: "Asia/Kolkata" }) : "";

/** "▲ 12% vs …" in green, "▼ 8%" in red, or a plain note when there is nothing to compare yet. */
function Change({ pct, vs }) {
  if (pct == null) return <span className="text-text-subtle">No earlier data {vs}</span>;
  const flat = Math.abs(pct) < 0.5;
  const up = pct > 0;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cn("inline-flex items-center gap-0.5 font-semibold", flat ? "text-text-muted" : up ? "text-tone-green-fg" : "text-tone-red-fg")}>
        <Icon className="size-3.5" aria-hidden="true" />
        {flat ? "No change" : `${up ? "+" : ""}${pct}%`}
      </span>
      <span className="text-text-subtle">{vs}</span>
    </span>
  );
}

export function GrowthView() {
  const role = usePanelAuth((s) => s.session?.role);
  const [funnelDays, setFunnelDays] = React.useState(30);
  const { data: g, isLoading } = useGrowth(funnelDays);
  if (role === "staff") return <OwnerOnly />;

  return (
    <div>
      <PageHeader
        title="Growth"
        description="How your restaurant is doing since you started HelloTable, from your own orders and guest visits. Updates every minute."
      />

      {isLoading || !g ? (
        <div className="space-y-6">
          <Skeleton className="h-24 rounded-card" />
          <Skeleton className="h-[92px] rounded-card" />
          <Skeleton className="h-72 rounded-card" />
        </div>
      ) : (
        <div className="space-y-6">
          <BaselineCard baseline={g.baseline} startedAt={g.started_at} />
          <Headline g={g} />
          <MonthlyCard g={g} />
          <DailyCard g={g} />
          <div className="grid gap-6 lg:grid-cols-2">
            <AttributionCard a={g.attribution} days={g.window_days} />
            <GuestsCard guests={g.guests} days={g.window_days} />
          </div>
          <FunnelCard funnel={g.funnel} days={funnelDays} onChangeDays={setFunnelDays} />
          <ItemsCard items={g.items} days={g.window_days} />
        </div>
      )}
    </div>
  );
}

function BaselineCard({ baseline, startedAt }) {
  const save = useSaveBaseline();
  const clear = useClearBaseline();
  const [editing, setEditing] = React.useState(!baseline);
  const [sales, setSales] = React.useState(baseline ? String(baseline.monthly_sales_paise / 100) : "");
  const [orders, setOrders] = React.useState(baseline ? String(baseline.monthly_orders) : "");
  React.useEffect(() => setEditing(!baseline), [baseline]);

  const valid = sales.trim() !== "" && orders.trim() !== "" && Number(sales) >= 0 && Number(orders) >= 0;
  const submit = (e) => {
    e.preventDefault();
    if (!valid) return;
    save.mutate({ monthly_sales_rupees: Number(sales), monthly_orders: Math.round(Number(orders)) }, { onSuccess: () => setEditing(false) });
  };

  if (!editing && baseline) {
    return (
      <Card className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <p className="text-[13px] text-text-muted">
          <span className="font-medium text-text">Before HelloTable (your figures):</span>{" "}
          {formatCurrency(baseline.monthly_sales_paise)} a month · {baseline.monthly_orders} orders
          {baseline.recorded_at && <span className="text-text-subtle"> · saved {dateLabel(baseline.recorded_at)}</span>}
        </p>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setEditing(true)}>Edit</Button>
          <Button size="sm" variant="ghost" onClick={() => clear.mutate()} loading={clear.isPending}>Remove</Button>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader
        title="Your sales before HelloTable"
        description={`HelloTable only sees orders placed through it${startedAt ? ` (since ${dateLabel(startedAt)})` : ""}. Add what a usual month looked like before, and Growth compares against it.`}
      />
      <form onSubmit={submit} className="grid gap-3 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <TextField label="Sales in a month (₹)" type="number" min="0" step="1" inputMode="numeric" placeholder="e.g. 150000" value={sales} onChange={(e) => setSales(e.target.value)} />
        <TextField label="Orders in a month" type="number" min="0" step="1" inputMode="numeric" placeholder="e.g. 900" value={orders} onChange={(e) => setOrders(e.target.value)} />
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={!valid} loading={save.isPending}>Save</Button>
          {baseline && <Button type="button" onClick={() => setEditing(false)}>Cancel</Button>}
        </div>
      </form>
    </Card>
  );
}

function Headline({ g }) {
  const m = g.this_month;
  const vb = g.vs_baseline;
  return (
    <StatGroup>
      <Stat label="Sales this month" value={formatCurrency(m.now.revenue_paise)} sub={<Change pct={m.change_pct.revenue} vs="vs same days last month" />} />
      <Stat label="Orders this month" value={m.now.orders} sub={<Change pct={m.change_pct.orders} vs="vs same days last month" />} />
      <Stat label="Avg. order value" value={formatCurrency(m.now.avg_order_value_paise)} sub={<Change pct={m.change_pct.avg_order_value} vs="vs same days last month" />} />
      <Stat
        label="Last 30 days vs before HelloTable"
        value={vb?.revenue_pct == null ? "—" : `${vb.revenue_pct > 0 ? "+" : ""}${vb.revenue_pct}%`}
        sub={vb ? <Change pct={vb.orders_pct} vs="orders vs before" /> : "Add your earlier sales above"}
      />
    </StatGroup>
  );
}

function MonthlyCard({ g }) {
  const data = g.monthly.map((mo) => ({
    key: mo.month,
    label: mo.partial ? `${mo.label.slice(0, 3)} (so far)` : mo.label.slice(0, 3),
    value: mo.revenue_paise,
    sub: `${mo.orders} order${mo.orders === 1 ? "" : "s"}${mo.before_hellotable ? " · before HelloTable" : ""}`,
    marker: mo.hellotable_started ? "HelloTable" : undefined,
    muted: mo.before_hellotable,
  }));
  return (
    <Card>
      <CardHeader
        title="Monthly sales"
        description={g.baseline ? "Bars are sales through HelloTable; the dashed line is a usual month before HelloTable." : "Sales through HelloTable by month."}
      />
      <div className="p-4">
        <BarChart
          data={data}
          periodLabel="Month"
          reference={g.baseline ? { value: g.baseline.monthly_sales_paise, label: "Before HelloTable" } : null}
        />
      </div>
    </Card>
  );
}

function DailyCard({ g }) {
  const total = g.daily.reduce((n, d) => n + d.orders, 0);
  const data = g.daily.map((d) => ({
    key: d.date,
    label: dateLabel(d.date, { day: "numeric", month: "short" }),
    value: d.revenue_paise,
    sub: `${d.orders} order${d.orders === 1 ? "" : "s"}`,
    marker: d.hellotable_started ? "HelloTable" : undefined,
  }));
  return (
    <Card>
      <CardHeader title="Daily sales, last 60 days" description="Each bar is one day (IST)." />
      <div className="p-4">
        {total === 0 ? (
          <EmptyState bare icon={<TrendingUp />} title="No orders in the last 60 days" description="Daily sales appear here as soon as guests order from their table." />
        ) : (
          <BarChart data={data} periodLabel="Day" labelEvery={7} />
        )}
      </div>
    </Card>
  );
}

function Row({ icon, title, hint, value, sub }) {
  return (
    <div className="flex items-start justify-between gap-3 px-4 py-3">
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-surface-alt text-text-muted [&>svg]:size-4">{icon}</span>
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-text">{title}</p>
          <p className="text-xs text-text-subtle">{hint}</p>
        </div>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-sm font-semibold tabular-nums text-text">{value}</p>
        <p className="text-xs text-text-subtle">{sub}</p>
      </div>
    </div>
  );
}

function AttributionCard({ a, days }) {
  return (
    <Card>
      <CardHeader title="What HelloTable brought in" description={`Last ${days} days`} />
      <div className="divide-y divide-border">
        <Row icon={<Sparkles />} title="AI Waiter" hint="Orders placed by chatting with the AI" value={formatCurrency(a.ai_waiter.revenue_paise)} sub={`${a.ai_waiter.orders} order${a.ai_waiter.orders === 1 ? "" : "s"}`} />
        <Row icon={<Wand2 />} title="Complete your meal" hint="Dishes added from the cart's suggestions" value={formatCurrency(a.suggestions.revenue_paise)} sub={`${a.suggestions.items} dish${a.suggestions.items === 1 ? "" : "es"}`} />
        <Row icon={<Tag />} title="Deals" hint="Orders that used a promo code" value={formatCurrency(a.deals.revenue_paise)} sub={`${a.deals.orders} order${a.deals.orders === 1 ? "" : "s"} · ${formatCurrency(a.deals.discount_paise)} off`} />
      </div>
    </Card>
  );
}

function GuestsCard({ guests, days }) {
  return (
    <Card>
      <CardHeader title="Guests" description={`Last ${days} days, guests who gave a phone number`} />
      <div className="grid grid-cols-3 divide-x divide-border">
        <Stat label="New" value={guests.new} />
        <Stat label="Came back" value={guests.returning} />
        <Stat label="Repeat rate" value={guests.repeat_rate_pct == null ? "—" : `${guests.repeat_rate_pct}%`} />
      </div>
      <p className="flex items-start gap-1.5 border-t border-border px-4 py-3 text-xs text-text-subtle">
        <Users className="mt-px size-3.5 shrink-0" aria-hidden="true" />
        {guests.orders_without_phone > 0
          ? `${guests.orders_without_phone} order${guests.orders_without_phone === 1 ? "" : "s"} had no phone number, so those guests can't be told apart.`
          : "Every order in this period came with a phone number."}
      </p>
    </Card>
  );
}

const FUNNEL_WINDOWS = [
  { days: 1, label: "Today" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
];

function FunnelCard({ funnel, days, onChangeDays }) {
  const top = Math.max(1, ...funnel.steps.map((s) => s.visitors));
  const none = funnel.steps.every((s) => s.visitors === 0);
  const drop = funnel.biggest_drop;
  const periodText = days === 1 ? "last 24 hours" : `last ${days} days`;

  return (
    <Card>
      <CardHeader
        title="From table link to order"
        description={`Guests at each step, ${periodText}${funnel.tracking_since ? ` · counted since ${dateLabel(funnel.tracking_since)}` : ""}`}
        actions={
          <div className="flex items-center gap-2">
            {funnel.conversion_pct != null && !none && (
              <span className="hidden rounded-full bg-surface-alt px-2.5 py-1 text-xs font-semibold tabular-nums text-text sm:inline-block">
                {funnel.conversion_pct}% ordered
              </span>
            )}
            <div className="inline-flex rounded-lg border border-border bg-surface-alt p-0.5 text-xs font-medium">
              {FUNNEL_WINDOWS.map((w) => (
                <button
                  key={w.days}
                  type="button"
                  onClick={() => onChangeDays(w.days)}
                  className={cn(
                    "cursor-pointer rounded-md px-2.5 py-1 transition",
                    days === w.days ? "bg-surface font-semibold text-text shadow-2xs" : "text-text-muted hover:text-text"
                  )}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>
        }
      />
      <div className="space-y-3.5 p-4">
        {none ? (
          <Callout icon={<Info />} title="Visits are counted from now on">
            Each guest who opens a table link, browses the menu, adds a dish, or opens checkout is counted once a day. The first numbers appear here after the next guest visits.
          </Callout>
        ) : (
          <>
            {funnel.steps.map((s) => {
              const isWorstStep = drop && drop.to_key === s.key;
              return (
                <div key={s.key}>
                  <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
                    <span className="flex items-center gap-2 text-text">
                      <span>{s.label}</span>
                      {s.dropped_from_prev > 0 && (
                        <span
                          className={cn(
                            "rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
                            isWorstStep ? "bg-tone-red-bg text-tone-red-fg font-semibold" : "bg-surface-alt text-text-subtle"
                          )}
                        >
                          −{s.dropped_from_prev} dropped
                        </span>
                      )}
                    </span>
                    <span className="tabular-nums text-text">
                      <span className="font-semibold">{s.visitors}</span>
                      {s.pct_of_first != null && s.key !== "scan" && (
                        <span className="ml-1.5 text-text-subtle">{s.pct_of_first}%</span>
                      )}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-surface-alt">
                    <div
                      className={cn("h-2 rounded-full transition-all duration-300", isWorstStep ? "bg-tone-amber-fg" : "bg-inverse/75")}
                      style={{ width: `${Math.min(100, (s.visitors / top) * 100)}%` }}
                    />
                  </div>
                </div>
              );
            })}

            {drop && (
              <Callout
                icon={<TrendingUp />}
                title={`Biggest drop-off: ${drop.from_label} → ${drop.to_label} (−${drop.dropped} · ${drop.drop_pct}%)`}
              >
                {drop.tip}
              </Callout>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

function ItemList({ title, rows, empty, render }) {
  return (
    <div className="min-w-0 p-4">
      <p className="mb-2 text-[13px] font-medium text-text">{title}</p>
      {rows.length === 0 ? (
        <p className="text-xs text-text-subtle">{empty}</p>
      ) : (
        <ul className="space-y-1.5">{rows.map(render)}</ul>
      )}
    </div>
  );
}

function ItemsCard({ items, days }) {
  const changeRow = (r) => (
    <li key={r.name} className="flex items-baseline justify-between gap-3 text-[13px]">
      <span className="truncate text-text">{r.name}</span>
      <span className="shrink-0 tabular-nums text-text-muted">
        {r.before} → <span className="font-semibold text-text">{r.now}</span>
      </span>
    </li>
  );
  return (
    <Card>
      <CardHeader title="Dishes" description={`Quantity sold, last ${days} days vs the ${days} before`} />
      <div className="grid divide-y divide-border md:grid-cols-3 md:divide-x md:divide-y-0">
        <ItemList title="Selling more" rows={items.rising} empty="Nothing selling more yet." render={changeRow} />
        <ItemList title="Selling less" rows={items.falling} empty="Nothing selling less." render={changeRow} />
        <ItemList
          title={`Not ordered (${items.not_ordered_count})`}
          rows={items.not_ordered}
          empty="Every dish on the menu was ordered."
          render={(name) => (
            <li key={name} className="truncate text-[13px] text-text">{name}</li>
          )}
        />
      </div>
      {items.not_ordered_count > items.not_ordered.length && (
        <p className="border-t border-border px-4 py-2 text-xs text-text-subtle">
          and {items.not_ordered_count - items.not_ordered.length} more not ordered in this period.
        </p>
      )}
    </Card>
  );
}

export default GrowthView;
