'use client';

import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Copy,
  EyeOff,
  FileText,
  FolderInput,
  ImageOff,
  IndianRupee,
  Leaf,
  RotateCcw,
  Sparkles,
  SpellCheck,
  TriangleAlert,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { useToast } from '@/shared/ui/toast';
import { errorMessage } from '../api/client';
import {
  createDishPhotoRequest,
  draftDescriptionsRequest,
  panelKeys,
  useMenuHealth,
  useMenuHealthAiReview,
  useMenuHealthDismiss,
  useMenuHealthFix,
  useMenuHealthRestore,
} from '../api/hooks';
import { Badge, Button, ButtonLink, Callout, Card, ChipToggle, EmptyState, PageHeader, Skeleton } from '../components/ui';
import { assetUrl } from './menu/menuShared';

const TYPES = {
  diet: { label: 'Veg / non-veg', icon: Leaf },
  price: { label: 'Price', icon: IndianRupee },
  section: { label: 'Section', icon: FolderInput },
  spelling: { label: 'Spelling', icon: SpellCheck },
  duplicate: { label: 'Duplicates', icon: Copy },
  photo: { label: 'Photos', icon: ImageOff },
  description: { label: 'Descriptions', icon: FileText },
};

const SEVERITY = {
  high: { tone: 'red', label: 'Fix now' },
  medium: { tone: 'amber', label: 'Should fix' },
  low: { tone: 'gray', label: 'Nice to fix' },
};

const DIET_DOT = { veg: 'border-tone-green text-tone-green', egg: 'border-tone-amber text-tone-amber', 'non-veg': 'border-tone-red text-tone-red' };

function ScoreRing({ score }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const tone = score >= 85 ? 'text-tone-green' : score >= 60 ? 'text-tone-amber' : 'text-tone-red';
  return (
    <div className="relative size-[88px] shrink-0">
      <svg viewBox="0 0 80 80" className="size-full -rotate-90">
        <circle cx="40" cy="40" r={r} fill="none" strokeWidth="7" className="stroke-text/[0.08]" />
        <circle
          cx="40"
          cy="40"
          r={r}
          fill="none"
          strokeWidth="7"
          strokeLinecap="round"
          className={cn('stroke-current transition-[stroke-dashoffset] duration-700 ease-out', tone)}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - score / 100)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[24px] font-bold leading-none tabular-nums tracking-tight text-text">{score}</span>
        <span className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-text-subtle">score</span>
      </div>
    </div>
  );
}

function DietMark({ type }) {
  return (
    <span className={cn('inline-flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border-[1.5px]', DIET_DOT[type] ?? DIET_DOT.veg)} title={type}>
      <span className="size-1.5 rounded-full bg-current" />
    </span>
  );
}

