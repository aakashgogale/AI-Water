import { panelFetch, useAdminAuth, errorMessage } from '@/modules/restaurant/api/client';

/**
 * Platform admin data layer. Every call goes to the real backend with the signed-in admin's JWT
 * (the same session the restaurant login page creates). Nothing here is mocked.
 *
 * - Reads never throw: they keep serving the last good data and report the failure through
 *   `subscribeErrors` so the shell can show a banner instead of a blank screen.
 * - Writes always throw, so a view can never show success for something the server refused.
 * - Money: the API is authoritative in paise; the views display rupees, so conversion happens here.
 */

const ADMIN_API = { noMock: true, admin: true };
const PAGE_SIZE = 200;

const inr = (paise) => Math.round(Number(paise) || 0) / 100;
const rupeesToApi = (value) => Number(value) || 0;

export const initialAdminOverview = {
  gross_revenue: 0,
  commission_earned: 0,
  orders_processed: 0,
  active_tables: 0,
  kds_tickets_active: 0,
  table_calls_handled: 0,
  ai_waiter_conversations: 0,
  ai_upsell_revenue: 0,
  total_restaurants: 0,
  restaurant_request_pending: 0,
  total_foods: 0,
  total_categories: 0,
  total_customers: 0,
  total_orders: 0,
  pending_orders: 0,
  completed_orders: 0,
  total_cash_orders: 0,
  total_online_orders: 0,
  total_cancelled_orders: 0,
  utr_verification_pending: 0,
  restaurants_earning: 0,
  saas_subscription_revenue: 0,
  platform_total: 0,
  avg_prep_time_mins: 0,
  avg_table_turn_mins: 0,
  qr_scans_today: 0,
  platform_uptime_pct: 0,
  revenue_trajectory: [],
  order_mix: [],
};

export const initialAdminSettings = {
  platform_name: '',
  default_commission_rate: 5,
  platform_fee_paise: 0,
  gst_percentage: 5,
  auto_expire_unpaid_mins: 20,
  ai_waiter_enabled: true,
  ai_upsell_enabled: true,
  emergency_pause_orders: false,
  require_admin_2fa: false,
  diner_online_payments: true,
};

const cache = {
  overview: { ...initialAdminOverview },
  restaurants: [],
  orders: [],
  settlements: [],
  plans: [],
  aiLogs: [],
  customers: [],
  tableCalls: [],
  foods: [],
  categories: [],
  addons: [],
  settings: { ...initialAdminSettings },
};

const errorListeners = new Set();

function report(err) {
  const message = errorMessage(err);
  errorListeners.forEach((fn) => fn(message));
  return message;
}

/** Read helper: returns fresh data, or the previous cache after reporting the failure. */
async function read(path, query, onData, fallback) {
  try {
    const data = await panelFetch(path, { ...ADMIN_API, query });
    return onData(data);
  } catch (err) {
    report(err);
    return fallback();
  }
}

/** Write helper: failures are reported and re-thrown for the calling view. */
async function write(path, method, body) {
  try {
    return await panelFetch(path, { ...ADMIN_API, method, body });
  } catch (err) {
    report(err);
    throw err;
  }
}

const copy = (list) => [...list];
const replaceById = (list, item) => list.map((x) => (x.id === item.id ? { ...x, ...item } : x));
const validId = (id) => Boolean(id) && id !== 'undefined';

// ------------------------------------------------------------------ mappers (API -> what the views render)

const ORDER_STATUS_VIEW = { completed: 'served', awaiting_payment: 'new', expired: 'cancelled' };
const ORDER_STATUS_API = { served: 'served', new: 'new', preparing: 'preparing', ready: 'ready', cancelled: 'cancelled' };
const PAYMENT_VIEW = { paid: 'paid', verified: 'paid', submitted: 'submitted' };
const PAYMENT_LABELS = { manual_upi: 'UPI', cash: 'Cash', card: 'Card', online: 'Online (Razorpay)' };

function mapRestaurant(c) {
  return {
    ...c,
    rating: c.rating ?? null,
    tables: c.tables ?? undefined,
    staff: c.staff ?? undefined,
  };
}

