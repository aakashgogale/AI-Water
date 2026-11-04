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

export const PREP_TIMES = ['10-20 mins', '20-25 mins', '25-35 mins', '35-45 mins'];

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/** Uploaded files are stored as `/uploads/...` on the API host. */
export function assetUrl(url) {
  if (!url) return '';
  return url.startsWith('/uploads') ? `${env.NEXT_PUBLIC_API_BASE_URL || ''}${url}` : url;
}

/** Checks then uploads one photo; resolves to the stored URL. */
export async function uploadPhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Use a JPG, PNG or WebP photo.');
  }
  if (file.size > MAX_PHOTO_BYTES) throw new Error('Photo is larger than 5 MB.');
  const res = await uploadImageRequest(file);
  if (!res?.url) throw new Error('Upload failed. Please try again.');
  return res.url;
}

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
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pick} />
    </div>
  );
}
