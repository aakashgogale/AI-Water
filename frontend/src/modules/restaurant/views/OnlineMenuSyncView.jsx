'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { panelFetch } from '../api/client';
import { usePanelMutationLike } from './hubHooks';
import { Badge, Button, Callout, Card, CardHeader, EmptyState, Input, PageHeader, Segmented, Skeleton, Table, TBody, TD, TH, THead, TR, Toggle } from '../components/ui';

/**
 * Online orders → Menu sync: one master menu; each platform gets it through its own price rule (e.g. +12%, rounded
 * to ₹5). See exactly what will change before publishing. Sold out in one tap everywhere. Dine-in, QR and counter
 * prices never change here.
 */
const rs = (p) => formatCurrency((p || 0) / 100);

export function OnlineMenuSyncView() {
  const [channel, setChannel] = React.useState('swiggy');
  const view = useQuery({ queryKey: ['panel', 'hub', 'menu', channel], queryFn: () => panelFetch(`/v1/hub/menu/${channel}`, { noMock: true }), retry: false });
  const rules = usePanelMutationLike((body) => panelFetch(`/v1/hub/menu/${channel}/rules`, { method: 'PUT', body }), ['panel', 'hub', 'menu'], 'Rule saved');
  const publish = usePanelMutationLike(() => panelFetch(`/v1/hub/menu/${channel}/publish`, { method: 'POST' }), ['panel', 'hub', 'menu'], 'Sent to the platform');
  const avail = usePanelMutationLike((v) => panelFetch(`/v1/hub/menu/items/${v.id}/availability`, { method: 'POST', body: { available: v.available } }), ['panel', 'hub', 'menu']);
  const [percent, setPercent] = React.useState('');
  const [roundTo, setRoundTo] = React.useState('');
  React.useEffect(() => {
    if (view.data) {
      setPercent(String(view.data.rule.percent_bp / 100));
      setRoundTo(String(view.data.rule.round_to / 100));
    }
  }, [view.data]);
  const d = view.data?.diff;
  const items = Object.entries(view.data?.items ?? {});
  return (
    <div className="space-y-4">
      <PageHeader title="Menu sync · मेनू सिंक" description="Your one menu, sent to each platform with its own prices. Your dine-in, QR and counter prices never change here."
        actions={<Segmented value={channel} onChange={setChannel} label="Platform" options={[{ value: 'swiggy', label: 'Swiggy' }, { value: 'zomato', label: 'Zomato' }, { value: 'ondc', label: 'ONDC' }]} />} />
      {view.isLoading ? <Skeleton className="h-64 rounded-card" /> : view.isError ? <EmptyState title="Not available" description={view.error?.message} /> : (
        <>
          <Card>
            <CardHeader title="Price rule" description="Platforms take commission, so many restaurants list a little higher there." />
            <div className="flex flex-wrap items-end gap-3 px-5 pb-5 text-[13px]">
              <label className="grid gap-1">Mark-up %<Input value={percent} onChange={(e) => setPercent(e.target.value)} inputMode="decimal" className="h-9 w-24" /></label>
              <label className="grid gap-1">Round up to ₹<Input value={roundTo} onChange={(e) => setRoundTo(e.target.value)} inputMode="numeric" className="h-9 w-24" /></label>
              <Button loading={rules.isPending} onClick={() => rules.mutate({ percent: Number(percent) || 0, round_to_paise: Math.max(1, Math.round((Number(roundTo) || 1) * 100)) })}>Save rule</Button>
            </div>
          </Card>
          <Card>
            <CardHeader title={view.data.changes ? `${view.data.changes} change${view.data.changes === 1 ? '' : 's'} to publish` : 'Up to date'}
              description={view.data.published_at ? `Last accepted by the platform ${new Date(view.data.published_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}` : 'Never published to this platform yet.'}
              actions={<Button variant="primary" disabled={!view.data.changes} loading={publish.isPending || view.data.pending_publish > 0} onClick={() => publish.mutate()}><Send /> Publish</Button>} />
            {view.data.pending_publish > 0 && <Callout tone="blue" className="mx-5 mb-4" title="Sending…">The platform hasn't confirmed yet; it is retried until it does.</Callout>}
            {d && view.data.changes > 0 && (
              <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-3">
                <Change title="New on the platform" rows={d.added.map((x) => `${x.name} · ${rs(x.price_paise)}`)} />
                <Change title="Price changes" rows={d.price.map((x) => `${x.name}: ${rs(x.from)} → ${rs(x.to)}`)} />
                <Change title="Sold out / back" rows={d.availability.map((x) => `${x.name}: ${x.available ? 'back' : 'sold out'}`)} />
                <Change title="Removed" rows={d.removed.map((x) => x.name)} />
                <Change title="Renamed" rows={d.renamed.map((x) => `${x.from} → ${x.to}`)} />
                <Change title="Sizes, add-ons, section" rows={d.other.map((x) => x.name)} />
              </div>
            )}
          </Card>
          <Card>
            <CardHeader title="Dishes on this platform" description="Sold out turns the dish off here and on every platform at once." />
            <Table>
              <THead><TR><TH>Dish</TH><TH>Section</TH><TH className="text-right">Your price</TH><TH className="text-right">On this platform</TH><TH>Available</TH></TR></THead>
              <TBody>
                {items.map(([id, it]) => (
                  <TR key={id}>
                    <TD className="font-medium">{it.name}</TD>
                    <TD className="text-xs text-text-muted">{it.section}</TD>
                    <TD className="text-right tabular-nums text-text-muted">{rs(it.base_paise)}</TD>
                    <TD className="text-right tabular-nums font-semibold">{rs(it.price_paise)}</TD>
                    <TD>
                      <span className="flex items-center gap-2">
                        <Toggle size="sm" checked={it.available} onChange={(v) => avail.mutate({ id, available: v })} label={`${it.name} available`} />
                        {!it.available && <Badge tone="red">Sold out everywhere</Badge>}
                      </span>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}

function Change({ title, rows }) {
  if (!rows.length) return null;
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="mb-1 text-xs font-semibold text-text-muted">{title} ({rows.length})</p>
      <ul className="space-y-0.5 text-[13px]">{rows.slice(0, 8).map((r, i) => <li key={i}>{r}</li>)}{rows.length > 8 && <li className="text-xs text-text-muted">+{rows.length - 8} more</li>}</ul>
    </div>
  );
}

export default OnlineMenuSyncView;