function mapOrder(o) {
  return {
    ...o,
    raw_order_status: o.order_status,
    order_status: ORDER_STATUS_VIEW[o.order_status] || o.order_status,
    payment_status: PAYMENT_VIEW[o.payment_status] || 'unpaid',
    payment_method: PAYMENT_LABELS[o.payment_method] || o.payment_method || '—',
    items: (o.items || []).map((i) => ({
      name: i.name,
      quantity: i.quantity,
      price: i.price ?? inr(i.unit_price_paise),
      options: (i.selected_add_ons || []).map((a) => a.name).join(', '),
    })),
    total_amount: inr(o.total_paise),
    subtotal: inr(o.subtotal_paise),
    tax: inr((o.tax_paise || 0) + (o.service_charge_paise || 0)),
    items_summary: o.items_summary,
  };
}

function mapSettlement(s) {
  return {
    ...s,
    gross_gmv: inr(s.gross_paise),
    // The settlements/reports views label this field "paise" but format it as rupees.
    commission_paise: inr(s.commission_paise),
    gateway_fee: inr(s.gateway_fee_paise),
    net_payable: inr(s.net_payable_paise),
  };
}

function formatIst(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function mapAiLog(l) {
  return {
    ...l,
    timestamp: formatIst(l.timestamp),
    // "upsell" is the value of orders the AI waiter converted.
    upsell_amount: inr(l.order_value_paise),
  };
}

function mapCustomer(c) {
  return {
    ...c,
    total_orders: c.orders ?? 0,
    total_spent: inr(c.total_spend_paise),
    email: c.email || '—',
    city: c.city || '—',
    dietary_preference: c.dietary_preference || '—',
    favorite_dish: c.favorite_dish || '—',
  };
}

function mapFood(f) {
  return { ...f, prep_time_mins: f.prep_time_mins ?? null, spice_level: f.spice_level ?? null };
}

function cafeName(cafeId) {
  return cache.restaurants.find((r) => r.id === cafeId)?.name || '';
}

function mapCall(c) {
  return {
    ...c,
    cafe_name: cafeName(c.cafe_id),
    handled_by: c.resolved_by || c.acknowledged_by || null,
  };
}

// ------------------------------------------------------------------ service

export const adminService = {
  // Session: the platform admin signs in at /admin/login, separate from the restaurant login.
  getSession() {
    const s = useAdminAuth.getState().session;
    return s ? { token: s.access_token, name: s.name, email: s.email, role: s.role } : null;
  },

  logout() {
    useAdminAuth.getState().logout();
  },

  /** Subscribe to read/write failures (shown as a banner). Returns an unsubscribe function. */
  subscribeErrors(listener) {
    errorListeners.add(listener);
    return () => errorListeners.delete(listener);
  },

  // Synchronous accessors render the last known data instantly while a refresh runs.
  getRestaurantsSync: () => copy(cache.restaurants),
  getRestaurantByIdSync: (id) => cache.restaurants.find((r) => r.id === id) || null,
  getOverviewSync: () => ({ ...cache.overview }),
  getOrdersSync: () => copy(cache.orders),
  getSettlementsSync: () => copy(cache.settlements),
  getPlansSync: () => copy(cache.plans),
  getAiLogsSync: () => copy(cache.aiLogs),
  getCustomersSync: () => copy(cache.customers),
  getTableCallsSync: () => copy(cache.tableCalls),
  getFoodsSync: () => copy(cache.foods),
  getCategoriesSync: () => copy(cache.categories),
  getAddonsSync: () => copy(cache.addons),
  getSettingsSync: () => ({ ...cache.settings }),

  // ---- Overview
  getOverview() {
    return read('/v1/admin/overview', undefined, (data) => {
      cache.overview = { ...initialAdminOverview, ...data };
      return { ...cache.overview };
    }, () => ({ ...cache.overview }));
  },

  // ---- Restaurants
  async getRestaurants() {
    try {
      const all = [];
      for (let skip = 0; ; skip += PAGE_SIZE) {
        const page = await panelFetch('/v1/admin/cafes', { ...ADMIN_API, query: { skip, limit: PAGE_SIZE } });
        all.push(...page.map(mapRestaurant));
        if (page.length < PAGE_SIZE) break;
      }
      // Keep tables/staff already loaded by getRestaurantById; the list endpoint omits them.
      const known = new Map(cache.restaurants.map((r) => [r.id, r]));
      cache.restaurants = all.map((r) => ({ tables: known.get(r.id)?.tables, staff: known.get(r.id)?.staff, ...r }));
    } catch (err) {
      report(err);
    }
    return copy(cache.restaurants);
  },

  /** Full cafe detail including real tables (with QR links) and staff. */
  async getRestaurantById(cafeId) {
    if (!validId(cafeId)) return null;
    try {
      const detail = mapRestaurant(await panelFetch(`/v1/admin/cafes/${cafeId}`, ADMIN_API));
      cache.restaurants = cache.restaurants.some((r) => r.id === detail.id)
        ? replaceById(cache.restaurants, detail)
        : [detail, ...cache.restaurants];
      return detail;
    } catch (err) {
      report(err);
      return cache.restaurants.find((r) => r.id === cafeId) || null;
    }
  },

  async createRestaurant(cafeData) {
    const created = mapRestaurant(
      await write('/v1/admin/cafes', 'POST', {
        name: cafeData.name,
        owner_name: cafeData.owner_name,
        owner_email: cafeData.email,
        owner_phone: cafeData.phone,
        owner_password: cafeData.password || undefined,
        business_type: cafeData.business_type || 'restaurant',
        cuisine: cafeData.cuisine,
        tagline: cafeData.tagline,
        city: cafeData.city,
        address: cafeData.address,
        fssai_no: cafeData.fssai_no,
        gstin: cafeData.gstin,
        upi_id: cafeData.upi_id,
        bank_name: cafeData.bank_name,
        opening_time: cafeData.opening_time,
        closing_time: cafeData.closing_time,
        tables_count: Number(cafeData.tables_count) || 0,
        plan: cafeData.plan || 'free',
        commission_rate: cafeData.commission_rate,
      }),
    );
    cache.restaurants = [created, ...cache.restaurants];
    return created;
  },

  async updateRestaurant(cafeId, updates) {
    const updated = mapRestaurant(await write(`/v1/admin/cafes/${cafeId}`, 'PATCH', updates));
    cache.restaurants = replaceById(cache.restaurants, updated);
    return updated;
  },

  /** true re-activates (approve), false suspends. */
  async toggleRestaurantStatus(cafeId, active) {
    const updated = mapRestaurant(await write(`/v1/admin/cafes/${cafeId}/${active ? 'approve' : 'suspend'}`, 'POST'));
    cache.restaurants = replaceById(cache.restaurants, updated);
    return updated;
  },

  updateRestaurantPlan(cafeId, plan) {
    return this.updateRestaurant(cafeId, { plan });
  },

  async approveRestaurant(cafeId) {
    if (!validId(cafeId)) return null;
    const updated = mapRestaurant(await write(`/v1/admin/cafes/${cafeId}/approve`, 'POST'));
    cache.restaurants = replaceById(cache.restaurants, updated);
    return updated;
  },

  async rejectRestaurant(cafeId) {
    if (!validId(cafeId)) return null;
    const updated = mapRestaurant(await write(`/v1/admin/cafes/${cafeId}/reject`, 'POST'));
    cache.restaurants = replaceById(cache.restaurants, updated);
    return updated;
  },

  // ---- Orders
  getOrders() {
    return read('/v1/admin/orders', { limit: PAGE_SIZE }, (data) => {
      cache.orders = data.orders.map(mapOrder);
      return copy(cache.orders);
    }, () => copy(cache.orders));
  },

  async getOrderById(orderId) {
    return cache.orders.find((o) => o.id === orderId) || null;
  },

  async markOrderPaid(orderId, utr) {
    const body = utr ? { method: 'manual_upi', utr } : { method: 'cash' };
    await write(`/v1/admin/orders/${orderId}/mark-paid`, 'POST', body);
    await this.getOrders();
    return cache.orders.find((o) => o.id === orderId) || null;
  },

  async updateOrderStatus(orderId, newStatus) {
    await write(`/v1/admin/orders/${orderId}/status`, 'POST', { status: ORDER_STATUS_API[newStatus] || newStatus });
    await this.getOrders();
    return cache.orders.find((o) => o.id === orderId) || null;
  },

  // ---- Settlements & payouts
  getSettlements() {
    // An admin reading payouts always wants current totals, not the server's short throttle window.
    return read('/v1/admin/settlements', { refresh: true }, (data) => {
      cache.settlements = data.map(mapSettlement);
      return copy(cache.settlements);
    }, () => copy(cache.settlements));
  },

  async settlePayout(settlementId, utr) {
    const settled = mapSettlement(await write(`/v1/admin/settlements/${settlementId}/settle`, 'POST', { utr }));
    cache.settlements = replaceById(cache.settlements, settled);
    return settled;
  },

  // ---- SaaS plans
  getPlans() {
    return read('/v1/admin/plans', undefined, (data) => {
      cache.plans = data;
      return copy(cache.plans);
    }, () => copy(cache.plans));
  },

  async updatePlan(planId, updates) {
    const updated = await write(`/v1/admin/plans/${planId}`, 'PATCH', updates);
    cache.plans = replaceById(cache.plans, updated);
    return updated;
  },

  // ---- Add-ons
  getAddons() {
    return read('/v1/admin/addons', undefined, (data) => {
      cache.addons = data;
      return copy(cache.addons);
    }, () => copy(cache.addons));
  },

  async addAddon(addon) {
    const created = await write('/v1/admin/addons', 'POST', { ...addon, price: rupeesToApi(addon.price) });
    cache.addons = [created, ...cache.addons];
    return created;
  },

  async deleteAddon(addonId) {
    await write(`/v1/admin/addons/${addonId}`, 'DELETE');
    cache.addons = cache.addons.filter((a) => a.id !== addonId);
    return true;
  },

  // ---- AI waiter telemetry
  getAiLogs() {
    return read('/v1/admin/ai-logs', undefined, (data) => {
      cache.aiLogs = data.map(mapAiLog);
      return copy(cache.aiLogs);
    }, () => copy(cache.aiLogs));
  },

  async getAiSummary() {
    try {
      const s = await panelFetch('/v1/admin/ai-logs/summary', ADMIN_API);
      return { ...s, upsell_revenue: inr(s.order_value_paise) };
    } catch (err) {
      report(err);
      return { chats: 0, converted: 0, conversion_pct: 0, upsell_revenue: 0, avg_latency_ms: 0 };
    }
  },

  // ---- Audit trail
  async getAuditLogs({ action, target_type, actor, before, limit = 50 } = {}) {
    try {
      return await panelFetch('/v1/admin/audit-logs', {
        ...ADMIN_API,
        query: { action, target_type, actor, before, limit },
      });
    } catch (err) {
      report(err);
      return { entries: [], has_more: false };
    }
  },

  // ---- Background jobs (queue, dead jobs, leases)
  getJobStats() {
    return read('/v1/ops/jobs/stats', undefined, (data) => data, () => ({ by_type: {}, oldest_waiting_seconds: 0, dead: 0, dead_last_15_min: 0, breakers: [] }));
  },
  getJobs({ status, type, cursor, limit = 50 } = {}) {
    return read('/v1/ops/jobs', { status, type, cursor, limit }, (data) => data, () => ({ items: [], next_cursor: null }));
  },
  getDeadJobs({ state = 'open', type, cursor, limit = 50 } = {}) {
    return read('/v1/ops/dead-jobs', { state, type, cursor, limit }, (data) => data, () => ({ items: [], next_cursor: null }));
  },
  getLeases() {
    return read('/v1/ops/leases', undefined, (data) => data, () => []);
  },
  replayDeadJob(id) {
    return write(`/v1/ops/dead-jobs/${encodeURIComponent(id)}/replay`, 'POST');
  },
  discardDeadJob(id, reason) {
    return write(`/v1/ops/dead-jobs/${encodeURIComponent(id)}/discard`, 'POST', { reason });
  },

  // ---- Foods (moderation)
  getFoods() {
    return read('/v1/admin/foods', { limit: 500 }, (data) => {
      cache.foods = data.map(mapFood);
      return copy(cache.foods);
    }, () => copy(cache.foods));
  },

  async getFoodById(foodId) {
    return cache.foods.find((f) => f.id === foodId) || null;
  },

  async addFood(food) {
    const created = mapFood(await write('/v1/admin/foods', 'POST', food));
    cache.foods = [created, ...cache.foods];
    return created;
  },

  async updateFood(foodId, updates) {
    const updated = mapFood(await write(`/v1/admin/foods/${foodId}`, 'PATCH', updates));
    cache.foods = replaceById(cache.foods, updated);
    return updated;
  },

  toggleFoodAvailability(foodId) {
    const current = cache.foods.find((f) => f.id === foodId);
    return this.updateFood(foodId, { is_available: !(current?.is_available ?? true) });
  },

  async approveFood(foodId) {
    const updated = mapFood(await write(`/v1/admin/foods/${foodId}/approve`, 'POST'));
    cache.foods = replaceById(cache.foods, updated);
    return updated;
  },

  async rejectFood(foodId) {
    const updated = mapFood(await write(`/v1/admin/foods/${foodId}/reject`, 'POST'));
    cache.foods = replaceById(cache.foods, updated);
    return updated;
  },

  async deleteFood(foodId) {
    await write(`/v1/admin/foods/${foodId}`, 'DELETE');
    cache.foods = cache.foods.filter((f) => f.id !== foodId);
    return true;
  },

  // ---- Platform categories
  getCategories() {
    return read('/v1/admin/categories', undefined, (data) => {
      cache.categories = data;
      return copy(cache.categories);
    }, () => copy(cache.categories));
  },

  async addCategory(name, icon = '🍽️') {
    const created = await write('/v1/admin/categories', 'POST', { name, icon });
    cache.categories = [...cache.categories, created];
    return created;
  },

  async deleteCategory(categoryId) {
    await write(`/v1/admin/categories/${categoryId}`, 'DELETE');
    cache.categories = cache.categories.filter((c) => c.id !== categoryId);
    return true;
  },

  // ---- Staff calls
  getTableCalls() {
    return read('/v1/admin/staff-calls', { status: 'all', limit: PAGE_SIZE }, (data) => {
      cache.tableCalls = data.map(mapCall);
      return copy(cache.tableCalls);
    }, () => copy(cache.tableCalls));
  },

  async resolveTableCall(callId) {
    const resolved = mapCall(await write(`/v1/admin/staff-calls/${callId}/resolve`, 'POST'));
    cache.tableCalls = replaceById(cache.tableCalls, resolved);
    return resolved;
  },

  // ---- Customers
  getCustomers() {
    return read('/v1/admin/customers', { limit: 500 }, (data) => {
      cache.customers = data.map(mapCustomer);
      return copy(cache.customers);
    }, () => copy(cache.customers));
  },

  async toggleCustomerStatus(customerId) {
    const current = cache.customers.find((c) => c.id === customerId);
    const next = current?.status === 'inactive' ? 'active' : 'inactive';
    const updated = await write(`/v1/admin/customers/${customerId}`, 'PATCH', { status: next });
    cache.customers = replaceById(cache.customers, { id: customerId, status: updated.status });
    return cache.customers.find((c) => c.id === customerId);
  },

  // ---- Platform settings
  getSettings() {
    return read('/v1/admin/settings', undefined, (data) => {
      cache.settings = { ...initialAdminSettings, ...data };
      return { ...cache.settings };
    }, () => ({ ...cache.settings }));
  },

  async saveSettings(next) {
    const saved = await write('/v1/admin/settings', 'PUT', next);
    cache.settings = { ...initialAdminSettings, ...saved };
    return { ...cache.settings };
  },
};

export default adminService;
