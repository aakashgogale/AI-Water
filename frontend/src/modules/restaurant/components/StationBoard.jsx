'use client';

import * as React from 'react';
import { CheckCircle2, Flame, HandPlatter, PauseCircle, Timer } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { useKdsBoard, useKdsBump, useKdsStats, useTransitionOrder } from '../api/hooks';
import { orderPlace } from '../lib/order-flow';
import { Badge, Button, EmptyState } from './ui';

function minutesSince(ts, now) {
  if (!ts) return 0;
  return Math.max(0, Math.floor((now - new Date(ts).getTime()) / 60_000));
}

/**
 * One station's kitchen screen: only the dishes this station makes, oldest first. "Start" then "Ready" per ticket;
 * when every station has finished an order, it moves to Ready on its own (and shows on the pass).
 */
export function StationBoard({ stationId, now }) {
  const { data, isLoading } = useKdsBoard(stationId);
  const bump = useKdsBump();
  const tickets = data?.tickets ?? [];
  const todo = tickets.filter((t) => t.station_status !== 'ready');
  const done = tickets.filter((t) => t.station_status === 'ready');

  if (isLoading) return <p className="px-2 py-12 text-center text-sm text-text-subtle">Loading this station…</p>;
  if (!tickets.length) {
    return <EmptyState icon={<CheckCircle2 />} title={`${data?.station?.name || 'This station'} is clear`} description="Dishes for this station appear here as orders come in." />;
  }
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-[2fr_1fr]">
      <section aria-label="To make" className="grid content-start gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {todo.map((t) => {
          const waited = minutesSince(t.created_at, now);
          return (
            <article key={t.order_id} className={cn('rounded-card border bg-surface p-3 shadow-apple', waited >= 15 ? 'border-tone-red-line' : 'border-border/70')}>
              <header className="flex items-center justify-between gap-2">
                <p className="text-base font-bold text-text">{t.place}</p>
                <span className={cn('inline-flex items-center gap-1 text-xs font-semibold tabular-nums', waited >= 15 ? 'text-tone-red-fg' : 'text-text-muted')}>
                  <Timer className="size-3.5" /> {waited} min
                </span>
              </header>
              <p className="font-mono text-[11px] text-text-subtle">{t.order_no}</p>
              <ul className="mt-2 space-y-1">
                {t.lines.map((l, i) => (
                  <li key={i} className="text-[15px] font-semibold leading-snug text-text">
                    {l.quantity}× {l.name}
                    {l.course ? <span className="ml-1 text-[11px] font-medium text-text-muted">C{l.course}</span> : null}
                    {l.parts?.length > 0 && <span className="block text-xs font-normal text-text-muted">{l.parts.join(', ')}</span>}
                    {l.note && <span className="block text-xs font-medium text-tone-amber-fg">{l.note}</span>}
                  </li>
                ))}
              </ul>
              {t.note && <p className="mt-2 rounded-lg bg-tone-amber-soft px-2 py-1 text-xs font-medium text-tone-amber-fg">{t.note}</p>}
              {t.held_lines > 0 && (
                <p className="mt-2 inline-flex items-center gap-1 text-xs text-text-muted">
                  <PauseCircle className="size-3.5" /> {t.held_lines} held for a later course
                </p>
              )}
              <div className="mt-3">
                {t.station_status === 'preparing' ? (
                  <Button variant="primary" fullWidth loading={bump.isPending} onClick={() => bump.mutate({ orderId: t.order_id, stationId, status: 'ready' })}>
                    <CheckCircle2 /> Ready
                  </Button>
                ) : (
                  <Button fullWidth loading={bump.isPending} onClick={() => bump.mutate({ orderId: t.order_id, stationId, status: 'preparing' })}>
                    <Flame /> Start
                  </Button>
                )}
              </div>
            </article>
          );
        })}
        {todo.length === 0 && <p className="px-2 py-12 text-center text-sm text-text-subtle">Everything here is done.</p>}
      </section>
      <section aria-label="Done" className="rounded-card bg-surface-alt/60 p-2">
        <h2 className="px-2 pb-2 pt-1 text-sm font-semibold text-text">Done here ({done.length})</h2>
        <ul className="space-y-1.5">
          {done.map((t) => (
            <li key={t.order_id} className="flex items-center justify-between rounded-lg bg-surface px-3 py-2 text-sm">
              <span className="font-semibold text-text">{t.place}</span>
              <Badge tone={t.order_status === 'ready' ? 'green' : 'neutral'}>{t.order_status === 'ready' ? 'At the pass' : 'Waiting on others'}</Badge>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** The pass (expo): orders every station has finished, to hand over or serve. */
export function PassBoard({ orders, now }) {
  const transition = useTransitionOrder();
  const ready = orders.filter((o) => o.order_status === 'ready');
  if (!ready.length) return <EmptyState icon={<HandPlatter />} title="Nothing at the pass" description="Orders show here when every station has finished them." />;
  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {ready.map((o) => (
        <article key={o.id} className="rounded-card border border-tone-green-line bg-surface p-3 shadow-apple">
          <p className="text-lg font-bold text-text">{orderPlace(o)}</p>
          <p className="font-mono text-[11px] text-text-subtle">{o.order_no} · {minutesSince(o.created_at, now)} min</p>
          <ul className="mt-2 text-sm text-text">
            {(o.items || []).map((i, n) => (
              <li key={n}>{i.quantity}× {i.name}</li>
            ))}
          </ul>
          <Button className="mt-3" variant="primary" fullWidth loading={transition.isPending} onClick={() => transition.mutate({ orderId: o.id, to: 'served' })}>
            <HandPlatter /> Served
          </Button>
        </article>
      ))}
    </div>
  );
}

/** Today's average minutes from order to ready, per station. */
export function BumpTimes() {
  const { data } = useKdsStats();
  if (!data?.length) return null;
  return (
    <div className="mb-3 flex flex-wrap gap-2 text-xs text-text-muted">
      {data.map((s) => (
        <span key={s.station_id} className="rounded-full border border-border/70 bg-surface px-2.5 py-1">
          {s.name}: <span className="font-semibold tabular-nums text-text">{s.avg_minutes} min</span> avg · {s.tickets} today
        </span>
      ))}
    </div>
  );
}
