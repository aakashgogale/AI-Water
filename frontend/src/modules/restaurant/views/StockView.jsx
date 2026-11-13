'use client';

import * as React from 'react';
import { Link } from 'react-router-dom';
import { Boxes, Search, TriangleAlert } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { useChangeStock, useStock } from '../api/hooks';
import { Badge, Button, Callout, Card, CardHeader, EmptyState, Input, PageHeader, Skeleton, Stat, StatGroup } from '../components/ui';
import { PhotoThumb } from './menu/menuShared';

const STATE = {
  sold_out: { tone: 'red', label: 'Sold out' },
  low: { tone: 'amber', label: 'Running low' },
  ok: { tone: 'green', label: 'In stock' },
};

/**
 * Stock during service: dishes that are counted, with one-tap restock. Orders count down by themselves
 * (live, from every device); at 0 a dish is sold out for guests, the AI waiter and the counter.
 */
export function StockView() {
  const { data, isLoading, isError, refetch } = useStock();
  const change = useChangeStock();
  const [search, setSearch] = React.useState('');
  const [busy, setBusy] = React.useState(null);

  const rows = data ?? [];
  const counted = rows.filter((r) => r.state !== 'untracked');
  const q = search.trim().toLowerCase();
  const others = rows.filter((r) => r.state === 'untracked' && (!q || `${r.name} ${r.category}`.toLowerCase().includes(q)));
  const soldOut = counted.filter((r) => r.state === 'sold_out').length;
  const low = counted.filter((r) => r.state === 'low').length;

  const apply = (row, body) => {
    setBusy(row.id);
    change.mutate({ itemId: row.id, ...body }, { onSettled: () => setBusy(null) });
  };

  return (
    <div>
      <PageHeader
        title="Stock"
        description="For dishes made in batches. Every order counts down by itself, cancelled orders give it back, and at 0 the dish is sold out. Restock here when the kitchen makes more."
      />

      {isError && (
        <Callout tone="red" icon={<TriangleAlert />} title="Couldn't load stock" className="mb-6" actions={<Button size="sm" onClick={() => refetch()}>Retry</Button>}>
          Check the connection and try again.
        </Callout>
      )}

      {isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-24 rounded-card" />
          <Skeleton className="h-80 rounded-card" />
        </div>
      ) : (
        <>
          <StatGroup className="mb-6">
            <Stat label="Counted dishes" value={counted.length} sub={counted.length ? 'Count down with each order' : 'None yet'} />
            <Stat label="Sold out" tone={soldOut ? 'red' : 'gray'} value={soldOut} sub={soldOut ? 'Hidden from guests' : 'Nothing has run out'} />
            <Stat label="Running low" tone={low ? 'amber' : 'gray'} value={low} sub="At or below the warning level" />
          </StatGroup>

          <Card className="mb-6 overflow-hidden">
            <CardHeader title="Counted dishes" description="Tap + to restock. Sold-out dishes come back the moment they have stock." />
            {counted.length === 0 ? (
              <EmptyState
                bare
                icon={<Boxes />}
                title="No dish is counted yet"
                description="Pick a dish below (or turn on “Track stock” in the dish editor) to start counting it."
              />
            ) : (
              <ul className="divide-y divide-border/70">
                {counted.map((r) => (
                  <CountedRow key={r.id} row={r} busy={busy === r.id} onChange={(body) => apply(r, body)} />
                ))}
              </ul>
            )}
          </Card>

          <Card className="overflow-hidden">
            <CardHeader title="Not counted" description="Unlimited: only the Available switch decides. Start counting a dish by entering how many are ready." />
            <div className="border-b border-border/70 px-5 py-3">
              <div className="relative max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-subtle" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a dish…" className="pl-9" aria-label="Find a dish" />
              </div>
            </div>
            {others.length === 0 ? (
              <EmptyState bare title={q ? 'No dish matches' : 'Every dish is counted'} />
            ) : (
              <ul className="divide-y divide-border/70">
                {others.slice(0, 60).map((r) => (
                  <StartRow key={r.id} row={r} busy={busy === r.id} onStart={(n) => apply(r, { set: n })} />
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function CountedRow({ row, busy, onChange }) {
  const [value, setValue] = React.useState('');
  const meta = STATE[row.state] ?? STATE.ok;
  const submit = (e) => {
    e.preventDefault();
    if (value.trim() === '') return;
    onChange({ set: Number(value) });
    setValue('');
  };
  return (
    <li className={cn('flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center', busy && 'opacity-70')}>
      <Link to={`/restaurant/menu/item/${row.id}`} className="flex min-w-0 flex-1 items-center gap-3">
        <PhotoThumb url={row.image_url} className="size-11 rounded-[10px]" />
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-[14px] font-semibold text-text">{row.name}</span>
            <Badge tone={meta.tone} dot>
              {meta.label}
            </Badge>
            {!row.is_available && <Badge tone="gray">Switched off</Badge>}
          </span>
          <span className="mt-0.5 block text-xs text-text-muted">
            {row.category}
            {row.stock_daily != null ? ` · refills to ${row.stock_daily} every morning` : ''} · warns at {row.stock_low_at}
          </span>
        </span>
      </Link>
      <div className="flex items-center gap-2 pl-14 sm:pl-0">
        <span
          className={cn(
            'w-14 text-right text-[26px] font-bold leading-none tabular-nums tracking-tight',
            row.state === 'sold_out' ? 'text-tone-red-fg' : row.state === 'low' ? 'text-tone-amber-fg' : 'text-text'
          )}
          aria-label={`${row.stock} left`}
        >
          {row.stock}
        </span>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="secondary" disabled={busy || row.stock <= 0} onClick={() => onChange({ add: -1 })} aria-label="One less">
            −1
          </Button>
          {[1, 5, 10].map((n) => (
            <Button key={n} size="sm" variant="secondary" disabled={busy} onClick={() => onChange({ add: n })}>
              +{n}
            </Button>
          ))}
        </div>
        <form onSubmit={submit} className="flex items-center gap-1">
          <Input
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
            inputMode="numeric"
            placeholder="Set"
            className="h-7 w-16 text-center text-[13px] tabular-nums"
            aria-label={`Set stock for ${row.name}`}
          />
          <Button size="sm" type="submit" variant="primary" disabled={busy || value.trim() === ''}>
            Set
          </Button>
        </form>
      </div>
    </li>
  );
}

function StartRow({ row, busy, onStart }) {
  const [value, setValue] = React.useState('');
  return (
    <li className="flex items-center gap-3 px-5 py-2.5">
      <PhotoThumb url={row.image_url} className="size-9 rounded-[8px]" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-text">{row.name}</span>
        <span className="block text-xs text-text-muted">{row.category}</span>
      </span>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim() !== '') onStart(Number(value));
        }}
        className="flex items-center gap-1"
      >
        <Input
          value={value}
          onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
          inputMode="numeric"
          placeholder="How many?"
          className="h-7 w-24 text-center text-[13px]"
          aria-label={`Portions of ${row.name}`}
        />
        <Button size="sm" type="submit" disabled={busy || value.trim() === ''} loading={busy}>
          Start counting
        </Button>
      </form>
    </li>
  );
}

export default StockView;
