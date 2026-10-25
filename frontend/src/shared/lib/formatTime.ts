/**
 * Time formatting helpers strictly in Asia/Kolkata (IST) timezone.
 */

/**
 * The backend stores UTC but serialises Mongo datetimes without an offset
 * ("2026-10-05T10:00:00"). JS would read that as local time, so treat any
 * offset-less timestamp as UTC.
 */
export function parseServerDate(value: string | Date | undefined | null): Date | null {
  if (!value) return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  const hasOffset = /([zZ]|[+-]\d{2}:?\d{2})$/.test(value);
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(hasOffset || isDateOnly ? value : `${value}Z`);
  return isNaN(date.getTime()) ? null : date;
}

/** Whole minutes elapsed since a server timestamp (never negative). */
export function minutesSince(value: string | Date | undefined | null, now: number = Date.now()): number {
  const date = parseServerDate(value);
  if (!date) return 0;
  return Math.max(0, Math.floor((now - date.getTime()) / 60000));
}

export function formatTimeIST(dateString: string | Date | undefined | null): string {
  const date = parseServerDate(dateString);
  if (!date) return '';

  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatDateTimeIST(dateString: string | Date | undefined | null): string {
  const date = parseServerDate(dateString);
  if (!date) return '';

  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

/** Today's date in IST as YYYY-MM-DD (what the panel's date filters send). */
export function todayIST(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
}
