'use client';

import * as React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Camera, CheckCircle2, ChevronDown, FileImage, ImageOff, ImagePlus, Loader2, Plus, ScanText, Sparkles, Trash2, X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { usePanelAuth } from '../../api/client';
import {
  panelKeys,
  useCreateMenuImport,
  useCreateMissingImportPhotos,
  useDiscardMenuImport,
  useFullMenu,
  useMenuImport,
  useMenuImportConfig,
  useMenuImports,
  usePublishMenuImport,
  useSaveMenuImport,
} from '../../api/hooks';
import { paiseToRupeesInput, rupeesToPaise } from '../../lib/order-flow';
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  Card,
  CardHeader,
  EmptyState,
  IconButton,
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
  TH,
  THead,
  Textarea,
} from '../../components/ui';
import { FoodTypeMark, assetUrl, SIZE_PRESETS } from './menuShared';

const MAX_PHOTOS = 5;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const DIETS = [
  { value: 'veg', label: 'Veg', mark: 'Veg' },
  { value: 'non-veg', label: 'Non-veg', mark: 'Non-Veg' },
  { value: 'egg', label: 'Egg', mark: 'Egg' },
];

const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

/*
 * Veg / non-veg / egg when the printed menu doesn't say. In India every menu item is marked veg or non-veg (as on
 * Swiggy and Zomato), with egg shown apart; drinks and dairy are veg. Only clear cases are marked, and each shows
 * "check" so the owner confirms it. Bakes (cakes, brownies...) are left to the owner: they may or may not have egg.
 */
const NON_VEG_WORDS = /\b(chicken|mutton|lamb|goat|keema|fish|prawns?|shrimps?|crab|lobster|seafood|beef|pork|bacon|ham|salami|pepperoni|sausages?|tuna|salmon|meat|non[ -]?veg)\b/;
const EGG_WORDS = /\b(eggs?|omelett?e|anda|bhurji)\b/;
const BAKE_WORDS = /\b(cake|brownie|cookie|muffin|pastry|pastries|tiramisu|cheesecake|waffle|pancake|croissant|donut|doughnut)s?\b/;
const DRINK_WORDS = /\b(coffee|espresso|americano|cappuccino|latte|mocha|macchiato|cortado|affogato|frappe|frappuccino|cold brew|tea|chai|matcha|milkshake|shake|smoothie|juice|lemonade|nimbu pani|soda|mojito|mocktail|lassi|buttermilk|chaas|cooler|hot chocolate|cola|coke|pepsi|sprite|fanta|thums up|7 ?up|limca|mirinda|red bull|energy drink|kombucha|tonic|water|milk|badam milk)\b/;
const DRINK_SECTIONS = /\b(coffee|tea|chai|beverages?|drinks?|shakes?|smoothies?|juices?|mocktails?|coolers?|soft drinks?|cold drinks?|hot drinks?)\b/;
const VEG_WORDS = /\b(veg|vegetable|paneer|aloo|dal|chole|rajma|mushroom|gobi|corn|palak|bhindi|matar|idli|dosa|uttapam|vada|poha|upma|samosa|pakora|naan|roti|paratha|kulcha|khichdi|pav bhaji|margherita)\b/;

/** {diet, why} for a dish the menu didn't mark, or null when it isn't clear. */
export function guessDiet(name, category) {
  const text = norm(name);
  if (!text) return null;
  if (NON_VEG_WORDS.test(text)) return { diet: 'non-veg', why: 'meat or fish in the name' };
  if (/\beggless\b/.test(text)) return { diet: 'veg', why: 'eggless' };
  if (EGG_WORDS.test(text)) return { diet: 'egg', why: 'egg in the name' };
  if (BAKE_WORDS.test(text)) return null;
  if (DRINK_WORDS.test(text) || DRINK_SECTIONS.test(norm(category))) return { diet: 'veg', why: 'a drink' };
  if (VEG_WORDS.test(text)) return { diet: 'veg', why: 'veg in the name' };
  return null;
}
const formatWhen = (iso) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

// ----------------------------------------------------------------------------- upload

