/**
 * UPI payment links (NPCI "UPI linking specs"): reading a restaurant's own QR, and building pay links from it.
 *
 * Why this exists: since 2024, UPI apps refuse payments started from a link (intent) to a personal UPI ID, or to
 * an unverified merchant; the refusal comes after the PIN. Payments to a verified merchant UPI ID still go
 * through. A merchant's QR carries the fields that mark it as one (mc, mode, orgid, sometimes a signature), so a
 * link built from the QR's own fields has the best chance; a link with only pa/pn/am looks like a personal payment.
 */

/** UPI apps on Android (package names) and their iPhone link schemes. */
export const UPI_APP_TARGETS = {
  any: { label: 'Any UPI app', android: null, ios: 'upi://pay' },
  gpay: { label: 'GPay', android: 'com.google.android.apps.nbu.paisa.user', ios: 'gpay://upi/pay' },
  phonepe: { label: 'PhonePe', android: 'com.phonepe.app', ios: 'phonepe://pay' },
  paytm: { label: 'Paytm', android: 'net.one97.paytm', ios: 'paytmmp://pay' },
};

/**
 * Reads a UPI QR's text ("upi://pay?pa=...&pn=...") into its fields, keeping each value exactly as written
 * (still percent-encoded), so a signed QR can be passed on unchanged. Returns null when it isn't a UPI pay link.
 */
export function parseUpiUri(text) {
  const raw = String(text || '').trim();
  const match = raw.match(/^upi:\/\/pay\?(.*)$/i);
  if (!match) return null;
  const pairs = match[1]
    .split('&')
    .filter(Boolean)
    .map((part) => {
      const i = part.indexOf('=');
      return i < 0 ? [part, ''] : [part.slice(0, i), part.slice(i + 1)];
    });
  const get = (key) => {
    const hit = pairs.find(([k]) => k.toLowerCase() === key);
    if (!hit) return '';
    try {
      return decodeURIComponent(hit[1].replace(/\+/g, ' '));
    } catch {
      return hit[1];
    }
  };
  const payee = get('pa');
  if (!payee.includes('@')) return null;
  const mc = get('mc');
  return {
    raw,
    pairs,
    payee,
    name: get('pn'),
    mc,
    signed: Boolean(get('sign')),
    // "0000" (or no code) is how a personal UPI ID's QR looks; a real merchant category code marks a merchant.
    merchant: Boolean(mc) && mc !== '0000',
  };
}

/** Same fields with some replaced or added (key → value, already encoded); `null` removes a field. */
export function withFields(pairs, changes) {
  const out = pairs.filter(([k]) => !(k.toLowerCase() in changes));
  for (const [k, v] of Object.entries(changes)) if (v !== null && v !== undefined) out.push([k, v]);
  return out;
}

export const queryOf = (pairs) => pairs.map(([k, v]) => `${k}=${v}`).join('&');

/** Letters, digits, spaces and a few safe marks, kept short: what UPI apps accept in a name or note. */
export function upiText(value, max) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9 .\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * True when a typed UPI ID is clearly a personal one, which UPI apps refuse to pay from a link. Only the sure
 * cases: Google Pay's personal handles (@okhdfcbank, @okaxis, @oksbi, @okicici; its business IDs are @okbiz…),
 * and an ID that is just a phone number. Anything else may or may not be a merchant ID, so it isn't flagged.
 */
export function looksPersonalUpi(upiId) {
  const [user = '', handle = ''] = String(upiId || '').trim().toLowerCase().split('@');
  if (!handle) return false;
  if (handle.startsWith('ok') && !handle.startsWith('okbiz')) return true;
  return /^(\+?91)?[6-9]\d{9}(-\d+)?$/.test(user);
}

/** Free places a restaurant gets a merchant UPI ID / QR. */
export const MERCHANT_UPI_SOURCES = 'PhonePe Business, Paytm for Business, BharatPe, Google Pay for Business, or your bank’s merchant app';

export const isIos = () => /iPhone|iPad|iPod/i.test(navigator.userAgent);

/**
 * The link that opens `app` with these fields. On Android an app is chosen with an intent:// link naming its
 * package (the app's own upi:// handler, so the fields are read the same way as from a scanned QR); on iPhone
 * each app has its own scheme.
 */
export function linkFor(app, query) {
  const target = UPI_APP_TARGETS[app] || UPI_APP_TARGETS.any;
  if (app === 'any' || !target.android) return `upi://pay?${query}`;
  if (isIos()) return `${target.ios}?${query}`;
  return `intent://pay?${query}#Intent;scheme=upi;package=${target.android};end`;
}
