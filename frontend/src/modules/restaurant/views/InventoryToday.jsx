'use client';

import * as React from 'react';
import { ClipboardCheck, ShoppingCart } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { panelFetch } from '../api/client';
import { useInventoryWrite } from '../api/hooks';
import { Badge, Button, Callout, Card, CardHeader, EmptyState, Input, Segmented, Skeleton } from '../components/ui';

/**
 * Today · आज (M5c): the 5-minute daily routine. Count the key items (one screen, one Save), then see what to buy,
 * each line saying why. Wastage is one tap from the Ingredients tab with a fixed reason.
 */
const newRef = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
const UNIT = { g: 'kg', ml: 'l', pcs: 'pcs' };

export function InventoryToday() {
  const today = useQuery({ queryKey: ['panel', 'inventory', 'today'], queryFn: () => panelFetch('/v1/inventory/today', { noMock: true }), retry: false });
  const [days, setDays] = React.useState('1');
  const buy = useQuery({
    queryKey: ['panel', 'inventory', 'suggested', days],
    queryFn: () => panelFetch('/v1/inventory/suggested-purchases', { noMock: true, query: { days } }),
    retry: false,
  });
  const save = useInventoryWrite();
  const [counts, setCounts] = React.useState({});
  const [ref, setRef] = React.useState(newRef);
  const [result, setResult] = React.useState(null);
  const items = today.data?.items ?? [];
  const filled = items.filter((i) => String(counts[i.id] ?? '').trim() !== '');
  const submit = () => save.mutate({
    path: '/counts',
    body: { client_ref: ref, lines: filled.map((i) => ({ ingredient_id: i.id, quantity: String(counts[i.id]).trim(), unit: UNIT[i.base] || i.base })) },
  }, { onSuccess: (r) => { setResult(r); setCounts({}); setRef(newRef()); } });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="Today's count · आज की गिनती" description="Only the key items. Type what is there now; the difference is recorded with its value."
          actions={<Button variant="primary" disabled={!filled.length} loading={save.isPending} onClick={submit}><ClipboardCheck /> Save {filled.length || ''}</Button>} />
        {today.isLoading ? <Skeleton className="m-5 h-40" /> : items.length === 0 ? (
          <EmptyState title="Nothing to count yet" description="Pick your key ingredients first (Key ingredients button above)." />
        ) : (
          <ul className="divide-y divide-border">
            {items.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-5 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="text-[13px] font-medium">{i.name}</span>
                  {i.counted_today && <Badge tone="green" className="ml-1.5">counted</Badge>}
                  <span className="block text-xs text-text-muted">System: {i.on_hand_text}</span>
                </span>
                <Input value={counts[i.id] ?? ''} inputMode="decimal" placeholder="0" className="h-9 w-24 text-right" aria-label={`${i.name} counted`}
                  onChange={(e) => setCounts({ ...counts, [i.id]: e.target.value })} />
                <span className="w-8 text-xs text-text-muted">{UNIT[i.base] || i.base}</span>
              </li>
            ))}
          </ul>
        )}
        {result && (
          <Callout tone={result.variance_paise < 0 ? 'amber' : 'green'} className="m-5" title={`Saved. Difference ${formatCurrency(result.variance_paise / 100)}`}>
            {result.lines.filter((l) => l.variance_milli !== 0).map((l) => `${l.name} ${l.variance_text}`).join(' · ') || 'Everything matched.'}
          </Callout>
        )}
      </Card>
      <Card>
        <CardHeader title="What to buy · क्या खरीदें" description={buy.data?.accuracy ? `Forecasts were ${buy.data.accuracy.percent}% accurate over the last ${buy.data.accuracy.days} days.` : 'From what you usually use on this weekday, minus what you have.'}
          actions={<Segmented size="sm" value={days} onChange={setDays} options={[{ value: '1', label: '1 day' }, { value: '2', label: '2 days' }, { value: '3', label: '3 days' }]} label="Buy for" />} />
        {buy.isLoading ? <Skeleton className="m-5 h-40" /> : !(buy.data?.lines ?? []).length ? (
          <EmptyState icon={<ShoppingCart />} title="Nothing to buy" description="Stock covers the usual use. Suggestions appear once a week of orders has gone through." />
        ) : (
          <>
            <ul className="divide-y divide-border">
              {buy.data.lines.map((l) => (
                <li key={l.ingredient_id} className="px-5 py-2.5">
                  <p className="flex justify-between text-[13px]"><span className="font-medium">{l.name}</span><span className="tabular-nums font-semibold">{l.suggest_text}</span></p>
                  <p className="flex justify-between text-xs text-text-muted"><span>{l.why}</span><span className="tabular-nums">{formatCurrency(l.cost_paise / 100)}</span></p>
                </li>
              ))}
            </ul>
            <p className="px-5 py-3 text-right text-[13px]">About <span className="font-semibold">{formatCurrency(buy.data.total_paise / 100)}</span></p>
          </>
        )}
      </Card>
    </div>
  );
}
