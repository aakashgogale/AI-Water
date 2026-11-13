'use client';

import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, Megaphone } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { PRODUCT_NAME } from '@/shared/brand';
import { usePanelAuth } from '../api/client';
import { useAnnouncements, useMarkAnnouncement } from '../api/hooks';
import { Badge, Card, EmptyState, PageHeader, Skeleton } from '../components/ui';

const TONE = { info: 'blue', warning: 'amber', critical: 'red' };
const when = (ts) => (ts ? new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

/** Notices from the platform team: new features, planned downtime, policy and billing changes. */
export function UpdatesView() {
  const { data, isLoading } = useAnnouncements();
  const mark = useMarkAnnouncement();
  const readOnly = usePanelAuth((s) => Boolean(s.session?.view_as));
  const [params] = useSearchParams();
  const [open, setOpen] = React.useState(() => params.get('open'));

  const toggle = (item) => {
    const next = open === item.id ? null : item.id;
    setOpen(next);
    if (next && !item.read && !readOnly) mark.mutate({ id: item.id, action: 'read' });
  };

  React.useEffect(() => {
    const first = data?.items?.find((i) => i.id === open);
    if (first && !first.read && !readOnly) mark.mutate({ id: first.id, action: 'read' });
  }, [data?.items?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-6">
      <PageHeader title="Updates" description={`News from the ${PRODUCT_NAME} team: new features, planned downtime and changes to policies or billing.`} />
      {isLoading ? (
        <Skeleton className="h-40 rounded-xl" />
      ) : !data?.items?.length ? (
        <Card><EmptyState bare icon={<Megaphone />} title="No updates yet" description="When the team sends news, it appears here." /></Card>
      ) : (
        <Card className="divide-y divide-border">
          {data.items.map((item) => (
            <div key={item.id}>
              <button type="button" onClick={() => toggle(item)} className="flex w-full items-start gap-3 px-5 py-4 text-left hover:bg-text/[0.03]" aria-expanded={open === item.id}>
                <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', item.read ? 'bg-transparent' : 'bg-tone-blue')} aria-label={item.read ? undefined : 'Unread'} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn('text-[15px] text-text', item.read ? 'font-medium' : 'font-semibold')}>{item.title}</span>
                    <Badge tone={TONE[item.severity] || 'blue'}>{item.kind_label}</Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-text-subtle">{when(item.sent_at)}{item.ends_at ? ` · until ${when(item.ends_at)}` : ''}</p>
                  {open !== item.id && <p className="mt-1 line-clamp-1 text-sm text-text-muted">{item.body}</p>}
                </div>
                <ChevronDown className={cn('mt-1 size-4 shrink-0 text-text-subtle transition-transform', open === item.id && 'rotate-180')} />
              </button>
              {open === item.id && <div className="whitespace-pre-line px-10 pb-5 text-sm leading-relaxed text-text">{item.body}</div>}
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

export default UpdatesView;
