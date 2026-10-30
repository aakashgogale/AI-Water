import { env } from '@/shared/config/env';

const STORAGE_ADMIN_AUTH = 'cafe_ai_admin_auth';

export const DEMO_ADMIN_SESSION = {
  token: 'cafe_ai_platform_token_secure_99',
  name: 'Platform Super Admin',
  email: 'admin@cafeai.com',
  role: 'super_admin',
};

// Platform Dine-in & AI Waiter Operations Overview Data
export const initialAdminOverview = {
  gross_revenue: 0.0,
  commission_earned: 0.0,
  orders_processed: 0,
  active_tables: 0,
  kds_tickets_active: 0,
  table_calls_handled: 0,
  ai_waiter_conversations: 0,
  ai_upsell_revenue: 0.0,
  total_restaurants: 1,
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
  restaurants_earning: 0.0,
  saas_subscription_revenue: 0.0,
  platform_total: 0.0,
  avg_prep_time_mins: 0,
  avg_table_turn_mins: 0,
  qr_scans_today: 0,
  platform_uptime_pct: 100.0,
  revenue_trajectory: [],
  order_mix: [],
};
export const initialRestaurants = [];
export const initialFoods = [];
export const initialOrders = [];
export const initialCategories = [
  { id: 'cat_1', name: 'Burgers', icon: '🍔', itemCount: 14, status: 'active' },
  { id: 'cat_2', name: 'Pizzas', icon: '🍕', itemCount: 18, status: 'active' },
  { id: 'cat_3', name: 'Rolls & Wraps', icon: '🌯', itemCount: 12, status: 'active' },
  { id: 'cat_4', name: 'Beverages & Shakes', icon: '🥤', itemCount: 22, status: 'active' },
  { id: 'cat_5', name: 'Appetizers & Fries', icon: '🍟', itemCount: 16, status: 'active' },
  { id: 'cat_6', name: 'Desserts', icon: '🍰', itemCount: 9, status: 'active' },
  { id: 'cat_7', name: 'Continental Mains', icon: '🍲', itemCount: 15, status: 'active' },
];

export const initialTableCalls = [];
export const initialSettlements = [];
export const initialPlans = [
  { id: 'plan_free', name: 'Starter Free', price_monthly: 0, max_tables: 8, commission_pct: 5.0, status: 'active' },
  { id: 'plan_pro', name: 'Growth Pro', price_monthly: 2999, max_tables: 25, commission_pct: 3.5, status: 'active' },
  { id: 'plan_enterprise', name: 'Enterprise Cloud', price_monthly: 7999, max_tables: 100, commission_pct: 2.0, status: 'active' }
];
export const initialAddons = [];
export const initialAiLogs = [];
export const initialCustomers = [];
// In-Memory state management for instantaneous client updates
let mockOverviewState = { ...initialAdminOverview };
let mockRestaurantsState = [...initialRestaurants];
let mockFoodsState = [...initialFoods];
let mockOrdersState = [...initialOrders];
let mockCategoriesState = [...initialCategories];
let mockCustomersState = [...initialCustomers];
let mockTableCallsState = [...initialTableCalls];
let mockSettlementsState = [...initialSettlements];
let mockPlansState = [...initialPlans];
let mockAddonsState = [...initialAddons];
let mockAiLogsState = [...initialAiLogs];
let mockSettingsState = {
  platform_name: 'Cafe AI Platform Hub',
  default_commission_rate: 5.0,
  platform_fee_paise: 0,
  gst_percentage: 5.0,
  auto_expire_unpaid_mins: 20,
  ai_waiter_enabled: true,
  ai_upsell_enabled: true,
  emergency_pause_orders: false,
};

