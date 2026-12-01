'use client';

import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { Flame, Receipt, UtensilsCrossed } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { useBoard, useFireCourse, useLiveTables, useMe } from '../api/hooks';
import { TableBillDrawer } from './TableBillDrawer';
import { Badge, Button, EmptyState, PageHeader, Skeleton } from '../components/ui';

const STATE = {
  free: { label: 'Free', tone: 'neutral' },
  occupied: { label: 'Seated', tone: 'blue' },
  bill: { label: 'Wants the bill', tone: 'amber' },
  attention: { label: 'Needs you', tone: 'red' },
};

/**
 * Captain mode: the captain's tables first (the ones the owner gave them in Staff), each with what to do next:
 * take an order at the table, fire the next held course, or print and settle the bill.
 */
export function CaptainView() {
  const navigate = useNavigate();
  const { data: me } = useMe();
  const { data: live, isLoading } = useLiveTables();
  const { data: board } = useBoard();
  const fire = useFireCourse();
  const [billFor, setBillFor] = React.useState(null);

  const mine = new Set((me?.assigned_tables ?? []).map(String));
  const tables = (live?.tables ?? []).filter((t) => t.is_active !== false);
  const sorted = [...tables].sort((a, b) => (mine.has(b.table_number) - mine.has(a.table_number)) || String(a.table_number).localeCompare(String(b.table_number), undefined, { numeric: true }));

  // Held dishes per table, from the live board: what the captain can still fire.
  const heldByTable = React.useMemo(() => {
    const out = {};
    (board?.orders ?? []).forEach((o) => {
      (o.items || []).forEach((i) => {
        if (!i.held || !o.table_number) return;
        const entry = (out[o.table_number] ||= { orderId: o.id, courses: new Set(), count: 0 });
        entry.count += 1;
        if (i.course) entry.courses.add(i.course);
      });
    });
    return out;
  }, [board]);

  return (
    <div>
      <PageHeader
        title="Captain"
        description={mine.size ? `Your tables: ${[...mine].join(', ')}. Take orders at the table and fire courses when the guests are ready.` : 'Take orders at the table and fire each course when the guests are ready.'}
      />
      {isLoading ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-36 rounded-card" />)}
        </div>
      ) : sorted.length === 0 ? (
        <EmptyState icon={<UtensilsCrossed />} title="No tables yet" description="The owner adds tables in Tables & QR." />
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {sorted.map((t) => {
            const state = STATE[t.state] ?? STATE.free;
            const held = heldByTable[t.table_number];
            const nextCourse = held && held.courses.size ? Math.min(...held.courses) : null;
            const isMine = mine.size === 0 || mine.has(t.table_number);
            return (
              <article key={t.id} className={cn('rounded-card border bg-surface p-3 shadow-apple', isMine ? 'border-border/70' : 'border-dashed border-border/60 opacity-70')}>
                <header className="flex items-center justify-between">
                  <p className="text-lg font-bold text-text">Table {t.table_number}</p>
                  <Badge tone={state.tone}>{state.label}</Badge>
                </header>
                <p className="mt-0.5 text-xs text-text-muted">
                  {t.due_paise > 0 ? `${formatCurrency(t.due_paise)} due` : 'Nothing due'}
                  {held ? ` · ${held.count} held` : ''}
                  {!isMine ? ' · not your table' : ''}
                </p>
                <div className="mt-3 grid gap-1.5">
                  <Button variant="primary" size="sm" disabled={!isMine} onClick={() => navigate(`/restaurant/new-order?table=${encodeURIComponent(t.table_number)}&captain=1`)}>
                    <UtensilsCrossed /> Take order
                  </Button>
                  {held && (
                    <Button size="sm" loading={fire.isPending} onClick={() => fire.mutate({ orderId: held.orderId, course: nextCourse })}>
                      <Flame /> Fire {nextCourse ? `course ${nextCourse}` : 'held dishes'}
                    </Button>
                  )}
                  {t.is_occupied && (
                    <Button size="sm" disabled={!isMine} onClick={() => setBillFor(t.table_number)}>
                      <Receipt /> Bill
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {billFor && <TableBillDrawer number={billFor} onClose={() => setBillFor(null)} />}
    </div>
  );
}

export default CaptainView;
