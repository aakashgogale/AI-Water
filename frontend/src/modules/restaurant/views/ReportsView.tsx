'use client';

import * as React from 'react';
import {
  ArrowUpRight,
  BarChart3,
  Calendar,
  ChefHat,
  CreditCard,
  Download,
  IndianRupee,
  Layers,
  PieChart,
  ShoppingBag,
  Timer,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { todayIST } from '@/shared/lib/formatTime';
import { usePanelAuth } from '../api/client';
import { useReport } from '../api/hooks';
import { ORDER_STATUS_META, PAYMENT_METHOD_LABEL } from '../lib/order-flow';
import type { OrderStatus, PaymentMethod } from '../api/types';
import { OwnerOnly, PageHeader, downloadCsv } from '../components/ui';

function monthStartIST() {
  return `${todayIST().slice(0, 8)}01`;
}

const PRESETS = [
  { key: 'today', label: 'Today', range: () => [todayIST(), todayIST()] },
  { key: 'yesterday', label: 'Yesterday', range: () => [todayIST(-1), todayIST(-1)] },
  { key: '7d', label: 'Last 7 Days', range: () => [todayIST(-6), todayIST()] },
  { key: '30d', label: 'Last 30 Days', range: () => [todayIST(-29), todayIST()] },
  { key: 'month', label: 'This Month', range: () => [monthStartIST(), todayIST()] },
] as const;

export function ReportsView() {
  const role = usePanelAuth((s) => s.session?.role);
  const [preset, setPreset] = React.useState<string>('today');
  const [range, setRange] = React.useState<[string, string]>(() => [todayIST(), todayIST()]);
  const { data: r, isLoading } = useReport(range[0], range[1]);

  if (role === 'staff') return <OwnerOnly />;

  const multiDay = range[0] !== range[1];

  return (
    <>
      <PageHeader
        title="Sales & Business Analytics"
        subtitle="Audited revenue, hourly sales distribution, kitchen speed, and item popularity."
        actions={
          r && (
            <Button
              size="sm"
              variant="secondary"
              className="shadow-xs font-semibold"
              onClick={() =>
                downloadCsv(`sales-report-${range[0]}-to-${range[1]}.csv`, [
                  ['Item', 'Quantity Sold', 'Revenue (₹)'],
                  ...r.top_items.map((i) => [i.name, i.quantity, i.revenue_paise / 100]),
                ])
              }
            >
              <Download className="w-4 h-4 mr-1.5" /> Export Dishes CSV
            </Button>
          )
        }
      />

      {/* Date Filter Bar */}
      <div className="mb-6 p-3 bg-surface rounded-2xl border border-border/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {PRESETS.map((p) => {
            const active = preset === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => {
                  setPreset(p.key);
                  setRange(p.range() as [string, string]);
                }}
                className={cn(
                  'px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-2xs',
                  active
                    ? 'bg-brand-500 text-white font-black'
                    : 'bg-surface-alt text-text-muted hover:text-text'
                )}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <Calendar className="w-4 h-4 text-text-muted" />
          <input
            type="date"
            aria-label="From Date"
            value={range[0]}
            max={range[1]}
            onChange={(e) => {
              setPreset('');
              setRange([e.target.value, range[1]]);
            }}
            className="px-2.5 py-1.5 rounded-xl border border-border bg-bg text-text font-medium focus:outline-none focus:ring-1 focus:ring-brand-500"
          />
          <span className="text-text-muted">to</span>
          <input
            type="date"
            aria-label="To Date"
            value={range[1]}
            min={range[0]}
            onChange={(e) => {
              setPreset('');
              setRange([range[0], e.target.value]);
            }}
            className="px-2.5 py-1.5 rounded-xl border border-border bg-bg text-text font-medium focus:outline-none focus:ring-1 focus:ring-brand-500"
          />
        </div>
      </div>

      {isLoading || !r ? (
        <div className="space-y-6">
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-28 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Executive KPI Stats */}
          <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
            <div className="p-4 rounded-2xl border border-border/80 bg-surface shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-muted">Total Gross Sales</span>
                <span className="p-2 rounded-xl bg-brand-50 text-brand-600">
                  <TrendingUp className="w-4 h-4" />
                </span>
              </div>
              <p className="text-2xl font-black text-text mt-2 tabular-nums">
                {formatCurrency(r.gross_sales_paise)}
              </p>
              <p className="text-xs text-text-muted mt-1 font-medium">{r.orders} orders processed</p>
            </div>

            <div className="p-4 rounded-2xl border border-border/80 bg-surface shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-muted">Net Collected</span>
                <span className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
                  <IndianRupee className="w-4 h-4" />
                </span>
              </div>
              <p className="text-2xl font-black text-text mt-2 tabular-nums text-emerald-600">
                {formatCurrency(r.collected_paise)}
              </p>
              <p className="text-xs text-text-muted mt-1 font-medium">
                {r.outstanding_paise > 0 ? (
                  <span className="text-rose-600 font-bold">{formatCurrency(r.outstanding_paise)} due</span>
                ) : (
                  '100% collected'
                )}
              </p>
            </div>

            <div className="p-4 rounded-2xl border border-border/80 bg-surface shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-muted">Average Order Value</span>
                <span className="p-2 rounded-xl bg-blue-50 text-blue-600">
                  <ShoppingBag className="w-4 h-4" />
                </span>
              </div>
              <p className="text-2xl font-black text-text mt-2 tabular-nums">
                {formatCurrency(r.avg_order_value_paise)}
              </p>
              <p className="text-xs text-text-muted mt-1 font-medium">
                {r.discounts_paise > 0 ? `Discounts: ${formatCurrency(r.discounts_paise)}` : 'No discounts applied'}
              </p>
            </div>

            <div className="p-4 rounded-2xl border border-border/80 bg-surface shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-muted">Kitchen Prep Speed</span>
                <span className="p-2 rounded-xl bg-amber-50 text-amber-600">
                  <Timer className="w-4 h-4" />
                </span>
              </div>
              <p className="text-2xl font-black text-text mt-2 tabular-nums">
                {r.avg_prep_minutes != null ? `${r.avg_prep_minutes}m` : '—'}
              </p>
              <p className="text-xs text-text-muted mt-1 font-medium">
                {r.avg_order_to_ready_minutes != null
                  ? `${r.avg_order_to_ready_minutes}m total ticket time`
                  : 'From start to served'}
              </p>
            </div>
          </div>

          {/* Revenue Over Time Chart */}
          <div className="p-5 rounded-2xl border border-border/80 bg-surface shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <div>
                <h3 className="font-bold text-text text-base">
                  {multiDay ? 'Sales Performance by Day' : 'Sales Distribution by Hour (IST)'}
                </h3>
                <p className="text-xs text-text-muted">Hourly breakdown of revenue and customer order flow</p>
              </div>
            </div>

            {multiDay ? (
              <BarChart
                data={r.daily.map((d) => ({
                  key: d.date,
                  label: d.date.slice(5),
                  value: d.revenue_paise,
                  sub: `${d.orders} orders`,
                }))}
              />
            ) : (
              <BarChart
                data={r.hourly
                  .filter((h) => h.hour >= 6 || h.orders > 0)
                  .map((h) => ({
                    key: String(h.hour),
                    label: hourLabel(h.hour),
                    value: h.revenue_paise,
                    sub: `${h.orders} orders`,
                  }))}
              />
            )}
          </div>

          {/* 2x2 Analytics Grid */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Top Items Leaderboard */}
            <div className="p-5 rounded-2xl border border-border/80 bg-surface shadow-xs">
              <h3 className="font-bold text-text text-base mb-4 flex items-center justify-between">
                <span>Top Selling Dishes</span>
                <span className="text-xs text-text-muted font-normal">By revenue</span>
              </h3>
              {r.top_items.length === 0 ? (
                <p className="text-sm text-text-muted py-6 text-center">No sales recorded in this period.</p>
              ) : (
                <RankedList
                  rows={r.top_items.slice(0, 8).map((i) => ({
                    label: i.name,
                    value: i.revenue_paise,
                    note: `${i.quantity} sold`,
                  }))}
                />
              )}
            </div>

            {/* Payment Method Distribution */}
            <div className="p-5 rounded-2xl border border-border/80 bg-surface shadow-xs">
              <h3 className="font-bold text-text text-base mb-4 flex items-center justify-between">
                <span>Collections by Payment Mode</span>
                <span className="text-xs text-text-muted font-normal">Settled amounts</span>
              </h3>
              {Object.keys(r.payment_methods).length === 0 ? (
                <p className="text-sm text-text-muted py-6 text-center">No payments recorded yet.</p>
              ) : (
                <RankedList
                  rows={Object.entries(r.payment_methods).map(([m, v]) => ({
                    label: PAYMENT_METHOD_LABEL[m as PaymentMethod] ?? m,
                    value: v,
                    note: `${Math.round((v / Math.max(1, r.collected_paise)) * 100)}%`,
                  }))}
                />
              )}
            </div>

            {/* Busiest Tables */}
            <div className="p-5 rounded-2xl border border-border/80 bg-surface shadow-xs">
              <h3 className="font-bold text-text text-base mb-4 flex items-center justify-between">
                <span>Busiest Tables & Turnaround</span>
                <span className="text-xs text-text-muted font-normal">Revenue contribution</span>
              </h3>
              {r.tables.length === 0 ? (
                <p className="text-sm text-text-muted py-6 text-center">No table sales recorded.</p>
              ) : (
                <RankedList
                  rows={r.tables.slice(0, 6).map((t) => ({
                    label: `Table ${t.table_number}`,
                    value: t.revenue_paise,
                    note: `${t.orders} orders`,
                  }))}
                />
              )}
            </div>

            {/* Orders by Status */}
            <div className="p-5 rounded-2xl border border-border/80 bg-surface shadow-xs">
              <h3 className="font-bold text-text text-base mb-4 flex items-center justify-between">
                <span>Orders by Final Status</span>
                <span className="text-xs text-text-muted font-normal">Lifecycle outcome</span>
              </h3>
              <ul className="space-y-3">
                {Object.entries(r.status_counts).map(([s, n]) => (
                  <li key={s} className="flex items-center justify-between p-2 rounded-xl bg-surface-alt/60 text-sm">
                    <span className="font-medium text-text">{ORDER_STATUS_META[s as OrderStatus]?.label ?? s}</span>
                    <span className="font-black text-text tabular-nums px-2.5 py-0.5 rounded-lg bg-surface border border-border/60">
                      {n}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {r.truncated && (
            <p className="text-xs text-amber-700 bg-amber-50 p-3 rounded-xl border border-amber-200">
              Large date range: Showing metrics calculated from the first 20,000 orders.
            </p>
          )}
        </div>
      )}
    </>
  );
}

function hourLabel(h: number) {
  const suffix = h < 12 ? 'AM' : 'PM';
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr} ${suffix}`;
}

function BarChart({ data }: { data: { key: string; label: string; value: number; sub: string }[] }) {
  const [hover, setHover] = React.useState<number | null>(null);
  const [asTable, setAsTable] = React.useState(false);
  const max = Math.max(1, ...data.map((d) => d.value));
  const peak = data.reduce((best, d, i) => (d.value > (data[best]?.value ?? -1) ? i : best), 0);

  if (asTable) {
    return (
      <div className="mt-4">
        <div className="overflow-x-auto rounded-xl border border-border/70">
          <table className="w-full text-sm">
            <tbody className="divide-y divide-border/60">
              {data.map((d) => (
                <tr key={d.key} className="hover:bg-surface-alt/40">
                  <td className="px-3 py-2 text-text font-medium">{d.label}</td>
                  <td className="px-3 py-2 text-right text-text-muted">{d.sub}</td>
                  <td className="px-3 py-2 text-right font-black tabular-nums">{formatCurrency(d.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button
          className="mt-3 text-xs font-semibold text-brand-600 hover:underline"
          onClick={() => setAsTable(false)}
        >
          ← Return to Interactive Chart
        </button>
      </div>
    );
  }

  return (
    <div className="mt-4">
      <div
        className="relative h-56 flex items-end gap-1 sm:gap-2 border-b border-border/70 pb-1"
        onMouseLeave={() => setHover(null)}
      >
        {data.map((d, i) => {
          const heightPercent = d.value > 0 ? Math.max(4, (d.value / max) * 100) : 0;
          const isHovered = hover === i;
          const isPeak = i === peak && d.value > 0;

          return (
            <div
              key={d.key}
              className="relative flex-1 h-full flex items-end justify-center group cursor-pointer"
              onMouseEnter={() => setHover(i)}
              tabIndex={0}
              aria-label={`${d.label}: ${formatCurrency(d.value)}, ${d.sub}`}
            >
              <div
                className={cn(
                  'w-full max-w-[36px] rounded-t-lg transition-all duration-200',
                  isHovered
                    ? 'bg-brand-600 scale-105'
                    : isPeak
                    ? 'bg-gradient-to-t from-brand-600 to-amber-500'
                    : 'bg-brand-500/80 hover:bg-brand-600'
                )}
                style={{ height: `${heightPercent}%` }}
              />

              {isPeak && hover === null && (
                <div
                  className="absolute left-1/2 -translate-x-1/2 text-[10px] font-black text-amber-600 whitespace-nowrap bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200"
                  style={{ bottom: `calc(${heightPercent}% + 6px)` }}
                >
                  Peak
                </div>
              )}

              {isHovered && (
                <div className="absolute z-20 left-1/2 -translate-x-1/2 bottom-full mb-2 rounded-xl bg-neutral-900 text-white p-2.5 text-xs whitespace-nowrap shadow-xl pointer-events-none border border-neutral-700">
                  <p className="font-bold">{d.label}</p>
                  <p className="text-brand-400 font-extrabold text-sm">{formatCurrency(d.value)}</p>
                  <p className="text-neutral-400 text-[10px]">{d.sub}</p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex gap-1 sm:gap-2 mt-2">
        {data.map((d, i) => (
          <span key={d.key} className="flex-1 text-center text-[10px] text-text-muted truncate font-medium">
            {data.length > 14 && i % 2 === 1 ? '' : d.label}
          </span>
        ))}
      </div>

      <div className="mt-3 text-right">
        <button
          className="text-xs font-semibold text-text-muted hover:text-text underline"
          onClick={() => setAsTable(true)}
        >
          View as data table
        </button>
      </div>
    </div>
  );
}

function RankedList({ rows }: { rows: { label: string; value: number; note: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));

  return (
    <ul className="space-y-3">
      {rows.map((row) => {
        const percent = Math.round((row.value / max) * 100);
        return (
          <li key={row.label} className="group">
            <div className="flex items-center justify-between text-sm mb-1">
              <span className="font-semibold text-text truncate max-w-[65%]">{row.label}</span>
              <div className="text-right tabular-nums">
                <span className="text-xs text-text-muted mr-2">{row.note}</span>
                <span className="font-black text-text">{formatCurrency(row.value)}</span>
              </div>
            </div>
            <div className="h-2 rounded-full bg-surface-alt overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-600 transition-all duration-500 group-hover:opacity-90"
                style={{ width: `${percent}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
