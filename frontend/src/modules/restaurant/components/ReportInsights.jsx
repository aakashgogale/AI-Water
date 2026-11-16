'use client';

import * as React from 'react';
import { Ban, Lock, Repeat, Sparkles, Tag, UtensilsCrossed } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { FEATURE_TEXT, UpgradeAction, usePlan } from './PlanGate';
import { Callout, Card, CardHeader, Stat, StatGroup, Table, TBody, TD, TH, THead, TR } from './ui';

const pct = (v) => (v == null ? '—' : `${v}%`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * "Where the money comes from" for the chosen period: the AI waiter, "Complete your meal" suggestions,
 * returning guests, cancellations and promo codes. Every number comes from the server's report for the range.
 */
export function ReportInsights({ insights }) {
  if (!insights) return null;
  const { ai_waiter: ai, suggestions: sug, guests, cancellations: cancel, discounts: disc } = insights;
  const growthLocked = ai?.locked || sug?.locked || guests?.locked;
  const stats = 2 + [ai, sug, guests].filter((b) => !b?.locked).length;

  return (
    <section aria-labelledby="insights-title" className="space-y-4">
      <div>
        <h2 id="insights-title" className="text-[15px] font-semibold tracking-[-0.01em] text-text">
          Where your sales come from
        </h2>
        <p className="text-[13px] text-text-muted">What HelloTable features brought in, and what was lost, in this period.</p>
      </div>

      <StatGroup className={cn(stats === 5 && 'lg:grid-cols-5', stats % 2 === 1 && 'max-lg:[&>*:last-child]:col-span-2')}>
        {!ai?.locked && (
          <Stat
            label="AI waiter sales"
            tone="violet"
            value={formatCurrency(ai.revenue_paise)}
            sub={ai.orders ? `${plural(ai.orders, 'order')} · ${pct(ai.share_of_sales_pct)} of sales` : 'No AI orders yet'}
          />
        )}
        {!sug?.locked && (
          <Stat
            label="Complete your meal"
            tone="green"
            value={formatCurrency(sug.revenue_paise)}
            sub={sug.items ? `${plural(sug.items, 'dish')} added from suggestions` : 'No suggestions taken yet'}
          />
        )}
        {!guests?.locked && (
          <Stat
            label="Returning guests"
            tone="blue"
            value={pct(guests.repeat_rate_pct)}
            sub={guests.guests ? `${guests.returning} of ${plural(guests.guests, 'guest')} came back` : 'No guest numbers yet'}
          />
        )}
        <Stat
          label="Discounts given"
          tone="amber"
          value={formatCurrency(disc.discount_paise)}
          sub={disc.orders ? `${plural(disc.orders, 'order')} · ${pct(disc.pct_of_sales)} of sales` : 'No discounts'}
        />
        <Stat
          label="Lost orders"
          tone="red"
          value={formatCurrency(cancel.lost_paise)}
          sub={cancel.orders ? `${plural(cancel.orders, 'order')} cancelled or expired` : 'None lost'}
        />
      </StatGroup>

      {growthLocked && <LockedGrowth />}

      <div className="grid gap-6 lg:grid-cols-2">
        {!ai?.locked && <AiWaiterCard ai={ai} />}
        {!sug?.locked && <SuggestionsCard sug={sug} />}
        {!guests?.locked && <GuestsCard guests={guests} />}
        <CancellationsCard cancel={cancel} />
        <DiscountsCard disc={disc} />
      </div>
    </section>
  );
}

function LockedGrowth() {
  const plan = usePlan();
  const target = plan.upgrades.advanced_analytics;
  return (
    <Callout
      tone="violet"
      icon={<Lock />}
      title="See what the AI waiter, meal suggestions and returning guests earn you"
      actions={<UpgradeAction planName={target?.name} />}
    >
      {FEATURE_TEXT.advanced_analytics.body} Included in {target?.name || 'a higher plan'}.
    </Callout>
  );
}

function Metric({ label, value, sub }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-text-muted">{label}</p>
      <p className="mt-0.5 text-[15px] font-semibold tabular-nums text-text">{value}</p>
      {sub && <p className="text-[11px] text-text-subtle">{sub}</p>}
    </div>
  );
}

function Metrics({ children }) {
  return <div className="grid grid-cols-2 gap-x-4 gap-y-3 px-4 pb-4 sm:grid-cols-3">{children}</div>;
}

