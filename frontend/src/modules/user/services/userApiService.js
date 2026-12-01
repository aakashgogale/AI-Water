import { env } from '@/shared/config/env';
import { storage } from '@/shared/utils/storage';
import { SHARED_STORAGE_KEYS, DIETARY_PREFERENCES } from '@/shared/constants';
import { smartSearchMenu } from '../lib/smartSearch';

/**
 * Diner (QR table) data layer. All prices, availability and payment state are decided by the server;
 * this module only sends what the diner chose and shows what the server answers.
 */

export const TERMINAL_ORDER_STATUSES = ['completed', 'cancelled', 'expired'];

const MENU_TTL_MS = 30_000;
// The AI chat gives up if nothing arrives for this long (the server tries up to three models, 15 s each).
const CHAT_STALL_MS = 75_000;
const HISTORY_LIMIT = 30;

export class DinerApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'DinerApiError';
    this.status = status;
  }
}

let activeCafe = null;
let menuCache = { slug: null, at: 0, data: null, inflight: null };

/** Called by UserSessionProvider whenever the diner scans into a different restaurant. */
export function setActiveCafe(slug) {
  const next = slug || null;
  if (next !== activeCafe) menuCache = { slug: null, at: 0, data: null, inflight: null };
  activeCafe = next;
}

const VISITOR_KEY = 'tgfh_visitor_id';

/** A random id kept on this phone so the restaurant's Growth funnel can count visits; nothing personal. */
export function visitorId() {
  let id = storage.get(VISITOR_KEY, null);
  if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
    id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
    storage.set(VISITOR_KEY, id);
  }
  return id;
}

/**
 * Reports one step of a visit ("scan", "menu_view", "add_to_cart") for the restaurant's Growth report.
 * Sent at most once per restaurant, step and day from this phone, and never allowed to disturb the diner.
 */
export function trackVisit(type, { tableNumber } = {}) {
  try {
    const slug = getActiveCafe();
    if (!slug) return;
    const day = new Date().toISOString().slice(0, 10);
    const sentKey = `tgfh_event:${slug}:${type}:${day}`;
    if (sessionStorage.getItem(sentKey)) return;
    sessionStorage.setItem(sentKey, '1');
    request('/v1/public/events', {
      method: 'POST',
      body: { cafe_slug: slug, type, visitor_id: visitorId(), table_number: tableNumber ? String(tableNumber) : undefined },
    }).catch(() => {});
  } catch {
    // tracking is never worth an error on the diner's screen
  }
}

// ----------------------------------------------------------------------------------------------- dish insights

const DISH_FLUSH_MS = 4_000;
const dishQueue = { view: new Set(), add: new Set() };
let dishTimer = null;

function flushDishEvents() {
  dishTimer = null;
  const slug = getActiveCafe();
  const views = [...dishQueue.view];
  const adds = [...dishQueue.add];
  dishQueue.view.clear();
  dishQueue.add.clear();
  if (!slug || (!views.length && !adds.length)) return;
  try {
    const url = new URL(`${env.NEXT_PUBLIC_API_BASE_URL}/v1/public/dish-events`, window.location.origin);
    // keepalive lets the last batch reach the server even while the tab is being closed.
    fetch(url.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cafe_slug: slug, visitor_id: visitorId(), views: views.slice(0, 120), adds: adds.slice(0, 60) }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // never worth an error on the diner's screen
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => document.hidden && flushDishEvents());
}

/**
 * Tells the restaurant's Dish insights that this guest saw a dish ("view": its card was on screen for about a
 * second) or added it ("add"). Each dish counts once per step and day from this phone; reports go in batches.
 */
