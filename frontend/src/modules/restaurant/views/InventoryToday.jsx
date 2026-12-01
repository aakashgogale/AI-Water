'use client';

import * as React from 'react';
import { ClipboardCheck, ShoppingCart, TrendingUp } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { panelFetch, usePanelAuth } from '../api/client';
import { useInventoryWrite } from '../api/hooks';
import { Badge, Button, Callout, Card, CardHeader, EmptyState, Input, Segmented, Skeleton } from '../components/ui';

/**
 * Today · आज (M5c): the 5-minute daily routine. Count the key items (one screen, one Save), then see what to buy,
 * each line saying why. Wastage is one tap from the Ingredients tab with a fixed reason.
 */
const newRef = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
const UNIT = { g: 'kg', ml: 'l', pcs: 'pcs' };

export function InventoryToday() {
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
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
      {isOwner && <Margins />}
    </div>
  );
}

const pct = (bp) => (bp == null ? '—' : `${(bp / 100).toFixed(0)}%`);

/** Owner: dishes above the target food cost (with a suggested price) and recent ingredient price rises. */
function Margins() {
  const report = useQuery({ queryKey: ['panel', 'inventory', 'margins'], queryFn: () => panelFetch('/v1/inventory/margins', { noMock: true }), retry: false });
  const save = useInventoryWrite('Target saved');
  const [target, setTarget] = React.useState('');
  React.useEffect(() => {
    if (report.data) setTarget(String(report.data.target_food_cost_bp / 100));
  }, [report.data]);
  if (!report.data) return null;
  const r = report.data;
  return (
    <Card className="lg:col-span-2">
      <CardHeader title="Margins · मुनाफ़ा" description="Dishes whose food cost is above your target, with a price that would bring them back. Menu prices never change by themselves."
        actions={
          <div className="flex items-center gap-1.5 text-[13px]">
            Target food cost
            <Input value={target} onChange={(e) => setTarget(e.target.value.replace(/[^\d]/g, ''))} className="h-8 w-14 text-right" aria-label="Target food cost %" />%
            <Button size="sm" loading={save.isPending} disabled={!Number(target)} onClick={() => save.mutate({ path: '/margins', method: 'PUT', body: { target_food_cost_bp: Number(target) * 100 } })}>Save</Button>
          </div>
        } />
      <div className="grid gap-4 p-5 md:grid-cols-2">
        <div>
          <p className="mb-2 text-[13px] font-semibold">Above target ({r.over_target.length} of {r.dishes_costed} costed dishes)</p>
          {r.over_target.length === 0 ? <p className="text-xs text-text-muted">All costed dishes are within your target.</p> : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {r.over_target.slice(0, 15).map((d) => (
                <li key={`${d.item_id}:${d.variant_id || ''}`} className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]">
                  <span className="min-w-0 flex-1 truncate">{d.name}<span className="block text-xs text-text-muted">cost {formatCurrency(d.cost_paise / 100)} · food cost {pct(d.food_cost_bp)}</span></span>
                  <span className="text-right tabular-nums">{formatCurrency(d.price_paise / 100)} → <span className="font-semibold text-tone-green-fg">{formatCurrency(d.suggested_price_paise / 100)}</span></span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold"><TrendingUp className="size-4" /> Price rises (14 days)</p>
          {r.price_alerts.length === 0 ? <p className="text-xs text-text-muted">No ingredient got more than {r.price_alert_bp / 100}% dearer.</p> : (
            <ul className="space-y-2">
              {r.price_alerts.map((a, i) => (
                <li key={i} className="rounded-lg border border-tone-amber/40 px-3 py-2 text-[13px]">
                  <span className="font-medium">{a.name}</span> up {a.rise_percent}%: {formatCurrency(a.old_paise / 100)} → {formatCurrency(a.new_paise / 100)} per {a.per}
                  {a.dishes.length > 0 && <span className="block text-xs text-text-muted">Hits {a.dishes.map((d) => d.name + (d.over ? ' (above target)' : '')).join(', ')}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