function Empty({ children }) {
  return <p className="px-4 pb-6 pt-2 text-center text-[13px] text-text-muted">{children}</p>;
}

function DishTable({ rows, label = 'Dish' }) {
  if (!rows?.length) return null;
  return (
    <Table>
      <THead>
        <tr>
          <TH>{label}</TH>
          <TH align="right">Qty</TH>
          <TH align="right">Revenue</TH>
        </tr>
      </THead>
      <TBody>
        {rows.map((d) => (
          <TR key={d.name}>
            <TD className="max-w-[200px] truncate">{d.name}</TD>
            <TD align="right" className="text-text-muted">{d.quantity}</TD>
            <TD align="right" className="font-medium">{formatCurrency(d.revenue_paise)}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

function AiWaiterCard({ ai }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader title={<span className="inline-flex items-center gap-1.5"><Sparkles className="size-4 text-tone-violet-fg" /> AI waiter</span>} description="Chats with guests and the orders it helped build." />
      {ai.chats === 0 && ai.orders === 0 ? (
        <Empty>No guest chatted with the AI waiter in this period.</Empty>
      ) : (
        <>
          <Metrics>
            <Metric label="Tables that chatted" value={ai.chats} sub={plural(ai.messages, 'message')} />
            <Metric label="Orders via AI" value={ai.orders} sub={`${pct(ai.conversion_pct)} of chats ordered`} />
            <Metric label="AI sales" value={formatCurrency(ai.revenue_paise)} sub={`${pct(ai.share_of_sales_pct)} of all sales`} />
            <Metric
              label="Avg. AI order"
              value={formatCurrency(ai.avg_order_paise)}
              sub={ai.avg_other_order_paise ? `vs ${formatCurrency(ai.avg_other_order_paise)} without AI` : undefined}
            />
          </Metrics>
          <DishTable rows={ai.top_dishes} label="Top dishes in AI orders" />
        </>
      )}
    </Card>
  );
}

function SuggestionsCard({ sug }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={<span className="inline-flex items-center gap-1.5"><UtensilsCrossed className="size-4 text-tone-green-fg" /> Complete your meal</span>}
        description="Dishes guests added from the suggestions in their cart."
      />
      {sug.items === 0 ? (
        <Empty>No suggested dishes were added in this period.</Empty>
      ) : (
        <>
          <Metrics>
            <Metric label="Dishes added" value={sug.items} />
            <Metric label="Extra sales" value={formatCurrency(sug.revenue_paise)} sub={`${pct(sug.share_of_sales_pct)} of all sales`} />
            <Metric label="Orders with one" value={sug.orders} sub={`${pct(sug.orders_pct)} of orders`} />
          </Metrics>
          <DishTable rows={sug.top_dishes} label="Most added" />
        </>
      )}
    </Card>
  );
}

function GuestsCard({ guests }) {
  const total = Math.max(1, guests.guests);
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={<span className="inline-flex items-center gap-1.5"><Repeat className="size-4 text-tone-blue-fg" /> New and returning guests</span>}
        description="By phone number. Returning: ordered here before this period, or on more than one day in it."
      />
      {guests.guests === 0 ? (
        <Empty>No guest gave a phone number in this period.</Empty>
      ) : (
        <div className="space-y-4 px-4 pb-4">
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-strong" aria-hidden="true">
            <span className="h-full bg-tone-blue" style={{ width: `${(guests.returning / total) * 100}%` }} />
            <span className="h-full bg-tone-gray" style={{ width: `${(guests.new / total) * 100}%` }} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Metric label="Returning" value={guests.returning} sub={`${formatCurrency(guests.returning_revenue_paise)} · ${pct(guests.returning_share_of_sales_pct)} of sales`} />
            <Metric label="New" value={guests.new} sub={formatCurrency(guests.new_revenue_paise)} />
          </div>
          {guests.orders_without_phone > 0 && (
            <p className="text-[11px] text-text-subtle">{plural(guests.orders_without_phone, 'order')} had no phone number and are not counted here.</p>
          )}
        </div>
      )}
    </Card>
  );
}

const WHO = { staff: 'By staff', guest: 'By guests', automatic: 'Automatically (unpaid)' };

function CancellationsCard({ cancel }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={<span className="inline-flex items-center gap-1.5"><Ban className="size-4 text-tone-red-fg" /> Cancelled and expired</span>}
        description="Orders that never turned into sales, and why."
      />
      {cancel.orders === 0 ? (
        <Empty>No orders were cancelled or expired in this period.</Empty>
      ) : (
        <>
          <Metrics>
            <Metric label="Lost orders" value={cancel.orders} sub={`${pct(cancel.rate_pct)} of all orders`} />
            <Metric label="Value lost" value={formatCurrency(cancel.lost_paise)} />
            <Metric label="Cancelled · expired" value={`${cancel.cancelled} · ${cancel.expired}`} />
          </Metrics>
          <div className="flex flex-wrap gap-1.5 px-4 pb-3">
            {Object.entries(cancel.by_whom).map(([who, n]) => (
              <span key={who} className="rounded-full bg-surface-alt px-2.5 py-1 text-[11px] font-medium text-text-muted">
                {WHO[who] ?? who}: {n}
              </span>
            ))}
          </div>
          <Table>
            <THead>
              <tr>
                <TH>Reason</TH>
                <TH align="right">Orders</TH>
                <TH align="right">Value</TH>
              </tr>
            </THead>
            <TBody>
              {cancel.reasons.map((r) => (
                <TR key={r.reason}>
                  <TD className={cn('max-w-[240px] truncate', r.reason === 'No reason given' && 'text-text-muted')} title={r.reason}>
                    {r.reason}
                  </TD>
                  <TD align="right" className="text-text-muted">{r.orders}</TD>
                  <TD align="right" className="font-medium">{formatCurrency(r.value_paise)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </>
      )}
    </Card>
  );
}

function DiscountsCard({ disc }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={<span className="inline-flex items-center gap-1.5"><Tag className="size-4 text-tone-amber-fg" /> Cost of discounts</span>}
        description="What promo codes took off the bill, code by code."
      />
      {disc.orders === 0 ? (
        <Empty>No discounts were given in this period.</Empty>
      ) : (
        <>
          <Metrics>
            <Metric label="Discounts given" value={formatCurrency(disc.discount_paise)} sub={`${pct(disc.pct_of_sales)} of sales before discount`} />
            <Metric label="Orders with a discount" value={disc.orders} />
          </Metrics>
          <Table>
            <THead>
              <tr>
                <TH>Code</TH>
                <TH align="right">Orders</TH>
                <TH align="right">Discount</TH>
                <TH align="right">Sales</TH>
              </tr>
            </THead>
            <TBody>
              {disc.by_code.map((c) => (
                <TR key={c.code}>
                  <TD className="font-mono text-[12px]">{c.code}</TD>
                  <TD align="right" className="text-text-muted">{c.orders}</TD>
                  <TD align="right" className="font-medium text-tone-amber-fg">−{formatCurrency(c.discount_paise)}</TD>
                  <TD align="right">{formatCurrency(c.revenue_paise)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </>
      )}
    </Card>
  );
}

/** The insights as CSV rows, appended to the report export. */
export function insightRows(insights) {
  if (!insights) return [];
  const rupees = (p) => (p || 0) / 100;
  const rows = [[], ['Insight', 'Value']];
  const { ai_waiter: ai, suggestions: sug, guests, cancellations: cancel, discounts: disc } = insights;
  if (!ai?.locked) {
    rows.push(['AI waiter chats (tables)', ai.chats], ['AI waiter orders', ai.orders], ['AI waiter sales (₹)', rupees(ai.revenue_paise)], ['AI chat to order (%)', ai.conversion_pct ?? '']);
  }
  if (!sug?.locked) rows.push(['Suggested dishes added', sug.items], ['Suggestion sales (₹)', rupees(sug.revenue_paise)]);
  if (!guests?.locked) rows.push(['Guests with phone', guests.guests], ['Returning guests', guests.returning], ['Repeat rate (%)', guests.repeat_rate_pct ?? '']);
  rows.push(['Discounts given (₹)', rupees(disc.discount_paise)], ['Cancelled or expired orders', cancel.orders], ['Value lost (₹)', rupees(cancel.lost_paise)]);
  if (cancel.reasons.length) {
    rows.push([], ['Cancellation reason', 'Orders', 'Value (₹)']);
    cancel.reasons.forEach((r) => rows.push([r.reason, r.orders, rupees(r.value_paise)]));
  }
  if (disc.by_code.length) {
    rows.push([], ['Promo code', 'Orders', 'Discount (₹)', 'Sales (₹)']);
    disc.by_code.forEach((c) => rows.push([c.code, c.orders, rupees(c.discount_paise), rupees(c.revenue_paise)]));
  }
  return rows;
}

export default ReportInsights;