export function trackDish(type, itemId) {
  try {
    const slug = getActiveCafe();
    if (!slug || !itemId || !dishQueue[type]) return;
    const day = new Date().toISOString().slice(0, 10);
    const key = `tgfh_dish:${slug}:${day}:${type}:${itemId}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    dishQueue[type].add(String(itemId));
    if (!dishTimer) dishTimer = setTimeout(flushDishEvents, DISH_FLUSH_MS);
  } catch {
    // tracking is never worth an error on the diner's screen
  }
}

export function getActiveCafe() {
  return activeCafe || storage.get(SHARED_STORAGE_KEYS.USER_SESSION, {})?.cafeId || null;
}

function detailMessage(body, status) {
  const detail = body?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail) && detail.length) return detail.map((d) => d.msg).join(', ');
  if (status === 429) return 'Too many requests. Please wait a moment and try again.';
  return `Request failed (${status})`;
}

// ----------------------------------------------------------------------------------------------- table session

/**
 * One table session per QR scan, fixed at 4 hours by the server. Only its token is kept on the phone: the
 * cart and the AI waiter conversation live on the server. When the server says the session has ended, the
 * token is marked ended (never silently replaced) and the diner is asked to scan the table QR again.
 */
const SESSION_KEY = 'tgfh_diner_session';
export const SESSION_ENDED_EVENT = 'diner:session-ended';
export const SESSION_STARTED_EVENT = 'diner:session-started';
const SESSION_ENDED_MESSAGE = 'Your table session has ended. Please scan the QR code on your table again.';

function readSession() {
  return storage.get(SESSION_KEY, null);
}

/** The live session for the restaurant being browsed, or null (none yet, ended, or another restaurant's). */
export function getTableSession() {
  const saved = readSession();
  if (!saved || saved.ended || saved.slug !== getActiveCafe()) return null;
  if (saved.expiresAt && saved.expiresAt <= Date.now()) {
    endTableSession();
    return null;
  }
  return saved;
}

export function tableSessionEnded() {
  const saved = readSession();
  return Boolean(saved && saved.slug === getActiveCafe() && (saved.ended || (saved.expiresAt && saved.expiresAt <= Date.now())));
}

function endTableSession() {
  const saved = readSession();
  if (saved && !saved.ended) storage.set(SESSION_KEY, { ...saved, ended: true });
  window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
}

/**
 * Called when the diner arrives from the table QR / link. Reuses the session this phone already has for that
 * table while it is open; otherwise (first scan, other table, or ended) the server opens a new one.
 */
export async function startTableSession(slug, table, { allowNew = true } = {}) {
  const saved = readSession();
  const open = saved && !saved.ended && saved.slug === slug && saved.table === String(table) && saved.expiresAt > Date.now();
  if (open) {
    window.dispatchEvent(new Event(SESSION_STARTED_EVENT));
    return saved;
  }
  if (!allowNew) return null;
  const created = await request('/v1/public/sessions', { method: 'POST', body: { cafe_slug: slug, table_number: String(table) } });
  const session = {
    token: created.session_token,
    sessionId: created.session_id || null,
    slug,
    table: String(table),
    expiresAt: created.expires_at ? Date.parse(created.expires_at) : Date.now() + 4 * 60 * 60 * 1000,
  };
  storage.set(SESSION_KEY, session);
  // Earlier builds kept the cart, promo, chat and a chat-only session on the phone; the server holds them now.
  [SHARED_STORAGE_KEYS.USER_CART, 'tgfh_diner_promo', 'tgfh_diner_chat_session'].forEach((k) => storage.remove(k));
  try {
    Object.keys(window.localStorage).filter((k) => k.includes('tgfh_ai_chat_')).forEach((k) => storage.remove(k));
  } catch {
    // storage blocked: nothing to clean up
  }
  window.dispatchEvent(new Event(SESSION_STARTED_EVENT));
  return session;
}

/**
 * A pickup session (kiosk, website): no table; orders made in it are parcels with a token. `created` is the server's
 * {session_token, session_id, expires_at}.
 */
export function startPickupSession(slug, created, source = 'kiosk') {
  const session = {
    token: created.session_token,
    sessionId: created.session_id || null,
    slug,
    table: '',
    pickup: source,
    delivery: created.delivery || null, // website delivery: {fee_paise, min_order_paise, km}
    expiresAt: created.expires_at ? Date.parse(created.expires_at) : Date.now() + 4 * 60 * 60 * 1000,
  };
  storage.set(SESSION_KEY, session);
  [SHARED_STORAGE_KEYS.USER_CART, 'tgfh_diner_promo', 'tgfh_diner_chat_session'].forEach((k) => storage.remove(k));
  return session;
}

/** Returns the current table session's server id (works even for sessions saved before sessionId was stored). */
export function getTableSessionId() {
  const s = getTableSession();
  if (!s) return null;
  if (s.sessionId) return s.sessionId;
  try {
    const part = String(s.token || '').split('.')[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64));
    return payload?.session_id || null;
  } catch {
    return null;
  }
}

async function request(path, { method = 'GET', body, query, session = false, signal, raw = false, headers: extra } = {}) {
  const url = new URL(`${env.NEXT_PUBLIC_API_BASE_URL}${path}`, window.location.origin);
  Object.entries(query ?? {}).forEach(([k, v]) => v != null && v !== '' && url.searchParams.set(k, String(v)));

  const headers = { ...(extra || {}) };
  // A FormData body (file upload) sets its own multipart Content-Type; everything else is JSON.
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (raw) headers.Accept = 'text/event-stream';
  // session: true = needs the table session; 'optional' = sent when there is one.
  const live = session ? getTableSession() : null;
  if (session === true && !live) {
    if (tableSessionEnded()) endTableSession();
    throw new DinerApiError(401, SESSION_ENDED_MESSAGE);
  }
  if (live) headers['X-Customer-Session'] = live.token;

  let res;
  try {
    res = await fetch(url.toString(), {
      method,
      headers,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new DinerApiError(0, 'Cannot reach the restaurant right now. Please check your connection and try again.');
  }
  if (!res.ok) {
    const parsed = await res.json().catch(() => null);
    if (res.status === 401 && live) endTableSession();
    throw new DinerApiError(res.status, detailMessage(parsed, res.status));
  }
  return raw ? res : res.json();
}

const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const normalize = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

// ------------------------------------------------------------------ loyalty (M8)
// The token from verifying the phone by OTP lives for this tab only (30 minutes on the server).
const LOYALTY_KEY = (slug) => `ht_loyalty_${slug || getActiveCafe() || ''}`;
export function loyaltyToken(slug) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(LOYALTY_KEY(slug)) || 'null');
    return saved && saved.expires > Date.now() ? saved.token : null;
  } catch {
    return null;
  }
}
export const loyaltyApi = {
  program: (slug = getActiveCafe()) => request('/v1/public/loyalty/program', { query: { cafe_slug: slug } }).catch(() => ({ enabled: false })),
  sendCode: (phone, slug = getActiveCafe()) => request('/v1/public/loyalty/otp', { method: 'POST', body: { cafe_slug: slug, phone } }),
  async verify(phone, code, slug = getActiveCafe()) {
    const res = await request('/v1/public/loyalty/verify', { method: 'POST', body: { cafe_slug: slug, phone, code } });
    try {
      sessionStorage.setItem(LOYALTY_KEY(slug), JSON.stringify({ token: res.token, phone, expires: Date.now() + res.expires_in * 1000 - 30_000 }));
    } catch {
      // storage unavailable: the guest verifies again next time
    }
    return res;
  },
  me: (slug = getActiveCafe()) => request('/v1/public/loyalty/me', { headers: { 'X-Loyalty-Token': loyaltyToken(slug) || '' } }),
  useReferral: (code, slug = getActiveCafe()) =>
    request('/v1/public/loyalty/referral', { method: 'POST', body: { code, visitor_id: visitorId() }, headers: { 'X-Loyalty-Token': loyaltyToken(slug) || '' } }),
  verifiedPhone(slug = getActiveCafe()) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(LOYALTY_KEY(slug)) || 'null');
      return saved && saved.expires > Date.now() ? saved.phone : null;
    } catch {
      return null;
    }
  },
};

// ------------------------------------------------------------------ reservations and waitlist (M9)
// Public pages reached from a link (no table session). The booking and waitlist links carry their own token.
export const reservationsApi = {
  info: (slug) => request('/v1/public/reservations/info', { query: { cafe_slug: slug } }),
  slots: (slug, date, party) => request('/v1/public/reservations/availability', { query: { cafe_slug: slug, date, party } }),
  book: (body) => request('/v1/public/reservations', { method: 'POST', body }),
  booking: (token) => request(`/v1/public/reservations/manage/${encodeURIComponent(token)}`),
  cancel: (token) => request(`/v1/public/reservations/manage/${encodeURIComponent(token)}/cancel`, { method: 'POST' }),
  joinWaitlist: (body) => request('/v1/public/waitlist', { method: 'POST', body }),
  waitStatus: (token) => request(`/v1/public/waitlist/${encodeURIComponent(token)}`),
  leaveWaitlist: (token) => request(`/v1/public/waitlist/${encodeURIComponent(token)}/cancel`, { method: 'POST' }),
};

export function assetUrl(path) {
  if (!path) return null;
  return path.startsWith('/uploads') ? `${env.NEXT_PUBLIC_API_BASE_URL}${path}` : path;
}

const inr = (n) => `₹${Number.isInteger(n) ? n : Number(n).toFixed(2)}`;

function mapDeal(d) {
  const percent = d.discount_type === 'percentage';
  const value = Number(d.discount_value) || 0;
  return {
    id: d.id,
    title: d.title,
    description: d.description || '',
    code: d.code,
    discountText: percent ? `${value}% off` : `${inr(value / 100)} off`,
    type: percent ? 'percentage' : 'flat',
    value,
    maxDiscount: d.max_discount_paise ? d.max_discount_paise / 100 : null,
    minOrder: d.condition?.min_cart_total_paise ? d.condition.min_cart_total_paise / 100 : null,
  };
}

/**
 * Client-side estimate of what the server will take off, using the server's exact rule in whole paise:
 * percentage = floor(subtotal * value / 100) or flat = value, then capped at max, never above the subtotal,
 * and 0 below the deal's minimum order. The server's figure in the order response is the final word.
 */
export function estimateDealDiscount(deal, subtotalRupees) {
  if (!deal) return 0;
  const subtotal = Math.round((Number(subtotalRupees) || 0) * 100);
  if (subtotal < Math.round((deal.minOrder || 0) * 100)) return 0;
  let discount = deal.type === 'percentage' ? Math.floor((subtotal * deal.value) / 100) : deal.value;
  if (deal.maxDiscount) discount = Math.min(discount, Math.round(deal.maxDiscount * 100));
  return Math.max(0, Math.min(discount, subtotal)) / 100;
}

/**
 * The bill the server will charge, using its rule in whole paise (orders/service.py compute_totals):
 * GST and service charge are each floor(taxable * rate / 100) on the subtotal after the discount.
 */
export function estimateBill(subtotalRupees, discountRupees, charges) {
  const subtotal = Math.round((Number(subtotalRupees) || 0) * 100);
  const discount = Math.round((Number(discountRupees) || 0) * 100);
  const taxable = Math.max(0, subtotal - discount);
  const gst = Math.floor((taxable * (charges?.gstPercent || 0)) / 100);
  const service = Math.floor((taxable * (charges?.serviceChargePercent || 0)) / 100);
  return { subtotal: subtotal / 100, discount: discount / 100, gst: gst / 100, service: service / 100, total: (taxable + gst + service) / 100 };
}

/** Honest one-line summary, e.g. "Welcome Special - 50% Off · up to ₹100 · min order ₹200 · code WELCOME50". */
export function describeDeal(deal) {
  return [
    deal.title,
    deal.maxDiscount ? `up to ${inr(deal.maxDiscount)}` : null,
    deal.minOrder ? `min order ${inr(deal.minOrder)}` : null,
    `code ${deal.code}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

const fromPaise = (paise) => Math.round(Number(paise) || 0) / 100;

/** The table's running bill from the server, in rupees. */
function mapTableBill(b) {
  return {
    tableNumber: b.table_number,
    rounds: (b.rounds || []).map((r) => ({
      orderNo: r.order_no,
      placedAt: r.placed_at,
      orderStatus: r.order_status,
      paid: Boolean(r.paid),
      confirmingPayment: Boolean(r.confirming_payment),
      mine: Boolean(r.mine),
      total: fromPaise(r.total_paise),
      items: (r.items || []).map((i) => ({ name: i.name, variant: i.variant_name, quantity: i.quantity, total: fromPaise(i.line_total_paise) })),
    })),
    subtotal: fromPaise(b.subtotal_paise),
    discount: fromPaise(b.discount_paise),
    taxesAndCharges: fromPaise((b.tax_paise || 0) + (b.service_charge_paise || 0)),
    total: fromPaise(b.total_paise),
    paid: fromPaise(b.paid_paise),
    confirming: fromPaise(b.confirming_paise),
    toPay: fromPaise(b.to_pay_paise),
    notServed: b.not_served || 0,
    billRequested: Boolean(b.bill_requested),
    billAcknowledged: Boolean(b.bill_acknowledged),
    upiReference: b.reported_payment?.method === 'upi' ? b.reported_payment.utr || null : null,
    upi: b.upi || null,
  };
}

/** Diet/allergy choices (everything except the Veg-only menu filter) as a note for the kitchen. */
export function buildDietNote(prefIds = []) {
  const labels = DIETARY_PREFERENCES.filter((p) => p.id !== 'veg_only' && prefIds.includes(p.id)).map((p) => p.label);
  return labels.length ? `Diet: ${labels.join(', ')}` : '';
}

const UPI_APPS = {
  // App links open that app's pay screen with everything filled in; upi:// lets the phone offer any UPI app.
  gpay: () => (/iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'gpay://upi/pay' : 'tez://upi/pay'),
  phonepe: () => 'phonepe://pay',
  paytm: () => 'paytmmp://pay',
  any: () => 'upi://pay',
};

/** Name and note as UPI apps accept them: letters, digits, spaces and a few safe marks, kept short. */
function upiText(value, max) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9 .\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * Link that opens a UPI app to pay this order: payee, amount and the order number (or `upiNote`) as the note.
 * Written the way the NPCI spec and printed UPI QRs write it: the UPI ID goes in as-is (`pa=name@bank`).
 * Percent-encoding its "@" as %40 made several UPI apps reject the payment as an invalid UPI ID.
 */
export function upiPayLink(app, order) {
  const payee = String(order.upi.payee || '').trim().toLowerCase();
  const amount = Number(order.totalAmount || 0);
  const params = [
    ['pa', payee.replace(/[^a-z0-9.\-_@]/g, '')],
    ['pn', encodeURIComponent(upiText(order.upi.name, 50) || 'Restaurant')],
    ...(amount > 0 ? [['am', amount.toFixed(2)]] : []),
    ['cu', 'INR'],
    ['tn', encodeURIComponent(upiText(order.upiNote || `Order ${order.orderId}`, 50))],
  ];
  const query = params.map(([k, v]) => `${k}=${v}`).join('&');
  return `${(UPI_APPS[app] || UPI_APPS.any)()}?${query}`;
}

/** "veg", "egg" or "non-veg" for any dish, including demo dishes that only say isVeg. */
export function foodTypeOf(item) {
  return item?.foodType || (item?.isVeg === false ? 'non-veg' : 'veg');
}

/** A combo's contents for the diner screens; prices in rupees. */
function mapCombo(c) {
  return {
    items: (c.items || []).map((p) => ({
      itemId: String(p.item_id),
      name: p.name,
      quantity: Number(p.quantity) || 1,
      foodType: p.food_type || 'veg',
      imageUrl: assetUrl(p.image_url),
    })),
    choices: (c.choices || []).map((g) => ({
      id: String(g.id),
      name: g.name,
      quantity: Number(g.quantity) || 1,
      options: (g.options || []).map((o) => ({
        itemId: String(o.item_id),
        name: o.name,
        extra: Number(o.extra_price_paise || 0) / 100,
        foodType: o.food_type || 'veg',
        imageUrl: assetUrl(o.image_url),
      })),
    })),
    separatePrice: Number(c.separate_price_paise || 0) / 100,
    savings: Number(c.savings_paise || 0) / 100,
  };
}

/** "Veg Burger + Fries + Drink": what a combo has, in one short line. */
export function comboSummary(combo) {
  if (!combo) return '';
  return [
    ...combo.items.map((p) => (p.quantity > 1 ? `${p.quantity} × ${p.name}` : p.name)),
    ...combo.choices.map((g) => (g.options.length === 1 ? g.options[0].name : g.name.replace(/^choose (your |a |an )?/i, ''))),
  ].join(' + ');
}

/** Whether adding this combo needs the guest to choose something (a group with more than one dish left). */
export function comboNeedsChoice(item) {
  return Boolean(item?.combo?.choices?.some((g) => g.options.length > 1));
}

function mapItem(it) {
  const price = Number(it.price ?? (it.price_paise || 0) / 100);
  return {
    id: it.id,
    name: it.name,
    description: it.description || '',
    price,
    category: it.category || '',
    imageUrl: assetUrl(it.image_url),
    // veg / egg / non-veg, decided by the server with the panel's rule (a dish is veg unless tagged otherwise).
    foodType: it.foodType || (it.isVeg === false ? 'non-veg' : 'veg'),
    isVeg: it.foodType ? it.foodType === 'veg' : it.isVeg !== false,
    isPopular: Boolean(it.isPopular),
    spiceLevel: it.spiceLevel || it.spice_level || null,
    isChefsSpecial: Boolean(it.isChefsSpecial ?? it.is_chefs_special),
    isNew: Boolean(it.isNew ?? it.is_new),
    calories: it.calories != null ? Number(it.calories) : null,
    // Marked by the restaurant as today's special (it ends at midnight on its own), with an optional note.
    isSpecialToday: Boolean(it.isSpecialToday),
    specialNote: it.specialNote || '',
    isAvailable: it.is_available !== false,
    // Set only when the restaurant counts this dish and few are left ("Only 2 left").
    stockLeft: it.stock_left ?? null,
    prepTime: it.preparation_time || '',
    variants: (it.variants || []).map((v) => ({ id: String(v.id), name: v.name, price: Number(v.price_paise || 0) / 100 })),
    // Extras the restaurant offers on this dish ("Extra cheese +₹30"); the server prices them again at checkout.
    addOns: (it.add_ons || []).map((a) => ({ id: String(a.id), name: a.name, price: Number(a.price_paise || 0) / 100 })),
    // A combo: the dishes inside, the choices the guest makes, and what the dishes cost separately.
    isCombo: Boolean(it.is_combo && it.combo),
    combo: it.combo ? mapCombo(it.combo) : null,
    originalPrice: it.combo?.savings_paise > 0 ? Number(it.combo.separate_price_paise) / 100 : null,
    // What the restaurant says the dish contains, and whether staff have confirmed it.
    allergens: {
      contains: (it.allergens?.contains || []).filter(Boolean),
      verified: Boolean(it.allergens?.is_verified),
      notes: it.allergens?.notes || '',
    },
  };
}

/** The restaurant's saved diner-page look (from the panel's Storefront page), images resolved to full URLs. */
export function mapStorefront(sf) {
  if (!sf) return null;
  const banners = (sf.banners || [])
    .map((b) => ({
      ...b,
      image_url: assetUrl(b.image_url),
      link: b.link ? String(b.link).trim() : null,
    }))
    .filter((b) => Boolean(b.image_url));

  const coverUrl = assetUrl(sf.cover_image_url);
  if (banners.length === 0 && coverUrl) {
    banners.push({ image_url: coverUrl, link: sf.banner_link || null });
  }

  return {
    ...sf,
    logo_url: assetUrl(sf.logo_url),
    cover_image_url: coverUrl || banners[0]?.image_url || null,
    banner_link: sf.banner_link || banners[0]?.link || null,
    banners,
  };
}

/** Shapes GET /v1/public/menu for the diner screens. Shared with the panel's Storefront preview. */
export function mapPublicMenu(data) {
  const items = (data.items || []).map(mapItem).filter((i) => i.isAvailable);
  const withImage = (name) => items.find((i) => normalize(i.category) === normalize(name) && i.imageUrl)?.imageUrl || null;
  const fromApi = (data.categories || []).map((c) => ({ id: slugify(c.name), label: c.name, image: assetUrl(c.image_url) || withImage(c.name) }));
  const known = new Set(fromApi.map((c) => normalize(c.label)));
  const extra = [...new Set(items.map((i) => i.category).filter(Boolean))]
    .filter((name) => !known.has(normalize(name)))
    .map((name) => ({ id: slugify(name), label: name, image: withImage(name) }));
  return {
    items,
    categories: [...fromApi, ...extra],
    deals: (data.deals || []).map(mapDeal),
    cafeName: data.cafe_name,
    tagline: data.tagline || '',
    storefront: mapStorefront(data.storefront),
    payments: { upi: data.payments?.upi !== false, online: data.payments?.online === true, payFirst: data.payments?.pay_first === true },
    charges: {
      gstPercent: Number(data.charges?.gst_percent) || 0,
      serviceChargePercent: Number(data.charges?.service_charge_percent) || 0,
    },
    isAcceptingOrders: data.is_accepting_orders !== false,
    // Why ordering is closed (opening hours or paused) and when it reopens, worded for the guest.
    orderingMessage: data.ordering?.message || null,
  };
}

/** Uncached public menu for a given restaurant (the panel preview needs it fresh, without touching the diner cache). */
export async function fetchPublicMenu(slug) {
  return mapPublicMenu(await request('/v1/public/menu', { query: { cafe_slug: slug } }));
}

async function loadMenu() {
  const slug = getActiveCafe();
  const fresh = menuCache.data && menuCache.slug === slug && Date.now() - menuCache.at < MENU_TTL_MS;
  if (fresh) return menuCache.data;
  if (menuCache.inflight && menuCache.slug === slug) return menuCache.inflight;

  if (!slug && !env.ENABLE_DEMO_FALLBACK) {
    throw new DinerApiError(400, "Open the link or QR code on your table to see this restaurant's menu.");
  }

  const inflight = request('/v1/public/menu', { query: { cafe_slug: slug } })
    .then((data) => {
      const result = mapPublicMenu(data);
      menuCache = { slug, at: Date.now(), data: result, inflight: null };
      return result;
    })
    .catch((err) => {
      menuCache = { ...menuCache, inflight: null };
      throw err;
    });
  menuCache = { ...menuCache, slug, inflight };
  return inflight;
}

async function demoMenu() {
  const { MENU_ITEMS } = await import('./menuData');
  return { items: [...MENU_ITEMS], categories: [], deals: [], cafeName: '', isAcceptingOrders: true };
}

async function menuOrDemo() {
  try {
    const menu = await loadMenu();
    if (menu.items.length === 0 && env.ENABLE_DEMO_FALLBACK) return await demoMenu();
    return menu;
  } catch (err) {
    if (env.ENABLE_DEMO_FALLBACK) return await demoMenu();
    throw err;
  }
}

function matchesCategory(item, category, categories) {
  const known = categories.find((c) => c.id === category);
  const targets = [category, known?.label].filter(Boolean).map(normalize);
  const own = normalize(item.category);
  if (targets.includes(own)) return true;
  if (known || !own) return false;
  return targets.some((t) => own.includes(t) || t.includes(own));
}

function readHistory() {
  return storage.get(SHARED_STORAGE_KEYS.ORDER_HISTORY, []);
}

function writeHistory(list) {
  storage.set(SHARED_STORAGE_KEYS.ORDER_HISTORY, list.slice(0, HISTORY_LIMIT));
}

/** One line of a placed order on the phone: the dish, its size, extras and kitchen note (so it can be ordered again). */
function orderLine(i) {
  return {
    itemId: i.itemId,
    name: i.name,
    quantity: i.quantity,
    price: i.price,
    variantId: i.variantId || null,
    variantName: i.variantName || null,
    addOnIds: i.addOnIds || [],
    comboPicks: i.comboPicks || [],
    comboParts: i.comboParts || [],
    note: i.note || '',
    addedByName: i.addedByName || null,
  };
}

function applyTracking(order, live) {
  const hasItems = Array.isArray(order.items) && order.items.length > 0;
  // Staff took dishes off (not available): the server's lines are the truth, keeping what the phone knew about each.
  const changed = (live.unavailableItems || []).length > 0;
  const liveItems = (live.items || []).map((i, idx) => {
    const local = (order.items || []).find((o) => o.itemId === i.itemId || o.id === i.itemId || o.name === i.name);
    return { ...(local || {}), id: local?.id ?? `${order.id}-${idx}`, ...orderLine(i) };
  });
  return {
    ...order,
    status: live.status,
    orderStatus: live.orderStatus,
    paymentStatus: live.paymentStatus,
    paymentMethod: live.paymentMethod ?? order.paymentMethod,
    totalAmount: live.totalAmount,
    upi: live.upi || null, // whom to pay while a UPI order is unpaid; gone once a reference is sent
    payOnline: Boolean(live.payOnline), // pays online (restaurant's own Razorpay), still waiting for payment
    feedback: live.feedback ?? order.feedback ?? null,
    // Live tracking: when each kitchen stage started, and the restaurant's typical prep time.
    placedAt: live.placedAt ?? order.placedAt ?? null,
    timeline: live.timeline ?? order.timeline ?? [],
    stageSince: live.stageSince ?? order.stageSince ?? null,
    prepEstimateMinutes: live.prepEstimateMinutes ?? order.prepEstimateMinutes ?? null,
    // Where the estimate comes from (the dishes' own prep times, the kitchen's history, or its usual time).
    estimateSource: live.estimateSource ?? order.estimateSource ?? null,
    ordersAhead: live.ordersAhead ?? 0,
    tableNumber: live.tableNumber ?? order.tableNumber,
    items: hasItems && !changed ? order.items : liveItems,
    // Dishes the kitchen couldn't make, and the money coming back for them ({amount, method, state}).
    unavailableItems: live.unavailableItems ?? [],
    refund: live.refund ?? null,
    groupOrder: live.groupOrder ?? order.groupOrder ?? null,
  };
}

const STATUS_TTL_MS = 60_000;
let statusCache = { at: 0, data: null };

/** Shapes a server cart for the screens: one entry per cart line, prices in rupees. */
export function mapCart(c) {
  return {
    lines: (c?.items || []).map((l) => ({
      id: l.line_id,
      itemId: l.item_id,
      variantId: l.variant_id || null,
      name: l.name,
      price: (l.unit_price_paise || 0) / 100,
      quantity: l.quantity,
      imageUrl: assetUrl(l.image_url),
      note: l.special_instructions || '',
      addOns: (l.selected_add_ons || []).map((a) => a.name),
      comboPicks: (l.combo_picks || []).map((p) => ({ group_id: p.group_id, item_id: p.item_id })),
      comboParts: (l.combo_parts || []).map((p) => (p.quantity > 1 ? `${p.quantity} × ${p.name}` : p.name)),
      addedBySessionId: l.added_by_session_id || null,
      addedByName: l.added_by_name || null,
    })),
    dealCode: c?.applied_deal_code || null,
    removed: c?.removed || [],
    aiAssisted: Boolean(c?.ai_assisted),
    groupId: c?.group_id || null,
    locked: Boolean(c?.locked),
  };
}

/** Parses an SSE byte stream into {event, data} objects. */
async function* readSse(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
      let boundary;
      while ((boundary = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        let event = 'message';
        const data = [];
        block.split('\n').forEach((line) => {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
        });
        if (data.length) yield { event, data: data.join('\n') };
      }
    }
  } finally {
    reader.releaseLock();
  }
}

function filterMenuDetailed({ items: all, categories }, category, search) {
  if (search && search.trim()) {
    // Search across the entire menu so diners never miss a dish just because another category pill is active.
    const activeLabel =
      category && category !== 'all'
        ? (categories || []).find((c) => c.id === category)?.label || category
        : null;
    return smartSearchMenu(all, search, { activeCategory: activeLabel });
  }
  let items = all;
  if (category && category !== 'all') {
    items = items.filter((item) => matchesCategory(item, category, categories));
  }
  return { items, meta: { hint: '', correctedTerm: null, synonymLabel: null, priceCap: null } };
}

function filterMenu(menu, category, search) {
  return filterMenuDetailed(menu, category, search).items;
}

/** The menu already loaded for this restaurant (even if due a refresh), so a page can draw it at once. */
function cachedMenu() {
  return menuCache.data && menuCache.slug === getActiveCafe() ? menuCache.data : null;
}

export const userApiService = {
  async getMenu(category = 'all', search = '') {
    return filterMenu(await menuOrDemo(), category, search);
  },

  async searchMenuDetailed(category = 'all', search = '') {
    return filterMenuDetailed(await menuOrDemo(), category, search);
  },

  peekSearchMenuDetailed(category = 'all', search = '') {
    const menu = cachedMenu();
    return menu ? filterMenuDetailed(menu, category, search) : null;
  },

  async getCategories() {
    return (await menuOrDemo()).categories;
  },

  /** Everything the home screen needs from one cached menu load: items, categories, live deals, cafe identity. */
  async getMenuOverview() {
    return menuOrDemo();
  },

  /** Synchronous versions of the three above from the cache, or null before the first load. */
  peekMenu(category = 'all', search = '') {
    const menu = cachedMenu();
    return menu ? filterMenu(menu, category, search) : null;
  },
  peekCategories() {
    return cachedMenu()?.categories ?? null;
  },
  peekMenuOverview() {
    return cachedMenu();
  },

  /** Real identity + table check for the welcome screen. 404 means the link is not a live restaurant. */
  async getCafeInfo(slug, tableNumber) {
    const info = await request('/v1/public/cafe-info', { query: { cafe_slug: slug, table_number: tableNumber } });
    return { ...info, storefront: mapStorefront(info.storefront) };
  },

  /** Ordering pause and AI waiter flags; with the restaurant known, the AI waiter follows its plan and monthly limit. */
  async getPlatformStatus() {
    const slug = getActiveCafe() || '';
    if (statusCache.data && statusCache.slug === slug && Date.now() - statusCache.at < STATUS_TTL_MS) return statusCache.data;
    try {
      statusCache = { at: Date.now(), slug, data: await request('/v1/public/platform-status', { query: { cafe_slug: slug || undefined } }) };
    } catch {
      return statusCache.data || { ordering_paused: false, ai_waiter_enabled: true };
    }
    return statusCache.data;
  },

  /**
   * Places the order. With a table session the server orders the session's own cart (the one the AI waiter
   * shares) and `items` is ignored; `items` only matters without a session. Throws DinerApiError if refused.
   */
  async placeOrder(payload) {
    const slug = payload.cafeSlug || getActiveCafe();
    const phone = String(payload.phone || '').replace(/\D/g, '');
    const hasPhone = phone.length >= 10;
    const data = await request('/v1/public/orders', {
      method: 'POST',
      session: 'optional',
      body: {
        cafe_slug: slug || undefined,
        table_number: String(payload.tableNumber || ''),
        guest_name: payload.guestName || 'Guest',
        phone: hasPhone ? phone : undefined,
        // Consent is only recorded when a number was given and the diner made an explicit choice.
        marketing_consent: hasPhone && typeof payload.marketingConsent === 'boolean' ? payload.marketingConsent : undefined,
        items: (payload.items || []).map((it) => ({
          id: it.itemId || it.id,
          variant_id: it.variantId || undefined,
          combo_picks: it.comboPicks?.length ? it.comboPicks : undefined,
          quantity: Number(it.quantity) || 1,
          specialInstructions: it.specialInstructions || undefined,
          source: it.source === 'suggestion' ? 'suggestion' : undefined,
        })),
        payment_method: payload.paymentMethod || 'counter',
        utr: payload.utr || undefined,
        special_instructions: payload.specialInstructions || undefined,
        deal_code: payload.dealCode || undefined,
        visitor_id: visitorId(),
        // Loyalty: points to use need the phone verified by OTP (the token), sent with the verified phone.
        loyalty_token: payload.redeemPoints ? loyaltyToken(slug) || undefined : undefined,
        redeem_points: payload.redeemPoints || undefined,
        referral_code: payload.referralCode || undefined,
      },
    });

    const order = {
      id: data.id,
      orderId: data.orderId,
      trackingToken: data.trackingToken,
      status: data.status,
      orderStatus: data.orderStatus,
      paymentStatus: data.paymentStatus,
      paymentMethod: data.paymentMethod,
      totalAmount: data.totalAmount,
      discount: data.discount || 0,
      dealCode: data.dealCode || null,
      tableNumber: data.tableNumber,
      cafeName: data.cafeName,
      cafeSlug: slug,
      upi: data.upi || null,
      payOnline: Boolean(data.payOnline),
      gateway: data.gateway || null,
      gatewayError: data.gatewayError || null,
      feedback: data.feedback || null,
      createdAt: data.createdAt || new Date().toISOString(),
      placedAt: data.placedAt || new Date().toISOString(),
      timeline: data.timeline || [],
      stageSince: data.stageSince || null,
      prepEstimateMinutes: data.prepEstimateMinutes ?? null,
      estimateSource: data.estimateSource ?? null,
      ordersAhead: data.ordersAhead ?? 0,
      // itemId: the dish, so "You ordered this before" suggestions can find it again.
      items: (data.items || []).map((i, idx) => ({ id: `${data.id}-${idx}`, ...orderLine(i) })),
    };
    writeHistory([{ ...order, gateway: undefined }, ...readHistory()]);
    return order;
  },

  /** The Razorpay checkout for an order paid online (again, if the diner closed it the first time). */
  async getGatewayCheckout(order) {
    return request(`/v1/public/orders/${order.id}/gateway-order`, { method: 'POST', body: { token: order.trackingToken } });
  },

  /** Live status of one order (also asks the restaurant's gateway whether a pending online payment went through). */
  async trackOrder(order) {
    const live = await request(`/v1/public/orders/${order.id}`, { query: { token: order.trackingToken } });
    writeHistory(readHistory().map((o) => (o.id === order.id ? applyTracking(o, live) : o)));
    return live;
  },

  /** The key a guest's browser needs to subscribe to order alerts. */
  async getGuestPushKey() {
    const data = await request('/v1/public/push/config');
    return data.public_key;
  },

  /** Ties this phone's push subscription to one order: alerts when it is being prepared and when it is ready. */
  async subscribeOrderAlerts(order, subscription) {
    const json = subscription.toJSON ? subscription.toJSON() : subscription;
    return request(`/v1/public/orders/${order.id}/alerts`, {
      method: 'POST',
      body: { token: order.trackingToken, endpoint: json.endpoint, keys: json.keys },
    });
  },

  /** After Razorpay Checkout succeeds: the server checks the signature with Razorpay and marks the order paid. */
  async confirmGatewayPayment(order, result) {
    const live = await request(`/v1/public/orders/${order.id}/gateway-verify`, {
      method: 'POST',
      body: { token: order.trackingToken, ...result },
    });
    writeHistory(readHistory().map((o) => (o.id === order.id ? applyTracking(o, live) : o)));
    return live;
  },

  /**
   * "Complete your meal" dishes for the cart, each with its reason: what guests here order with these dishes,
   * what this guest ordered before (orders saved on this phone), a drink or dessert the meal lacks, what's popular.
   */
  async getSuggestions(cartItems, { vegOnly = false, limit = 8 } = {}) {
    const slug = getActiveCafe();
    if (!slug) return [];
    const cart = [...new Set(cartItems.map((i) => i.itemId || i.id))];
    const history = [
      ...new Set(userApiService.peekOrderHistory().flatMap((o) => (o.items || []).map((i) => i.itemId).filter(Boolean))),
    ].slice(0, 80);
    const data = await request('/v1/public/suggestions', {
      query: { cafe_slug: slug, cart: cart.join(','), history: history.join(','), veg_only: vegOnly || undefined, limit },
    });
    return (data.items || []).map((it) => ({ ...mapItem(it), reason: it.reason })).filter((i) => i.isAvailable);
  },

  async getOrderHistory() {
    return userApiService.peekOrderHistory();
  },

  /** Orders saved on this phone for the current restaurant; read synchronously so the page draws at once. */
  peekOrderHistory() {
    const slug = getActiveCafe();
    return readHistory().filter((o) => !slug || !o.cafeSlug || o.cafeSlug === slug);
  },

  /** Pulls live status for every order that is still in progress and returns the refreshed history. */
  async refreshOrders() {
    const pending = readHistory().filter((o) => o.id && o.trackingToken && !TERMINAL_ORDER_STATUSES.includes(o.orderStatus));
    const results = await Promise.all(
      pending.map((o) =>
        request(`/v1/public/orders/${o.id}`, { query: { token: o.trackingToken } })
          .then((live) => [o.id, live])
          .catch(() => null),
      ),
    );
    const live = new Map(results.filter(Boolean));
    if (live.size > 0) {
      writeHistory(readHistory().map((o) => (live.has(o.id) ? applyTracking(o, live.get(o.id)) : o)));
    }
    return this.getOrderHistory();
  },

  /**
   * The guest's rating of a served order. A low rating goes privately to the restaurant; a high one may come
   * back with the restaurant's Google review link to offer.
   */
  async submitFeedback(order, { rating, tags = [], comment, likedItemIds = [], dislikedItemIds = [], wantsManager = false }) {
    const res = await request(`/v1/public/orders/${order.id}/feedback`, {
      method: 'POST',
      body: {
        token: order.trackingToken,
        rating,
        tags,
        comment: comment?.trim() || undefined,
        liked_item_ids: likedItemIds,
        disliked_item_ids: dislikedItemIds,
        wants_manager: wantsManager,
      },
    });
    writeHistory(
      readHistory().map((o) => (o.id === order.id ? { ...o, feedback: { ...(o.feedback || {}), canRate: false, rating } } : o)),
    );
    return res;
  },

  /** Counts that the guest opened the Google review page (best effort). */
  googleReviewOpened(order) {
    request(`/v1/public/orders/${order.id}/feedback/google-click`, { method: 'POST', body: { token: order.trackingToken } }).catch(() => {});
  },

  /** Diner paid by UPI after ordering and reports the reference so staff can verify it. */
  async submitPayment(order, utr) {
    const live = await request(`/v1/public/orders/${order.id}/payment-submission`, {
      method: 'POST',
      body: { token: order.trackingToken, utr },
    });
    writeHistory(readHistory().map((o) => (o.id === order.id ? applyTracking(o, live) : o)));
    return this.getOrderHistory();
  },

  /** Proof of a direct UPI payment as a screenshot (optionally with the UTR); staff open it to verify. */
  async submitPaymentScreenshot(order, file, utr) {
    const form = new FormData();
    form.append('token', order.trackingToken);
    if (utr) form.append('utr', utr);
    form.append('file', file, file.name || 'payment.jpg');
    const live = await request(`/v1/public/orders/${order.id}/payment-screenshot`, { method: 'POST', body: form });
    writeHistory(readHistory().map((o) => (o.id === order.id ? applyTracking(o, live) : o)));
    return this.getOrderHistory();
  },

  // --------------------------------------------------------------------------- cart (shared with the AI waiter)

  /** The session cart, re-priced by the server; `removed` names lines that could no longer be ordered. */
  async getCart() {
    return mapCart(await request('/v1/cart', { session: true }));
  },
  async addCartItem({ itemId, variantId, quantity = 1, note, addOnIds, comboPicks, source }) {
    return mapCart(await request('/v1/cart/items', {
      method: 'POST',
      session: true,
      body: {
        item_id: itemId,
        variant_id: variantId || undefined,
        quantity,
        selected_add_ons: addOnIds?.length ? addOnIds : undefined,
        combo_picks: comboPicks?.length ? comboPicks : undefined,
        special_instructions: note || undefined,
        source: source || undefined,
      },
    }));
  },
  async updateCartLine(lineId, quantity) {
    return mapCart(await request(`/v1/cart/items/${encodeURIComponent(lineId)}`, { method: 'PATCH', session: true, body: { quantity } }));
  },
  async removeCartLine(lineId) {
    return mapCart(await request(`/v1/cart/items/${encodeURIComponent(lineId)}`, { method: 'DELETE', session: true }));
  },
  async clearCart() {
    return mapCart(await request('/v1/cart', { method: 'DELETE', session: true }));
  },
  async applyCartDeal(code) {
    return mapCart(await request('/v1/cart/apply-deal', { method: 'POST', session: true, body: { code } }));
  },
  async removeCartDeal() {
    return mapCart(await request('/v1/cart/deal', { method: 'DELETE', session: true }));
  },

  // --------------------------------------------------------------------------- AI waiter

  /** The conversation so far, kept on the server for the table session. */
  async getChatHistory() {
    const data = await request('/v1/chat/history', { session: true });
    return (data.messages || []).map((m, i) => ({ id: `h-${i}`, role: m.role, content: m.content, dishes: m.dishes || [] }));
  },
  async clearChatHistory() {
    await request('/v1/chat/history', { method: 'DELETE', session: true });
  },

  /**
   * Streams one AI waiter turn for the guest's new message (the history is on the server).
   * `handlers`: onStart/onDelta/onTool/onCart/onCheckout/onEnd/onError. Rejects with DinerApiError
   * (e.g. 503 when the AI waiter is switched off, 401 when the table session has ended).
   */
  async streamChat(message, handlers = {}, signal, preferences = []) {
    // Last resort for a stalled connection; the server itself moves off a slow AI model well before this.
    const stall = new AbortController();
    const forwardAbort = () => stall.abort();
    signal?.addEventListener('abort', forwardAbort);
    let timer;
    const rearm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => stall.abort(), CHAT_STALL_MS);
    };
    try {
      rearm();
      // The guest's Veg Mode and diet/allergy choices travel with every turn so the waiter respects them.
      const response = await request('/v1/chat', {
        method: 'POST', session: true, raw: true, signal: stall.signal, body: { message, preferences },
      });
      for await (const { event, data } of readSse(response)) {
        rearm();
        let payload = {};
        try {
          payload = JSON.parse(data);
        } catch {
          continue;
        }
        switch (event) {
          case 'message.start': handlers.onStart?.(payload); break;
          case 'message.delta': handlers.onDelta?.(payload.text || ''); break;
          case 'tool.status': handlers.onTool?.(payload.label || ''); break;
          case 'ui.cart': handlers.onCart?.(payload); break;
          case 'ui.checkout': handlers.onCheckout?.(payload); break;
          case 'ui.dishes': handlers.onDishes?.(payload.items || []); break;
          case 'message.end': handlers.onEnd?.(payload); break;
          case 'error': handlers.onError?.(payload.error || 'The assistant ran into a problem.'); break;
          default: break;
        }
      }
    } catch (err) {
      if (stall.signal.aborted && !signal?.aborted) {
        throw new DinerApiError(0, 'The AI waiter is taking too long to answer. Please try again, or order from the menu.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', forwardAbort);
    }
  },

  async getBill(order) {
    return request(`/v1/public/orders/${order.id}/bill`, { query: { token: order.trackingToken } });
  },

  /** Printable HTML receipt; the page auto-opens the print dialog. */
  billHtmlUrl(order) {
    const url = new URL(`${env.NEXT_PUBLIC_API_BASE_URL}/v1/public/orders/${order.id}/bill`, window.location.origin);
    url.searchParams.set('token', order.trackingToken);
    url.searchParams.set('format', 'html');
    return url.toString();
  },

  /** This order's bill page on the diner app (/bill/<order>?token=…): opens on any phone, the token is the key. */
  billShareUrl(order) {
    const url = new URL(`/bill/${order.id}`, window.location.origin);
    url.searchParams.set('token', order.trackingToken);
    return url.toString();
  },

  /** WhatsApp with the bill written out and its link, for the guest to send on (to split it, or keep it). */
  billWhatsAppUrl(bill, order) {
    const rupees = (v) => `₹${Number(v || 0).toFixed(2).replace(/\.00$/, '')}`;
    const lines = [
      `*${bill.cafe_name}*${bill.table_number ? ` · Table ${bill.table_number}` : ''}`,
      `Bill ${bill.bill_number}`,
      '',
      ...bill.items.map((i) => `${i.name} x${i.quantity}  ${rupees(i.line_total)}`),
      '',
      ...(bill.discount > 0 ? [`Discount  -${rupees(bill.discount)}`] : []),
      ...(bill.tax > 0 ? [`Taxes  ${rupees(bill.tax)}`] : []),
      `*Total  ${rupees(bill.total)}*`,
      '',
      `Full bill: ${this.billShareUrl(order)}`,
    ];
    return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
  },

  /** One running bill for this table visit: every round from every phone, what is paid and what is left. */
  async getTableBill() {
    return mapTableBill(await request('/v1/public/table-bill', { session: true }));
  },

  /** "Ask for the bill": staff get the table's total and how the guest will pay (with the UPI reference once paid). */
  async requestTableBill({ method = 'counter', utr } = {}) {
    const body = { method, ...(utr ? { utr } : {}) };
    return mapTableBill(await request('/v1/public/table-bill/request', { method: 'POST', session: true, body }));
  },

  async callStaff({ cafeSlug, tableNumber, reason, notes } = {}) {
    if (!tableNumber) throw new DinerApiError(400, 'Open the link on your table first so we know where to send the staff.');
    return request('/v1/public/staff-calls', {
      method: 'POST',
      body: {
        cafe_slug: cafeSlug || getActiveCafe() || undefined,
        table_number: String(tableNumber),
        reason: reason || 'help',
        notes: notes || undefined,
      },
    });
  },

  // --------------------------------------------------------------------------- group ordering & live socket

  /** Fetches a single-use customer WebSocket ticket for real-time table/group sync. */
  async getCustomerWsTicket() {
    if (!getTableSession()) return null;
    try {
      const data = await request('/v1/customer/ws-ticket', { method: 'POST', session: true });
      return data?.ticket ? { ticket: data.ticket } : null;
    } catch (err) {
      if (err?.status === 401 || err?.status === 403) return { unauthorized: true };
      return null;
    }
  },

  /** Saves a placed group order (received via realtime event or group state) into local order history for live tracking. */
  saveGroupOrderToHistory(placed) {
    if (!placed?.id || !placed?.trackingToken) return null;
    const existing = readHistory();
    if (existing.some((o) => o.id === placed.id)) return existing.find((o) => o.id === placed.id);
    const record = {
      id: placed.id,
      orderId: placed.orderId,
      trackingToken: placed.trackingToken,
      status: placed.status || 'Received',
      orderStatus: placed.orderStatus || 'new',
      paymentStatus: placed.paymentStatus || 'unpaid',
      paymentMethod: placed.paymentMethod || 'counter',
      totalAmount: placed.totalAmount || 0,
      discount: placed.discount || 0,
      dealCode: placed.dealCode || null,
      tableNumber: placed.tableNumber,
      cafeName: placed.cafeName || '',
      cafeSlug: getActiveCafe() || '',
      upi: placed.upi || null,
      payOnline: Boolean(placed.payOnline),
      feedback: placed.feedback || null,
      groupOrder: placed.groupOrder || null,
      createdAt: placed.createdAt || new Date().toISOString(),
      placedAt: placed.placedAt || placed.createdAt || new Date().toISOString(),
      timeline: placed.timeline || [],
      stageSince: placed.stageSince || placed.placedAt || new Date().toISOString(),
      prepEstimateMinutes: placed.prepEstimateMinutes ?? null,
      estimateSource: placed.estimateSource ?? null,
      ordersAhead: placed.ordersAhead ?? 0,
      items: (placed.items || []).map((i, idx) => ({ id: `${placed.id}-${idx}`, ...orderLine(i), addedByName: i.addedByName || null })),
    };
    writeHistory([record, ...existing]);
    return record;
  },

  async getGroupState() {
    return request('/v1/group-order/current', { session: true });
  },

  async startGroupOrder(name) {
    return request('/v1/group-order', { method: 'POST', session: true, body: { name } });
  },

  async joinGroupOrder({ name, code, mergeCart = true }) {
    return request('/v1/group-order/join', {
      method: 'POST',
      session: true,
      body: { name, code: code || undefined, merge_cart: mergeCart },
    });
  },

  async updateGroupMe({ name, isReady }) {
    const body = {};
    if (name !== undefined) body.name = name;
    if (isReady !== undefined) body.is_ready = Boolean(isReady);
    return request('/v1/group-order/me', { method: 'PATCH', session: true, body });
  },

  async leaveGroupOrder({ removeMyItems = false } = {}) {
    return request('/v1/group-order/leave', { method: 'POST', session: true, body: { remove_my_items: removeMyItems } });
  },

  async lockGroupOrder(locked) {
    return request('/v1/group-order/lock', { method: 'POST', session: true, body: { locked: Boolean(locked) } });
  },

  async transferGroupHost(targetSessionId) {
    return request('/v1/group-order/transfer-host', {
      method: 'POST',
      session: true,
      body: { target_session_id: targetSessionId },
    });
  },

  async removeGroupParticipant(targetSessionId, { removeItems = false } = {}) {
    return request(`/v1/group-order/participants/${encodeURIComponent(targetSessionId)}`, {
      method: 'DELETE',
      session: true,
      query: { remove_items: removeItems ? 'true' : 'false' },
    });
  },

  async closeGroupOrder() {
    return request('/v1/group-order', { method: 'DELETE', session: true });
  },

  /** Shareable link that opens the exact table and prompts the friend to join the group in 1 tap. */
  groupInviteUrl(cafeSlug, tableNumber, code) {
    const url = new URL('/user/welcome', window.location.origin);
    if (cafeSlug) url.searchParams.set('cafe', cafeSlug);
    if (tableNumber) url.searchParams.set('table', String(tableNumber));
    if (code) url.searchParams.set('group', String(code).toUpperCase());
    return url.toString();
  },

  groupWhatsAppUrl({ cafeName, cafeSlug, tableNumber, code, hostName }) {
    const link = this.groupInviteUrl(cafeSlug, tableNumber, code);
    const lines = [
      `Join our group order at *${cafeName || 'the table'}* (Table ${tableNumber})!`,
      `${hostName ? `${hostName} started a shared cart — ` : ''}add your dishes from your own phone.`,
      `Group code: *${code}*`,
      link,
    ];
    return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
  },
};

export default userApiService;
