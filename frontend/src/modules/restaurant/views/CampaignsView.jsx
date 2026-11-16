'use client';

import * as React from 'react';
import { CalendarClock, Info, Lightbulb, MessageCircle, Send, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { WhatsAppIcon } from '@/shared/components/WhatsAppIcon';
import { errorMessage } from '../api/client';
import {
  campaignPreviewRequest,
  composeCampaignRequest,
  useCampaign,
  useCampaignAudience,
  useCampaignIdeas,
  useCampaignOverview,
  useCampaigns,
  useCancelCampaign,
  useCreateCampaign,
  useFinishCampaign,
  useFullMenu,
  useMarkCampaignRecipient,
} from '../api/hooks';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardHeader,
  Drawer,
  EmptyState,
  FieldLabel,
  Input,
  PageHeader,
  Segmented,
  Select,
  Skeleton,
  Stat,
  StatGroup,
  Table,
  TBody,
  TD,
  TextField,
  Textarea,
  TH,
  THead,
  TR,
} from '../components/ui';

const STATUS = {
  manual: { label: 'To send', tone: 'amber' },
  scheduled: { label: 'Scheduled', tone: 'blue' },
  sending: { label: 'Sending', tone: 'amber' },
  sent: { label: 'Sent', tone: 'green' },
  failed: { label: 'Failed', tone: 'red' },
  cancelled: { label: 'Cancelled', tone: 'gray' },
};
const MESSAGE_STATUS = {
  queued: 'Queued',
  sending: 'Sending',
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
  failed: 'Failed',
  skipped: 'Skipped',
  opted_out: 'Asked to stop',
};
const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'hinglish', label: 'Hinglish' },
  { value: 'hi', label: 'हिंदी' },
];
const MESSAGE_MAX = 300;

