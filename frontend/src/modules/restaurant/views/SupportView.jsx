'use client';

import * as React from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Eye, LifeBuoy, MessageSquarePlus, Send } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { PRODUCT_NAME } from '@/shared/brand';
import { usePanelAuth } from '../api/client';
import { useCloseTicket, useCreateTicket, useReplyTicket, useSupportTicket, useSupportTickets, useViewAsLog } from '../api/hooks';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, PageHeader, Select, Skeleton, TextField, Textarea } from '../components/ui';

const CATEGORIES = [
  ['orders', 'Orders and the kitchen'],
  ['payments', 'Payments and UPI'],
  ['menu', 'Menu and dishes'],
  ['tables_qr', 'Tables and QR codes'],
  ['billing', 'My plan and billing'],
  ['technical', 'Something is broken'],
  ['account', 'Logins and staff'],
  ['other', 'Something else'],
];
const STATUS = {
  open: { label: 'Waiting for support', tone: 'amber' },
  waiting_on_restaurant: { label: 'Support replied', tone: 'blue' },
  resolved: { label: 'Solved', tone: 'green' },
  closed: { label: 'Closed', tone: 'gray' },
};
const when = (ts) => (ts ? new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

export function SupportView() {
  const [params, setParams] = useSearchParams();
  const selected = params.get('ticket');
  const creating = params.get('new') === '1' || false;
  const { data: tickets, isLoading } = useSupportTickets();
  const role = usePanelAuth((s) => s.session?.role);
  const readOnly = usePanelAuth((s) => Boolean(s.session?.view_as));
  const open = (id) => setParams(id ? { ticket: id } : {});

  return (
    <div className="space-y-6">
      <PageHeader
        title="Help & support"
        description={`Ask the ${PRODUCT_NAME} team for help. Replies come here, and the menu shows when there is something new.`}
        actions={
          !readOnly && (
            <Button variant="primary" onClick={() => setParams({ new: '1' })}>
              <MessageSquarePlus /> New request
            </Button>
          )
        }
      />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        <Card className="self-start">
          <CardHeader title="Your requests" />
          {isLoading ? (
            <CardBody><Skeleton className="h-32 rounded-lg" /></CardBody>
          ) : !tickets?.length ? (
            <CardBody><EmptyState bare icon={<LifeBuoy />} title="No requests yet" description="Anything not working, or a question? Send a request." /></CardBody>
          ) : (
            <ul className="divide-y divide-border">
              {tickets.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => open(t.id)}
                    className={cn('w-full px-5 py-3 text-left transition-colors hover:bg-text/[0.04]', selected === t.id && 'bg-text/[0.06]')}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-text">{t.subject}</span>
                      {t.unread && <span className="size-2 shrink-0 rounded-full bg-tone-blue" aria-label="New reply" />}
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-text-subtle">
                      <span>{t.number}</span>
                      <Badge tone={STATUS[t.status]?.tone}>{STATUS[t.status]?.label}</Badge>
                      {t.priority === 'urgent' && <Badge tone="red">Urgent</Badge>}
                    </div>
                    <p className="mt-1 text-xs text-text-subtle">Last update {when(t.last_message_at)}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-5">
          {creating && !readOnly ? (
            <NewRequest onDone={(t) => open(t.id)} onCancel={() => setParams({})} />
          ) : selected ? (
            <Thread id={selected} readOnly={readOnly} />
          ) : (
            <Card>
              <CardBody>
                <EmptyState bare icon={<LifeBuoy />} title="Pick a request, or start a new one" description="Urgent problems during service: mark the request Urgent." />
              </CardBody>
            </Card>
          )}
          {role === 'owner' && <SupportAccess />}
        </div>
      </div>
    </div>
  );
}

function NewRequest({ onDone, onCancel }) {
  const create = useCreateTicket();
  const location = useLocation();
  const [form, setForm] = React.useState({ subject: '', category: 'other', priority: 'normal', message: '' });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  return (
    <Card>
      <CardHeader title="New request" description="Tell us what happened and what you expected. A screenshot description helps too." />
      <CardBody>
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate({ ...form, page: (location.state && location.state.from) || document.referrer.split(window.location.origin)[1] || undefined }, { onSuccess: onDone });
          }}
        >
          <TextField label="Subject" required minLength={4} maxLength={140} wrapperClassName="sm:col-span-2" value={form.subject} onChange={(e) => set({ subject: e.target.value })} placeholder="e.g. UPI payments are not showing" />
          <Select label="About" value={form.category} onChange={(e) => set({ category: e.target.value })}>
            {CATEGORIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select label="How urgent" value={form.priority} onChange={(e) => set({ priority: e.target.value })}>
            <option value="normal">Normal</option>
            <option value="urgent">Urgent: it is stopping service now</option>
          </Select>
          <Textarea label="What happened" required minLength={5} maxLength={5000} rows={6} wrapperClassName="sm:col-span-2" value={form.message} onChange={(e) => set({ message: e.target.value })} />
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button onClick={onCancel}>Cancel</Button>
            <Button type="submit" variant="primary" loading={create.isPending}><Send /> Send request</Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

function Thread({ id, readOnly }) {
  const { data: t, isLoading } = useSupportTicket(id);
  const reply = useReplyTicket();
  const close = useCloseTicket();
  const [body, setBody] = React.useState('');
  const endRef = React.useRef(null);
  React.useEffect(() => endRef.current?.scrollIntoView({ block: 'end' }), [t?.messages?.length]);

  if (isLoading || !t) return <Card><CardBody><Skeleton className="h-64 rounded-lg" /></CardBody></Card>;
  const closed = t.status === 'closed';
  return (
    <Card>
      <CardHeader
        title={t.subject}
        description={`${t.number} · ${CATEGORIES.find(([k]) => k === t.category)?.[1] ?? t.category} · opened ${when(t.created_at)}`}
        actions={<Badge tone={STATUS[t.status]?.tone}>{STATUS[t.status]?.label}</Badge>}
      />
      <CardBody className="space-y-3">
        <ul className="max-h-[50vh] space-y-3 overflow-y-auto pr-1">
          {t.messages.map((m) =>
            m.author_type === 'system' ? (
              <li key={m.id} className="text-center text-xs text-text-subtle">{m.body} · {when(m.created_at)}</li>
            ) : (
              <li key={m.id} className={cn('flex', m.author_type === 'restaurant' ? 'justify-end' : 'justify-start')}>
                <div className={cn('max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm', m.author_type === 'restaurant' ? 'bg-accent text-accent-fg' : 'bg-surface-alt text-text')}>
                  <p className="whitespace-pre-wrap">{m.body}</p>
                  <p className={cn('mt-1 text-[11px]', m.author_type === 'restaurant' ? 'text-accent-fg/75' : 'text-text-subtle')}>{m.author_name} · {when(m.created_at)}</p>
                </div>
              </li>
            )
          )}
          <li ref={endRef} />
        </ul>
        {readOnly ? (
          <p className="text-xs text-text-subtle">Support view: replies are written from the admin console.</p>
        ) : closed ? (
          <p className="text-xs text-text-subtle">This request is closed. Start a new one if you need more help.</p>
        ) : (
          <form
            className="space-y-2 border-t border-border pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!body.trim()) return;
              reply.mutate({ id, body }, { onSuccess: () => setBody('') });
            }}
          >
            <Textarea rows={3} placeholder="Write a reply" value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} aria-label="Reply" />
            <div className="flex flex-wrap justify-between gap-2">
              {t.status !== 'resolved' ? (
                <Button size="sm" variant="ghost" loading={close.isPending} onClick={() => close.mutate(id)}>
                  <CheckCircle2 /> It&apos;s solved
                </Button>
              ) : <span />}
              <Button type="submit" variant="primary" loading={reply.isPending} disabled={!body.trim()}><Send /> Send</Button>
            </div>
          </form>
        )}
      </CardBody>
    </Card>
  );
}

/** For the owner: every time the platform's support team opened this panel, and why. */
function SupportAccess() {
  const { data } = useViewAsLog(true);
  if (!data?.length) return null;
  return (
    <Card>
      <CardHeader title="Support access" description={`When the ${PRODUCT_NAME} team looked at your panel (read-only), and why.`} />
      <ul className="divide-y divide-border">
        {data.map((r, i) => (
          <li key={i} className="flex items-start gap-3 px-5 py-3 text-sm">
            <Eye className="mt-0.5 size-4 shrink-0 text-text-subtle" />
            <div className="min-w-0">
              <p className="text-text">{r.reason}</p>
              <p className="text-xs text-text-subtle">{r.admin_name} · {when(r.started_at)}</p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Opened by the admin console in a new tab: signs this tab (only) in as the restaurant, read-only. */
export function ViewAsEntry() {
  const navigate = useNavigate();
  const login = usePanelAuth((s) => s.login);
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    try {
      const raw = window.location.hash.slice(1);
      const json = JSON.parse(decodeURIComponent(escape(atob(raw.replace(/-/g, '+').replace(/_/g, '/')))));
      if (!json?.access_token || !json?.view_as) throw new Error('bad');
      window.history.replaceState(null, '', window.location.pathname); // the token never stays in the address bar
      login(json, { tabOnly: true });
      navigate('/restaurant/orders', { replace: true });
    } catch {
      setError('This support link is incomplete or has expired. Start it again from the admin console.');
    }
  }, [login, navigate]);
  return (
    <div className="flex min-h-dvh items-center justify-center p-6 text-sm text-text-muted">
      {error || 'Opening the restaurant panel…'}
    </div>
  );
}

export default SupportView;
