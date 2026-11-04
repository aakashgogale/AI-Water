"use client";
import * as React from "react";
import { BarChart3, Download, Info } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { formatCurrency } from "@/shared/lib/formatCurrency";
import { todayIST } from "@/shared/lib/formatTime";
import { usePanelAuth } from "../api/client";
import { useReport } from "../api/hooks";
import { PAYMENT_METHOD_LABEL } from "../lib/order-flow";
import {
  Button,
  Callout,
  Card,
  CardHeader,
  Dot,
  EmptyState,
  Input,
  OrderStatusBadge,
  OwnerOnly,
  PageHeader,
  Segmented,
  Skeleton,
  Stat,
  StatGroup,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  downloadCsv,
} from "../components/ui";

function monthStartIST() {
  return `${todayIST().slice(0, 8)}01`;
}

const PRESETS = [
  { value: "today", label: "Today", range: () => [todayIST(), todayIST()] },
  { value: "yesterday", label: "Yesterday", range: () => [todayIST(-1), todayIST(-1)] },
  { value: "7d", label: "7 days", range: () => [todayIST(-6), todayIST()] },
  { value: "30d", label: "30 days", range: () => [todayIST(-29), todayIST()] },
  { value: "month", label: "This month", range: () => [monthStartIST(), todayIST()] },
  { value: "custom", label: "Custom" },
];

const METHOD_TONE = { manual_upi: "blue", cash: "gray", card: "violet" };
const METHOD_BAR = { blue: "bg-tone-blue", gray: "bg-tone-gray", violet: "bg-tone-violet", amber: "bg-tone-amber" };

