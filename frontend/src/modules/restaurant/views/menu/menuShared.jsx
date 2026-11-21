'use client';

import * as React from 'react';
import { ImageOff, Trash2, Upload } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { env } from '@/shared/config/env';
import { useToast } from '@/shared/ui/toast';
import { errorMessage } from '../../api/client';
import { uploadImageRequest } from '../../api/hooks';
import { Button } from '../../components/ui';

/** Helpers shared by the menu screens (menu, item details, categories). */

// Guests' "ready in about" time uses the upper end; a dish left unset is learned from the kitchen's own orders.
export const PREP_TIMES = ['2-5 mins', '5-10 mins', '10-15 mins', '10-20 mins', '15-20 mins', '20-25 mins', '25-35 mins', '35-45 mins', '45-60 mins'];

// Industry-standard portion size presets for fast 1-click addition
export const SIZE_PRESETS = [
  { label: 'Half / Full', sizes: ['Half', 'Full'] },
  { label: 'Regular / Large', sizes: ['Regular', 'Large'] },
  { label: 'Small / Med / Large', sizes: ['Small', 'Medium', 'Large'] },
  { label: 'Single / Double', sizes: ['Single', 'Double'] },
  { label: 'Qtr / Half / Full', sizes: ['Quarter', 'Half', 'Full'] },
  { label: '6 Pcs / 12 Pcs', sizes: ['6 Pcs', '12 Pcs'] },
];

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/** Uploaded files are stored as `/uploads/...` on the API host. */
export function assetUrl(url) {
  if (!url) return '';
  return url.startsWith('/uploads') ? `${env.NEXT_PUBLIC_API_BASE_URL || ''}${url}` : url;
}

/** Checks then uploads one photo; resolves to the stored URL. */
export async function uploadPhoto(file) {
  const name = file.name || '';
  const ext = name.split('.').pop()?.toLowerCase();
  const validExts = ['jpg', 'jpeg', 'png', 'webp', 'jfif'];
  const validTypes = ['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/x-png', 'image/webp', 'image/jfif'];

  const isValid = (file.type && validTypes.includes(file.type.toLowerCase())) || validExts.includes(ext);
  if (!isValid) {
    throw new Error('Use a JPG, PNG or WebP photo.');
  }
  if (file.size > MAX_PHOTO_BYTES) throw new Error('Photo is larger than 5 MB.');
  const res = await uploadImageRequest(file);
  if (!res?.url) throw new Error('Upload failed. Please try again.');
  return res.url;
}

// ------------------------------------------------------------------ stock count

/** null when the dish is not counted (unlimited); otherwise portions left. */
export const stockLeft = (item) => (item?.track_stock && item?.stock != null ? Number(item.stock) : null);
export const isSoldOutByStock = (item) => stockLeft(item) !== null && stockLeft(item) <= 0;
export const isLowStock = (item) => {
  const left = stockLeft(item);
  return left !== null && left > 0 && left <= (item.stock_low_at ?? 3);
};

/** "12 left" / "2 left" (amber) / "Sold out" (red) pill for tracked dishes. */
export function StockPill({ item, className }) {
  const left = stockLeft(item);
  if (left === null) return null;
  const tone = left <= 0 ? 'bg-tone-red-soft text-tone-red-fg' : isLowStock(item) ? 'bg-tone-amber-soft text-tone-amber-fg' : 'bg-tone-gray-soft text-tone-gray-fg';
  return (
    <span className={cn('inline-flex h-5 items-center rounded-full px-2 text-[11px] font-semibold tabular-nums', tone, className)}>
      {left <= 0 ? 'Sold out' : `${left} left`}
    </span>
  );
}

// ------------------------------------------------------------------ section time slots (Indian time)

const toMin = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
};
const clock = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};

/** "7:00 am – 11:30 am", or null for an all-day section. */
export function slotLabel(slot) {
  return slot?.start && slot?.end ? `${clock(slot.start)} – ${clock(slot.end)}` : null;
}

/** Whether a section with this slot can be ordered now (same rule as the server, including past midnight). */
export function slotOpenNow(slot, now = new Date()) {
  if (!slot?.start || !slot?.end) return true;
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false })
    .format(now)
    .split(':')
    .map(Number);
  const t = (h % 24) * 60 + m;
  const start = toMin(slot.start);
  const end = toMin(slot.end);
  return end > start ? t >= start && t < end : t >= start || t < end;
}

