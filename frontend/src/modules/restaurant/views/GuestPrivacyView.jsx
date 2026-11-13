'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, FileLock2, Send } from 'lucide-react';
import { PRODUCT_NAME } from '@/shared/brand';
import { errorMessage, panelFetch, usePanelAuth } from '../api/client';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, OwnerOnly, PageHeader, Select, Skeleton, TextField, Textarea } from '../components/ui';
import { useToast } from '@/shared/ui/toast';

const TYPES = [
  ['access', 'Give the guest a copy of their data'],
  ['erasure', 'Delete the guest’s data'],
  ['correction', 'Correct the guest’s name'],
  ['withdraw_consent', 'Stop marketing messages to the guest'],
  ['grievance', 'A complaint about their data'],
];
const STATUS_TONE = { received: 'amber', verifying: 'blue', completed: 'green', rejected: 'gray' };
const when = (ts) => (ts ? new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

/** Guest data rights for the owner: pass on a guest's request, and see when the platform looked at guest data. */
export function GuestPrivacyView() {
  const role = usePanelAuth((s) => s.session?.role);
  const readOnly = usePanelAuth((s) => Boolean(s.session?.view_as));
  const qc = useQueryClient();
  const { toast } = useToast();
  const requests = useQuery({ queryKey: ['panel', 'privacy', 'requests'], queryFn: () => panelFetch('/v1/privacy/requests'), enabled: role === 'owner' });
  const log = useQuery({ queryKey: ['panel', 'privacy', 'log'], queryFn: () => panelFetch('/v1/privacy/access-log'), enabled: role === 'owner' });
  const [form, setForm] = React.useState({ type: 'access', phone: '', name: '', message: '' });
  const [busy, setBusy] = React.useState(false);
  if (role !== 'owner') return <OwnerOnly />;
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Guest privacy"
        description={`Guests can ask to see, correct or delete the data they gave when ordering (India's DPDP Act 2023). Pass on a request a guest makes to you; the ${PRODUCT_NAME} team checks it is them and acts on it.`}
      />
      <div className="grid gap-5 lg:grid-cols-2">
        {!readOnly && (
          <Card>
            <CardHeader title="A guest asked you" description="Their number must be the one they ordered with." />
            <CardBody>
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  try {
                    const r = await panelFetch('/v1/privacy/requests', { method: 'POST', body: form });
                    toast(r.status === 'completed' ? 'Done: marketing messages stopped for this guest.' : `Request ${r.number} sent. The platform will reply within the deadline.`, 'success', 6000);
                    setForm({ type: 'access', phone: '', name: '', message: '' });
                    qc.invalidateQueries({ queryKey: ['panel', 'privacy'] });
                  } catch (err) {
                    toast(errorMessage(err), 'danger', 6000);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Select label="What they want" value={form.type} onChange={(e) => set({ type: e.target.value })}>
                  {TYPES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField label="Guest's mobile" required inputMode="numeric" value={form.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="98765 43210" />
                  <TextField label="Guest's name" optional value={form.name} onChange={(e) => set({ name: e.target.value })} />
                </div>
                <Textarea label="Details" optional rows={3} maxLength={2000} value={form.message} onChange={(e) => set({ message: e.target.value })} placeholder="e.g. Correct name is Asha Kulkarni" />
                <Button type="submit" variant="primary" loading={busy}><Send /> Send request</Button>
              </form>
            </CardBody>
          </Card>
        )}

        <Card>
          <CardHeader title="Requests" />
          {requests.isLoading ? <CardBody><Skeleton className="h-24 rounded-lg" /></CardBody> : !requests.data?.length ? (
            <CardBody><EmptyState bare icon={<FileLock2 />} title="No requests yet" /></CardBody>
          ) : (
            <ul className="divide-y divide-border">
              {requests.data.map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-3 px-5 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-text">{r.type_label}</p>
                    <p className="text-xs text-text-subtle">{r.number} · {r.name || 'Guest'} · {r.phone_masked} · {when(r.created_at)}</p>
                  </div>
                  <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader title={`When the ${PRODUCT_NAME} team looked at your guests' data`} description="Every look is recorded with the reason given." />
        {!log.data?.length ? <CardBody><p className="text-sm text-text-muted">Nobody from the platform has looked at your guest data.</p></CardBody> : (
          <ul className="divide-y divide-border">
            {log.data.map((e, i) => (
              <li key={i} className="flex items-start gap-3 px-5 py-3 text-sm">
                <Eye className="mt-0.5 size-4 shrink-0 text-text-subtle" />
                <div>
                  <p className="text-text">{e.actor} · {e.action === 'list' ? 'viewed the guest list' : e.action === 'reveal' ? `saw ${e.subject} in full` : e.action}</p>
                  <p className="text-xs text-text-subtle">{when(e.at)}{e.reason ? ` · ${e.reason}` : ''}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export default GuestPrivacyView;