export function ReportsView() {
  const role = usePanelAuth((s) => s.session?.role);
  const [preset, setPreset] = React.useState("today");
  const [range, setRange] = React.useState(() => [todayIST(), todayIST()]);
  const { data: r, isLoading } = useReport(range[0], range[1]);
  if (role === "staff") return <OwnerOnly />;

  const multiDay = range[0] !== range[1];
  const choosePreset = (value) => {
    setPreset(value);
    const p = PRESETS.find((x) => x.value === value);
    if (p?.range) setRange(p.range());
  };

  const exportCsv = () =>
    downloadCsv(`sales-report-${range[0]}-to-${range[1]}.csv`, [
      ["Item", "Quantity sold", "Revenue (₹)"],
      ...r.top_items.map((i) => [i.name, i.quantity, i.revenue_paise / 100]),
    ]);

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Revenue, collections, kitchen speed and best sellers for the selected period (IST)."
        actions={
          <Button onClick={exportCsv} disabled={!r}>
            <Download />
            Export CSV
          </Button>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="max-w-full overflow-x-auto">
          <Segmented label="Period" value={preset} onChange={choosePreset} options={PRESETS} />
        </div>
        <div className="flex items-center gap-2">
          <Input
            type="date"
            aria-label="From date"
            value={range[0]}
            max={range[1]}
            onChange={(e) => {
              setPreset("custom");
              setRange([e.target.value, range[1]]);
            }}
            className="h-8 w-[150px] text-[13px]"
          />
          <span className="text-[13px] text-text-subtle">to</span>
          <Input
            type="date"
            aria-label="To date"
            value={range[1]}
            min={range[0]}
            onChange={(e) => {
              setPreset("custom");
              setRange([range[0], e.target.value]);
            }}
            className="h-8 w-[150px] text-[13px]"
          />
        </div>
      </div>

      {isLoading || !r ? (
        <div className="space-y-6">
          <Skeleton className="h-[92px] rounded-card" />
          <Skeleton className="h-72 rounded-card" />
        </div>
      ) : (
        <div className="space-y-6">
          <StatGroup>
            <Stat label="Gross sales" value={formatCurrency(r.gross_sales_paise)} sub={`${r.orders} order${r.orders === 1 ? "" : "s"}`} />
            <Stat
              label="Collected"
              value={formatCurrency(r.collected_paise)}
              sub={r.outstanding_paise > 0 ? `${formatCurrency(r.outstanding_paise)} outstanding` : "Fully collected"}
            />
            <Stat
              label="Avg. order value"
              value={formatCurrency(r.avg_order_value_paise)}
              sub={r.discounts_paise > 0 ? `${formatCurrency(r.discounts_paise)} in discounts` : "No discounts"}
            />
            <Stat
              label="Avg. prep time"
              value={r.avg_prep_minutes ? `${r.avg_prep_minutes} min` : "—"}
              sub={r.avg_order_to_ready_minutes ? `${r.avg_order_to_ready_minutes} min order to ready` : "Start to ready"}
            />
          </StatGroup>

          {r.truncated && (
            <Callout tone="amber" icon={<Info />} title="Showing the most recent 5,000 orders">
              This period has more orders than a single report covers. Narrow the date range for exact totals.
            </Callout>
          )}

          {r.orders === 0 ? (
            <EmptyState
              icon={<BarChart3 />}
              title="No orders in this period"
              description="Pick a different date range, or check back once diners start ordering."
            />
          ) : (
            <>
              <Card>
                <CardHeader
                  title={multiDay ? "Revenue by day" : "Revenue by hour"}
                  description={multiDay ? "Gross sales for each day in the period." : "Gross sales for each hour of the day (IST)."}
                />
                <div className="p-4">
                  {multiDay ? (
                    <BarChart
                      data={r.daily.map((d) => ({ key: d.date, label: d.date.slice(5), value: d.revenue_paise, sub: `${d.orders} orders` }))}
                    />
                  ) : (
                    <BarChart data={hourlyData(r.hourly)} />
                  )}
                </div>
              </Card>

              <div className="grid gap-6 lg:grid-cols-2">
                {multiDay && (
                  <Card>
                    <CardHeader title="Busiest hours" description="Orders across the whole period, by hour (IST)." />
                    <div className="p-4">
                      <BarChart data={hourlyData(r.hourly)} compact />
                    </div>
                  </Card>
                )}

                <Card>
                  <CardHeader title="Collections by payment method" description="Settled amounts only." />
                  <div className="p-4">
                    <PaymentMix methods={r.payment_methods} collected={r.collected_paise} />
                  </div>
                </Card>

                <Card className="overflow-hidden">
                  <CardHeader title="Top items" description="By quantity sold." />
                  {r.top_items.length === 0 ? (
                    <p className="px-4 py-8 text-center text-[13px] text-text-muted">No items sold in this period.</p>
                  ) : (
                    <Table>
                      <THead>
                        <tr>
                          <TH>Item</TH>
                          <TH align="right">Sold</TH>
                          <TH align="right">Revenue</TH>
                        </tr>
                      </THead>
                      <TBody>
                        {r.top_items.map((i) => (
                          <TR key={i.name}>
                            <TD className="max-w-[220px] truncate">{i.name}</TD>
                            <TD align="right" className="text-text-muted">{i.quantity}</TD>
                            <TD align="right" className="font-medium">{formatCurrency(i.revenue_paise)}</TD>
                          </TR>
                        ))}
                      </TBody>
                    </Table>
                  )}
                </Card>

                <Card className="overflow-hidden">
                  <CardHeader title="Revenue by table" />
                  {r.tables.length === 0 ? (
                    <p className="px-4 py-8 text-center text-[13px] text-text-muted">No table sales in this period.</p>
                  ) : (
                    <Table>
                      <THead>
                        <tr>
                          <TH>Table</TH>
                          <TH align="right">Orders</TH>
                          <TH align="right">Revenue</TH>
                        </tr>
                      </THead>
                      <TBody>
                        {r.tables.map((t) => (
                          <TR key={t.table_number}>
                            <TD>Table {t.table_number}</TD>
                            <TD align="right" className="text-text-muted">{t.orders}</TD>
                            <TD align="right" className="font-medium">{formatCurrency(t.revenue_paise)}</TD>
                          </TR>
                        ))}
                      </TBody>
                    </Table>
                  )}
                </Card>

                <Card className="overflow-hidden">
                  <CardHeader title="Orders by status" description="Every order placed in the period, including cancelled ones." />
                  <Table>
                    <THead>
                      <tr>
                        <TH>Status</TH>
                        <TH align="right">Orders</TH>
                      </tr>
                    </THead>
                    <TBody>
                      {Object.entries(r.status_counts).map(([s, n]) => (
                        <TR key={s}>
                          <TD>
                            <OrderStatusBadge status={s} />
                          </TD>
                          <TD align="right" className="font-medium">{n}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </Card>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function hourlyData(hourly) {
  return hourly
    .filter((h) => h.hour >= 6 || h.orders > 0)
    .map((h) => ({ key: String(h.hour), label: hourLabel(h.hour), value: h.revenue_paise, sub: `${h.orders} orders` }));
}

function hourLabel(h) {
  const suffix = h < 12 ? "am" : "pm";
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr}${suffix}`;
}

/** Rounds a paise amount up to a readable axis maximum (₹1,000, ₹2,500, ₹5,000, ...). */
function niceAxisMax(paise) {
  const rupees = Math.max(1, paise / 100);
  const magnitude = 10 ** Math.floor(Math.log10(rupees));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * magnitude >= rupees) ?? 10;
  return step * magnitude * 100;
}

/** Honest bar chart: one neutral colour, gridlines, and an exact value on hover or as a table. */
function BarChart({ data, compact = false }) {
  const [hover, setHover] = React.useState(null);
  const [asTable, setAsTable] = React.useState(false);
  const max = niceAxisMax(Math.max(0, ...data.map((d) => d.value)));
  const ticks = [1, 0.5, 0];

  if (asTable) {
    return (
      <div>
        <Table className="rounded-md border border-border">
          <THead>
            <tr>
              <TH>Period</TH>
              <TH align="right">Orders</TH>
              <TH align="right">Revenue</TH>
            </tr>
          </THead>
          <TBody>
            {data.map((d) => (
              <TR key={d.key}>
                <TD>{d.label}</TD>
                <TD align="right" className="text-text-muted">{d.sub}</TD>
                <TD align="right" className="font-medium">{formatCurrency(d.value)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
        <div className="mt-3 text-right">
          <Button size="sm" variant="ghost" onClick={() => setAsTable(false)}>
            Show chart
          </Button>
        </div>
      </div>
    );
  }

  const active = hover != null ? data[hover] : null;

  return (
    <div>
      <div className="mb-3 flex h-5 items-baseline gap-2 text-[13px]">
        {active ? (
          <>
            <span className="font-medium text-text">{active.label}</span>
            <span className="tabular-nums text-text">{formatCurrency(active.value)}</span>
            <span className="text-text-subtle">{active.sub}</span>
          </>
        ) : (
          <span className="text-text-subtle">Hover a bar for exact figures</span>
        )}
      </div>

      <div className="flex gap-3">
        <div className={cn("flex w-14 shrink-0 flex-col justify-between text-right text-[11px] tabular-nums text-text-subtle", compact ? "h-28" : "h-52")}>
          {ticks.map((t) => (
            <span key={t} className="-translate-y-1/2 first:translate-y-0 last:translate-y-0">
              {formatCurrency(Math.round(max * t))}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div className={cn("relative", compact ? "h-28" : "h-52")} onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => (
              <div key={t} className="absolute inset-x-0 border-t border-dashed border-border" style={{ bottom: `${t * 100}%` }} />
            ))}
            <div className="absolute inset-0 flex items-end gap-1 sm:gap-1.5">
              {data.map((d, i) => {
                const h = d.value > 0 ? Math.max(2, (d.value / max) * 100) : 0;
                return (
                  <button
                    key={d.key}
                    type="button"
                    className="flex h-full flex-1 items-end justify-center"
                    onMouseEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    aria-label={`${d.label}: ${formatCurrency(d.value)}, ${d.sub}`}
                    title={`${d.label}: ${formatCurrency(d.value)} (${d.sub})`}
                  >
                    <span
                      className={cn(
                        "w-full max-w-[32px] rounded-t-[3px] transition-colors",
                        hover === i ? "bg-inverse" : hover == null ? "bg-inverse/70" : "bg-inverse/25"
                      )}
                      style={{ height: `${h}%` }}
                    />
                  </button>
                );
              })}
            </div>
          </div>
          <div className="mt-2 flex gap-1 sm:gap-1.5">
            {data.map((d, i) => (
              <span key={d.key} className="flex-1 truncate text-center text-[11px] tabular-nums text-text-subtle">
                {data.length > 14 && i % 2 === 1 ? "" : d.label}
              </span>
            ))}
          </div>
        </div>
      </div>

      {!compact && (
        <div className="mt-3 text-right">
          <Button size="sm" variant="ghost" onClick={() => setAsTable(true)}>
            View as table
          </Button>
        </div>
      )}
    </div>
  );
}

function PaymentMix({ methods, collected }) {
  const entries = Object.entries(methods).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) {
    return <p className="py-6 text-center text-[13px] text-text-muted">No payments collected in this period.</p>;
  }
  const total = Math.max(1, collected || entries.reduce((s, [, v]) => s + v, 0));

  return (
    <div>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-strong">
        {entries.map(([m, v]) => (
          <span
            key={m}
            className={cn("h-full", METHOD_BAR[METHOD_TONE[m] ?? "amber"])}
            style={{ width: `${(v / total) * 100}%` }}
            title={`${PAYMENT_METHOD_LABEL[m] ?? m}: ${formatCurrency(v)}`}
          />
        ))}
      </div>
      <ul className="mt-4 divide-y divide-border">
        {entries.map(([m, v]) => (
          <li key={m} className="flex items-center gap-2.5 py-2 text-[13px]">
            <Dot tone={METHOD_TONE[m] ?? "amber"} />
            <span className="flex-1 text-text">{PAYMENT_METHOD_LABEL[m] ?? m}</span>
            <span className="tabular-nums text-text-subtle">{Math.round((v / total) * 100)}%</span>
            <span className="w-24 text-right font-medium tabular-nums text-text">{formatCurrency(v)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
