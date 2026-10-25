'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Droplets,
  HandPlatter,
  HelpCircle,
  Receipt,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { cn } from '@/shared/lib/cn';
import { formatTimeIST, minutesSince } from '@/shared/lib/formatTime';
import { panelFetch } from '../api/client';
import { panelKeys, useStaffCalls, useUpdateCall } from '../api/hooks';
import type { StaffCall } from '../api/types';
import { CALL_REASON_LABEL } from '../lib/order-flow';
import { useNow } from '../components/OrderCard';
import { EmptyState, PageHeader } from '../components/ui';

export function CallsView() {
  const { data: active = [] } = useStaffCalls();
  const { data: resolved = [] } = useQuery({
    queryKey: [...panelKeys.calls, 'resolved'],
    queryFn: () => panelFetch<StaffCall[]>('/v1/admin/staff-calls', { query: { status: 'resolved', limit: 30 } }),
  });
  const update = useUpdateCall();
  const now = useNow(10_000);

  const openCalls = active.filter((c) => c.status === 'open');
  const ackCalls = active.filter((c) => c.status === 'acknowledged');

  return (
    <>
      <PageHeader
        title="Table Service Requests"
        subtitle={
          <span className="flex items-center gap-2">
            Real-time bell alerts from diners at tables. Instant acknowledgement shows on their phone screen.
            {openCalls.length > 0 && (
              <span className="inline-flex items-center gap-1 font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md text-xs border border-amber-200">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" />
                {openCalls.length} waiting response
              </span>
            )}
          </span>
        }
      />

      {/* Metric Stats Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <div className="p-4 rounded-xl border border-border/80 bg-surface shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-amber-600 dark:text-amber-400">Waiting for Staff</p>
            <p className="text-2xl font-black text-text mt-0.5 tabular-nums">{openCalls.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
            <BellRing className="w-5 h-5 animate-bounce" />
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border/80 bg-surface shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400">Staff On The Way</p>
            <p className="text-2xl font-black text-text mt-0.5 tabular-nums">{ackCalls.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
            <UserCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border/80 bg-surface shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">Resolved Recently</p>
            <p className="text-2xl font-black text-text mt-0.5 tabular-nums">{resolved.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border/80 bg-surface shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-text-muted">Floor Coverage</p>
            <p className="text-2xl font-black text-text mt-0.5">100%</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-surface-alt text-text-muted flex items-center justify-center font-bold">
            <Users className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Active Service Requests Grid */}
      {active.length === 0 ? (
        <div className="py-16 bg-surface rounded-2xl border border-border/80 shadow-xs">
          <EmptyState
            icon={<HandPlatter className="w-12 h-12 text-emerald-500" />}
            title="All tables are well attended"
            body="When customers tap “Call Staff” for water, cutlery, or the bill, requests ring here instantly."
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {active.map((c) => {
            const age = minutesSince(c.created_at, now);
            const isUrgent = age >= 4;
            const isMedium = age >= 2;

            return (
              <div
                key={c.id}
                className={cn(
                  'relative rounded-2xl border-2 bg-surface p-5 shadow-xs transition-all flex flex-col justify-between',
                  c.status === 'open'
                    ? isUrgent
                      ? 'border-rose-500 shadow-rose-500/10'
                      : isMedium
                      ? 'border-amber-400 shadow-amber-400/10'
                      : 'border-brand-500/80 shadow-brand-500/10'
                    : 'border-blue-400/60 bg-blue-50/20'
                )}
              >
                <div>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-11 h-11 rounded-xl bg-text text-bg flex items-center justify-center font-black text-xl shadow-xs">
                        T{c.table_number}
                      </div>
                      <div>
                        <span className="text-xs font-semibold text-text-muted block">Table #{c.table_number}</span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          {getReasonIcon(c.reason)}
                          <span className="font-bold text-sm text-text">
                            {CALL_REASON_LABEL[c.reason] || c.reason}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Wait Timer */}
                    <div
                      className={cn(
                        'flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-black tabular-nums shadow-2xs',
                        isUrgent
                          ? 'bg-rose-500 text-white animate-pulse'
                          : isMedium
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-surface-alt text-text'
                      )}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      {age}m ago
                    </div>
                  </div>

                  {c.note && (
                    <div className="mt-3.5 p-3 rounded-xl bg-surface-alt/70 border border-border/60 text-xs italic text-text leading-relaxed">
                      &ldquo;{c.note}&rdquo;
                    </div>
                  )}

                  <div className="mt-4 pt-3 border-t border-border/60 flex items-center justify-between text-xs">
                    <span className="text-text-muted">Status</span>
                    {c.status === 'acknowledged' ? (
                      <span className="font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1">
                        <UserCheck className="w-3.5 h-3.5" /> {c.acknowledged_by} is on the way
                      </span>
                    ) : (
                      <span className="font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" /> Waiting for staff
                      </span>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="mt-4 pt-3 flex gap-2">
                  {c.status === 'open' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="flex-1 font-bold shadow-xs text-xs"
                      onClick={() => update.mutate({ callId: c.id, action: 'acknowledge' })}
                    >
                      On My Way
                    </Button>
                  )}
                  <Button
                    size="sm"
                    className="flex-1 font-bold shadow-xs text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                    onClick={() => update.mutate({ callId: c.id, action: 'resolve' })}
                  >
                    <Check className="w-4 h-4 mr-1" /> Request Done
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Resolved History Table */}
      {resolved.length > 0 && (
        <section className="mt-10">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-text text-base">Recently Handled Requests</h3>
            <span className="text-xs text-text-muted">Showing past 30 requests</span>
          </div>

          <div className="overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-xs">
            <table className="w-full text-sm">
              <thead className="bg-surface-alt/70 text-left text-xs uppercase tracking-wider text-text-muted">
                <tr>
                  <th className="px-4 py-3">Table</th>
                  <th className="px-4 py-3">Service Type</th>
                  <th className="px-4 py-3">Requested At</th>
                  <th className="px-4 py-3">Attended By</th>
                  <th className="px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {resolved.map((c) => (
                  <tr key={c.id} className="hover:bg-surface-alt/40 transition-colors">
                    <td className="px-4 py-3 font-black text-text">Table {c.table_number}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 font-medium text-text">
                        {getReasonIcon(c.reason)}
                        {CALL_REASON_LABEL[c.reason] || c.reason}
                      </div>
                      {c.note && <span className="text-xs text-text-muted italic block">{c.note}</span>}
                    </td>
                    <td className="px-4 py-3 text-text-muted tabular-nums">{formatTimeIST(c.created_at)}</td>
                    <td className="px-4 py-3 font-semibold text-text">{c.resolved_by ?? c.acknowledged_by ?? 'Staff'}</td>
                    <td className="px-4 py-3 text-right">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                        <Check className="w-3 h-3" /> Resolved
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

function getReasonIcon(reason: string) {
  switch (reason) {
    case 'water':
      return <Droplets className="w-4 h-4 text-sky-500" />;
    case 'bill':
      return <Receipt className="w-4 h-4 text-emerald-500" />;
    case 'clean_table':
      return <Sparkles className="w-4 h-4 text-amber-500" />;
    default:
      return <HandPlatter className="w-4 h-4 text-brand-500" />;
  }
}