export const SLOT_PRESETS = [
  { label: 'Breakfast', start: '07:00', end: '11:30' },
  { label: 'Lunch', start: '12:00', end: '15:30' },
  { label: 'Evening', start: '16:00', end: '19:00' },
  { label: 'Dinner', start: '19:00', end: '23:00' },
];

/** Veg / Non-Veg / Egg, read from the item's dietary tags. */
export function foodTypeOf(item) {
  const tags = item?.dietary_tags ?? [];
  if (tags.includes('non-veg')) return 'Non-Veg';
  if (tags.includes('egg')) return 'Egg';
  return 'Veg';
}

const MARK_TONE = {
  Veg: ['border-tone-green', 'bg-tone-green'],
  'Non-Veg': ['border-tone-red', 'bg-tone-red'],
  Egg: ['border-tone-amber', 'bg-tone-amber'],
};

export function FoodTypeMark({ type, className }) {
  const [border, dot] = MARK_TONE[type] ?? MARK_TONE.Veg;
  return (
    <span
      className={cn('inline-flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border', border, className)}
      role="img"
      aria-label={type}
      title={type}
    >
      <span className={cn('size-1.5 rounded-full', dot)} />
    </span>
  );
}

/** Categories from the API plus any category name an item uses that has no category record yet. */
export function menuCategories(menu) {
  const categories = [...(menu?.categories ?? [])];
  const known = new Set(categories.map((c) => c.name));
  (menu?.items ?? []).forEach((i) => {
    if (i.category && !known.has(i.category)) {
      known.add(i.category);
      categories.push({ id: `derived:${i.category}`, name: i.category, sort_order: 999, is_active: true, derived: true });
    }
  });
  return categories.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
}

/** Square thumbnail with a plain tile when there is no (loadable) photo. */
export function PhotoThumb({ url, className }) {
  const [broken, setBroken] = React.useState(false);
  React.useEffect(() => setBroken(false), [url]);
  return (
    <div className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-surface-alt text-text-subtle', className)}>
      {url && !broken ? (
        <img src={assetUrl(url)} alt="" loading="lazy" className="size-full object-cover" onError={() => setBroken(true)} />
      ) : (
        <ImageOff className="size-4" />
      )}
    </div>
  );
}

/** Photo field: preview, upload from the device (sent at once), replace and remove. */
export function PhotoField({ value, onChange, disabled, hint, previewClassName }) {
  const { toast } = useToast();
  const inputRef = React.useRef(null);
  const [uploading, setUploading] = React.useState(false);
  const [broken, setBroken] = React.useState(false);
  React.useEffect(() => setBroken(false), [value]);

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      onChange(await uploadPhoto(file));
    } catch (err) {
      toast(errorMessage(err), 'danger');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div>
      <div
        className={cn(
          'relative flex items-center justify-center overflow-hidden rounded-lg border border-border bg-surface-alt text-text-subtle',
          previewClassName ?? 'aspect-[4/3] w-full'
        )}
      >
        {value && !broken ? (
          <img src={assetUrl(value)} alt="" className="size-full object-cover" onError={() => setBroken(true)} />
        ) : (
          <div className="flex flex-col items-center gap-1.5 px-4 text-center">
            <ImageOff className="size-5" />
            <span className="text-xs">{broken ? "This photo can't be loaded" : 'No photo yet'}</span>
          </div>
        )}
        {uploading && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-[13px] font-medium text-white">Uploading…</div>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="md" onClick={() => inputRef.current?.click()} disabled={disabled} loading={uploading}>
          <Upload />
          {value ? 'Replace photo' : 'Upload photo'}
        </Button>
        {value && (
          <Button size="md" variant="danger-ghost" onClick={() => onChange('')} disabled={disabled || uploading}>
            <Trash2 />
            Remove
          </Button>
        )}
      </div>
      <p className="mt-2 text-xs text-text-muted">{hint ?? 'JPG, PNG or WebP, up to 5 MB.'}</p>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp,image/jpg,.jpg,.jpeg,.png,.webp,.jfif" className="hidden" onChange={pick} />
    </div>
  );
}
