'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock, HandPlatter } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatTimeIST, minutesSince } from '@/shared/lib/formatTime';
import { panelFetch } from '../api/client';
import { panelKeys, useStaffCalls, useUpdateCall } from '../api/hooks';
import { CALL_REASON_LABEL } from '../lib/order-flow';
import { WhatsAppBillButton } from '../components/WhatsAppBillButton';
import { useNow } from '../components/OrderCard';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  Segmented,
  Stat,
  StatGroup,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
} from '../components/ui';

const URGENT_MIN = 4;
const WARN_MIN = 2;

export function CallsView() {
  const { data: active = [] } = useStaffCalls();
  const { data: resolved = [] } = useQuery({
    queryKey: [...panelKeys.calls, 'resolved'],
    queryFn: () => panelFetch('/v1/admin/staff-calls', { query: { status: 'resolved', limit: 30 } }),
  });
  const update = useUpdateCall();
  const now = useNow(10_000);
  const [tab, setTab] = React.useState('active');

  const openCalls = active.filter((c) => c.status === 'open');
  const ackCalls = active.filter((c) => c.status === 'acknowledged');

  return (
    <div>
      <PageHeader
        title="Table requests"
        description="Diners call for water, the bill or help from their phone. Acknowledging shows on their screen."
      />

      <StatGroup className="mb-6">
        <Stat label="Waiting" tone="amber" value={openCalls.length} sub="No one has responded yet" />
        <Stat label="On the way" tone="blue" value={ackCalls.length} sub="Acknowledged by staff" />
        <Stat label="Resolved recently" tone="green" value={resolved.length} sub="Last 30 requests" />
      </StatGroup>

      <Card className="overflow-hidden">
        <CardHeader
          title={tab === 'active' ? 'Open requests' : 'Recently resolved'}
          actions={
            <Segmented
              size="sm"
              label="Request status"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'active', label: 'Open', count: active.length },
                { value: 'resolved', label: 'Resolved', count: resolved.length },
              ]}
            />
          }
        />

        {tab === 'active' ? (
          active.length === 0 ? (
            <EmptyState
              bare
              icon={<HandPlatter />}
              title="No open requests"
              description="When a diner taps call staff for water, cutlery or the bill, it rings here instantly."
            />
          ) : (
            <ul className="divide-y divide-border">
              {active.map((c) => {
                const age = minutesSince(c.created_at, now);
                const waiting = c.status === 'open';
                return (
                  <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                    <span className="w-16 shrink-0 text-sm font-semibold text-text">Table {c.table_number}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] text-text">{CALL_REASON_LABEL[c.reason] || c.reason || 'Assistance'}</p>
                      {c.note && <p className="mt-0.5 text-xs text-text-muted">{c.note}</p>}
                    </div>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 text-xs font-medium tabular-nums',
                        waiting && age >= URGENT_MIN ? 'text-tone-red-fg' : waiting && age >= WARN_MIN ? 'text-tone-amber-fg' : 'text-text-subtle'
                      )}
                    >
                      <Clock className="size-3" />
                      {age}m ago
                    </span>
                    {waiting ? (
                      <Badge tone="amber" dot>
                        Waiting
                      </Badge>
                    ) : (
                      <Badge tone="blue" dot>
                        {c.acknowledged_by || 'Staff'} on the way
                      </Badge>
                    )}
                    <div className="flex items-center gap-1.5">
                      {/* Asked for the bill: send it to the guest's WhatsApp in one tap. */}
                      {c.reason === 'bill' && <WhatsAppBillButton tableNumber={c.table_number} />}
                      {waiting && (
                        <Button size="sm" disabled={update.isPending} onClick={() => update.mutate({ callId: c.id, action: 'acknowledge' })}>
                          On my way
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={update.isPending}
                        onClick={() => update.mutate({ callId: c.id, action: 'resolve' })}
                      >
                        Done
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        ) : resolved.length === 0 ? (
          <EmptyState bare icon={<HandPlatter />} title="No resolved requests yet" description="Handled requests from today appear here." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Table</TH>
                <TH>Request</TH>
                <TH>Requested</TH>
                <TH>Handled by</TH>
                <TH align="right">Status</TH>
              </tr>
            </THead>
            <TBody>
              {resolved.map((c) => (
                <TR key={c.id}>
                  <TD className="font-medium">Table {c.table_number}</TD>
                  <TD>
                    <p className="text-[13px]">{CALL_REASON_LABEL[c.reason] || c.reason}</p>
                    {c.note && <p className="text-xs text-text-muted">{c.note}</p>}
                  </TD>
                  <TD className="tabular-nums text-text-muted">{formatTimeIST(c.created_at)}</TD>
                  <TD>{c.resolved_by ?? c.acknowledged_by ?? 'Staff'}</TD>
                  <TD align="right">
                    <Badge tone="green" dot>
                      Resolved
                    </Badge>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}

export default CallsView;