const when = (iso) =>
  iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—';
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function CampaignsView() {
  const { data: overview, isLoading } = useCampaignOverview();
  const { data: campaigns } = useCampaigns();
  const { data: ideasData } = useCampaignIdeas();
  const cancel = useCancelCampaign();
  const [composer, setComposer] = React.useState(null); // null | { segment, segment_params, goal }
  const [openId, setOpenId] = React.useState(null);

  // Campaigns can always go out from the owner's own WhatsApp (free); automatic sending needs the WhatsApp API.
  const ready = Boolean(overview?.enabled);
  const quota = overview?.quota;
  const ideas = ideasData?.ideas ?? [];

  return (
    <div>
      <PageHeader
        title="WhatsApp campaigns"
        description="Send offers on WhatsApp to guests who said yes to offers when they ordered. The AI writes the message; you choose who gets it and when."
        actions={
          <Button variant="primary" disabled={!ready} onClick={() => setComposer({ segment: 'all', segment_params: {}, goal: '' })}>
            <Send /> New campaign
          </Button>
        }
      />

      {overview && !overview.whatsapp_ready && (
        <Callout tone="blue" icon={<Info />} title="Send offers free from your own WhatsApp" className="mb-6">
          Each guest gets a ready-made message: one tap opens your WhatsApp with it filled in, you just press Send. Automatic sending to
          everyone at once will be available once HelloTable connects the WhatsApp service.
        </Callout>
      )}
      {overview && overview.whatsapp_ready && !overview.enabled && (
        <Callout tone="amber" icon={<Info />} title="Campaigns are paused by HelloTable" className="mb-6">
          Scheduled campaigns wait and go out once campaigns are switched back on.
        </Callout>
      )}

      {isLoading || !overview ? (
        <Skeleton className="mb-6 h-[92px] rounded-card" />
      ) : (
        <StatGroup className="mb-6">
          <Stat label="Guests you can reach" tone="green" value={overview.opted_in} sub="Said yes to offers at checkout" />
          <Stat
            label="Messages this month"
            value={quota.limit ? `${quota.used} / ${quota.limit}` : quota.used}
            sub={quota.limit ? `${quota.remaining} left on your plan` : 'No monthly limit on your plan'}
          />
          <Stat label="Per guest" value={`${overview.weekly_cap} / week`} sub="Most offers a guest gets from you" />
          <Stat
            label="Cost per message"
            value={overview.cost_paise ? formatCurrency(overview.cost_paise) : '—'}
            sub={overview.cost_paise ? "WhatsApp's charge, estimated" : 'Shown once set by HelloTable'}
          />
        </StatGroup>
      )}

      {ideas.length > 0 && (
        <section className="mb-6" aria-labelledby="ideas-title">
          <h2 id="ideas-title" className="mb-2.5 flex items-center gap-1.5 text-[15px] font-semibold text-text">
            <Lightbulb className="size-4 text-tone-amber-fg" /> Ideas from your numbers
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {ideas.map((idea) => (
              <Card key={idea.key} className="flex flex-col p-4">
                <p className="text-[14px] font-semibold text-text">{idea.title}</p>
                <p className="mt-1 flex-1 text-[13px] text-text-muted">{idea.reason}</p>
                <Button
                  size="sm"
                  className="mt-3 self-start"
                  disabled={!ready}
                  onClick={() => setComposer({ segment: idea.segment, segment_params: idea.segment_params, goal: idea.goal })}
                >
                  <Sparkles /> Use this idea
                </Button>
              </Card>
            ))}
          </div>
        </section>
      )}

      <Card className="overflow-hidden">
        <CardHeader title="Campaigns" description="Results count orders from guests who got the offer, in the 7 days after it went out." />
        {!campaigns ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : campaigns.length === 0 ? (
          <EmptyState
            bare
            icon={<MessageCircle />}
            title="No campaigns yet"
            description="Start with one of the ideas above, or write your own offer."
          />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Campaign</TH>
                <TH>Status</TH>
                <TH>When</TH>
                <TH align="right">Reached</TH>
                <TH align="right">Orders after</TH>
                <TH align="right" />
              </tr>
            </THead>
            <TBody>
              {campaigns.map((c) => {
                const st = STATUS[c.status] ?? { label: c.status, tone: 'gray' };
                return (
                  <TR key={c.id} onClick={() => setOpenId(c.id)}>
                    <TD>
                      <p className="max-w-[260px] truncate font-medium text-text">{c.name}</p>
                      <p className="max-w-[260px] truncate text-xs text-text-muted">{c.audience_label}{c.deal_code ? ` · ${c.deal_code}` : ''}</p>
                    </TD>
                    <TD>
                      <Badge tone={st.tone} dot>{st.label}</Badge>
                    </TD>
                    <TD className="whitespace-nowrap text-[13px] text-text-muted">{when(c.started_at || c.scheduled_at)}</TD>
                    <TD align="right" className="whitespace-nowrap text-[13px]">
                      {c.status === 'manual' ? (
                        <>
                          <span className="font-medium">{c.stats.sent ?? 0}</span>
                          <span className="block text-xs text-tone-amber-fg">{c.stats.pending ?? 0} to send</span>
                        </>
                      ) : c.status === 'scheduled' ? (
                        <span className="text-text-muted">~{c.audience_estimate}</span>
                      ) : (
                        <>
                          <span className="font-medium">{c.stats.sent}</span>
                          <span className="block text-xs text-text-muted">{c.stats.read} read</span>
                        </>
                      )}
                    </TD>
                    <TD align="right" className="whitespace-nowrap text-[13px]">
                      <span className="font-medium">{c.results.orders}</span>
                      <span className="block text-xs text-text-muted">{formatCurrency(c.results.revenue_paise)}</span>
                    </TD>
                    <TD align="right" onClick={(e) => e.stopPropagation()}>
                      {c.status === 'scheduled' && (
                        <Button size="sm" variant="ghost" loading={cancel.isPending} onClick={() => cancel.mutate(c.id)}>
                          Cancel
                        </Button>
                      )}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>

      <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-text-muted">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        Only guests who ticked “send me offers” get campaigns. Each message says “Reply STOP”, and a STOP removes the guest at once.
        {overview ? ` Offers go out between ${overview.send_from_hour}:00 and ${overview.send_until_hour}:00, at most ${overview.weekly_cap} a week per guest.` : ''}
      </p>

      {composer && overview && (
        <Composer
          overview={overview}
          initial={composer}
          onClose={() => setComposer(null)}
          // A free campaign opens straight on its list of guests to send to.
          onCreated={(c) => c.channel === 'manual' && setOpenId(c.id)}
        />
      )}
      {openId && <CampaignDrawer id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

// ----------------------------------------------------------------------------- new campaign

function istInputValue(date) {
  const local = new Date(date.getTime() + 5.5 * 3600 * 1000);
  return local.toISOString().slice(0, 16);
}

function Composer({ overview, initial, onClose, onCreated }) {
  const create = useCreateCampaign();
  // Free from the owner's own WhatsApp unless automatic sending (WhatsApp API) is connected.
  const [channel, setChannel] = React.useState(overview.whatsapp_ready ? 'api' : 'manual');
  const manual = channel === 'manual';
  const { data: menu } = useFullMenu();
  const deals = (menu?.deals ?? []).filter((d) => d.is_active !== false);

  const [segment, setSegment] = React.useState(initial.segment || 'all');
  const [days, setDays] = React.useState(initial.segment_params?.days ?? 30);
  const [dish, setDish] = React.useState(initial.segment_params?.dish ?? '');
  const [goal, setGoal] = React.useState(initial.goal || '');
  const [language, setLanguage] = React.useState('en');
  const [dealCode, setDealCode] = React.useState('');
  const [variants, setVariants] = React.useState([]);
  const [aiNote, setAiNote] = React.useState('');
  const [writing, setWriting] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [previewText, setPreviewText] = React.useState('');
  const [timing, setTiming] = React.useState('now');
  const [sendAt, setSendAt] = React.useState(() => {
    const t = new Date(Date.now() + 2 * 3600 * 1000);
    t.setMinutes(0, 0, 0);
    return istInputValue(t);
  });
  const [name, setName] = React.useState('');
  const [error, setError] = React.useState('');

  const { data: aud, isFetching: counting } = useCampaignAudience(segment, segment === 'lapsed' ? days : undefined, segment === 'dish' ? dish : undefined);
  const count = aud?.count ?? 0;
  // Free sends don't use the plan's monthly messages.
  const overQuota = !manual && overview.quota.limit && count > overview.quota.remaining;

  // The exact text a guest receives, refreshed as the offer or code changes.
  React.useEffect(() => {
    const t = setTimeout(() => {
      campaignPreviewRequest(message, dealCode)
        .then((r) => setPreviewText(r.text))
        .catch(() => {});
    }, 300);
    return () => clearTimeout(t);
  }, [message, dealCode]);

  const write = async () => {
    setWriting(true);
    setError('');
    try {
      const res = await composeCampaignRequest({ goal, language, deal_code: dealCode || undefined });
      setVariants(res.variants);
      setMessage(res.variants[0] ?? '');
      setAiNote(res.ai ? '' : 'The AI is not available right now, so your own words are used. You can edit them.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setWriting(false);
    }
  };

  const submit = () => {
    setError('');
    const body = {
      name: name.trim() || undefined,
      segment,
      segment_params: segment === 'lapsed' ? { days: Number(days) || 30 } : segment === 'dish' ? { dish } : {},
      message,
      deal_code: dealCode || undefined,
      channel,
      send_at: !manual && timing === 'later' ? `${sendAt}:00+05:30` : undefined,
    };
    create.mutate(body, {
      onSuccess: (c) => {
        onCreated?.(c);
        onClose();
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  const canSend = count > 0 && message.trim().length >= 10 && !overQuota && (segment !== 'dish' || dish);

  return (
    <Drawer
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title="New WhatsApp campaign"
      description="Who gets it, what it says, and when it goes out."
      footer={
        <>
          <span className="mr-auto text-[13px] text-text-muted">
            {counting ? 'Counting…' : plural(count, 'guest')}
            {manual ? ' · free' : overview.cost_paise && count ? ` · about ${formatCurrency(count * overview.cost_paise)}` : ''}
          </span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!canSend} loading={create.isPending} onClick={submit}>
            {manual ? <WhatsAppIcon /> : timing === 'later' ? <CalendarClock /> : <Send />}
            {manual ? `Prepare ${plural(count, 'message')}` : timing === 'later' ? 'Schedule' : `Send to ${plural(count, 'guest')}`}
          </Button>
        </>
      }
    >
      <div className="space-y-7">
        {/* 1. Audience */}
        <section>
          <h3 className="mb-2 flex items-center gap-1.5 text-[14px] font-semibold text-text">
            <Users className="size-4 text-text-muted" /> 1. Who gets it
          </h3>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Audience">
            {overview.segments.map((s) => (
              <button
                key={s.key}
                type="button"
                role="radio"
                aria-checked={segment === s.key}
                onClick={() => setSegment(s.key)}
                className={cn(
                  'rounded-xl border px-3 py-2.5 text-left transition-colors',
                  segment === s.key ? 'border-accent bg-accent/5 ring-1 ring-accent' : 'border-border hover:border-border-strong'
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-[13.5px] font-semibold text-text">{s.label}</span>
                  {s.count != null && <span className="text-xs tabular-nums text-text-muted">{s.count}</span>}
                </span>
                <span className="mt-0.5 block text-xs text-text-muted">{s.description}</span>
              </button>
            ))}
          </div>
          {segment === 'lapsed' && (
            <div className="mt-3 max-w-[220px]">
              <TextField label="No order in the last (days)" type="number" min={7} max={365} value={days} onChange={(e) => setDays(e.target.value)} />
            </div>
          )}
          {segment === 'dish' && (
            <div className="mt-3 max-w-sm">
              <Select label="Dish" value={dish} onChange={(e) => setDish(e.target.value)}>
                <option value="">Choose a dish…</option>
                {overview.dishes.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </Select>
            </div>
          )}
          <p className="mt-2 text-xs text-text-muted">
            {counting ? 'Counting guests…' : count ? `${plural(count, 'guest')} will get this` : 'Nobody in this group has said yes to offers yet.'}
            {aud?.sample?.length ? ` · e.g. ${aud.sample.map((g) => g.name).slice(0, 3).join(', ')}` : ''}
          </p>
          {overQuota ? (
            <p className="mt-1 text-xs font-medium text-tone-red-fg">
              Your plan has {overview.quota.remaining} messages left this month. Pick a smaller group or upgrade.
            </p>
          ) : null}
        </section>

        {/* 2. Offer */}
        <section>
          <h3 className="mb-2 flex items-center gap-1.5 text-[14px] font-semibold text-text">
            <Sparkles className="size-4 text-tone-violet-fg" /> 2. The offer
          </h3>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px]">
            <TextField
              label="What's the offer?"
              placeholder="e.g. 20% off all pizzas this weekend"
              value={goal}
              maxLength={300}
              onChange={(e) => setGoal(e.target.value)}
            />
            <Select label="Promo code" optional value={dealCode} onChange={(e) => setDealCode(e.target.value)}>
              <option value="">No code</option>
              {deals.map((d) => (
                <option key={d.id || d.code} value={d.code}>{d.code} · {d.title}</option>
              ))}
            </Select>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Segmented label="Language" value={language} onChange={setLanguage} options={LANGUAGES} size="sm" />
            <Button size="sm" variant="secondary" onClick={write} loading={writing} disabled={goal.trim().length < 4}>
              <Sparkles /> Write with AI
            </Button>
          </div>
          {aiNote && <p className="mt-2 text-xs text-tone-amber-fg">{aiNote}</p>}
          {variants.length > 1 && (
            <div className="mt-3 space-y-1.5" role="radiogroup" aria-label="AI versions">
              {variants.map((v) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={message === v}
                  onClick={() => setMessage(v)}
                  className={cn(
                    'block w-full rounded-lg border px-3 py-2 text-left text-[13px] transition-colors',
                    message === v ? 'border-accent bg-accent/5 text-text' : 'border-border text-text-muted hover:border-border-strong'
                  )}
                >
                  {v}
                </button>
              ))}
            </div>
          )}
          <div className="mt-3">
            <Textarea
              label="Message"
              hint={`${message.length}/${MESSAGE_MAX} · one or two sentences. The greeting, code, menu link and “Reply STOP” are added for you.`}
              value={message}
              maxLength={MESSAGE_MAX}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write the offer, or let the AI write it above."
            />
          </div>
        </section>

        {/* 3. Preview */}
        <section>
          <h3 className="mb-2 flex items-center gap-1.5 text-[14px] font-semibold text-text">
            <WhatsAppIcon className="size-4 text-[#25D366]" /> 3. What guests see
          </h3>
          <div className="rounded-2xl bg-[#E9E2D8] p-4 dark:bg-[#0B141A]">
            <div className="ml-auto max-w-[380px] rounded-xl rounded-tr-sm bg-white px-3 py-2 text-[13.5px] leading-5 text-[#111B21] shadow-sm dark:bg-[#202C33] dark:text-[#E9EDEF]">
              <p className="whitespace-pre-wrap break-words">{previewText || '…'}</p>
              <p className="mt-1 text-right text-[10.5px] text-[#667781]">{when(new Date().toISOString()).split(', ').pop()}</p>
            </div>
          </div>
        </section>

        {/* 4. How (and when) it goes out */}
        <section>
          <h3 className="mb-2 flex items-center gap-1.5 text-[14px] font-semibold text-text">
            <Send className="size-4 text-text-muted" /> 4. How to send
          </h3>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="How to send">
            {[
              {
                value: 'manual',
                title: 'From your own WhatsApp',
                badge: 'Free',
                body: 'One tap per guest opens your WhatsApp with the message ready. Best for up to a few dozen guests.',
                available: true,
              },
              {
                value: 'api',
                title: 'Automatically to everyone',
                badge: overview.cost_paise ? `${formatCurrency(overview.cost_paise)} / message` : 'Paid',
                body: overview.whatsapp_ready
                  ? 'Sent for you through WhatsApp, now or at a time you pick, with delivery and read receipts.'
                  : 'Not connected yet. HelloTable switches this on once the WhatsApp service is set up.',
                available: overview.whatsapp_ready,
              },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={channel === opt.value}
                disabled={!opt.available}
                onClick={() => setChannel(opt.value)}
                className={cn(
                  'rounded-xl border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-55',
                  channel === opt.value ? 'border-accent bg-accent/5 ring-1 ring-accent' : 'border-border hover:border-border-strong'
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-[13.5px] font-semibold text-text">{opt.title}</span>
                  <Badge tone={opt.value === 'manual' ? 'green' : 'gray'}>{opt.badge}</Badge>
                </span>
                <span className="mt-0.5 block text-xs text-text-muted">{opt.body}</span>
              </button>
            ))}
          </div>

          {!manual && (
            <>
              <div className="mt-3">
                <Segmented
                  label="When to send"
                  value={timing}
                  onChange={setTiming}
                  options={[
                    { value: 'now', label: 'Send now' },
                    { value: 'later', label: 'Schedule' },
                  ]}
                />
              </div>
              {timing === 'later' && (
                <div className="mt-3 max-w-[260px]">
                  <FieldLabel htmlFor="campaign-when">Date and time (IST)</FieldLabel>
                  <Input id="campaign-when" type="datetime-local" value={sendAt} onChange={(e) => setSendAt(e.target.value)} />
                </div>
              )}
            </>
          )}
          <p className="mt-2 text-xs text-text-muted">
            {manual
              ? `Send between ${overview.send_from_hour}:00 and ${overview.send_until_hour}:00 so guests aren't disturbed. If a guest replies STOP, mark it in the list and they won't get offers again.`
              : `Offers go out between ${overview.send_from_hour}:00 and ${overview.send_until_hour}:00. Outside those hours, “Send now” waits for the morning.`}
          </p>
          <div className="mt-3 max-w-sm">
            <TextField label="Campaign name" optional placeholder="e.g. Weekend pizza offer" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </div>
        </section>

        {error && <Callout tone="red" icon={<Info />} title="Couldn't send">{error}</Callout>}
      </div>
    </Drawer>
  );
}

// ----------------------------------------------------------------------------- one campaign

function CampaignDrawer({ id, onClose }) {
  const { data: c, isLoading } = useCampaign(id);
  const st = c ? STATUS[c.status] ?? { label: c.status, tone: 'gray' } : null;
  const r = c?.results;
  return (
    <Drawer open wide onOpenChange={(o) => !o && onClose()} title={c?.name ?? 'Campaign'} description={c ? `${c.audience_label}${c.deal_code ? ` · code ${c.deal_code}` : ''}` : undefined}>
      {isLoading || !c ? (
        <div className="space-y-3">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-48 rounded-xl" />
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-text-muted">
            <Badge tone={st.tone} dot>{st.label}</Badge>
            <span>{c.status === 'scheduled' ? `Goes out ${when(c.scheduled_at)}` : `Started ${when(c.started_at)}`}</span>
            {c.created_by && <span>· by {c.created_by}</span>}
          </div>
          {c.error && <Callout tone="red" icon={<Info />} title="Not sent">{c.error}</Callout>}

          {c.channel === 'manual' && <ManualSend campaign={c} />}
          {c.channel !== 'manual' && (
          <>
          <StatGroup>
            <Stat label="Sent" value={c.stats.sent ?? 0} sub={c.stats.skipped ? `${c.stats.skipped} skipped` : 'Messages that left'} />
            <Stat label="Delivered" value={c.stats.delivered ?? 0} sub={c.stats.failed ? `${c.stats.failed} failed` : 'Reached the phone'} />
            <Stat label="Read" tone="blue" value={c.stats.read ?? 0} sub="Opened by the guest" />
            <Stat
              label="Orders after"
              tone="green"
              value={r.orders}
              sub={`${formatCurrency(r.revenue_paise)} in ${r.attribution_days ?? 7} days`}
            />
          </StatGroup>

          <div className="grid gap-3 sm:grid-cols-3">
            <Mini label="Guests who ordered" value={r.guests_ordered} />
            <Mini label={c.deal_code ? `Orders with ${c.deal_code}` : 'Orders with a code'} value={c.deal_code ? `${r.code_orders} · ${formatCurrency(r.code_revenue_paise)}` : '—'} />
            <Mini label="Estimated cost" value={r.cost_paise ? formatCurrency(r.cost_paise) : '—'} />
          </div>

          <div className="rounded-2xl bg-[#E9E2D8] p-4 dark:bg-[#0B141A]">
            <div className="ml-auto max-w-[380px] rounded-xl rounded-tr-sm bg-white px-3 py-2 text-[13.5px] leading-5 text-[#111B21] shadow-sm dark:bg-[#202C33] dark:text-[#E9EDEF]">
              <p className="whitespace-pre-wrap break-words">{c.preview}</p>
            </div>
          </div>

          {c.recipients.length > 0 && (
            <Card className="overflow-hidden">
              <CardHeader title="Guests" description="Numbers are partly hidden." />
              <Table>
                <THead>
                  <tr>
                    <TH>Guest</TH>
                    <TH>Phone</TH>
                    <TH>Status</TH>
                  </tr>
                </THead>
                <TBody>
                  {c.recipients.map((m, i) => (
                    <TR key={`${m.phone}-${i}`}>
                      <TD>{m.name}</TD>
                      <TD className="font-mono text-[12px] text-text-muted">{m.phone}</TD>
                      <TD>
                        <span className={cn('text-[13px]', m.status === 'failed' ? 'text-tone-red-fg' : m.status === 'skipped' ? 'text-text-muted' : 'text-text')}>
                          {MESSAGE_STATUS[m.status] ?? m.status}
                        </span>
                        {m.error && <span className="block text-xs text-text-subtle">{m.error}</span>}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </Card>
          )}
          </>
          )}
        </div>
      )}
    </Drawer>
  );
}

/**
 * A free campaign: the owner works through the list from their own WhatsApp. "Send" opens WhatsApp with this
 * guest and the message filled in and marks it sent; a guest who replies STOP is marked so they get no more offers.
 */
function ManualSend({ campaign: c }) {
  const mark = useMarkCampaignRecipient(c.id);
  const finish = useFinishCampaign();
  const s = c.stats || {};
  const total = c.recipients.length || 1;
  const done = (s.sent || 0) + (s.opted_out || 0) + (s.skipped || 0);
  const r = c.results;

  const send = (m) => {
    // Open WhatsApp inside the tap (so the browser allows it), then record the send.
    window.open(m.wa_link, '_blank', 'noopener');
    mark.mutate({ id: m.id, action: 'sent' });
  };

  return (
    <div className="space-y-5">
      <div>
        <div className="mb-1.5 flex items-center justify-between text-[13px]">
          <span className="font-medium text-text">
            {s.sent || 0} sent{s.pending ? ` · ${s.pending} to send` : ''}
            {s.opted_out ? ` · ${s.opted_out} asked to stop` : ''}
          </span>
          {c.status === 'manual' && (
            <Button size="sm" variant="ghost" loading={finish.isPending} onClick={() => finish.mutate(c.id)}>
              Finish
            </Button>
          )}
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-surface-strong" aria-hidden="true">
          <div className="h-full rounded-full bg-[#25D366] transition-[width]" style={{ width: `${(done / total) * 100}%` }} />
        </div>
        <p className="mt-1.5 text-xs text-text-muted">
          Tap <strong>Send</strong>: WhatsApp opens on that guest with the message ready, press Send there and come back for the next one.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Mini label="Orders after" value={`${r.orders} · ${formatCurrency(r.revenue_paise)}`} />
        <Mini label="Guests who ordered" value={r.guests_ordered} />
        <Mini label="Cost" value="Free" />
      </div>

      <Card className="overflow-hidden">
        <CardHeader title="Guests to send to" description="Numbers are partly hidden on screen; WhatsApp opens with the full number." />
        <ul className="divide-y divide-border">
          {c.recipients.map((m) => (
            <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-medium text-text">{m.name}</p>
                <p className="font-mono text-[12px] text-text-muted">
                  {m.phone}
                  {m.error && m.status === 'skipped' ? <span className="ml-2 font-sans text-text-subtle">· {m.error}</span> : null}
                </p>
              </div>
              {m.status === 'queued' && m.wa_link ? (
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => mark.mutate({ id: m.id, action: 'stop' })}
                    className="text-xs text-text-subtle hover:text-tone-red-fg"
                    title="The guest replied STOP: no more offers to them"
                  >
                    Asked to stop
                  </button>
                  <Button size="sm" onClick={() => send(m)} className="bg-[#25D366] text-white hover:bg-[#1fb257]">
                    <WhatsAppIcon /> Send
                  </Button>
                </div>
              ) : (
                <span
                  className={cn(
                    'shrink-0 text-[13px]',
                    m.status === 'sent' ? 'text-tone-green-fg' : m.status === 'opted_out' ? 'text-tone-red-fg' : 'text-text-muted'
                  )}
                >
                  {MESSAGE_STATUS[m.status] ?? m.status}
                </span>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <div className="rounded-2xl bg-[#E9E2D8] p-4 dark:bg-[#0B141A]">
        <div className="ml-auto max-w-[380px] rounded-xl rounded-tr-sm bg-white px-3 py-2 text-[13.5px] leading-5 text-[#111B21] shadow-sm dark:bg-[#202C33] dark:text-[#E9EDEF]">
          <p className="whitespace-pre-wrap break-words">{c.preview}</p>
        </div>
      </div>
    </div>
  );
}

function Mini({ label, value }) {
  return (
    <div className="rounded-xl border border-border/80 px-3 py-2.5">
      <p className="text-xs text-text-muted">{label}</p>
      <p className="mt-0.5 text-[15px] font-semibold tabular-nums text-text">{value}</p>
    </div>
  );
}

export default CampaignsView;
