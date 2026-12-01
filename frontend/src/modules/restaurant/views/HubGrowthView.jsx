'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { QrCode } from 'lucide-react';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { panelFetch } from '../api/client';
import { usePanelMutationLike } from './hubHooks';
import { Badge, Button, Card, CardHeader, Callout, Input, PageHeader, Skeleton, Stat, StatGroup, Table, TBody, TD, TH, THead, TR, TextField, Toggle } from '../components/ui';

/**
 * Online orders → Growth: what the platforms cost you this month, and turning their guests into your own with a QR on
 * every parcel-bag slip (WhatsApp, with your direct-order offer code).
 */
const rs = (p) => formatCurrency((p || 0) / 100);

export function HubGrowthView() {
  const data = useQuery({ queryKey: ['panel', 'hub', 'growth'], queryFn: () => panelFetch('/v1/hub/growth', { noMock: true }), retry: false });
  const save = usePanelMutationLike((body) => panelFetch('/v1/hub/growth', { method: 'PUT', body }), ['panel', 'hub', 'growth'], 'Saved');
  const [form, setForm] = React.useState(null);
  React.useEffect(() => { if (data.data && !form) setForm(data.data.settings); }, [data.data, form]);
  if (data.isLoading || !form) return <Skeleton className="h-64 rounded-card" />;
  const d = data.data;
  return (
    <div className="space-y-4">
      <PageHeader title="Growth · ग्रोथ" description={`Platform commission against direct orders, ${d.month}.`} />
      <StatGroup>
        <Stat label="Commission paid to platforms" value={rs(d.commission_paise)} sub={`${(d.commission_rate_bp / 100).toFixed(1)}% of ${rs(d.platform_sales_paise)}`} tone="red" />
        <Stat label="Direct orders (offer code)" value={d.direct.orders} sub={rs(d.direct.sales_paise)} />
        <Stat label="Commission saved" value={rs(d.direct.saved_paise)} tone="green" />
        <Stat label="Guests who came back direct" value={d.direct.repeat_guests} />
      </StatGroup>
      <Card>
        <CardHeader title="Bag QR · बैग पर QR" description="Printed at the bottom of every Swiggy / Zomato / ONDC slip that goes in the bag. Guests scan it and order from you on WhatsApp next time." />
        <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-md border border-border px-3 py-2.5 text-[13px] sm:col-span-2">
            <span className="flex items-center gap-2"><QrCode className="size-4" /> Print the QR on platform orders</span>
            <Toggle checked={Boolean(form.bag_qr)} onChange={(v) => setForm({ ...form, bag_qr: v })} label="Bag QR" />
          </div>
          <TextField label="Direct-order offer code" hint="A deal you created in Menu → Deals, e.g. DIRECT10." value={form.offer_code || ''} onChange={(e) => setForm({ ...form, offer_code: e.target.value.toUpperCase() })} />
          <TextField label="Your WhatsApp number" value={form.whatsapp || ''} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} inputMode="tel" />
          <TextField label="Line above the QR" value={form.caption || ''} onChange={(e) => setForm({ ...form, caption: e.target.value })} wrapperClassName="sm:col-span-2" maxLength={48} />
          <div><Button variant="primary" loading={save.isPending} onClick={() => save.mutate({ bag_qr: form.bag_qr, offer_code: form.offer_code || '', whatsapp: form.whatsapp || '', caption: form.caption || '' })}>Save</Button></div>
        </div>
        {!d.direct.offer_code && <Callout tone="blue" className="mx-5 mb-5" title="Tip">Create a deal like “10% off direct orders”, put its code here, and every bag becomes an ad for ordering direct.</Callout>}
      </Card>
      <Card>
        <CardHeader title="By platform" description="From your imported payouts where available, otherwise estimated from your agreed terms (Payouts page)." />
        <Table>
          <THead><TR><TH>Platform</TH><TH className="text-right">Orders</TH><TH className="text-right">Sales</TH><TH className="text-right">Commission + fees</TH><TH>Source</TH></TR></THead>
          <TBody>
            {d.channels.map((c) => (
              <TR key={c.channel}>
                <TD className="font-medium">{c.label}</TD>
                <TD className="text-right">{c.orders}</TD>
                <TD className="text-right tabular-nums">{rs(c.sales_paise)}</TD>
                <TD className="text-right tabular-nums font-semibold">{rs(c.commission_paise)}</TD>
                <TD>{c.estimated_orders ? <Badge tone="amber">{c.estimated_orders} estimated</Badge> : <Badge tone="green">from payouts</Badge>}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}

export default HubGrowthView;