/** Step 1: upload menu photos. They are read into a draft; nothing goes live from here. */
export function MenuImportUploadView() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const create = useCreateMenuImport();
  const { data: drafts } = useMenuImports();
  const { data: config } = useMenuImportConfig();
  const unavailable = config?.available === false;
  const photosAvailable = Boolean(config?.images_available);
  const [withPhotos, setWithPhotos] = React.useState(true);
  const inputRef = React.useRef(null);
  const [files, setFiles] = React.useState([]);
  const [rejected, setRejected] = React.useState('');
  const [dragging, setDragging] = React.useState(false);
  const [elapsed, setElapsed] = React.useState(0);

  const previews = React.useMemo(() => files.map((f) => ({ file: f, url: URL.createObjectURL(f) })), [files]);
  React.useEffect(() => () => previews.forEach((p) => URL.revokeObjectURL(p.url)), [previews]);

  React.useEffect(() => {
    if (!create.isPending) return undefined;
    setElapsed(0);
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [create.isPending]);

  const addFiles = (list) => {
    const incoming = Array.from(list || []);
    const bad = incoming.filter((f) => !PHOTO_TYPES.includes(f.type) || f.size > MAX_PHOTO_BYTES);
    const good = incoming.filter((f) => !bad.includes(f));
    const next = [...files, ...good].slice(0, MAX_PHOTOS);
    setFiles(next);
    const problems = [];
    if (bad.length) problems.push(`${bad.length} file${bad.length === 1 ? ' was' : 's were'} skipped (use JPG, PNG or WebP photos up to 8 MB)`);
    if (files.length + good.length > MAX_PHOTOS) problems.push(`only ${MAX_PHOTOS} photos can be read at once`);
    setRejected(problems.join('; '));
  };

  const read = async () => {
    try {
      const draft = await create.mutateAsync({ files, generateImages: photosAvailable && withPhotos });
      qc.setQueryData(panelKeys.menuImport(draft.id), draft);
      navigate(`/restaurant/menu/import/${draft.id}`);
    } catch {
      // the error toast already explains what went wrong; the photos stay selected for another try
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <ButtonLink to="/restaurant/menu" variant="ghost" size="sm" className="-ml-2.5 mb-2">
        <ArrowLeft />
        Menu
      </ButtonLink>
      <PageHeader
        title="Import menu from photos"
        description="Upload photos of your printed menu. We read the categories, dishes and prices into a draft. Nothing goes live until you review it and approve."
      />

      {(drafts ?? []).length > 0 && (
        <Card className="mb-6">
          <CardHeader title="Waiting for your review" description="These imports are drafts. Diners can't see them yet." />
          <ul className="divide-y divide-border">
            {drafts.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="text-[13px] font-medium text-text">
                    {d.item_count} dish{d.item_count === 1 ? '' : 'es'} from {d.photo_count} photo{d.photo_count === 1 ? '' : 's'}
                  </p>
                  <p className="text-xs text-text-muted">Imported {formatWhen(d.created_at)}</p>
                </div>
                <ButtonLink to={`/restaurant/menu/import/${d.id}`} variant="primary" size="sm">
                  Continue review
                </ButtonLink>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {unavailable && (
        <Callout tone="amber" icon={<AlertTriangle />} title="Photo import isn't switched on yet" className="mb-4">
          Reading menus from photos needs the AI service, which isn't set up on this server. Ask your HelloTable administrator to
          enable it. Meanwhile you can add dishes by hand from the Menu page.
        </Callout>
      )}

      <Card className={cn(unavailable && 'pointer-events-none opacity-60')} aria-disabled={unavailable || undefined}>
        <div className="p-5">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              addFiles(e.dataTransfer.files);
            }}
            disabled={unavailable || create.isPending || files.length >= MAX_PHOTOS}
            className={cn(
              'flex w-full flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-60',
              dragging ? 'border-text bg-surface-alt' : 'border-border hover:border-border-strong hover:bg-surface-alt/50'
            )}
          >
            <span className="flex size-11 items-center justify-center rounded-full bg-surface-alt text-text-muted">
              <ImagePlus className="size-5" />
            </span>
            <span className="mt-3 text-sm font-medium text-text">Drop menu photos here, or click to choose</span>
            <span className="mt-1 text-xs text-text-muted">Up to {MAX_PHOTOS} photos (one per page) · JPG, PNG or WebP · max 8 MB each</span>
          </button>
          <input
            ref={inputRef}
            type="file"
            accept={PHOTO_TYPES.join(',')}
            multiple
            className="hidden"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = '';
            }}
          />
          {rejected && <p className="mt-2 text-xs text-tone-red-fg">{rejected}</p>}

          {previews.length > 0 && (
            <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
              {previews.map((p, i) => (
                <li key={p.url} className="group relative overflow-hidden rounded-md border border-border bg-surface-alt">
                  <img src={p.url} alt={`Menu page ${i + 1}`} className="aspect-[3/4] w-full object-cover" />
                  <span className="absolute left-1.5 top-1.5 rounded bg-black/60 px-1.5 text-[11px] font-medium text-white">Page {i + 1}</span>
                  {!create.isPending && (
                    <IconButton
                      label={`Remove page ${i + 1}`}
                      size="icon-sm"
                      variant="secondary"
                      className="absolute right-1.5 top-1.5"
                      onClick={() => setFiles((f) => f.filter((x) => x !== p.file))}
                    >
                      <X />
                    </IconButton>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {photosAvailable && (
          <label className="flex cursor-pointer items-start gap-3 border-t border-border px-5 py-4">
            <input
              type="checkbox"
              checked={withPhotos}
              disabled={create.isPending}
              onChange={(e) => setWithPhotos(e.target.checked)}
              className="mt-0.5 size-4 accent-[rgb(var(--color-inverse))]"
            />
            <span>
              <span className="flex items-center gap-1.5 text-[13px] font-medium text-text">
                <Sparkles className="size-3.5" />
                Create AI photos for every category and dish
              </span>
              <span className="mt-0.5 block text-xs text-text-muted">
                Made in the background while you review, so you don&apos;t wait. Each photo is a paid AI request. You can remove
                any photo before publishing.
              </span>
            </span>
          </label>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-surface-alt/50 px-5 py-3">
          <p className="text-xs text-text-muted">
            {create.isPending
              ? `Reading your menu… ${elapsed}s (usually 15 to 60 seconds). Keep this page open.`
              : 'Tip: shoot each page flat, in good light, with the whole page and prices visible.'}
          </p>
          <Button variant="primary" onClick={read} disabled={unavailable || files.length === 0} loading={create.isPending}>
            <ScanText />
            {create.isPending ? 'Reading menu…' : files.length ? `Read ${files.length} photo${files.length === 1 ? '' : 's'}` : 'Read menu'}
          </Button>
        </div>
      </Card>
    </div>
  );
}

// ----------------------------------------------------------------------------- review

function toForm(items) {
  return items.map((i) => {
    // Not marked on the printed menu: mark the clear cases (drinks, meat, egg) and say so, for the owner to check.
    const guess = i.diet ? null : guessDiet(i.name, i.category);
    const variants = (i.variants || []).map((v, n) => ({ id: `${i.key}-v${n}`, name: v.name, price: paiseToRupeesInput(v.price_paise) }));
    const variantPrices = variants.map((v) => Number(v.price)).filter((p) => p > 0);
    const minVariantPrice = variantPrices.length ? String(Math.min(...variantPrices)) : '';
    const basePrice = paiseToRupeesInput(i.price_paise) || minVariantPrice;
    return {
      ...i,
      diet: i.diet || guess?.diet || null,
      diet_auto: guess ? guess.why : null,
      price: basePrice,
      variants,
    };
  });
}

function fromForm(rows) {
  return rows.map((r) => {
    const validVariants = r.variants
      .filter((v) => v.name.trim())
      .map((v) => ({ name: v.name.trim(), price_paise: rupeesToPaise(v.price) || null }))
      .sort((a, b) => (a.price_paise || 0) - (b.price_paise || 0));
    const variantPrices = validVariants.map((v) => v.price_paise).filter((p) => p && p > 0);
    const minVariantPrice = variantPrices.length ? Math.min(...variantPrices) : null;
    const basePrice = minVariantPrice || rupeesToPaise(r.price) || null;
    return {
      key: r.key,
      name: r.name.trim(),
      description: (r.description || '').trim(),
      category: r.category.trim(),
      price_paise: basePrice,
      diet: r.diet || null,
      variants: validVariants,
      include: r.include,
      use_image: r.use_image !== false,
      description_ai: Boolean(r.description_ai),
    };
  });
}

/** Same checks the server makes before publishing, so the owner sees them while editing. */
function problemsOf(row, counts) {
  const p = [];
  if (!row.name.trim()) p.push('Add a name');
  if (!row.category.trim()) p.push('Add a category');
  const sizes = row.variants.filter((v) => v.name.trim());
  const sizePrices = sizes.map((v) => rupeesToPaise(v.price)).filter((x) => x > 0);
  const effectivePrice = rupeesToPaise(row.price) > 0 ? rupeesToPaise(row.price) : (sizePrices.length ? Math.min(...sizePrices) : 0);
  if (effectivePrice <= 0) p.push('Add a price');
  if (!row.diet) p.push('Mark veg, non-veg or egg');
  if (sizes.some((v) => rupeesToPaise(v.price) <= 0)) p.push('Add a price for every size');
  const names = sizes.map((v) => norm(v.name));
  if (new Set(names).size !== names.length) p.push('Two sizes have the same name');
  if ((counts.get(`${norm(row.name)}|${norm(row.category)}`) ?? 0) > 1) p.push('Listed twice in this import');
  return p;
}

/** Step 2: the owner checks every dish, fixes anything wrong, then approves. Only approval makes it live. */
export function MenuImportReviewView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const { data: draft, isLoading, isError, refetch } = useMenuImport(id);
  const { data: menu } = useFullMenu();
  const save = useSaveMenuImport();
  const publish = usePublishMenuImport();
  const discard = useDiscardMenuImport();
  const createPhotos = useCreateMissingImportPhotos();
  const [rows, setRows] = React.useState(null);
  const [dirty, setDirty] = React.useState(false);
  const [filter, setFilter] = React.useState('all');
  const [expanded, setExpanded] = React.useState(() => new Set());
  const [confirming, setConfirming] = React.useState(false);
  const [result, setResult] = React.useState(null);

  React.useEffect(() => {
    if (draft && rows === null) {
      const loaded = toForm(draft.items);
      setRows(loaded);
      // Types marked automatically exist only here until saved: count them as edits, so approving saves them first.
      if (loaded.some((r) => r.diet_auto)) setDirty(true);
    }
  }, [draft, rows]);

  // Leaving with unsaved edits asks first.
  React.useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (isLoading || (draft && rows === null)) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 rounded-card" />
        <Skeleton className="h-24 rounded-card" />
        <Skeleton className="h-96 rounded-card" />
      </div>
    );
  }
  if (isError || !draft) {
    return (
      <EmptyState
        title="This import could not be opened"
        description="It may have been removed, or belongs to another restaurant."
        action={
          <>
            <Button onClick={() => refetch()}>Try again</Button>
            <ButtonLink to="/restaurant/menu/import">Start a new import</ButtonLink>
          </>
        }
      />
    );
  }

  const finished = result ?? (draft.status !== 'review' ? draft : null);
  if (finished) return <ImportFinished draft={finished} />;

  const existingCategories = new Set((menu?.categories ?? []).map((c) => norm(c.name)));
  const counts = new Map();
  rows.forEach((r) => {
    const k = `${norm(r.name)}|${norm(r.category)}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  });
  const withProblems = rows.map((r) => ({ ...r, problems: problemsOf(r, counts) }));
  const selected = withProblems.filter((r) => r.include);
  const blocking = selected.filter((r) => r.problems.length > 0);
  const newCategories = [...new Set(selected.map((r) => r.category.trim()).filter((c) => c && !existingCategories.has(norm(c))))];
  const categoryOptions = [...new Set([...(menu?.categories ?? []).map((c) => c.name), ...rows.map((r) => r.category.trim()).filter(Boolean)])];

  // Photos arrive in the background; they come from the latest server copy, the edits from local rows.
  const photoByKey = new Map(draft.items.map((i) => [i.key, i.image_url]));
  const categoryPhotos = draft.category_images ?? {};
  const photosRunning = draft.images_status === 'running';

  const shown = withProblems.filter((r) => {
    if (filter === 'attention') return r.include && r.problems.length > 0;
    if (filter === 'duplicates') return Boolean(r.duplicate_of);
    if (filter === 'unselected') return !r.include;
    return true;
  });

  const update = (key, patch) => {
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setDirty(true);
  };
  // "Mark all: Veg" on a category header: every dish in that section, in one tap.
  const markCategory = (category, diet) => {
    setRows((list) => list.map((r) => (norm(r.category) === norm(category) ? { ...r, diet, diet_auto: null } : r)));
    setDirty(true);
  };
  const setAll = (include) => {
    setRows((list) => list.map((r) => ({ ...r, include })));
    setDirty(true);
  };
  const toggleExpanded = (key) =>
    setExpanded((s) => {
      const next = new Set(s);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });

  const saveDraft = async () => {
    const saved = await save.mutateAsync({ id, items: fromForm(rows) });
    setDirty(false);
    return saved;
  };

  const approve = async () => {
    try {
      if (dirty) await saveDraft();
      setResult(await publish.mutateAsync(id));
      setConfirming(false);
    } catch {
      setConfirming(false); // the toast explains why; the draft and edits are kept
    }
  };

  const remove = () => {
    if (!window.confirm('Discard this import? Nothing from it will be added to your menu.')) return;
    discard.mutate(id, {
      onSuccess: () => {
        setDirty(false);
        navigate('/restaurant/menu');
      },
    });
  };

  const busy = save.isPending || publish.isPending || discard.isPending;

  return (
    <div>
      <ButtonLink to="/restaurant/menu" variant="ghost" size="sm" className="-ml-2.5 mb-2">
        <ArrowLeft />
        Menu
      </ButtonLink>
      <PageHeader
        title="Review imported menu"
        meta={<Badge tone="amber" dot>Draft · not live</Badge>}
        description="Check every dish against your printed menu. Fix anything that was read wrong and untick what you don't want. Diners see nothing until you approve."
        actions={
          <>
            <Button variant="danger-ghost" onClick={remove} disabled={busy}>
              <Trash2 />
              Discard
            </Button>
            <Button onClick={saveDraft} disabled={!dirty || busy} loading={save.isPending && !publish.isPending}>
              {dirty ? 'Save draft' : 'Draft saved'}
            </Button>
            <Button
              variant="primary"
              onClick={() => setConfirming(true)}
              disabled={!isOwner || busy || selected.length === 0 || blocking.length > 0}
              title={!isOwner ? 'Only the restaurant owner can approve and publish' : undefined}
            >
              <CheckCircle2 />
              Approve &amp; publish {selected.length}
            </Button>
          </>
        }
      />

      {confirming && (
        <Callout
          tone="green"
          icon={<CheckCircle2 />}
          title={`Publish ${selected.length} dish${selected.length === 1 ? '' : 'es'} to your live menu?`}
          className="mb-4"
          actions={
            <>
              <Button size="sm" onClick={() => setConfirming(false)} disabled={busy}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" onClick={approve} loading={busy}>
                Yes, publish
              </Button>
            </>
          }
        >
          {newCategories.length > 0
            ? `${newCategories.length} new categor${newCategories.length === 1 ? 'y' : 'ies'} will be created (${newCategories.slice(0, 4).join(', ')}${newCategories.length > 4 ? '…' : ''}). `
            : ''}
          Diners will see these dishes on every table link and QR code straight away.
          {photosRunning ? ' Photos are still being created; dishes without one yet are published without a photo.' : ''}
        </Callout>
      )}

      {!isOwner && (
        <Callout tone="blue" title="Owner approval needed" className="mb-4">
          You can review and save this draft. The restaurant owner approves it to publish.
        </Callout>
      )}
      {photosRunning && (
        <Callout tone="blue" icon={<Loader2 className="animate-spin" />} title={`Creating AI photos… ${draft.images_done} of ${draft.images_total}`} className="mb-4">
          <div className="mt-1.5 h-1.5 w-full max-w-md overflow-hidden rounded-full bg-tone-blue-line">
            <div
              className="h-full rounded-full bg-tone-blue transition-[width] duration-500"
              style={{ width: `${draft.images_total ? Math.round((draft.images_done / draft.images_total) * 100) : 0}%` }}
            />
          </div>
          <p className="mt-1.5">Keep reviewing. Photos appear as they are ready.</p>
        </Callout>
      )}
      {['failed', 'partial', 'stalled'].includes(draft.images_status) && (
        <Callout
          tone={draft.images_error ? 'amber' : 'gray'}
          icon={<ImageOff />}
          title={
            draft.images_error
              ? 'AI photos could not be created'
              : draft.images_status === 'stalled'
                ? 'Photo creation stopped'
                : `${draft.images_done} of ${draft.images_total} AI photos created`
          }
          className="mb-4"
          actions={
            <Button size="sm" onClick={() => createPhotos.mutate(id)} loading={createPhotos.isPending}>
              <Sparkles />
              Create missing photos
            </Button>
          }
        >
          {draft.images_error || 'Some photos could not be made. You can try again, or publish and add photos later.'}
        </Callout>
      )}

      {draft.notes && (
        <Callout tone="amber" icon={<AlertTriangle />} title="The reader flagged something" className="mb-4">
          {draft.notes}
        </Callout>
      )}

      <StatGroup className="mb-4">
        <Stat label="Dishes found" value={rows.length} sub={`From ${draft.photo_count} photo${draft.photo_count === 1 ? '' : 's'}`} />
        <Stat label="Selected" tone="green" value={selected.length} sub="Will be published" />
        <Stat label="Need attention" tone={blocking.length ? 'red' : undefined} value={blocking.length} sub="Fix before publishing" />
        <Stat label="Already on menu" tone="amber" value={rows.filter((r) => r.duplicate_of).length} sub="Unticked by default" />
        <Stat label="New categories" value={newCategories.length} sub="Created on publish" />
      </StatGroup>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <Segmented
            label="Filter dishes"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All', count: rows.length },
              { value: 'attention', label: 'Needs attention', count: blocking.length },
              { value: 'duplicates', label: 'Already on menu', count: rows.filter((r) => r.duplicate_of).length },
              { value: 'unselected', label: 'Not selected', count: rows.length - selected.length },
            ]}
          />
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
              Select all
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAll(false)}>
              Select none
            </Button>
          </div>
        </div>

        <datalist id="import-categories">
          {categoryOptions.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>

        {shown.length === 0 ? (
          <EmptyState bare title="Nothing in this view" description="Try another filter." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH className="w-10">
                  <span className="sr-only">Publish</span>
                </TH>
                <TH>Photo</TH>
                <TH>Dish</TH>
                <TH>Category</TH>
                <TH>Price (₹)</TH>
                <TH>Type</TH>
                <TH>Sizes &amp; details</TH>
              </tr>
            </THead>
            <TBody>
              {shown.map((r, i) => {
                const startsGroup = i === 0 || norm(shown[i - 1].category) !== norm(r.category);
                const open = expanded.has(r.key);
                const sizeCount = r.variants.filter((v) => v.name.trim()).length;
                return (
                  <React.Fragment key={r.key}>
                    {startsGroup && (
                      <tr>
                        <td colSpan={7} className="border-b border-border bg-surface-alt/60 px-4 py-1.5 text-xs font-semibold text-text-muted">
                          {categoryPhotos[r.category.trim()] && (
                            <img src={assetUrl(categoryPhotos[r.category.trim()])} alt="" className="mr-2 inline-block size-6 rounded object-cover align-middle" />
                          )}
                          {r.category.trim() || 'No category'}
                          {r.category.trim() && !existingCategories.has(norm(r.category)) && (
                            <span className="ml-2 font-normal text-text-subtle">· new category</span>
                          )}
                          <span className="float-right font-normal">
                            <span className="text-text-subtle">Mark all:</span>
                            {DIETS.map((d) => (
                              <button
                                key={d.value}
                                type="button"
                                onClick={() => markCategory(r.category, d.value)}
                                className="ml-2 rounded px-1 font-medium text-text-muted hover:bg-text/[0.06] hover:text-text cursor-pointer"
                              >
                                {d.label}
                              </button>
                            ))}
                          </span>
                        </td>
                      </tr>
                    )}
                    <tr className={cn('align-top', !r.include && 'opacity-55')}>
                      <TD className="pt-3.5">
                        <input
                          type="checkbox"
                          checked={r.include}
                          onChange={(e) => update(r.key, { include: e.target.checked })}
                          aria-label={`Publish ${r.name || 'this dish'}`}
                          className="size-4 accent-[rgb(var(--color-inverse))]"
                        />
                      </TD>
                      <TD className="w-24">
                        <ImportPhoto
                          url={photoByKey.get(r.key)}
                          pending={photosRunning && r.include}
                          used={r.use_image !== false}
                          onToggle={() => update(r.key, { use_image: r.use_image === false })}
                        />
                      </TD>
                      <TD className="min-w-[220px]">
                        <Input value={r.name} onChange={(e) => update(r.key, { name: e.target.value })} aria-label="Dish name" maxLength={120} />
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {r.duplicate_of && <Badge tone="amber">Already on your menu</Badge>}
                          {r.description_ai && r.description && <Badge tone="violet">AI-written description</Badge>}
                          {r.diet_auto && r.diet && (
                            <Badge tone="blue" title="Not marked on the printed menu. Change it if it's wrong.">
                              Marked {DIETS.find((d) => d.value === r.diet)?.label.toLowerCase()} ({r.diet_auto}) · check
                            </Badge>
                          )}
                          {r.include &&
                            r.problems.map((p) => (
                              <Badge key={p} tone="red">
                                {p}
                              </Badge>
                            ))}
                          {r.include && r.problems.length === 0 && <Badge tone="green">Ready</Badge>}
                        </div>
                      </TD>
                      <TD className="min-w-[170px]">
                        <Input value={r.category} onChange={(e) => update(r.key, { category: e.target.value })} list="import-categories" aria-label="Category" maxLength={80} />
                      </TD>
                      <TD className="w-28">
                        <Input
                          inputMode="decimal"
                          value={r.price}
                          onChange={(e) => update(r.key, { price: e.target.value })}
                          aria-label="Price in rupees"
                          placeholder="0"
                          className="tabular-nums"
                        />
                      </TD>
                      <TD className="w-36">
                        <div className="flex items-center gap-2">
                          {r.diet && <FoodTypeMark type={DIETS.find((d) => d.value === r.diet)?.mark} />}
                          <Select value={r.diet || ''} onChange={(e) => update(r.key, { diet: e.target.value || null, diet_auto: null })} aria-label="Veg, non-veg or egg" wrapperClassName="min-w-[110px]">
                            <option value="">Choose…</option>
                            {DIETS.map((d) => (
                              <option key={d.value} value={d.value}>
                                {d.label}
                              </option>
                            ))}
                          </Select>
                        </div>
                      </TD>
                      <TD className="w-52">
                        {sizeCount > 0 ? (
                          <div className="flex flex-col items-start gap-1">
                            <button
                              type="button"
                              onClick={() => toggleExpanded(r.key)}
                              className={cn(
                                'flex max-w-[210px] items-center gap-1.5 rounded-lg border px-2 py-1 text-left text-xs transition-colors cursor-pointer',
                                open
                                  ? 'border-accent bg-accent/10 text-accent font-semibold shadow-xs'
                                  : 'border-border/80 bg-surface-alt/70 text-text hover:border-border-strong hover:bg-surface-alt'
                              )}
                              aria-expanded={open}
                              title={r.variants.filter((v) => v.name.trim()).map((v) => `${v.name}${v.price ? ` (₹${v.price})` : ''}`).join(', ')}
                            >
                              <span className="truncate font-semibold text-text">
                                {r.variants
                                  .filter((v) => v.name.trim())
                                  .map((v) => `${v.name}${v.price ? ` ₹${v.price}` : ''}`)
                                  .join(' · ')}
                              </span>
                              <ChevronDown className={cn('size-3.5 shrink-0 text-text-subtle transition-transform ml-auto', open && 'rotate-180')} />
                            </button>
                            {r.description && <span className="text-[10px] text-text-subtle">Has description note</span>}
                          </div>
                        ) : (
                          <Button size="sm" variant="ghost" onClick={() => toggleExpanded(r.key)} aria-expanded={open}>
                            <Plus className="size-3.5" /> Add sizes
                            {r.description ? ' · note' : ''}
                            <ChevronDown className={cn('transition-transform', open && 'rotate-180')} />
                          </Button>
                        )}
                      </TD>
                    </tr>
                    {open && (
                      <tr>
                        <td colSpan={7} className="border-b border-border bg-surface-alt/30 px-4 py-3">
                          <div className="grid gap-4 md:grid-cols-2">
                            <Textarea
                              label="Description"
                              optional
                              rows={3}
                              maxLength={500}
                              value={r.description}
                              onChange={(e) => update(r.key, { description: e.target.value, description_ai: false })}
                            />
                            <div>
                              <div className="mb-2 flex items-center justify-between">
                                <p className="text-[13px] font-semibold text-text">
                                  Sizes / Portions <span className="font-normal text-text-subtle">({sizeCount} added)</span>
                                </p>
                                {r.variants.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const prices = r.variants.map((v) => Number(v.price)).filter((n) => n > 0);
                                      if (prices.length) update(r.key, { price: String(Math.min(...prices)) });
                                    }}
                                    className="text-[11px] font-medium text-accent hover:underline cursor-pointer"
                                  >
                                    Sync base price to lowest size
                                  </button>
                                )}
                              </div>

                              {/* Industry Standard Quick Presets */}
                              <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-medium text-text-subtle">Quick presets:</span>
                                {SIZE_PRESETS.map((preset) => (
                                  <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() => {
                                      const base = r.price || '';
                                      const newVariants = preset.sizes.map((name, index) => {
                                        const existing = r.variants[index];
                                        return {
                                          id: existing?.id || `${r.key}-v${Date.now()}-${index}`,
                                          name,
                                          price: existing?.price || (index === 0 ? base : ''),
                                        };
                                      });
                                      const validPrices = newVariants.map((v) => Number(v.price)).filter((n) => n > 0);
                                      update(r.key, {
                                        variants: newVariants,
                                        price: validPrices.length ? String(Math.min(...validPrices)) : r.price,
                                      });
                                    }}
                                    className="rounded-md border border-border/80 bg-surface px-2 py-0.5 text-[11px] font-medium text-text hover:border-accent hover:bg-accent/10 hover:text-accent transition-colors cursor-pointer"
                                  >
                                    {preset.label}
                                  </button>
                                ))}
                              </div>

                              <div className="space-y-2">
                                {r.variants.map((v, idx) => (
                                  <div key={v.id} className="flex items-center gap-2">
                                    <Input
                                      value={v.name}
                                      maxLength={40}
                                      placeholder={idx === 0 ? 'e.g. Half' : idx === 1 ? 'e.g. Full' : 'Size name'}
                                      aria-label="Size name"
                                      onChange={(e) => update(r.key, { variants: r.variants.map((x) => (x.id === v.id ? { ...x, name: e.target.value } : x)) })}
                                    />
                                    <div className="relative w-32 shrink-0">
                                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-text-subtle">₹</span>
                                      <Input
                                        inputMode="decimal"
                                        value={v.price}
                                        placeholder="0"
                                        aria-label="Size price in rupees"
                                        className="pl-6 tabular-nums"
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          const next = r.variants.map((x) => (x.id === v.id ? { ...x, price: val } : x));
                                          const prices = next.map((x) => Number(x.price)).filter((n) => n > 0);
                                          const minPrice = prices.length ? String(Math.min(...prices)) : r.price;
                                          update(r.key, { variants: next, price: minPrice || r.price });
                                        }}
                                      />
                                    </div>
                                    <IconButton
                                      label="Remove size"
                                      variant="danger-ghost"
                                      onClick={() => {
                                        const next = r.variants.filter((x) => x.id !== v.id);
                                        const prices = next.map((x) => Number(x.price)).filter((n) => n > 0);
                                        update(r.key, { variants: next, price: prices.length ? String(Math.min(...prices)) : r.price });
                                      }}
                                    >
                                      <X />
                                    </IconButton>
                                  </div>
                                ))}

                                <div className="flex items-center gap-2 pt-1">
                                  <Button
                                    size="sm"
                                    disabled={r.variants.length >= 12}
                                    onClick={() => update(r.key, { variants: [...r.variants, { id: `${r.key}-v${Date.now()}`, name: '', price: '' }] })}
                                  >
                                    <Plus />
                                    Add size
                                  </Button>
                                  {r.variants.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => update(r.key, { variants: [] })}
                                      className="ml-auto text-xs text-tone-red-fg hover:underline cursor-pointer"
                                    >
                                      Remove all sizes
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>

      <p className="mt-3 text-xs text-text-muted">
        Published dishes start without photos. Add photos afterwards from the Menu page. Imported by {draft.created_by || 'your team'} on{' '}
        {formatWhen(draft.created_at)}.
      </p>
    </div>
  );
}

/** The dish's AI photo in the review table: spinner while it is made, and a switch to leave it out. */
function ImportPhoto({ url, pending, used, onToggle }) {
  if (!url) {
    return (
      <div className="flex size-14 items-center justify-center rounded-md border border-dashed border-border text-text-subtle" title={pending ? 'Creating photo…' : 'No photo'}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <ImageOff className="size-4" />}
      </div>
    );
  }
  return (
    <div className="w-14">
      <div className="relative size-14 overflow-hidden rounded-md border border-border">
        <img src={assetUrl(url)} alt="" className={cn('size-full object-cover', !used && 'opacity-30 grayscale')} />
        <span className="absolute bottom-0.5 left-0.5 rounded bg-black/65 px-1 text-[9px] font-semibold text-white">AI</span>
      </div>
      <button type="button" onClick={onToggle} className="mt-1 text-[11px] font-medium text-text-muted underline-offset-2 hover:text-text hover:underline">
        {used ? 'Remove' : 'Use photo'}
      </button>
    </div>
  );
}

function ImportFinished({ draft }) {
  const published = draft.status === 'published';
  return (
    <div className="mx-auto max-w-xl">
      <EmptyState
        icon={published ? <CheckCircle2 /> : <FileImage />}
        title={published ? `${draft.published_item_count} dish${draft.published_item_count === 1 ? ' is' : 'es are'} now live` : 'This import was discarded'}
        description={
          published
            ? `${draft.created_category_count ? `${draft.created_category_count} new categor${draft.created_category_count === 1 ? 'y was' : 'ies were'} created. ` : ''}Diners can order them from every table link and QR code. Add photos to the new dishes so they sell better.`
            : 'Nothing from it was added to your menu.'
        }
        action={
          <>
            <ButtonLink to="/restaurant/menu" variant="primary">
              Go to menu
            </ButtonLink>
            <ButtonLink to="/restaurant/menu/import">
              <Camera />
              Import more
            </ButtonLink>
          </>
        }
      />
    </div>
  );
}

export default MenuImportUploadView;
