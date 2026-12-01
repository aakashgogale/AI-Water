"use client";
import * as React from "react";
import { BarChart3, Download, Info } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { formatCurrency } from "@/shared/lib/formatCurrency";
import { todayIST } from "@/shared/lib/formatTime";
import { usePanelAuth } from "../api/client";
import { useAccess, useReport } from "../api/hooks";
import { PAYMENT_METHOD_LABEL } from "../lib/order-flow";
import { BarChart } from "../components/BarChart";
import { ReportInsights, insightRows } from "../components/ReportInsights";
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

const METHOD_TONE = { manual_upi: "blue", cash: "gray", card: "violet", online: "green" };
const METHOD_BAR = { blue: "bg-tone-blue", gray: "bg-tone-gray", violet: "bg-tone-violet", amber: "bg-tone-amber" };

export function ReportsView() {
  const role = usePanelAuth((s) => s.session?.role);
  const [preset, setPreset] = React.useState("today");
  const [range, setRange] = React.useState(() => [todayIST(), todayIST()]);
  const { data: r, isLoading } = useReport(range[0], range[1]);
  const { can } = useAccess();
  if (role === "staff" && !can("reports")) return <OwnerOnly />;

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
      ...insightRows(r.insights),
    ]);

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Revenue, collections, kitchen speed, best sellers and where sales come from, for the selected period (IST)."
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
            className="h-8 w-32 xs:w-[150px] text-[13px]"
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
            className="h-8 w-32 xs:w-[150px] text-[13px]"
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

              <div className="grid gap-4 lg:gap-6 md:grid-cols-2 lg:grid-cols-2">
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
                            <TD>{/^\d+$/.test(String(t.table_number)) ? `Table ${t.table_number}` : t.table_number}</TD>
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

          {/* Shown even when every order was lost: the cancellations are the story then. */}
          {(r.orders > 0 || r.insights?.cancellations?.orders > 0) && <ReportInsights insights={r.insights} />}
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
