'use client';

import * as React from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  ImageOff,
  Plus,
  QrCode,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { env } from '@/shared/config/env';
import { useToast } from '@/shared/ui/toast';
import { UniversalQrStandeeModal } from '@/shared/components/UniversalQrStandeeModal';
import { DEFAULT_STOREFRONT, STOREFRONT_THEMES, bannerLinkError } from '@/shared/constants/storefrontThemes';
import { PREVIEW_DRAFT_MESSAGE, PREVIEW_READY_MESSAGE } from '@/modules/user/pages/StorefrontPreviewPage';
import { errorMessage, usePanelAuth } from '../api/client';
import { uploadImageRequest, useCafe, useFullMenu, useTables, useUpdateCafe } from '../api/hooks';
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardFooter,
  CardHeader,
  Dot,
  FieldLabel,
  PageHeader,
  Segmented,
  Select,
  Skeleton,
  TextField,
  Toggle,
} from '../components/ui';

/** Uploaded images come back as `/uploads/...` on the API host. */
const assetUrl = (url) => (url && url.startsWith('/uploads') ? `${env.NEXT_PUBLIC_API_BASE_URL || ''}${url}` : url);

const TEXT_FIELDS = ['logo_url', 'cover_image_url', 'banner_link', 'welcome_message', 'announcement', 'wifi_name', 'wifi_password'];

function draftFrom(cafe) {
  const sf = cafe?.storefront || {};
  let banners = [];
  if (Array.isArray(sf.banners) && sf.banners.length > 0) {
    banners = sf.banners.map((b) => ({
      image_url: b?.image_url || '',
      link: b?.link || '',
    }));
  } else if (sf.cover_image_url) {
    banners = [{ image_url: sf.cover_image_url, link: sf.banner_link || '' }];
  }

  return {
    tagline: cafe?.tagline || '',
    ...DEFAULT_STOREFRONT,
    ...sf,
    banners,
  };
}

/** The draft as it would be saved: trimmed text, blanks as null, fixed key order (so it can be compared). */
function normalizeDraft(d) {
  const out = { tagline: String(d.tagline ?? '').trim() || null };
  Object.keys(DEFAULT_STOREFRONT).forEach((k) => {
    if (k === 'banners') return;
    out[k] = TEXT_FIELDS.includes(k) ? String(d[k] ?? '').trim() || null : d[k];
  });

  const rawBanners = Array.isArray(d?.banners) ? d.banners : [];
  const validBanners = rawBanners
    .map((b) => ({
      image_url: String(b?.image_url ?? '').trim() || null,
      link: String(b?.link ?? '').trim() || null,
    }))
    .filter((b) => Boolean(b.image_url));

  if (validBanners.length > 0) {
    out.banners = validBanners;
    out.cover_image_url = validBanners[0].image_url;
    out.banner_link = validBanners[0].link;
  } else {
    out.banners = [];
    out.cover_image_url = null;
    out.banner_link = null;
  }

  return out;
}

/**
 * Storefront: what a diner sees after scanning a table QR code. The menu and deals come from live data; the
 * look (accent colour, logo, cover photo, welcome text, announcement, Wi-Fi, sections) is set here and saved
 * on the restaurant, so every diner sees it. The phone preview follows unsaved edits.
 */
