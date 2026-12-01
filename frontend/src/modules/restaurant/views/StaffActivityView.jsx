'use client';

import * as React from 'react';
import { Download, UserCheck } from 'lucide-react';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { downloadCsv, useStaffActivity } from '../api/hooks';
import { Badge, Button, Card, CardHeader, EmptyState, Input, PageHeader, Skeleton, Table, TBody, TD, TH, THead, TR } from '../components/ui';

/** Staff activity (8.3): per person counts, and every cancel, discount, take-off and refund with who, when and why. */

const TZ = 'Asia/Kolkata';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const when = (at) => new Date(at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: TZ });
const COLS = [['orders_entered', 'Orders entered'], ['moved_along', 'Status changes'], ['payments', 'Payments'], ['cancels', 'Cancels'],
  ['discounts', 'Discounts'], ['taken_off', 'Dishes taken off'], ['refunds', 'Refunds'], ['other_actions', 'Other']];
const RED = new Set(['cancels', 'discounts', 'taken_off', 'refunds']);

export function StaffActivityView() {
  const [from, setFrom] = React.useState(today());
  const [to, setTo] = React.useState(today());
  const { data, isLoading, error } = useStaffActivity(from, to);
  return (
    <div>
      <PageHeader title="Staff activity" description="Who did what: orders, payments, and every cancel, discount and refund with the reason."
        actions={
          <div className="flex items-center gap-1.5">
            <Input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="h-8 w-[150px]" aria-label="From" />
            <span className="text-text-muted">to</span>
            <Input type="date" value={to} min={from} max={today()} onChange={(e) => e.target.value && setTo(e.target.value)} className="h-8 w-[150px]" aria-label="To" />
            <Button size="sm" onClick={() => downloadCsv('/v1/staff-activity/export.csv', { date_from: from, date_to: to }, `staff-activity-${from}-${to}.csv`)}><Download /> CSV</Button>
          </div>
        } />
      {error ? <Card className="p-6 text-[13px] text-tone-red-fg">{error.message}</Card> : isLoading || !data ? <Skeleton className="h-64 rounded-card" /> : (
        <div className="grid gap-4">
          <Card>
            <CardHeader title="By person" />
            {data.staff.length === 0 ? <EmptyState icon={<UserCheck />} title="No activity" description="Nothing recorded for these days." /> : (
              <Table>
                <THead><TR><TH>Who</TH>{COLS.map(([k, l]) => <TH key={k} className="text-right">{l}</TH>)}</TR></THead>
                <TBody>
                  {data.staff.map((r) => (
                    <TR key={r.name}>
                      <TD className="font-medium">{r.name}</TD>
                      {COLS.map(([k]) => <TD key={k} className="text-right tabular-nums">{r[k] ? (RED.has(k) ? <Badge tone="amber">{r[k]}</Badge> : r[k]) : '—'}</TD>)}
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
          <Card>
            <CardHeader title="Cancels, discounts and refunds" description={data.events_total > data.events.length ? `Latest ${data.events.length} of ${data.events_total}` : undefined} />
            {data.events.length === 0 ? <p className="px-5 pb-5 text-[13px] text-text-muted">None. Good day.</p> : (
              <Table>
                <THead><TR><TH>When</TH><TH>Who</TH><TH>What</TH><TH>Order</TH><TH className="text-right">Order total</TH><TH>Note</TH></TR></THead>
                <TBody>
                  {data.events.map((e, i) => (
                    <TR key={i}>
                      <TD className="whitespace-nowrap text-xs">{when(e.at)}</TD>
                      <TD>{e.who}</TD>
                      <TD><Badge tone={e.what.startsWith('Cancel') ? 'red' : 'amber'}>{e.what}</Badge></TD>
                      <TD className="text-xs">{e.place}<div className="font-mono text-text-muted">{e.order_no}</div></TD>
                      <TD className="text-right tabular-nums">{formatCurrency((e.total_paise || 0) / 100)}</TD>
                      <TD className="max-w-xs text-xs text-text-muted">{e.note}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

export default StaffActivityView;
