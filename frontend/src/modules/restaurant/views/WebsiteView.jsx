'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { panelFetch } from '../api/client';
import { usePanelMutationLike } from './hubHooks';
import { Button, Card, CardHeader, Callout, PageHeader, Skeleton, TextField, Toggle } from '../components/ui';

/**
 * Online orders → Your website: the restaurant's own site at /s/<slug>, made from the menu and storefront design.
 * Direct orders from it are pickup (zero commission); own delivery adds a flat fee inside a radius.
 */
export function WebsiteView() {
  const key = ['panel', 'website'];
  const data = useQuery({ queryKey: key, queryFn: () => panelFetch('/v1/website/settings', { noMock: true }), retry: false });
  const save = usePanelMutationLike((body) => panelFetch('/v1/website/settings', { method: 'PUT', body }), key, 'Saved');
  const [d, setD] = React.useState(null);
  React.useEffect(() => { if (data.data && !d) setD(data.data.settings.delivery); }, [data.data, d]);
  if (data.isLoading || !d) return <Skeleton className="h-64 rounded-card" />;
  const url = `${window.location.origin}/s/${data.data.slug}`;
  const set = (patch) => setD({ ...d, ...patch });
  const locate = () => navigator.geolocation?.getCurrentPosition(
    (p) => set({ lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)) }),
    () => window.alert('Could not read the location: allow location access, or type it in.'),
  );
  const submit = () => save.mutate({
    delivery: {
      ...d,
      fee_paise: Math.round(Number(d.fee_paise) || 0),
      min_order_paise: Math.round(Number(d.min_order_paise) || 0),
      radius_km: Number(d.radius_km) || 3,
      lat: d.lat === '' || d.lat == null ? null : Number(d.lat),
      lng: d.lng === '' || d.lng == null ? null : Number(d.lng),
    },
  });
  return (
    <div className="space-y-4">
      <PageHeader title="Your website · वेबसाइट" description="Your own page with menu, hours, map, reviews and direct ordering. No commission." />
      <Card>
        <CardHeader title="Your link" description="Share it on Instagram, Google Maps and WhatsApp. It updates with your menu and design." />
        <div className="flex flex-wrap items-center gap-2 p-4 pt-0">
          <code className="rounded bg-surface-alt px-2 py-1 text-[13px]">{url}</code>
          <Button size="sm" onClick={() => navigator.clipboard?.writeText(url)}>Copy</Button>
          <Button size="sm" onClick={() => window.open(url, '_blank', 'noopener')}>Open</Button>
        </div>
        {!data.data.ordering_included && (
          <div className="p-4 pt-0"><Callout tone="amber">Direct ordering from your website is on the Pro plan. Your site still shows the menu, hours and reviews.</Callout></div>
        )}
      </Card>
      <Card>
        <CardHeader title="Own delivery" description="A flat fee within a distance of your restaurant. Guests further away can still order for pickup." />
        <div className="grid gap-3 p-4 pt-0 sm:grid-cols-2">
          <Toggle checked={Boolean(d.enabled)} onChange={(v) => set({ enabled: v })} label="Deliver orders from my website" className="sm:col-span-2" />
          <TextField label="Delivery fee (₹)" inputMode="decimal" value={d.fee_paise / 100} onChange={(e) => set({ fee_paise: Number(e.target.value || 0) * 100 })} />
          <TextField label="Deliver within (km)" inputMode="decimal" value={d.radius_km} onChange={(e) => set({ radius_km: e.target.value })} />
          <TextField label="Minimum order for delivery (₹)" inputMode="decimal" value={d.min_order_paise / 100} onChange={(e) => set({ min_order_paise: Number(e.target.value || 0) * 100 })} />
          <div className="flex items-end gap-2">
            <TextField label="Latitude" inputMode="decimal" value={d.lat ?? ''} onChange={(e) => set({ lat: e.target.value })} />
            <TextField label="Longitude" inputMode="decimal" value={d.lng ?? ''} onChange={(e) => set({ lng: e.target.value })} />
          </div>
          <div className="sm:col-span-2 flex flex-wrap gap-2">
            <Button onClick={locate}>Use this device's location (at the restaurant)</Button>
            <Button variant="primary" onClick={submit} disabled={save.isPending}>Save</Button>
          </div>
          <p className="sm:col-span-2 text-[12px] text-text-subtle">No GST is added on the delivery fee yet: confirm its tax treatment with your CA.</p>
        </div>
      </Card>
    </div>
  );
}
