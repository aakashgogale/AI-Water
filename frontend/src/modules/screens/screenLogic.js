/**
 * Small rules shared by the TV / tablet screens (no React): which time slot a menu board is in, and how long to wait
 * before trying the server again after a failure.
 */

/** Minutes since midnight in India for `date`. */
export function minutesIST(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === 'hour')?.value || 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  return h * 60 + m;
}

const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** The board's slot that covers `minutes` (a slot whose end is before its start runs past midnight), or null. */
export function activeSlot(slots, minutes) {
  for (const slot of slots || []) {
    const a = toMinutes(slot.from);
    const b = toMinutes(slot.to);
    const inside = a < b ? minutes >= a && minutes < b : minutes >= a || minutes < b;
    if (inside) return slot;
  }
  return null;
}

/** Wait before the next try after `failures` failures in a row: 2 s, 4 s, 8 s … up to a minute. */
export function retryDelay(failures) {
  return Math.min(60_000, 2000 * 2 ** Math.max(0, failures - 1));
}

/** A long outage (screen may have missed an update of the app itself): reload once the server answers again. */
export const RELOAD_AFTER_MS = 10 * 60_000;
