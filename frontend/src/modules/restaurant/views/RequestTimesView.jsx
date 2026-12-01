'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Timer } from 'lucide-react';
import { panelFetch } from '../api/client';
import { Badge, Card, CardHeader, EmptyState, Input, PageHeader, Segmented, Skeleton, Stat, StatGroup, Table, TBody, TD, TH, THead, TR } from '../components/ui';

/** Table requests → Response times: how fast water, bill and waiter calls are answered, and where it is slow. */
const TZ = 'Asia/Kolkata';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const dur = (s) => (s == null ? '—' : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`);
const SOURCE = { button: 'Table button', qr_link: 'QR link', guest_app: 'Guest app' };
const GROUPS = [['by_table', 'Table'], ['by_staff', 'Staff'], ['by_hour', 'Hour'], ['by_source', 'From'], ['by_reason', 'Request']];

export function RequestTimesView() {
  const [from, setFrom] = React.useState(today());
  const [to, setTo] = React.useState(today());
  const [group, setGroup] = React.useState('by_table');
  const q = useQuery({
    queryKey: ['panel', 'request-times', from, to],
    queryFn: () => panelFetch('/v1/staff-activity/table-requests', { noMock: true, query: { date_from: from, date_to: to } }),
    retry: false,
  });
  const r = q.data;
  return (
    <div className="space-y-4">
      <PageHeader title="Response times · जवाब का समय" description="How long guests wait after calling: from the table button, their phone or the QR link."
        actions={
          <div className="flex items-center gap-1.5">
            <Input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="h-8 w-[150px]" aria-label="From" />
            <span className="text-text-muted">to</span>
            <Input type="date" value={to} min={from} max={today()} onChange={(e) => e.target.value && setTo(e.target.value)} className="h-8 w-[150px]" aria-label="To" />
          </div>
        } />
      {q.isLoading ? <Skeleton className="h-48 rounded-card" /> : q.isError ? <EmptyState title="Not available" description={q.error?.message} /> : r.requests === 0 ? (
        <EmptyState icon={<Timer />} title="No requests in these days" />
      ) : (
        <>
          <StatGroup>
            <Stat label="Requests" value={r.requests} sub={`${r.unanswered} not answered`} />
            <Stat label="Typical wait" value={dur(r.median_seconds)} sub={`9 in 10 within ${dur(r.p90_seconds)}`} />
            <Stat label={`Slower than ${dur(r.slow_after_seconds)}`} value={r.slow} tone={r.slow ? 'red' : undefined} />
            <Stat label="Typical time to done" value={dur(r.median_resolve_seconds)} />
          </StatGroup>
          <Card>
            <CardHeader title="Breakdown" actions={<Segmented size="sm" value={group} onChange={setGroup} label="By" options={GROUPS.map(([v, l]) => ({ value: v, label: l }))} />} />
            <Table>
              <THead><TR><TH>{GROUPS.find(([v]) => v === group)[1]}</TH><TH className="text-right">Requests</TH><TH className="text-right">Typical wait</TH><TH className="text-right">9 in 10 within</TH><TH className="text-right">Slow</TH></TR></THead>
              <TBody>
                {r[group].map((row) => (
                  <TR key={row.key}>
                    <TD className="font-medium">{group === 'by_source' ? SOURCE[row.key] || row.key : group === 'by_table' ? `Table ${row.key}` : row.key}</TD>
                    <TD className="text-right">{row.requests}</TD>
                    <TD className="text-right tabular-nums">{dur(row.median_seconds)}</TD>
                    <TD className="text-right tabular-nums">{dur(row.p90_seconds)}</TD>
                    <TD className="text-right">{row.slow ? <Badge tone="red">{row.slow}</Badge> : '—'}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
          {r.slowest.length > 0 && (
            <Card>
              <CardHeader title="Slowest" />
              <Table>
                <THead><TR><TH>When</TH><TH>Table</TH><TH>Request</TH><TH>From</TH><TH>Answered by</TH><TH className="text-right">Waited</TH></TR></THead>
                <TBody>
                  {r.slowest.map((s, i) => (
                    <TR key={i}>
                      <TD className="text-xs text-text-muted">{new Date(s.at).toLocaleString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</TD>
                      <TD>{s.table}</TD><TD>{s.reason}</TD><TD>{SOURCE[s.source] || s.source}</TD><TD>{s.by}</TD>
                      <TD className="text-right font-semibold tabular-nums text-tone-red-fg">{dur(s.seconds)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

export default RequestTimesView;