function timeAgo(iso) {
  if (!iso) return '';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

export function MenuHealthView() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading, isError, refetch } = useMenuHealth();
  const fix = useMenuHealthFix();
  const review = useMenuHealthAiReview();
  const dismiss = useMenuHealthDismiss();
  const restore = useMenuHealthRestore();

  const [filter, setFilter] = React.useState('all');
  const [busy, setBusy] = React.useState({}); // issue id -> what is running
  const [drafts, setDrafts] = React.useState({}); // item id -> description draft
  const [sectionPick, setSectionPick] = React.useState({});
  const [bulk, setBulk] = React.useState(null); // { kind, done, total }

  const issues = data?.issues ?? [];
  const visible = filter === 'all' ? issues : issues.filter((i) => i.type === filter);
  const mark = (id, value) => setBusy((b) => ({ ...b, [id]: value }));

  const refreshReport = () => qc.invalidateQueries({ queryKey: panelKeys.menuHealth });

  const applyFix = (issue, action, value) => {
    mark(issue.id, 'fix');
    fix.mutate({ item_id: issue.item_id, action, value }, { onSettled: () => mark(issue.id, null) });
  };

  const writeDescriptions = async (list) => {
    const ids = [...new Set(list.map((i) => i.item_id))];
    for (let start = 0; start < ids.length; start += 20) {
      const chunk = ids.slice(start, start + 20);
      chunk.forEach((id) => setBusy((b) => ({ ...b, [`desc:${id}`]: true })));
      try {
        const { drafts: got } = await draftDescriptionsRequest(chunk);
        setDrafts((d) => ({ ...d, ...got }));
        if (Object.keys(got).length < chunk.length) toast('The AI skipped a few dishes. Try those again.', 'warning', 4000);
      } catch (err) {
        toast(errorMessage(err), 'danger', 7000);
        break;
      } finally {
        chunk.forEach((id) => setBusy((b) => ({ ...b, [`desc:${id}`]: false })));
      }
    }
  };

  const applyDraft = async (issue) => {
    const text = (drafts[issue.item_id] || '').trim();
    if (!text) return;
    mark(issue.id, 'fix');
    fix.mutate(
      { item_id: issue.item_id, action: 'description', value: text },
      {
        onSuccess: () => setDrafts(({ [issue.item_id]: _, ...rest }) => rest),
        onSettled: () => mark(issue.id, null),
      }
    );
  };

  const applyAllDrafts = async () => {
    const ready = issues.filter((i) => i.type === 'description' && drafts[i.item_id]);
    setBulk({ kind: 'apply', done: 0, total: ready.length });
    for (const issue of ready) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await fix.mutateAsync({ item_id: issue.item_id, action: 'description', value: drafts[issue.item_id].trim() });
        setDrafts(({ [issue.item_id]: _, ...rest }) => rest);
      } catch {
        break;
      }
      setBulk((b) => ({ ...b, done: b.done + 1 }));
    }
    setBulk(null);
  };

  const makePhoto = async (issue) => {
    mark(issue.id, 'photo');
    try {
      await createDishPhotoRequest(issue.item_id);
      toast(`Photo added to ${issue.item.name}`, 'success', 2500);
      await refreshReport();
      qc.invalidateQueries({ queryKey: panelKeys.menu });
    } catch (err) {
      toast(errorMessage(err), 'danger', 8000);
      return false;
    } finally {
      mark(issue.id, null);
    }
    return true;
  };

  const makeAllPhotos = async () => {
    const list = issues.filter((i) => i.type === 'photo');
    setBulk({ kind: 'photo', done: 0, total: list.length });
    for (const issue of list) {
      // Photos are drawn one at a time; a billing/quota error stops the run instead of failing every dish.
      // eslint-disable-next-line no-await-in-loop
      const ok = await makePhoto(issue);
      if (!ok) break;
      setBulk((b) => ({ ...b, done: b.done + 1 }));
    }
    setBulk(null);
  };

  const photoIssues = issues.filter((i) => i.type === 'photo').length;
  const descIssues = issues.filter((i) => i.type === 'description');
  const readyDrafts = descIssues.filter((i) => drafts[i.item_id]).length;
  const ai = data?.ai ?? {};

  return (
    <div>
      <PageHeader
        title="Menu health"
        description="Mistakes here make the Veg filter, the “Complete your meal” suggestions and the AI Waiter give wrong answers. Fix them in one click."
        actions={
          <div className="flex flex-col items-end gap-1">
            <Button
              variant="primary"
              onClick={() => review.mutate()}
              loading={review.isPending}
              disabled={!ai.available || !data?.items}
              title={ai.available ? 'Let the AI read the whole menu' : 'The AI service is not configured on the server'}
            >
              <Sparkles />
              {review.isPending ? 'Reading your menu…' : ai.checked_at ? 'Run AI check again' : 'Run AI check'}
            </Button>
            {ai.checked_at && (
              <span className={cn('text-[11px]', ai.stale ? 'text-tone-amber-fg' : 'text-text-subtle')}>
                AI checked {timeAgo(ai.checked_at)}
                {ai.stale ? ' · menu changed since' : ''}
              </span>
            )}
          </div>
        }
      />

      {isError && (
        <Callout tone="red" icon={<TriangleAlert />} title="Couldn't load the menu check" className="mb-6" actions={<Button size="sm" onClick={() => refetch()}>Retry</Button>}>
          Check the connection and try again.
        </Callout>
      )}

      {isLoading || !data ? (
        <div className="space-y-4">
          <Skeleton className="h-36 rounded-card" />
          <Skeleton className="h-96 rounded-card" />
        </div>
      ) : data.items === 0 ? (
        <EmptyState icon={<FileText />} title="No dishes yet" description="Add dishes to your menu and their health shows up here." action={<ButtonLink to="/restaurant/menu">Open menu</ButtonLink>} />
      ) : (
        <>
          {/* ------------------------------------------------------------ score + filters */}
          <Card className="mb-6 p-5">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <ScoreRing score={data.score} />
              <div className="min-w-0 flex-1">
                <p className="text-[17px] font-semibold tracking-[-0.015em] text-text">
                  {issues.length === 0 ? 'Your menu looks great' : `${data.healthy_items} of ${data.items} dishes look good`}
                </p>
                <p className="mt-0.5 text-[13px] text-text-muted">
                  {issues.length === 0
                    ? 'No problems found. Run the AI check after big menu changes.'
                    : `${issues.length} thing${issues.length === 1 ? '' : 's'} to fix. The most important ones are at the top.`}
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <ChipToggle active={filter === 'all'} onClick={() => setFilter('all')}>
                    All <span className="tabular-nums opacity-70">{issues.length}</span>
                  </ChipToggle>
                  {Object.entries(TYPES).map(([key, t]) =>
                    data.counts[key] ? (
                      <ChipToggle key={key} active={filter === key} onClick={() => setFilter(key)}>
                        <t.icon className="size-3.5" />
                        {t.label} <span className="tabular-nums opacity-70">{data.counts[key]}</span>
                      </ChipToggle>
                    ) : null
                  )}
                </div>
              </div>
            </div>
          </Card>

          {/* ------------------------------------------------------------ bulk actions */}
          {(filter === 'photo' || filter === 'all') && photoIssues > 1 && ai.photos_available && (
            <Callout
              tone="gray"
              icon={<ImageOff />}
              className="mb-4"
              actions={
                <Button size="sm" variant="primary" onClick={makeAllPhotos} disabled={Boolean(bulk)} loading={bulk?.kind === 'photo'}>
                  {bulk?.kind === 'photo' ? `Drawing ${bulk.done + 1} of ${bulk.total}…` : `Create ${photoIssues} photos with AI`}
                </Button>
              }
            >
              {photoIssues} dishes have no photo. The AI can draw each one (about 15 seconds per dish); you can replace any photo later.
            </Callout>
          )}
          {(filter === 'description' || filter === 'all') && descIssues.length > 1 && ai.available && (
            <Callout
              tone="gray"
              icon={<FileText />}
              className="mb-4"
              actions={
                readyDrafts ? (
                  <Button size="sm" variant="primary" onClick={applyAllDrafts} disabled={Boolean(bulk)} loading={bulk?.kind === 'apply'}>
                    {bulk?.kind === 'apply' ? `Saving ${bulk.done + 1} of ${bulk.total}…` : `Apply ${readyDrafts} draft${readyDrafts === 1 ? '' : 's'}`}
                  </Button>
                ) : (
                  <Button size="sm" variant="primary" onClick={() => writeDescriptions(descIssues)} disabled={Boolean(bulk)}>
                    <Sparkles /> Write {descIssues.length} with AI
                  </Button>
                )
              }
            >
              {readyDrafts
                ? 'Read the drafts below and edit anything before applying. Nothing is saved until you apply.'
                : `${descIssues.length} dishes need a description. The AI writes a draft for each; you review before saving.`}
            </Callout>
          )}

          {/* ------------------------------------------------------------ issue list */}
          <Card className="overflow-hidden">
            {visible.length === 0 ? (
              <EmptyState bare icon={<CheckCircle2 />} title="Nothing to fix here" description={filter === 'all' ? 'Every dish passed the checks.' : 'No problems of this kind.'} />
            ) : (
              <ul className="divide-y divide-border/70">
                {visible.map((issue) => (
                  <IssueRow
                    key={issue.id}
                    issue={issue}
                    sections={data.sections}
                    ai={ai}
                    busy={busy[issue.id]}
                    descBusy={busy[`desc:${issue.item_id}`]}
                    draft={drafts[issue.item_id]}
                    onDraftChange={(text) => setDrafts((d) => ({ ...d, [issue.item_id]: text }))}
                    onDiscardDraft={() => setDrafts(({ [issue.item_id]: _, ...rest }) => rest)}
                    sectionValue={sectionPick[issue.id] ?? issue.suggestion?.value ?? ''}
                    onSectionChange={(v) => setSectionPick((s) => ({ ...s, [issue.id]: v }))}
                    onFix={(action, value) => applyFix(issue, action, value)}
                    onWrite={() => writeDescriptions([issue])}
                    onApplyDraft={() => applyDraft(issue)}
                    onPhoto={() => makePhoto(issue)}
                    onDismiss={() => dismiss.mutate({ item_id: issue.item_id, type: issue.type })}
                    locked={Boolean(bulk)}
                  />
                ))}
              </ul>
            )}
          </Card>

          {data.dismissed > 0 && (
            <div className="mt-4 flex items-center justify-center gap-2 text-[13px] text-text-muted">
              <EyeOff className="size-4" />
              {data.dismissed} ignored finding{data.dismissed === 1 ? '' : 's'}
              <Button size="sm" variant="ghost" onClick={() => restore.mutate()} loading={restore.isPending}>
                <RotateCcw /> Show again
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function IssueRow({
  issue,
  sections,
  ai,
  busy,
  descBusy,
  draft,
  onDraftChange,
  onDiscardDraft,
  sectionValue,
  onSectionChange,
  onFix,
  onWrite,
  onApplyDraft,
  onPhoto,
  onDismiss,
  locked,
}) {
  const { item } = issue;
  const sev = SEVERITY[issue.severity] ?? SEVERITY.low;
  const Icon = TYPES[issue.type]?.icon ?? TriangleAlert;
  const working = Boolean(busy);

  let action = null;
  if (issue.fix === 'diet' || issue.fix === 'rename' || (issue.fix === 'section' && issue.suggestion)) {
    action = (
      <Button size="sm" variant="primary" loading={busy === 'fix'} disabled={locked} onClick={() => onFix(issue.fix, issue.suggestion.value)}>
        {issue.suggestion.label}
      </Button>
    );
  } else if (issue.fix === 'section') {
    action = (
      <div className="flex items-center gap-1.5">
        <select
          value={sectionValue}
          onChange={(e) => onSectionChange(e.target.value)}
          className="h-7 max-w-[180px] rounded-[8px] border border-border-strong/60 bg-surface px-2 text-[13px] text-text"
          aria-label={`Section for ${item.name}`}
        >
          <option value="">Choose section…</option>
          {sections.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <Button size="sm" variant="primary" disabled={!sectionValue || locked} loading={busy === 'fix'} onClick={() => onFix('section', sectionValue)}>
          Move
        </Button>
      </div>
    );
  } else if (issue.fix === 'ai_description') {
    action = draft == null && (
      <Button size="sm" disabled={!ai.available || locked} loading={descBusy} onClick={onWrite} title={ai.available ? undefined : 'AI is not configured'}>
        <Sparkles /> Write with AI
      </Button>
    );
  } else if (issue.fix === 'ai_photo') {
    action = ai.photos_available ? (
      <Button size="sm" disabled={locked && busy !== 'photo'} loading={busy === 'photo'} onClick={onPhoto}>
        <Sparkles /> {busy === 'photo' ? 'Drawing…' : 'Create photo'}
      </Button>
    ) : (
      <ButtonLink size="sm" to={`/restaurant/menu/item/${item.id}`}>
        Add photo
      </ButtonLink>
    );
  } else {
    action = (
      <ButtonLink size="sm" to={`/restaurant/menu/item/${item.id}`}>
        Open dish
      </ButtonLink>
    );
  }

  return (
    <li className={cn('px-5 py-4 transition-opacity', working && 'opacity-70')}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <Link to={`/restaurant/menu/item/${item.id}`} className="flex min-w-0 flex-1 items-start gap-3">
          <span className="relative size-12 shrink-0 overflow-hidden rounded-[12px] bg-surface-alt">
            {item.image_url ? (
              <img src={assetUrl(item.image_url)} alt="" className="size-full object-cover" loading="lazy" />
            ) : (
              <span className="flex size-full items-center justify-center text-text-subtle">
                <ImageOff className="size-5" />
              </span>
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-1.5">
              <DietMark type={item.food_type} />
              <span className="truncate text-[14px] font-semibold text-text">{item.name}</span>
              <span className="text-xs text-text-subtle">
                {item.category || 'No section'} · {formatCurrency(item.price_paise)}
              </span>
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-1.5">
              <Icon className="size-3.5 text-text-muted" />
              <span className="text-[13px] font-medium text-text">{issue.title}</span>
              <Badge tone={sev.tone}>{sev.label}</Badge>
              {issue.source === 'ai' && (
                <Badge tone="violet">
                  <Sparkles className="size-3" /> AI
                </Badge>
              )}
            </span>
            <span className="mt-0.5 block text-xs leading-5 text-text-muted">{issue.detail}</span>
          </span>
        </Link>

        <div className="flex shrink-0 items-center gap-1.5 pl-[60px] sm:pl-0">
          {action}
          <Button size="sm" variant="ghost" onClick={onDismiss} disabled={working || locked} title="This is fine, hide it">
            Ignore
          </Button>
        </div>
      </div>

      {draft != null && (
        <div className="mt-3 rounded-xl border border-tone-violet-line bg-tone-violet-soft/40 p-3 sm:ml-[60px]">
          <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-tone-violet-fg">
            <Sparkles className="size-3" /> AI draft: edit anything, then apply
          </p>
          <textarea
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            maxLength={500}
            rows={2}
            className="w-full resize-none rounded-[10px] border border-border-strong/60 bg-surface px-3 py-2 text-[13px] leading-5 text-text focus:border-ring focus:outline-none focus:ring-4 focus:ring-ring/20"
          />
          <div className="mt-2 flex justify-end gap-1.5">
            <Button size="sm" variant="ghost" onClick={onDiscardDraft}>
              Discard
            </Button>
            <Button size="sm" variant="primary" loading={busy === 'fix'} disabled={!draft.trim() || locked} onClick={onApplyDraft}>
              Apply description
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

export default MenuHealthView;
