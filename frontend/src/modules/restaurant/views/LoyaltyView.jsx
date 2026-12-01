'use client';

import * as React from 'react';
import { Crown, Plus } from 'lucide-react';
import { useLoyaltyMembers, useLoyaltyRules, useLoyaltyWrite } from '../api/hooks';
import { Button, Card, CardHeader, Drawer, EmptyState, FormSection, PageHeader, Skeleton, Table, TBody, TD, TH, THead, TR, TextField, Toggle } from '../components/ui';

/**
 * Loyalty (M8), owner only: the points rules, who has points, and manual corrections. Points earned here are spent
 * here only. Guests see their points in the menu after verifying their phone; the counter can look them up and use them.
 */

const FIELDS = [
  ['points_per_100', 'Points per ₹100 spent', 'On the bill after discounts, before tax.'],
  ['visit_bonus', 'Bonus points per visit', 'Added to every paid order.'],
  ['point_value_paise', 'Value of 1 point (paise)', '10 = ₹0.10 per point.'],
  ['min_redeem', 'Use at least (points)', 'Smallest redemption.'],
  ['max_redeem_bp', 'Up to this share of a bill (basis points)', '2000 = 20% of the bill can be paid with points.'],
  ['expiry_days', 'Points lapse after (days without a visit)', '0 = never. Guests who agreed to messages get a WhatsApp reminder a week before.'],
  ['referrer_points', 'Points for referring a friend', 'When the friend’s first order is paid.'],
  ['referee_points', 'Welcome points for the friend', 'On their first paid order with a code.'],
  ['referral_monthly_cap', 'Rewarded referrals per guest per month', 'Stops abuse.'],
];
const newRef = () => (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`);

export function LoyaltyView() {
  const { data: rules, isLoading, isError } = useLoyaltyRules();
  const { data: members } = useLoyaltyMembers();
  const save = useLoyaltyWrite('Loyalty rules saved');
  const adjust = useLoyaltyWrite('Points adjusted');
  const [form, setForm] = React.useState(null);
  const [adjusting, setAdjusting] = React.useState(false);
  const [adj, setAdj] = React.useState({ phone: '', points: '', reason: '', ref: newRef() });
  React.useEffect(() => {
    if (rules) setForm(Object.fromEntries([['enabled', rules.enabled], ...FIELDS.map(([k]) => [k, String(rules[k] ?? '')])]));
  }, [rules]);

  if (isLoading || (!form && !isError)) return <Skeleton className="h-64 rounded-card" />;
  if (isError) {
    return (
      <div>
        <PageHeader title="Loyalty" />
        <EmptyState icon={<Crown />} title="Loyalty is not on your plan" description="Upgrade to reward regulars with points and referrals." />
      </div>
    );
  }
  const submit = () => save.mutate({ path: '/settings', method: 'PUT', body: Object.fromEntries([['enabled', form.enabled], ...FIELDS.map(([k]) => [k, Number(form[k] || 0)])]) });
  return (
    <div>
      <PageHeader title="Loyalty" description="Guests earn points on every paid order and spend them on their next visit. Referral codes reward both sides." />
      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader title="Rules" actions={<Button variant="primary" loading={save.isPending} onClick={submit}>Save</Button>} />
          <div className="divide-y divide-border px-5">
            <FormSection title="Programme">
              <div className="flex items-center justify-between rounded-md border border-border px-3 py-2.5">
                <span className="text-[13px] text-text">Loyalty points on</span>
                <Toggle checked={Boolean(form.enabled)} onChange={(v) => setForm({ ...form, enabled: v })} label="Loyalty points on" />
              </div>
            </FormSection>
            <div className="grid gap-3 py-4 sm:grid-cols-2">
              {FIELDS.map(([key, label, hint]) => (
                <TextField key={key} label={label} hint={hint} value={form[key]} inputMode="numeric" onChange={(e) => setForm({ ...form, [key]: e.target.value.replace(/\D/g, '') })} />
              ))}
            </div>
          </div>
        </Card>
        <Card>
          <CardHeader title="Guests with points" description={members ? `${members.total_points} points on the top ${members.items.length} guests` : ''}
            actions={<Button onClick={() => { setAdj({ phone: '', points: '', reason: '', ref: newRef() }); setAdjusting(true); }}><Plus /> Adjust points</Button>} />
          {(members?.items ?? []).length === 0 ? <EmptyState icon={<Crown />} title="No points yet" description="Points appear as paid orders with a mobile number come in." /> : (
            <Table><THead><TR><TH>Guest</TH><TH>Points</TH><TH>Code</TH><TH>Last visit</TH></TR></THead><TBody>
              {members.items.map((m) => (
                <TR key={m.phone}>
                  <TD className="font-mono text-xs">••••••{m.phone.slice(-4)}</TD>
                  <TD className="tabular-nums font-semibold">{m.balance}</TD>
                  <TD className="font-mono text-xs">{m.referral_code}</TD>
                  <TD className="text-xs text-text-muted">{m.last_visit_at ? new Date(m.last_visit_at).toLocaleDateString('en-IN') : '—'}</TD>
                </TR>
              ))}
            </TBody></Table>
          )}
        </Card>
      </div>
      <Drawer open={adjusting} onOpenChange={(o) => !o && setAdjusting(false)} title="Adjust points" description="Goodwill or a correction. Recorded with the reason; never below zero."
        footer={<><Button onClick={() => setAdjusting(false)}>Cancel</Button><Button variant="primary" loading={adjust.isPending}
          disabled={adj.phone.replace(/\D/g, '').length < 10 || !Number(adj.points) || adj.reason.trim().length < 3}
          onClick={() => adjust.mutate({ path: `/guests/${adj.phone.replace(/\D/g, '').slice(-10)}/adjust`, body: { points: Number(adj.points), reason: adj.reason.trim(), client_ref: adj.ref } }, { onSuccess: () => setAdjusting(false) })}>Save</Button></>}>
        <div className="grid gap-4">
          <TextField label="Guest mobile" value={adj.phone} onChange={(e) => setAdj({ ...adj, phone: e.target.value })} inputMode="tel" />
          <TextField label="Points (use − to take away)" value={adj.points} onChange={(e) => setAdj({ ...adj, points: e.target.value.replace(/[^\d-]/g, '') })} />
          <TextField label="Reason" value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} placeholder="e.g. Birthday treat, wrong bill" />
        </div>
      </Drawer>
    </div>
  );
}

export default LoyaltyView;