export function StorefrontDesignerView() {
  const { data: cafe, isLoading: cafeLoading } = useCafe();
  const { data: menu, isLoading: menuLoading } = useFullMenu();
  const { data: tables } = useTables();
  const { toast } = useToast();
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const update = useUpdateCafe();
  const [tableNumber, setTableNumber] = React.useState('');
  const [standeeOpen, setStandeeOpen] = React.useState(false);
  const [draft, setDraft] = React.useState(null);

  const saved = React.useMemo(() => (cafe ? draftFrom(cafe) : null), [cafe]);
  const savedKey = saved ? JSON.stringify(normalizeDraft(saved)) : '';
  const lastSavedKey = React.useRef('');
  // Pick up the server copy on load and after a save, but never overwrite edits that are still unsaved.
  React.useEffect(() => {
    if (!saved) return;
    setDraft((d) => (!d || JSON.stringify(normalizeDraft(d)) === lastSavedKey.current ? saved : d));
    lastSavedKey.current = savedKey;
  }, [savedKey]);
  const look = draft ?? saved;
  const dirty = Boolean(draft && saved && JSON.stringify(normalizeDraft(draft)) !== savedKey);

  const save = () => {
    const { tagline, ...storefront } = normalizeDraft(draft);
    update.mutate({ tagline, storefront });
  };

  const activeTables = React.useMemo(
    () => (tables ?? []).filter((t) => t.is_active !== false),
    [tables]
  );
  React.useEffect(() => {
    if (!tableNumber && activeTables.length) setTableNumber(String(activeTables[0].number));
  }, [activeTables, tableNumber]);

  const live = React.useMemo(() => liveStorefront(menu), [menu]);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const selectedTable = activeTables.find((t) => String(t.number) === tableNumber);
  const dinerUrl =
    selectedTable?.qr_url ||
    (cafe?.slug ? `${origin}/user/welcome?cafe=${encodeURIComponent(cafe.slug)}&table=${encodeURIComponent(tableNumber || '1')}` : '');

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(dinerUrl);
      toast('Table link copied', 'success', 2000);
    } catch {
      toast('Could not copy. Select the link and copy it manually.', 'danger');
    }
  };

  const loading = cafeLoading || menuLoading;

  return (
    <div>
      <PageHeader
        title="Storefront"
        description="Customise what diners see after scanning a table QR code. Menu and deals stay live; the look is yours to set."
        actions={
          <>
            <Button onClick={() => setStandeeOpen(true)} disabled={!cafe}>
              <QrCode />
              QR standee
            </Button>
            <Button
              variant="primary"
              disabled={!dinerUrl}
              onClick={() => window.open(dinerUrl, '_blank', 'noopener,noreferrer')}
            >
              <ExternalLink />
              Open diner page
            </Button>
          </>
        }
      />

      <div className="grid items-start gap-6 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 xl:col-start-1 xl:row-start-1">
          {cafeLoading || !look ? (
            <Skeleton className="h-[520px] rounded-card" />
          ) : (
            <StorefrontEditor
              draft={look}
              onChange={(patch) => setDraft((d) => ({ ...(d ?? saved), ...patch }))}
              readOnly={!isOwner}
              dirty={dirty}
              saving={update.isPending}
              onSave={save}
              onDiscard={() => setDraft(saved)}
              tableCount={activeTables.length}
              publishedAt={cafe?.storefront_updated_at}
            />
          )}
        </div>

        <div className="min-w-0 xl:col-start-2 xl:row-start-1 xl:row-span-3 xl:sticky xl:top-20">
          <Card className="overflow-hidden">
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <Smartphone className="size-4 text-text-subtle" />
                  Diner preview
                </span>
              }
              description={
                dirty
                  ? 'Showing your unsaved changes. Save to publish them to every table link and QR code.'
                  : 'Exactly what diners see on your table link, with your live menu and deals.'
              }
            />
            <div className="bg-surface-alt/60 p-4 sm:p-5">
              {loading || !cafe?.slug || !look ? (
                <Skeleton className="mx-auto h-[650px] w-full max-w-[300px] rounded-[36px]" />
              ) : (
                <LivePreview slug={cafe.slug} cafeName={cafe.name} look={look} tableNumber={tableNumber || '1'} foodType={cafe.food_type} />
              )}
            </div>
          </Card>
        </div>

        <div className="min-w-0 xl:col-start-1 xl:row-start-2">
          <Readiness cafe={cafe} live={live} loading={loading} />
        </div>

        <div className="min-w-0 xl:col-start-1 xl:row-start-3">
          <Card>
            <CardHeader
              title="Table links"
              description="Each table has its own link, so orders arrive with the right table number."
            />
            <div className="space-y-4 p-4">
              {activeTables.length === 0 ? (
                <p className="text-[13px] text-text-muted">
                  No active tables yet. Add tables to get a link and QR code for each one.
                </p>
              ) : (
                <div className="grid gap-4 sm:grid-cols-[160px_minmax(0,1fr)] sm:items-end">
                  <Select label="Table" value={tableNumber} onChange={(e) => setTableNumber(e.target.value)}>
                    {activeTables.map((t) => (
                      <option key={t.id} value={String(t.number)}>
                        {t.name || `Table ${t.number}`}
                      </option>
                    ))}
                  </Select>
                  <div className="min-w-0">
                    <p className="mb-1.5 text-[13px] font-medium text-text">Diner link</p>
                    <div className="flex items-center gap-2">
                      <code className="flex h-9 min-w-0 flex-1 items-center truncate rounded-input border border-border bg-surface-alt px-3 font-mono text-xs text-text-muted">
                        {dinerUrl}
                      </code>
                      <Button size="lg" onClick={copyLink} aria-label="Copy table link">
                        <Copy />
                        Copy
                      </Button>
                    </div>
                  </div>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
                <ButtonLink to="/restaurant/tables" size="sm">
                  Manage tables
                </ButtonLink>
                <Button size="sm" variant="ghost" onClick={() => setStandeeOpen(true)} disabled={!cafe}>
                  <QrCode />
                  Print a QR standee
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {cafe && (
        <UniversalQrStandeeModal
          isOpen={standeeOpen}
          onClose={() => setStandeeOpen(false)}
          cafe={cafe}
        />
      )}
    </div>
  );
}

