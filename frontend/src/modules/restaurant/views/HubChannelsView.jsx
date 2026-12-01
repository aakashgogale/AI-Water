'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy, Globe2, Send } from 'lucide-react';
import { panelFetch, usePanelAuth } from '../api/client';
import { usePanelMutationLike } from './hubHooks';
import { Badge, Button, Callout, Card, CardHeader, EmptyState, Input, PageHeader, Skeleton, Table, TBody, TD, TH, THead, TR, Toggle } from '../components/ui';

/**
 * Online orders → Channels (Aggregator Hub): switch Swiggy / Zomato / ONDC on, copy the webhook address and secret for
 * the platform, set the prep time, and send a test order. Until partner access, every platform is a mock.
 */
export function HubChannelsView() {
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const channels = useQuery({ queryKey: ['panel', 'hub', 'channels'], queryFn: () => panelFetch('/v1/hub/channels', { noMock: true }), retry: false });
  const inbound = useQuery({ queryKey: ['panel', 'hub', 'inbound'], queryFn: () => panelFetch('/v1/hub/inbound', { noMock: true }), retry: false, enabled: isOwner, refetchInterval: 15_000 });
  const save = usePanelMutationLike((v) => panelFetch(`/v1/hub/channels/${v.key}`, { method: 'PUT', body: v.body }), ['panel', 'hub']);
  const simulate = usePanelMutationLike((v) => panelFetch(`/v1/hub/channels/${v.key}/simulate`, { method: 'POST', query: { cod: v.cod ? 'true' : undefined } }), ['panel', 'hub'], 'Test order sent: see it in Orders');
  const [secrets, setSecrets] = React.useState({});

  if (channels.isLoading) return <Skeleton className="h-64 rounded-card" />;
  if (channels.isError) {
    return (
      <div>
        <PageHeader title="Online orders" />
        <EmptyState icon={<Globe2 />} title={channels.error?.status === 402 ? 'Online orders are not on your plan' : 'Online orders are not available'}
          description="Swiggy, Zomato and ONDC orders in one place, with menu sync and payout checks: Growth Pro." />
      </div>
    );
  }
  const external = (channels.data ?? []).filter((c) => c.external);
  const internal = (channels.data ?? []).filter((c) => !c.external);
  const onSaved = (key) => (res) => res.webhook_secret && setSecrets((s) => ({ ...s, [key]: res.webhook_secret }));
  return (
    <div className="space-y-4">
      <PageHeader title="Channels · चैनल" description="Every way orders reach you. Platform orders come into the same order screen, kitchen display, KOT and stock as your own." />
      <Callout tone="blue" title="Test mode (mock) until partner access">
        Swiggy, Zomato and ONDC connect once you have partner API access. Until then each one is a mock: switch it on and press <b>Send test order</b> to see the whole flow.
      </Callout>
      <Card>
        <CardHeader title="Delivery platforms" />
        <div className="divide-y divide-border">
          {external.map((c) => (
            <div key={c.key} className="grid gap-3 px-5 py-4 md:grid-cols-[1fr_auto]">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-[15px] font-semibold">{c.label}{c.mock && <Badge tone="amber">mock</Badge>}{c.enabled && <Badge tone="green" dot>On</Badge>}</p>
                {c.enabled && c.webhook_url && (
                  <div className="mt-2 space-y-1.5 text-xs">
                    <Copyable label="Webhook address" value={c.webhook_url} />
                    {secrets[c.key] ? <Copyable label="Secret (shown once: copy it now)" value={secrets[c.key]} warn /> : <p className="text-text-muted">Secret saved. Need it again? Make a new one.</p>}
                  </div>
                )}
              </div>
              {isOwner && (
                <div className="flex flex-wrap items-center gap-2 md:justify-end">
                  <span className="flex items-center gap-1 text-xs text-text-muted">Prep
                    <Input defaultValue={c.prep_minutes} inputMode="numeric" className="h-8 w-14 text-right" aria-label={`${c.label} prep minutes`}
                      onBlur={(e) => Number(e.target.value) !== c.prep_minutes && save.mutate({ key: c.key, body: { prep_minutes: Number(e.target.value) } })} /> min
                  </span>
                  {c.enabled && <Button size="sm" onClick={() => save.mutate({ key: c.key, body: { rotate_secret: true } }, { onSuccess: onSaved(c.key) })}>New secret</Button>}
                  {c.enabled && c.mock && <Button size="sm" variant="primary" loading={simulate.isPending} onClick={() => simulate.mutate({ key: c.key })}><Send /> Send test order</Button>}
                  <Toggle checked={c.enabled} onChange={(v) => save.mutate({ key: c.key, body: { enabled: v } }, { onSuccess: onSaved(c.key) })} label={`${c.label} on`} />
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>
      <Card>
        <CardHeader title="Your own channels" description="Always on: they create orders directly." />
        <div className="flex flex-wrap gap-2 px-5 pb-5">{internal.map((c) => <Badge key={c.key} tone="gray">{c.label}</Badge>)}</div>
      </Card>
      {isOwner && (
        <Card>
          <CardHeader title="Received from platforms" description="Every platform message, saved once. Done = an order (or a cancellation) was made from it." />
          {(inbound.data ?? []).length === 0 ? <p className="px-5 pb-5 text-[13px] text-text-muted">Nothing yet.</p> : (
            <Table>
              <THead><TR><TH>When</TH><TH>Channel</TH><TH>Platform order</TH><TH>Type</TH><TH>Status</TH></TR></THead>
              <TBody>
                {inbound.data.map((r) => (
                  <TR key={r.id}>
                    <TD className="whitespace-nowrap text-xs text-text-muted">{new Date(r.received_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</TD>
                    <TD>{r.channel}</TD>
                    <TD className="font-mono text-xs">{r.external_id}</TD>
                    <TD>{r.kind}</TD>
                    <TD><Badge tone={r.status === 'done' ? 'green' : r.status === 'failed' ? 'red' : 'amber'}>{r.status}</Badge>{r.error && <span className="ml-2 text-xs text-tone-red-fg">{r.error}</span>}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      )}
    </div>
  );
}

function Copyable({ label, value, warn }) {
  return (
    <div className="flex items-center gap-2">
      <span className={`w-48 shrink-0 ${warn ? 'font-semibold text-tone-amber-fg' : 'text-text-muted'}`}>{label}</span>
      <code className="min-w-0 flex-1 truncate rounded bg-surface-alt px-2 py-1">{value}</code>
      <Button size="icon-sm" variant="ghost" aria-label={`Copy ${label}`} onClick={() => navigator.clipboard?.writeText(value)}><Copy /></Button>
    </div>
  );
}

export default HubChannelsView;
