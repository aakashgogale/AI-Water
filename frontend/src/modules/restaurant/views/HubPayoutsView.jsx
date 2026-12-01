'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Upload } from 'lucide-react';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { panelFetch, errorMessage } from '../api/client';
import { downloadCsv } from '../api/hooks';
import { usePanelMutationLike } from './hubHooks';
import { Badge, Button, Callout, Card, CardHeader, EmptyState, Input, PageHeader, Segmented, Stat, StatGroup, Table, TBody, TD, TH, THead, TR } from '../components/ui';

/**
 * Online orders → Payouts: upload a platform's payout file, see every order it left out, every wrong commission or fee,
 * download a dispute pack, and see what each order and dish really earned after commission.
 */
const rs = (p) => formatCurrency((p || 0) / 100);
const KIND = {
  not_in_payout: 'Order missing from payout', unknown_order: 'Line with no order of ours', amount: 'Order total differs',
  commission: 'Wrong commission', commission_gst: 'Wrong GST on commission', fees: 'Wrong fees', net: 'Net does not add up',
};
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export function HubPayoutsView() {
  const [channel, setChannel] = React.useState('swiggy');
  const [period, setPeriod] = React.useState({ from: today().slice(0, 8) + '01', to: today() });
  const [terms, setTerms] = React.useState({ commission_percent: '', commission_gst_percent: '18', fees: '' });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [open, setOpen] = React.useState(null);
  const batches = useQuery({ queryKey: ['panel', 'hub', 'payouts'], queryFn: () => panelFetch('/v1/hub/reconcile/batches', { noMock: true }), retry: false });
  const batch = useQuery({ queryKey: ['panel', 'hub', 'payout', open], queryFn: () => panelFetch(`/v1/hub/reconcile/batches/${open}`, { noMock: true }), enabled: Boolean(open), retry: false });
  const saveTerms = usePanelMutationLike((body) => panelFetch(`/v1/hub/reconcile/${channel}/terms`, { method: 'PUT', body }), ['panel', 'hub'], 'Terms saved');
  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const res = await panelFetch(`/v1/hub/reconcile/${channel}/import`, { method: 'POST', query: { date_from: period.from, date_to: period.to }, rawBody: await file.text(), contentType: 'text/csv', noMock: true });
      setOpen(res.id);
      batches.refetch();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const b = batch.data;
  return (
    <div className="space-y-4">
      <PageHeader title="Payouts · भुगतान जाँच" description="Check every platform payout against your orders: nothing missing, no extra commission. Free, no platform access needed."
        actions={<Segmented value={channel} onChange={setChannel} label="Platform" options={[{ value: 'swiggy', label: 'Swiggy' }, { value: 'zomato', label: 'Zomato' }, { value: 'ondc', label: 'ONDC' }]} />} />
      <Card>
        <CardHeader title="1 · Your agreed terms" description="From your contract with the platform. Every payout line is checked against these." />
        <div className="flex flex-wrap items-end gap-3 px-5 pb-5 text-[13px]">
          <label className="grid gap-1">Commission %<Input value={terms.commission_percent} onChange={(e) => setTerms({ ...terms, commission_percent: e.target.value })} className="h-9 w-24" inputMode="decimal" /></label>
          <label className="grid gap-1">GST on commission %<Input value={terms.commission_gst_percent} onChange={(e) => setTerms({ ...terms, commission_gst_percent: e.target.value })} className="h-9 w-24" inputMode="decimal" /></label>
          <label className="grid gap-1">Fee per order ₹<Input value={terms.fees} onChange={(e) => setTerms({ ...terms, fees: e.target.value })} className="h-9 w-24" inputMode="decimal" /></label>
          <Button loading={saveTerms.isPending} onClick={() => saveTerms.mutate({
            ...(terms.commission_percent !== '' ? { commission_percent: Number(terms.commission_percent) } : {}),
            ...(terms.commission_gst_percent !== '' ? { commission_gst_percent: Number(terms.commission_gst_percent) } : {}),
            ...(terms.fees !== '' ? { fees_paise: Math.round(Number(terms.fees) * 100) } : {}),
          })}>Save terms</Button>
        </div>
      </Card>
      <Card>
        <CardHeader title="2 · Upload the payout file" description="The CSV from the platform's partner portal for the period. Columns are mapped per platform (to be confirmed with each partner)." />
        <div className="flex flex-wrap items-end gap-3 px-5 pb-5 text-[13px]">
          <label className="grid gap-1">From<Input type="date" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} className="h-9" /></label>
          <label className="grid gap-1">To<Input type="date" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} className="h-9" /></label>
          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md bg-accent px-3 text-[13px] font-medium text-accent-fg">
            <Upload className="size-4" /> {busy ? 'Checking…' : 'Upload CSV'}
            <input type="file" accept=".csv,text/csv" className="hidden" disabled={busy} onChange={(e) => upload(e.target.files?.[0])} />
          </label>
        </div>
        {error && <p className="px-5 pb-4 text-[13px] text-tone-red-fg">{error}</p>}
      </Card>
      {b && (
        <>
          <StatGroup>
            <Stat label="Lines checked" value={b.summary.lines} />
            <Stat label="Problems" value={b.summary.flagged} tone={b.summary.flagged ? 'red' : undefined} />
            <Stat label="Short-paid" value={rs(b.summary.short_paid_paise)} tone={b.summary.short_paid_paise ? 'red' : undefined} />
            <Stat label="Over-charged" value={rs(b.summary.overcharged_paise)} tone={b.summary.overcharged_paise ? 'amber' : undefined} />
          </StatGroup>
          <Card>
            <CardHeader title={`${b.channel} · ${b.period.from} to ${b.period.to}`}
              actions={b.flagged.length > 0 && <Button size="sm" onClick={() => downloadCsv(`/v1/hub/reconcile/batches/${b.id}/dispute.csv`, {}, `${b.channel}-dispute.csv`)}><Download /> Dispute pack</Button>} />
            {b.flagged.length === 0 ? <Callout tone="green" className="mx-5 mb-5" title="All clear">Every order is in the payout and every charge matches your terms.</Callout> : (
              <Table>
                <THead><TR><TH>Platform order</TH><TH>Problem</TH><TH className="text-right">Expected</TH><TH className="text-right">Paid / charged</TH></TR></THead>
                <TBody>
                  {b.flagged.flatMap((r) => r.flags.map((f, i) => (
                    <TR key={`${r.external_id}-${i}`}>
                      <TD className="font-mono text-xs">{r.external_id}</TD>
                      <TD><Badge tone={f.kind === 'not_in_payout' || f.kind === 'net' ? 'red' : 'amber'}>{KIND[f.kind] || f.kind}</Badge></TD>
                      <TD className="text-right tabular-nums">{f.expected == null ? '—' : rs(f.expected)}</TD>
                      <TD className="text-right tabular-nums">{rs(f.actual)}</TD>
                    </TR>
                  )))}
                </TBody>
              </Table>
            )}
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title="Profit per dish after commission" description={b.profit.costed ? 'Payout share minus food cost (from Inventory recipes).' : 'Add recipes in Inventory to see food cost too.'} />
              <Table>
                <THead><TR><TH>Dish</TH><TH className="text-right">Sold</TH><TH className="text-right">Paid to you</TH><TH className="text-right">Profit</TH></TR></THead>
                <TBody>{b.profit.dishes.slice(0, 20).map((d) => <TR key={d.name}><TD>{d.name}</TD><TD className="text-right">{d.quantity}</TD><TD className="text-right tabular-nums">{rs(d.net_paise)}</TD><TD className="text-right tabular-nums font-semibold">{rs(d.profit_paise)}</TD></TR>)}</TBody>
              </Table>
            </Card>
            <Card>
              <CardHeader title="Per order" />
              <Table>
                <THead><TR><TH>Order</TH><TH className="text-right">Total</TH><TH className="text-right">Commission + fees</TH><TH className="text-right">Profit</TH></TR></THead>
                <TBody>{b.profit.orders.slice(0, 30).map((o) => <TR key={o.external_id}><TD className="font-mono text-xs">{o.external_id}</TD><TD className="text-right tabular-nums">{rs(o.gross_paise)}</TD><TD className="text-right tabular-nums">{rs(o.commission_paise)}</TD><TD className="text-right tabular-nums font-semibold">{rs(o.profit_paise)}</TD></TR>)}</TBody>
              </Table>
            </Card>
          </div>
        </>
      )}
      <Card>
        <CardHeader title="Past checks" />
        {(batches.data ?? []).length === 0 ? <EmptyState title="No payouts checked yet" description="Upload your first payout file above." /> : (
          <ul className="divide-y divide-border">
            {batches.data.map((x) => (
              <li key={x.id}>
                <button type="button" onClick={() => setOpen(x.id)} className="flex w-full items-center gap-3 px-5 py-2.5 text-left text-[13px] hover:bg-surface-alt/60">
                  <span className="flex-1">{x.channel} · {x.period.from} to {x.period.to}</span>
                  <Badge tone={x.summary.flagged ? 'red' : 'green'}>{x.summary.flagged} problems</Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export default HubPayoutsView;