// ----------------------------------------------------------------------------- editor

function StorefrontEditor({ draft, onChange, readOnly, dirty, saving, onSave, onDiscard, tableCount, publishedAt }) {
  const field = (key) => ({
    value: draft[key] ?? '',
    onChange: (e) => onChange({ [key]: e.target.value }),
    disabled: readOnly,
  });

  return (
    <Card>
      <CardHeader
        title="Customise diner page"
        description={
          readOnly
            ? 'Only the owner can change how the diner page looks.'
            : 'Every table link and QR code loads this look live, so publishing updates all of them at once. No need to reprint QR codes.'
        }
        actions={
          dirty ? (
            <Badge tone="amber" dot>
              Not live yet
            </Badge>
          ) : (
            <Badge tone="green" dot>
              Live
            </Badge>
          )
        }
      />
      <div className="space-y-6 p-4">
        <div>
          <FieldLabel>Accent colour</FieldLabel>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Accent colour">
            {Object.entries(STOREFRONT_THEMES).map(([key, theme]) => {
              const active = draft.theme_color === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={readOnly}
                  onClick={() => onChange({ theme_color: key })}
                  className={cn(
                    'flex h-9 items-center gap-2 rounded-md border bg-surface pl-1.5 pr-3 text-[13px] transition-colors disabled:opacity-60',
                    active ? 'border-text ring-1 ring-text' : 'border-border hover:border-border-strong'
                  )}
                >
                  <span className="flex size-6 items-center justify-center rounded" style={{ backgroundColor: theme.swatch }}>
                    {active && <Check className="size-3.5" style={{ color: `rgb(${theme.fg})` }} />}
                  </span>
                  {theme.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <ImageInput
            label="Restaurant Logo"
            hint="Square logo image, shown on the welcome screen and menu header."
            value={draft.logo_url}
            onChange={(url) => onChange({ logo_url: url })}
            disabled={readOnly}
            square
          />
        </div>

        <div className="space-y-3 rounded-2xl border border-border/80 bg-surface-alt/30 p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[13.5px] font-semibold text-text">Promotional cover banners (Horizontal slide carousel)</p>
              <p className="text-xs text-text-muted mt-0.5">
                Upload one or multiple promotional banners. When multiple banners are uploaded, they automatically slide horizontally every 4 seconds on the diner page.
              </p>
            </div>
            {!readOnly && (draft.banners || []).length < 6 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  const curr = draft.banners || [];
                  onChange({ banners: [...curr, { image_url: '', link: '' }] });
                }}
                className="shrink-0"
              >
                <Plus className="size-3.5" />
                Add banner
              </Button>
            )}
          </div>

          {(draft.banners || []).length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-7 text-center">
              <ImageOff className="size-8 text-text-subtle mb-2" />
              <p className="text-[13px] font-medium text-text">No cover banners added yet</p>
              <p className="text-xs text-text-muted max-w-sm mt-0.5">
                Add wide banners to showcase special combos, seasonal offers, or your restaurant ambiance.
              </p>
              {!readOnly && (
                <Button
                  size="sm"
                  onClick={() => onChange({ banners: [{ image_url: '', link: '' }] })}
                  className="mt-3.5"
                >
                  <Plus className="size-3.5" />
                  Add banner
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {(draft.banners || []).map((b, idx) => {
                const isFirst = idx === 0;
                const isLast = idx === (draft.banners.length - 1);
                const linkErr = bannerLinkError(b.link);

                const updateBanner = (patch) => {
                  const updated = [...draft.banners];
                  updated[idx] = { ...updated[idx], ...patch };
                  onChange({ banners: updated });
                };

                const removeBanner = () => {
                  const updated = draft.banners.filter((_, i) => i !== idx);
                  onChange({ banners: updated });
                };

                const moveBanner = (dir) => {
                  const targetIdx = idx + dir;
                  if (targetIdx < 0 || targetIdx >= draft.banners.length) return;
                  const updated = [...draft.banners];
                  const temp = updated[idx];
                  updated[idx] = updated[targetIdx];
                  updated[targetIdx] = temp;
                  onChange({ banners: updated });
                };

                return (
                  <div key={idx} className="rounded-xl border border-border bg-surface p-3 sm:p-4 space-y-3 shadow-xs">
                    <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="flex size-5 items-center justify-center rounded-full bg-text/5 text-[11px] font-bold text-text">
                          {idx + 1}
                        </span>
                        <p className="text-[13px] font-semibold text-text">
                          Banner {idx + 1} {isFirst && <span className="text-xs font-normal text-text-muted">(Primary)</span>}
                        </p>
                      </div>

                      {!readOnly && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isFirst}
                            onClick={() => moveBanner(-1)}
                            className="flex size-7 items-center justify-center rounded-md text-text-muted hover:bg-surface-alt hover:text-text disabled:opacity-30 cursor-pointer"
                            title="Move banner up"
                          >
                            <ChevronUp className="size-4" />
                          </button>
                          <button
                            type="button"
                            disabled={isLast}
                            onClick={() => moveBanner(1)}
                            className="flex size-7 items-center justify-center rounded-md text-text-muted hover:bg-surface-alt hover:text-text disabled:opacity-30 cursor-pointer"
                            title="Move banner down"
                          >
                            <ChevronDown className="size-4" />
                          </button>
                          <button
                            type="button"
                            onClick={removeBanner}
                            className="flex size-7 items-center justify-center rounded-md text-text-muted hover:bg-tone-red-bg hover:text-tone-red-fg cursor-pointer"
                            title="Remove banner"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="grid gap-3.5 grid-cols-1 md:grid-cols-[auto_1fr] items-start">
                      <div className="shrink-0">
                        <BannerImagePicker
                          value={b.image_url}
                          onChange={(url) => updateBanner({ image_url: url })}
                          disabled={readOnly}
                        />
                      </div>

                      <div className="min-w-0 space-y-1 flex-1">
                        <TextField
                          label="Where tapping this banner goes"
                          optional
                          placeholder="https://instagram.com/yourcafe or /user/menu"
                          hint="Left empty, tapping it shows your active offers."
                          error={linkErr}
                          value={b.link ?? ''}
                          disabled={readOnly}
                          onChange={(e) => updateBanner({ link: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2">
          <TextField label="Tagline" optional maxLength={160} placeholder="Wood-fired pizza & craft coffee" {...field('tagline')} />
          <TextField
            label="Welcome message"
            optional
            maxLength={160}
            placeholder="Great to have you! Order right from your table."
            {...field('welcome_message')}
          />
        </div>

        <TextField
          label="Announcement bar"
          optional
          maxLength={140}
          placeholder="Live music tonight from 8 pm"
          hint="Shown in a strip at the top of the menu. Left empty, your best active deal is shown instead."
          {...field('announcement')}
        />

        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2">
          <TextField label="Guest Wi-Fi name" optional maxLength={64} placeholder="RoyalCafe-Guest" {...field('wifi_name')} />
          <TextField label="Wi-Fi password" optional maxLength={64} placeholder="Shown on the welcome screen" {...field('wifi_password')} />
        </div>

        <div className="divide-y divide-border rounded-lg border border-border">
          {[
            ['show_specials', "Today's Special", 'Dishes marked popular appear at the top of the menu.'],
            ['show_categories', 'Category shortcuts', 'Round category buttons under the search bar.'],
          ].map(([key, title, desc]) => (
            <div key={key} className="flex items-center justify-between gap-4 px-3 py-2.5">
              <div>
                <p className="text-[13px] font-medium text-text">{title}</p>
                <p className="mt-0.5 text-xs text-text-muted">{desc}</p>
              </div>
              <Toggle label={title} checked={draft[key] !== false} disabled={readOnly} onChange={(v) => onChange({ [key]: v })} />
            </div>
          ))}
        </div>
      </div>
      {!readOnly && (
        <CardFooter className="flex-wrap items-center justify-between gap-3">
          <p className={cn('min-w-0 flex-1 text-xs', dirty ? 'text-tone-amber-fg' : 'text-text-muted')}>
            {dirty
              ? 'You have unsaved changes. Diners still see the previous look until you publish.'
              : `Live on ${tableCount ? `all ${tableCount} table link${tableCount === 1 ? '' : 's'} & QR codes` : 'your diner link'}${
                  publishedAt
                    ? ` · published ${new Date(publishedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`
                    : ''
                }`}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <Button onClick={onDiscard} disabled={!dirty || saving}>
              Discard
            </Button>
            <Button
              variant="primary"
              onClick={onSave}
              disabled={!dirty || (draft.banners || []).some((b) => Boolean(bannerLinkError(b.link)))}
              loading={saving}
            >
              Save &amp; publish
            </Button>
          </div>
        </CardFooter>
      )}
    </Card>
  );
}

export function BannerImagePicker({ value, onChange, disabled }) {
  const { toast } = useToast();
  const inputRef = React.useRef(null);
  const [uploading, setUploading] = React.useState(false);
  const [broken, setBroken] = React.useState(false);

  React.useEffect(() => setBroken(false), [value]);

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast('Image is larger than 5 MB', 'danger');
      return;
    }
    setUploading(true);
    try {
      const res = await uploadImageRequest(file);
      onChange(res.url);
    } catch (err) {
      toast(errorMessage(err) || 'Upload failed', 'danger');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="flex flex-wrap xs:flex-nowrap sm:flex-nowrap items-center gap-3">
      <div className="relative flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface-alt text-text-subtle shadow-xs">
        {value && !broken ? (
          <img src={assetUrl(value)} alt="" className="size-full object-cover" onError={() => setBroken(true)} />
        ) : (
          <ImageOff className="size-5" />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => inputRef.current?.click()} disabled={disabled} loading={uploading} className="shrink-0">
          <Upload className="size-3.5" />
          {value ? 'Replace' : 'Upload photo'}
        </Button>
        {value && (
          <Button size="sm" variant="ghost" onClick={() => onChange(null)} disabled={disabled} className="shrink-0 text-text-subtle hover:text-tone-red-fg">
            <X className="size-3.5" />
            Clear
          </Button>
        )}
      </div>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pick} />
    </div>
  );
}

export function ImageInput({ label, hint, value, onChange, disabled, square }) {
  const { toast } = useToast();
  const inputRef = React.useRef(null);
  const [uploading, setUploading] = React.useState(false);
  const [broken, setBroken] = React.useState(false);

  React.useEffect(() => setBroken(false), [value]);

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast('Image is larger than 5 MB', 'danger');
      return;
    }
    setUploading(true);
    try {
      const res = await uploadImageRequest(file);
      onChange(res.url);
    } catch (err) {
      toast(errorMessage(err) || 'Upload failed', 'danger');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="min-w-0 rounded-xl border border-border/80 bg-surface-alt/30 p-3 sm:p-3.5">
      <FieldLabel optional>{label}</FieldLabel>
      <div className="mt-2 flex flex-wrap sm:flex-nowrap items-start gap-3">
        <div
          className={cn(
            'relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface text-text-subtle shadow-xs',
            square ? 'size-16 sm:size-20' : 'h-16 w-28 sm:h-20 sm:w-32'
          )}
        >
          {value && !broken ? (
            <img src={assetUrl(value)} alt="" className="size-full object-cover" onError={() => setBroken(true)} />
          ) : (
            <ImageOff className="size-5" />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => inputRef.current?.click()} disabled={disabled} loading={uploading} className="shrink-0">
              <Upload />
              {value ? 'Replace' : 'Upload'}
            </Button>
            {value && (
              <Button size="sm" variant="ghost" onClick={() => onChange(null)} disabled={disabled} className="shrink-0 text-text-subtle hover:text-tone-red-fg">
                <X />
                Remove
              </Button>
            )}
          </div>
          <p className="text-xs text-text-muted leading-relaxed break-words">{broken ? "This image can't be loaded. Upload it again." : hint}</p>
        </div>
      </div>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pick} />
    </div>
  );
}

// ----------------------------------------------------------------------------- data

function dealIsLive(deal, now) {
  if (!deal.is_active) return false;
  if (deal.valid_from && new Date(deal.valid_from).getTime() > now) return false;
  if (deal.valid_until && new Date(deal.valid_until).getTime() < now) return false;
  return true;
}

/** The subset of the menu a diner can actually see and order. */
function liveStorefront(menu) {
  const now = Date.now();
  const published = (menu?.items ?? []).filter((i) => (i.status ?? 'published') === 'published');
  const orderable = published.filter((i) => i.is_available !== false);
  const categoryNames = new Set(published.map((i) => i.category).filter(Boolean));
  const categories = (menu?.categories ?? [])
    .filter((c) => c.is_active !== false && categoryNames.has(c.name))
    .map((c) => c.name);
  categoryNames.forEach((name) => !categories.includes(name) && categories.push(name));
  return {
    items: published,
    orderable,
    soldOut: published.length - orderable.length,
    withoutPhoto: published.filter((i) => !i.image_url).length,
    categories,
    deals: (menu?.deals ?? []).filter((d) => dealIsLive(d, now)),
    hidden: (menu?.items ?? []).length - published.length,
  };
}

// ----------------------------------------------------------------------------- readiness

function Readiness({ cafe, live, loading }) {
  if (loading) {
    return (
      <Card className="p-4">
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-9" />
          ))}
        </div>
      </Card>
    );
  }

  const rows = [
    {
      ok: Boolean(cafe?.name),
      title: 'Restaurant name',
      detail: cafe?.tagline ? `${cafe.name} · ${cafe.tagline}` : cafe?.name || 'Not set',
      to: '/restaurant/settings',
      action: 'Edit details',
    },
    {
      ok: live.orderable.length > 0,
      title: 'Menu',
      detail: live.items.length
        ? `${live.orderable.length} item${live.orderable.length === 1 ? '' : 's'} orderable in ${live.categories.length} categor${live.categories.length === 1 ? 'y' : 'ies'}${live.soldOut ? ` · ${live.soldOut} sold out` : ''}${live.hidden ? ` · ${live.hidden} hidden` : ''}`
        : 'No published items, so diners have nothing to order',
      to: '/restaurant/menu',
      action: 'Edit menu',
    },
    {
      ok: live.items.length > 0 && live.withoutPhoto === 0,
      warn: live.withoutPhoto > 0,
      title: 'Photos',
      detail: live.items.length === 0
        ? 'Add menu items first'
        : live.withoutPhoto
          ? `${live.withoutPhoto} item${live.withoutPhoto === 1 ? ' has' : 's have'} no photo and show a plain tile`
          : 'Every item has a photo',
      to: '/restaurant/menu',
      action: 'Add photos',
    },
    {
      ok: live.deals.length > 0,
      neutral: live.deals.length === 0,
      title: 'Deals',
      detail: live.deals.length
        ? `${live.deals.length} active · shown as a banner and redeemable at checkout`
        : 'No active deals. The offer banner is hidden.',
      to: '/restaurant/deals',
      action: 'Manage deals',
    },
    {
      ok: cafe?.is_accepting_orders !== false,
      warn: cafe?.is_accepting_orders === false,
      title: 'Ordering',
      detail:
        cafe?.is_accepting_orders === false
          ? 'Paused. Diners can browse but cannot place orders.'
          : cafe?.payment_mode === 'pay_after'
            ? 'Open · diners pay after the meal'
            : 'Open · diners pay first by UPI',
      to: '/restaurant/settings',
      action: 'Settings',
    },
  ];

  const ready = rows.filter((r) => r.ok).length;

  return (
    <Card>
      <CardHeader
        title="What diners see"
        description="Everything on the diner page comes from these sections."
        actions={<Badge tone={ready === rows.length ? 'green' : 'amber'}>{ready} of {rows.length} ready</Badge>}
      />
      <ul className="divide-y divide-border">
        {rows.map((r) => (
          <li key={r.title} className="flex items-center gap-3 px-4 py-3">
            <Dot tone={r.ok ? 'green' : r.neutral ? 'gray' : r.warn ? 'amber' : 'red'} />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-text">{r.title}</p>
              <p className="mt-0.5 truncate text-xs text-text-muted">{r.detail}</p>
            </div>
            <ButtonLink to={r.to} size="sm" variant="ghost" className="shrink-0">
              {r.action}
            </ButtonLink>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ----------------------------------------------------------------------------- live preview

const PHONE_WIDTH = 390;
const PHONE_HEIGHT = 844;
const FRAME_WIDTH = 300;

/**
 * The real diner screen in a phone-sized iframe (so phone breakpoints apply), scaled to fit the card. The
 * diner app's /user/preview route renders the actual Welcome and Menu screens with this restaurant's live
 * menu; the look comes from the unsaved draft, posted in on every change.
 */
function LivePreview({ slug, cafeName, look, tableNumber, foodType }) {
  const frameRef = React.useRef(null);
  const [screen, setScreen] = React.useState('menu');
  const { tagline, ...storefront } = look;
  const payload = React.useMemo(
    () => ({ storefront: { ...storefront, food_type: foodType || 'both' }, tagline, cafeName }),
    [JSON.stringify(look), cafeName, foodType]
  );

  const post = React.useCallback(() => {
    frameRef.current?.contentWindow?.postMessage({ type: PREVIEW_DRAFT_MESSAGE, payload }, window.location.origin);
  }, [payload]);

  React.useEffect(() => {
    post();
  }, [post]);

  // The preview page announces itself once loaded (and after every reload), then gets the current draft.
  React.useEffect(() => {
    const onMessage = (e) => {
      if (e.origin === window.location.origin && e.data?.type === PREVIEW_READY_MESSAGE && e.source === frameRef.current?.contentWindow) post();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [post]);

  const src = `/user/preview?cafe=${encodeURIComponent(slug)}&table=${encodeURIComponent(tableNumber)}&screen=${screen}`;
  const scale = FRAME_WIDTH / PHONE_WIDTH;

  return (
    <div>
      <div className="mb-4 flex justify-center">
        <Segmented
          label="Preview screen"
          value={screen}
          onChange={setScreen}
          options={[
            { value: 'welcome', label: 'Welcome' },
            { value: 'menu', label: 'Menu' },
          ]}
        />
      </div>
      <div
        className="relative mx-auto overflow-hidden rounded-[36px] border-[8px] border-inverse bg-white shadow-pop"
        style={{ width: FRAME_WIDTH + 16, height: PHONE_HEIGHT * scale + 16 }}
      >
        <iframe
          ref={frameRef}
          key={src}
          src={src}
          title="Diner page preview"
          className="absolute left-0 top-0 origin-top-left border-0"
          style={{ width: PHONE_WIDTH, height: PHONE_HEIGHT, transform: `scale(${scale})` }}
        />
      </div>
      <p className="mt-3 text-center text-xs text-text-muted">Table {tableNumber} · scroll inside the phone to see the whole page</p>
    </div>
  );
}

export default StorefrontDesignerView;