export const adminService = {
  // Session & Auth
  getSession() {
    try {
      const stored = localStorage.getItem(STORAGE_ADMIN_AUTH);
      return stored ? JSON.parse(stored) : DEMO_ADMIN_SESSION;
    } catch {
      return DEMO_ADMIN_SESSION;
    }
  },

  setSession(session) {
    try {
      localStorage.setItem(STORAGE_ADMIN_AUTH, JSON.stringify(session));
    } catch {
      // ignore
    }
  },

  logout() {
    try {
      localStorage.removeItem(STORAGE_ADMIN_AUTH);
    } catch {
      // ignore
    }
  },

  // Synchronous Immediate Accessors for instant zero-latency UI rendering
  getRestaurantsSync() {
    return [...mockRestaurantsState];
  },
  getRestaurantByIdSync(cafeId) {
    return mockRestaurantsState.find((r) => r.id === cafeId) || null;
  },
  getOverviewSync() {
    return { ...mockOverviewState };
  },
  getOrdersSync() {
    return [...mockOrdersState];
  },
  getSettlementsSync() {
    return [...mockSettlementsState];
  },
  getPlansSync() {
    return [...mockPlansState];
  },
  getAiLogsSync() {
    return [...mockAiLogsState];
  },
  getCustomersSync() {
    return [...mockCustomersState];
  },
  getTableCallsSync() {
    return [...mockTableCallsState];
  },
  getFoodsSync() {
    return [...mockFoodsState];
  },
  getCategoriesSync() {
    return [...mockCategoriesState];
  },
  getAddonsSync() {
    return [...mockAddonsState];
  },

  // Overview / Operations Command
  async getOverview() {
    try {
      const rawBase = env.NEXT_PUBLIC_API_BASE_URL || '';
      const session = this.getSession();
      const headers = {
        'ngrok-skip-browser-warning': 'true',
        'Content-Type': 'application/json',
      };
      if (session?.token) {
        headers['Authorization'] = `Bearer ${session.token}`;
      }
      const res = await fetch(`${rawBase}/v1/admin/overview`, { headers });
      if (res.ok) {
        const data = await res.json();
        return {
          ...mockOverviewState,
          gross_revenue: (data.total_revenue_all_time_paise ?? 14850000) / 100,
          total_restaurants: data.total_cafes ?? 18,
          total_orders: data.total_orders_all_time ?? 348,
          commission_earned: (data.platform_commission_paise ?? 742500) / 100,
          restaurant_request_pending: data.pending_approvals ?? 0,
        };
      }
    } catch {
      // Fallback
    }
    return { ...mockOverviewState };
  },

  // Restaurants Directory & Actions
  async getRestaurants() {
    try {
      const rawBase = env.NEXT_PUBLIC_API_BASE_URL || '';
      const session = this.getSession();
      const headers = { 'ngrok-skip-browser-warning': 'true' };
      if (session?.token) {
        headers['Authorization'] = `Bearer ${session.token}`;
      }
      const res = await fetch(`${rawBase}/v1/admin/cafes`, { headers });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          mockRestaurantsState = data;
          return data;
        }
      }
    } catch {
      // Fallback
    }
    return [...mockRestaurantsState];
  },

  async getRestaurantById(cafeId) {
    return mockRestaurantsState.find((r) => r.id === cafeId) || null;
  },

  async createRestaurant(cafeData) {
    const slug = cafeData.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
    const newCafe = {
      id: `cafe_${Date.now()}`,
      slug,
      tagline: cafeData.tagline || 'Cafe & Dine-in Hub',
      platform_is_active: true,
      subscription_status: 'active',
      active_tables_now: 0,
      total_orders: 0,
      total_gmv: 0.0,
      rating: 5.0,
      status: 'approved',
      created_at: new Date().toISOString(),
      tables: Array.from({ length: cafeData.tables_count || 6 }, (_, i) => ({
        id: i + 1,
        name: `Table ${i + 1}`,
        capacity: 4,
        status: 'free',
        qr_url: `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=https://order.cafeai.com/${slug}/t${i + 1}`,
      })),
      staff: [],
      ...cafeData,
    };
    mockRestaurantsState = [newCafe, ...mockRestaurantsState];
    mockOverviewState.total_restaurants += 1;
    return newCafe;
  },

  async updateRestaurant(cafeId, updates) {
    mockRestaurantsState = mockRestaurantsState.map((r) =>
      r.id === cafeId ? { ...r, ...updates } : r
    );
    return mockRestaurantsState.find((r) => r.id === cafeId);
  },

  async toggleRestaurantStatus(cafeId, newStatus) {
    mockRestaurantsState = mockRestaurantsState.map((r) =>
      r.id === cafeId
        ? {
            ...r,
            platform_is_active: newStatus,
            status: newStatus ? 'approved' : 'suspended',
          }
        : r
    );
    return mockRestaurantsState.find((r) => r.id === cafeId);
  },

  async updateRestaurantPlan(cafeId, plan) {
    mockRestaurantsState = mockRestaurantsState.map((r) =>
      r.id === cafeId ? { ...r, plan } : r
    );
    return mockRestaurantsState.find((r) => r.id === cafeId);
  },

  async approveRestaurant(cafeId) {
    if (!cafeId || cafeId === 'undefined') {
      console.warn('approveRestaurant skipped: invalid cafeId', cafeId);
      return null;
    }
    try {
      const rawBase = env.NEXT_PUBLIC_API_BASE_URL || '';
      const session = this.getSession();
      const headers = {
        'Content-Type': 'application/json',
        'ngrok-skip-browser-warning': 'true',
      };
      if (session?.token) {
        headers['Authorization'] = `Bearer ${session.token}`;
      }
      const res = await fetch(`${rawBase}/v1/admin/cafes/${cafeId}/approve`, {
        method: 'POST',
        headers,
      });
      if (res.ok) {
        const updated = await res.json();
        mockRestaurantsState = mockRestaurantsState.map((r) =>
          r.id === cafeId ? { ...r, ...updated, status: 'approved', platform_is_active: true } : r
        );
        mockOverviewState.restaurant_request_pending = Math.max(
          0,
          mockOverviewState.restaurant_request_pending - 1
        );
        return updated;
      }
    } catch (err) {
      console.warn('Backend approve failed, updating mock:', err);
    }
    mockRestaurantsState = mockRestaurantsState.map((r) =>
      r.id === cafeId ? { ...r, status: 'approved', platform_is_active: true } : r
    );
    mockOverviewState.restaurant_request_pending = Math.max(
      0,
      mockOverviewState.restaurant_request_pending - 1
    );
    return mockRestaurantsState.find((r) => r.id === cafeId);
  },

  async rejectRestaurant(cafeId) {
    if (!cafeId || cafeId === 'undefined') {
      console.warn('rejectRestaurant skipped: invalid cafeId', cafeId);
      return null;
    }
    try {
      const rawBase = env.NEXT_PUBLIC_API_BASE_URL || '';
      const session = this.getSession();
      const headers = {
        'Content-Type': 'application/json',
        'ngrok-skip-browser-warning': 'true',
      };
      if (session?.token) {
        headers['Authorization'] = `Bearer ${session.token}`;
      }
      const res = await fetch(`${rawBase}/v1/admin/cafes/${cafeId}/reject`, {
        method: 'POST',
        headers,
      });
      if (res.ok) {
        const updated = await res.json();
        mockRestaurantsState = mockRestaurantsState.map((r) =>
          r.id === cafeId ? { ...r, ...updated, status: 'rejected', platform_is_active: false } : r
        );
        mockOverviewState.restaurant_request_pending = Math.max(
          0,
          mockOverviewState.restaurant_request_pending - 1
        );
        return updated;
      }
    } catch (err) {
      console.warn('Backend reject failed, updating mock:', err);
    }
    mockRestaurantsState = mockRestaurantsState.map((r) =>
      r.id === cafeId ? { ...r, status: 'rejected', platform_is_active: false } : r
    );
    mockOverviewState.restaurant_request_pending = Math.max(
      0,
      mockOverviewState.restaurant_request_pending - 1
    );
    return mockRestaurantsState.find((r) => r.id === cafeId);
  },

  // Foods / Menu Catalog
  async getFoods() {
    return [...mockFoodsState];
  },

  async getFoodById(foodId) {
    return mockFoodsState.find((f) => f.id === foodId) || null;
  },

  async toggleFoodAvailability(foodId) {
    mockFoodsState = mockFoodsState.map((f) =>
      f.id === foodId ? { ...f, is_available: !f.is_available } : f
    );
    return mockFoodsState.find((f) => f.id === foodId);
  },

  async approveFood(foodId) {
    mockFoodsState = mockFoodsState.map((f) =>
      f.id === foodId ? { ...f, status: 'approved' } : f
    );
    return mockFoodsState.find((f) => f.id === foodId);
  },

  async rejectFood(foodId) {
    mockFoodsState = mockFoodsState.map((f) =>
      f.id === foodId ? { ...f, status: 'rejected' } : f
    );
    return mockFoodsState.find((f) => f.id === foodId);
  },

  // SaaS Plans & Billing
  async getPlans() {
    return [...mockPlansState];
  },

  async updatePlan(planId, updates) {
    mockPlansState = mockPlansState.map((p) =>
      p.id === planId ? { ...p, ...updates } : p
    );
    return mockPlansState.find((p) => p.id === planId);
  },

  // Addons & Modifiers Matrix
  async getAddons() {
    return [...mockAddonsState];
  },

  async addAddon(addon) {
    const newAddon = {
      id: `add_${Date.now()}`,
      in_stock: true,
      ...addon,
    };
    mockAddonsState = [newAddon, ...mockAddonsState];
    return newAddon;
  },

  async deleteAddon(addonId) {
    mockAddonsState = mockAddonsState.filter((a) => a.id !== addonId);
    return true;
  },

  // AI Waiter Intelligence Logs
  async getAiLogs() {
    return [...mockAiLogsState];
  },

  async addFood(food) {
    const cafe = mockRestaurantsState.find((r) => r.id === food.cafe_id) || mockRestaurantsState[0];
    const newFood = {
      id: `food_${Date.now()}`,
      orders_count: 0,
      status: 'approved',
      is_available: true,
      cafe_id: cafe.id,
      cafe_name: cafe.name,
      badges: food.badges || ['New Dish'],
      image_url: food.image_url || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400&auto=format&fit=crop&q=80',
      ...food,
    };
    mockFoodsState = [newFood, ...mockFoodsState];
    mockOverviewState.total_foods += 1;
    return newFood;
  },

  async updateFood(foodId, updates) {
    mockFoodsState = mockFoodsState.map((f) =>
      f.id === foodId ? { ...f, ...updates } : f
    );
    return mockFoodsState.find((f) => f.id === foodId);
  },

  async deleteFood(foodId) {
    mockFoodsState = mockFoodsState.filter((f) => f.id !== foodId);
    mockOverviewState.total_foods = Math.max(0, mockOverviewState.total_foods - 1);
    return true;
  },

  // Categories
  async getCategories() {
    return [...mockCategoriesState];
  },

  async addCategory(name, icon = '🍽️') {
    const newCat = {
      id: `cat_${Date.now()}`,
      name,
      icon,
      itemCount: 0,
      status: 'active',
    };
    mockCategoriesState = [...mockCategoriesState, newCat];
    return newCat;
  },

  async deleteCategory(catId) {
    mockCategoriesState = mockCategoriesState.filter((c) => c.id !== catId);
    return true;
  },

  // Table Calls
  async getTableCalls() {
    return [...mockTableCallsState];
  },

  async resolveTableCall(callId) {
    mockTableCallsState = mockTableCallsState.map((c) =>
      c.id === callId ? { ...c, status: 'resolved' } : c
    );
    return mockTableCallsState.find((c) => c.id === callId);
  },

  // Customers
  async getCustomers() {
    return [...mockCustomersState];
  },

  async toggleCustomerStatus(custId) {
    mockCustomersState = mockCustomersState.map((c) =>
      c.id === custId
        ? { ...c, status: c.status === 'active' ? 'inactive' : 'active' }
        : c
    );
    return mockCustomersState.find((c) => c.id === custId);
  },

  // Orders
  async getOrders() {
    return [...mockOrdersState];
  },

  async getOrderById(orderId) {
    return mockOrdersState.find((o) => o.id === orderId) || null;
  },

  async markOrderPaid(orderId, utr) {
    mockOrdersState = mockOrdersState.map((o) =>
      o.id === orderId ? { ...o, payment_status: 'paid', utr_number: utr || o.utr_number || 'VERIFIED_BY_ADMIN' } : o
    );
    return mockOrdersState.find((o) => o.id === orderId);
  },

  async updateOrderStatus(orderId, newStatus) {
    mockOrdersState = mockOrdersState.map((o) =>
      o.id === orderId ? { ...o, order_status: newStatus } : o
    );
    return mockOrdersState.find((o) => o.id === orderId);
  },

  // Settlements & Payouts
  async getSettlements() {
    return [...mockSettlementsState];
  },

  async settlePayout(settlementId, utr) {
    mockSettlementsState = mockSettlementsState.map((s) =>
      s.id === settlementId
        ? { ...s, status: 'settled', utr: utr || `UTR${Date.now()}`, payout_date: `Paid on ${new Date().toLocaleDateString()}` }
        : s
    );
    return mockSettlementsState.find((s) => s.id === settlementId);
  },

  // Settings
  getSettings() {
    return { ...mockSettingsState };
  },

  saveSettings(newSettings) {
    mockSettingsState = { ...mockSettingsState, ...newSettings };
    return { ...mockSettingsState };
  },
};

export default adminService;
