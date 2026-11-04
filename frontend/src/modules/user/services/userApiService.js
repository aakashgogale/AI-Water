import { env } from '@/shared/config/env';
import { storage } from '@/shared/utils/storage';
import { SHARED_STORAGE_KEYS, DIETARY_PREFERENCES } from '@/shared/constants';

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

async function request(path, { method = 'GET', body, query } = {}) {
  const url = new URL(`${env.NEXT_PUBLIC_API_BASE_URL}${path}`, window.location.origin);
  Object.entries(query ?? {}).forEach(([k, v]) => v != null && v !== '' && url.searchParams.set(k, String(v)));

  let res;
  try {
    res = await fetch(url.toString(), {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new DinerApiError(0, 'Cannot reach the restaurant right now. Please check your connection and try again.');
  }
  if (!res.ok) {
    const parsed = await res.json().catch(() => null);
    throw new DinerApiError(res.status, detailMessage(parsed, res.status));
  }
  return res.json();
}

const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const normalize = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

function assetUrl(path) {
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

/** Link that opens a UPI app to pay this order: payee, amount and the order number as the note. */
export function upiPayLink(app, order) {
  const params = {
    pa: order.upi.payee,
    pn: order.upi.name,
    am: Number(order.totalAmount || 0).toFixed(2),
    cu: 'INR',
    tn: `Order ${order.orderId}`,
  };
  const query = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `${(UPI_APPS[app] || UPI_APPS.any)()}?${query}`;
}

/** "veg", "egg" or "non-veg" for any dish, including demo dishes that only say isVeg. */
export function foodTypeOf(item) {
  return item?.foodType || (item?.isVeg === false ? 'non-veg' : 'veg');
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
    isAvailable: it.is_available !== false,
    prepTime: it.preparation_time || '',
    variants: (it.variants || []).map((v) => ({ id: String(v.id), name: v.name, price: Number(v.price_paise || 0) / 100 })),
  };
}

/** The restaurant's saved diner-page look (from the panel's Storefront page), images resolved to full URLs. */
export function mapStorefront(sf) {
  if (!sf) return null;
  return { ...sf, logo_url: assetUrl(sf.logo_url), cover_image_url: assetUrl(sf.cover_image_url) };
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
    payments: { upi: data.payments?.upi !== false },
    charges: {
      gstPercent: Number(data.charges?.gst_percent) || 0,
      serviceChargePercent: Number(data.charges?.service_charge_percent) || 0,
    },
    isAcceptingOrders: data.is_accepting_orders !== false,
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

function applyTracking(order, live) {
  const hasItems = Array.isArray(order.items) && order.items.length > 0;
  return {
    ...order,
    status: live.status,
    orderStatus: live.orderStatus,
    paymentStatus: live.paymentStatus,
    paymentMethod: live.paymentMethod ?? order.paymentMethod,
    totalAmount: live.totalAmount,
    upi: live.upi || null, // whom to pay while a UPI order is unpaid; gone once a reference is sent
    items: hasItems
      ? order.items
      : (live.items || []).map((i, idx) => ({ id: `${order.id}-${idx}`, name: i.name, quantity: i.quantity, price: i.price })),
  };
}

const CHAT_SESSION_KEY = 'tgfh_diner_chat_session';
const CHAT_SESSION_TTL_MS = 3.5 * 60 * 60 * 1000; // server sessions last 4h
const STATUS_TTL_MS = 60_000;
let statusCache = { at: 0, data: null };

function currentTable() {
  return String(storage.get(SHARED_STORAGE_KEYS.USER_SESSION, {})?.tableNumber || '1');
}

/** Session for the AI waiter, created lazily from the cafe link + table and cached until it expires. */
async function ensureChatSession(force = false) {
  const slug = getActiveCafe();
  if (!slug) throw new DinerApiError(400, 'Scan your table QR code to start chatting with the AI waiter.');
  const table = currentTable();
  const saved = storage.get(CHAT_SESSION_KEY, null);
  if (!force && saved && saved.slug === slug && saved.table === table && saved.expiresAt > Date.now()) {
    return saved.token;
  }
  const created = await request('/v1/public/sessions', { method: 'POST', body: { cafe_slug: slug, table_number: table } });
  storage.set(CHAT_SESSION_KEY, { token: created.session_token, slug, table, expiresAt: Date.now() + CHAT_SESSION_TTL_MS });
  return created.session_token;
}

async function openChatStream(messages, signal, preferences = [], retried = false) {
  const token = await ensureChatSession(retried);
  let res;
  try {
    res = await fetch(`${env.NEXT_PUBLIC_API_BASE_URL}/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Customer-Session': token, Accept: 'text/event-stream' },
      // The guest's Veg Mode and diet/allergy choices, so the waiter respects them and notes them on orders.
      body: JSON.stringify({ messages, preferences }),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new DinerApiError(0, 'Cannot reach the restaurant right now. Please check your connection and try again.');
  }
  if (res.status === 401 && !retried) return openChatStream(messages, signal, preferences, true);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new DinerApiError(res.status, detailMessage(body, res.status));
  }
  return res;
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

const AI_ORDER_LABELS = { awaiting_payment: 'Awaiting payment', new: 'Received' };

function filterMenu({ items: all, categories }, category, search) {
  let items = all;
  if (category && category !== 'all') {
    items = items.filter((item) => matchesCategory(item, category, categories));
  }
  if (search && search.trim()) {
    const q = search.toLowerCase().trim();
    items = items.filter((item) => item.name.toLowerCase().includes(q) || item.description.toLowerCase().includes(q));
  }
  return items;
}

/** The menu already loaded for this restaurant (even if due a refresh), so a page can draw it at once. */
function cachedMenu() {
  return menuCache.data && menuCache.slug === getActiveCafe() ? menuCache.data : null;
}

export const userApiService = {
  async getMenu(category = 'all', search = '') {
    return filterMenu(await menuOrDemo(), category, search);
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

  async getPlatformStatus() {
    if (statusCache.data && Date.now() - statusCache.at < STATUS_TTL_MS) return statusCache.data;
    try {
      statusCache = { at: Date.now(), data: await request('/v1/public/platform-status') };
    } catch {
      return statusCache.data || { ordering_paused: false, ai_waiter_enabled: true };
    }
    return statusCache.data;
  },

  /** Places the order. Throws DinerApiError with the server's message if it is refused. */
  async placeOrder(payload) {
    const slug = payload.cafeSlug || getActiveCafe();
    const phone = String(payload.phone || '').replace(/\D/g, '');
    const hasPhone = phone.length >= 10;
    const data = await request('/v1/public/orders', {
      method: 'POST',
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
          quantity: Number(it.quantity) || 1,
          specialInstructions: it.specialInstructions || undefined,
        })),
        payment_method: payload.paymentMethod || 'counter',
        utr: payload.utr || undefined,
        special_instructions: payload.specialInstructions || undefined,
        deal_code: payload.dealCode || undefined,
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
      createdAt: data.createdAt || new Date().toISOString(),
      // itemId: the dish, so "You ordered this before" suggestions can find it again.
      items: (data.items || []).map((i, idx) => ({ id: `${data.id}-${idx}`, itemId: i.itemId, name: i.name, quantity: i.quantity, price: i.price })),
    };
    writeHistory([order, ...readHistory()]);
    return order;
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

  /** Diner paid by UPI after ordering and reports the reference so staff can verify it. */
  async submitPayment(order, utr) {
    const live = await request(`/v1/public/orders/${order.id}/payment-submission`, {
      method: 'POST',
      body: { token: order.trackingToken, utr },
    });
    writeHistory(readHistory().map((o) => (o.id === order.id ? applyTracking(o, live) : o)));
    return this.getOrderHistory();
  },

  /**
   * Streams one AI waiter turn. `handlers`: onStart/onDelta/onTool/onCart/onOrder/onPaymentCard/onEnd/onError.
   * Resolves when the stream ends; rejects with DinerApiError (e.g. 503 when the AI waiter is switched off).
   */
  async streamChat(messages, handlers = {}, signal, preferences = []) {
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
      const response = await openChatStream(messages.slice(-40), stall.signal, preferences);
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
          case 'ui.order': handlers.onOrder?.(payload); break;
          case 'ui.payment_card': handlers.onPaymentCard?.(payload); break;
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

  /** Saves an order the AI waiter placed so tracking, UTR entry and the bill work like any other order. */
  recordAiOrder(ui) {
    const history = readHistory();
    const existing = history.find((o) => o.id === ui.order_id);
    if (existing) return existing;
    const awaitingPayment = ui.order_status === 'awaiting_payment';
    const order = {
      id: ui.order_id,
      orderId: ui.order_no || `ORD-${String(ui.order_id).slice(-6).toUpperCase()}`,
      trackingToken: ui.tracking_token,
      status: AI_ORDER_LABELS[ui.order_status] || 'Received',
      orderStatus: ui.order_status,
      paymentStatus: 'unpaid',
      paymentMethod: awaitingPayment ? 'manual_upi' : null,
      totalAmount: Number(ui.total_rupees) || 0,
      tableNumber: currentTable(),
      cafeSlug: getActiveCafe(),
      createdAt: new Date().toISOString(),
      items: [],
    };
    writeHistory([order, ...history]);
    return order;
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
};

export default userApiService;
