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
  gross_revenue: 148500.0,
  commission_earned: 7425.0,
  orders_processed: 348,
  active_tables: 86,
  kds_tickets_active: 8,
  table_calls_handled: 412,
  ai_waiter_conversations: 1240,
  ai_upsell_revenue: 18450.0,
  total_restaurants: 18,
  restaurant_request_pending: 2,
  total_foods: 1229,
  total_categories: 14,
  total_customers: 345,
  total_orders: 348,
  pending_orders: 4,
  completed_orders: 312,
  total_cash_orders: 114,
  total_online_orders: 222,
  total_cancelled_orders: 12,
  utr_verification_pending: 3,
  restaurants_earning: 141075.0,
  saas_subscription_revenue: 28900.0,
  platform_total: 36325.0,
  avg_prep_time_mins: 11.4,
  avg_table_turn_mins: 34,
  qr_scans_today: 680,
  platform_uptime_pct: 99.98,
  revenue_trajectory: [
    { month: 'May', revenue: 42000, orders: 115 },
    { month: 'Jun', revenue: 68000, orders: 178 },
    { month: 'Jul', revenue: 94000, orders: 230 },
    { month: 'Aug', revenue: 112000, orders: 265 },
    { month: 'Sep', revenue: 135000, orders: 310 },
    { month: 'Oct', revenue: 148500, orders: 348 },
  ],
  order_mix: [
    { label: 'Completed Dine-in', value: 312, color: '#10B981' },
    { label: 'Online UPI (QR)', value: 222, color: '#3B82F6' },
    { label: 'Cash at Counter', value: 114, color: '#14B8A6' },
    { label: 'Cancelled Tickets', value: 12, color: '#EF4444' },
  ],
};

export const initialRestaurants = [
  {
    id: 'cafe_01',
    name: 'The Good Food House',
    slug: 'the-good-food-house',
    owner_name: 'Aakash Sharma',
    phone: '+91 98765 43210',
    email: 'owner@goodfood.com',
    city: 'Bengaluru, Indiranagar',
    platform_is_active: true,
    plan: 'pro',
    subscription_status: 'active',
    tables_count: 8,
    active_tables_now: 4,
    total_orders: 48,
    total_gmv: 48500.0,
    commission_rate: 5.0,
    created_at: '2026-09-12T10:00:00Z',
    status: 'approved',
  },
  {
    id: 'cafe_02',
    name: 'Blue Lagoon Bistro',
    slug: 'blue-lagoon-bistro',
    owner_name: 'Vikram Malhotra',
    phone: '+91 98223 44556',
    email: 'vikram@bluelagoon.in',
    city: 'Mumbai, Bandra West',
    platform_is_active: true,
    plan: 'enterprise',
    subscription_status: 'active',
    tables_count: 14,
    active_tables_now: 9,
    total_orders: 62,
    total_gmv: 72400.0,
    commission_rate: 5.0,
    created_at: '2026-09-20T11:30:00Z',
    status: 'approved',
  },
  {
    id: 'cafe_03',
    name: 'Chai & Samosa Junction',
    slug: 'chai-samosa-junction',
    owner_name: 'Ramesh Patel',
    phone: '+91 97112 33445',
    email: 'ramesh@chaijunction.com',
    city: 'Delhi, Connaught Place',
    platform_is_active: true,
    plan: 'free',
    subscription_status: 'active',
    tables_count: 6,
    active_tables_now: 3,
    total_orders: 19,
    total_gmv: 14200.0,
    commission_rate: 6.0,
    created_at: '2026-10-01T09:15:00Z',
    status: 'approved',
  },
  {
    id: 'cafe_04',
    name: 'Woodfire Artisan Pizza',
    slug: 'woodfire-artisan-pizza',
    owner_name: 'Siddharth Rao',
    phone: '+91 99887 76655',
    email: 'sid@woodfire.co',
    city: 'Hyderabad, Jubilee Hills',
    platform_is_active: false,
    plan: 'pro',
    subscription_status: 'pending',
    tables_count: 10,
    active_tables_now: 0,
    total_orders: 0,
    total_gmv: 0.0,
    commission_rate: 5.0,
    created_at: '2026-10-25T14:20:00Z',
    status: 'pending_approval',
  },
  {
    id: 'cafe_05',
    name: 'The Waffle & Crepe Co.',
    slug: 'waffle-crepe-co',
    owner_name: 'Ananya Roy',
    phone: '+91 98450 11223',
    email: 'ananya@waffleco.com',
    city: 'Pune, Koregaon Park',
    platform_is_active: false,
    plan: 'free',
    subscription_status: 'pending',
    tables_count: 5,
    active_tables_now: 0,
    total_orders: 0,
    total_gmv: 0.0,
    commission_rate: 5.0,
    created_at: '2026-10-26T08:00:00Z',
    status: 'pending_approval',
  },
];

export const initialFoods = [
  {
    id: 'food_1',
    name: 'Classic Veg Burger',
    category: 'Burgers',
    cafe_name: 'The Good Food House',
    price: 149.0,
    is_veg: true,
    is_available: true,
    status: 'approved',
    image_url: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=400&auto=format&fit=crop&q=80',
    orders_count: 38,
  },
  {
    id: 'food_2',
    name: 'Farmhouse Special Pizza (10")',
    category: 'Pizzas',
    cafe_name: 'The Good Food House',
    price: 389.0,
    is_veg: true,
    is_available: true,
    status: 'approved',
    image_url: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=400&auto=format&fit=crop&q=80',
    orders_count: 24,
  },
  {
    id: 'food_3',
    name: 'Paneer Tikka Roll',
    category: 'Rolls & Wraps',
    cafe_name: 'The Good Food House',
    price: 189.0,
    is_veg: true,
    is_available: true,
    status: 'approved',
    image_url: 'https://images.unsplash.com/photo-1626777552726-4a6b54c97e46?w=400&auto=format&fit=crop&q=80',
    orders_count: 21,
  },
  {
    id: 'food_4',
    name: 'Masala Chai (Kullad)',
    category: 'Beverages',
    cafe_name: 'Chai & Samosa Junction',
    price: 49.0,
    is_veg: true,
    is_available: true,
    status: 'approved',
    image_url: 'https://images.unsplash.com/photo-1576092768241-dec231879fc3?w=400&auto=format&fit=crop&q=80',
    orders_count: 56,
  },
  {
    id: 'food_5',
    name: 'Truffle Mushroom Risotto',
    category: 'Continental',
    cafe_name: 'Blue Lagoon Bistro',
    price: 495.0,
    is_veg: true,
    is_available: true,
    status: 'pending_approval',
    image_url: 'https://images.unsplash.com/photo-1633964913295-ceb43826e7c9?w=400&auto=format&fit=crop&q=80',
    orders_count: 0,
  },
  {
    id: 'food_6',
    name: 'Crispy Peri Peri Fries',
    category: 'Appetizers',
    cafe_name: 'The Good Food House',
    price: 119.0,
    is_veg: true,
    is_available: true,
    status: 'approved',
    image_url: 'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?w=400&auto=format&fit=crop&q=80',
    orders_count: 42,
  },
];

export const initialOrders = [
  {
    id: 'ord_101',
    order_no: '#D_101',
    cafe_name: 'The Good Food House',
    table_number: '4',
    customer_name: 'Aakash G.',
    customer_phone: '+91 98765 43210',
    items_summary: '2× Classic Veg Burger, 2× Masala Chai',
    items_count: 4,
    total_amount: 497.0,
    payment_method: 'UPI QR',
    payment_status: 'unpaid',
    order_status: 'new',
    created_at: new Date(Date.now() - 4 * 60000).toISOString(),
  },
  {
    id: 'ord_102',
    order_no: '#D_102',
    cafe_name: 'The Good Food House',
    table_number: '2',
    customer_name: 'Priya Verma',
    customer_phone: '+91 98223 11223',
    items_summary: '1× Paneer Tikka Roll, 1× Cold Coffee',
    items_count: 2,
    total_amount: 349.0,
    payment_method: 'UPI QR',
    payment_status: 'paid',
    order_status: 'preparing',
    created_at: new Date(Date.now() - 14 * 60000).toISOString(),
  },
  {
    id: 'ord_103',
    order_no: '#D_103',
    cafe_name: 'The Good Food House',
    table_number: '6',
    customer_name: 'Rohit Mehta',
    customer_phone: '+91 91234 56789',
    items_summary: '1× Farmhouse Special Pizza, 1× Loaded Nachos',
    items_count: 2,
    total_amount: 689.0,
    payment_method: 'UPI (UTR: 429188291044)',
    payment_status: 'submitted',
    order_status: 'ready',
    created_at: new Date(Date.now() - 22 * 60000).toISOString(),
  },
  {
    id: 'ord_104',
    order_no: '#D_104',
    cafe_name: 'The Good Food House',
    table_number: '1',
    customer_name: 'Ananya Roy',
    customer_phone: '+91 98450 11223',
    items_summary: '1× Crispy Veg Dimsums, 1× Iced Lemon Mint Tea',
    items_count: 2,
    total_amount: 279.0,
    payment_method: 'Cash at Counter',
    payment_status: 'unpaid',
    order_status: 'served',
    created_at: new Date(Date.now() - 35 * 60000).toISOString(),
  },
  {
    id: 'ord_105',
    order_no: '#D_105',
    cafe_name: 'Blue Lagoon Bistro',
    table_number: '5',
    customer_name: 'Vikram Rao',
    customer_phone: '+91 97112 33445',
    items_summary: '2× Truffle Mushroom Risotto, 2× Mojito',
    items_count: 4,
    total_amount: 1240.0,
    payment_method: 'UPI QR',
    payment_status: 'paid',
    order_status: 'preparing',
    created_at: new Date(Date.now() - 8 * 60000).toISOString(),
  },
];

export const initialCategories = [
  { id: 'cat_1', name: 'Burgers', icon: '🍔', itemCount: 14, status: 'active' },
  { id: 'cat_2', name: 'Pizzas', icon: '🍕', itemCount: 18, status: 'active' },
  { id: 'cat_3', name: 'Rolls & Wraps', icon: '🌯', itemCount: 12, status: 'active' },
  { id: 'cat_4', name: 'Beverages & Shakes', icon: '🥤', itemCount: 22, status: 'active' },
  { id: 'cat_5', name: 'Appetizers & Fries', icon: '🍟', itemCount: 16, status: 'active' },
  { id: 'cat_6', name: 'Desserts', icon: '🍰', itemCount: 9, status: 'active' },
  { id: 'cat_7', name: 'Continental Mains', icon: '🍲', itemCount: 15, status: 'active' },
];

export const initialTableCalls = [
  {
    id: 'call_1',
    cafe_name: 'The Good Food House',
    table_number: '4',
    reason: 'water',
    note: 'Cold water bottle please',
    status: 'open',
    created_at: new Date(Date.now() - 2 * 60000).toISOString(),
  },
  {
    id: 'call_2',
    cafe_name: 'The Good Food House',
    table_number: '6',
    reason: 'bill',
    note: 'Settle bill via UPI QR',
    status: 'acknowledged',
    handled_by: 'Rahul',
    created_at: new Date(Date.now() - 5 * 60000).toISOString(),
  },
  {
    id: 'call_3',
    cafe_name: 'Blue Lagoon Bistro',
    table_number: '3',
    reason: 'waiter',
    note: 'Need extra cutlery & napkins',
    status: 'open',
    created_at: new Date(Date.now() - 8 * 60000).toISOString(),
  },
];

export const initialCustomers = [
  {
    id: 'cust_01',
    name: 'Aakash Gupta',
    phone: '+91 98765 43210',
    email: 'aakash.g@gmail.com',
    city: 'Bengaluru',
    total_orders: 12,
    total_spent: 3420.0,
    last_order_at: '2 hours ago',
    tier: 'Regular',
    status: 'active',
  },
  {
    id: 'cust_02',
    name: 'Priya Verma',
    phone: '+91 98223 11223',
    email: 'priya.v@yahoo.com',
    city: 'Bengaluru',
    total_orders: 8,
    total_spent: 2150.0,
    last_order_at: 'Yesterday',
    tier: 'Regular',
    status: 'active',
  },
  {
    id: 'cust_03',
    name: 'Rohit Mehta',
    phone: '+91 91234 56789',
    email: 'rohit.mehta@outlook.com',
    city: 'Mumbai',
    total_orders: 19,
    total_spent: 6890.0,
    last_order_at: '30 mins ago',
    tier: 'VIP Gold',
    status: 'active',
  },
  {
    id: 'cust_04',
    name: 'Ananya Roy',
    phone: '+91 98450 11223',
    email: 'ananya.roy@gmail.com',
    city: 'Pune',
    total_orders: 5,
    total_spent: 1390.0,
    last_order_at: '3 days ago',
    tier: 'Regular',
    status: 'active',
  },
  {
    id: 'cust_05',
    name: 'Siddharth Rao',
    phone: '+91 99887 76655',
    email: 'sid.rao@gmail.com',
    city: 'Hyderabad',
    total_orders: 24,
    total_spent: 9800.0,
    last_order_at: '1 day ago',
    tier: 'VIP Gold',
    status: 'active',
  },
  {
    id: 'cust_06',
    name: 'Sneha Kulkarni',
    phone: '+91 98901 23456',
    email: 'sneha.k@hotmail.com',
    city: 'Mumbai',
    total_orders: 2,
    total_spent: 450.0,
    last_order_at: '2 weeks ago',
    tier: 'New',
    status: 'inactive',
  },
];

// In-Memory state management for instantaneous client updates
let mockOverviewState = { ...initialAdminOverview };
let mockRestaurantsState = [...initialRestaurants];
let mockFoodsState = [...initialFoods];
let mockOrdersState = [...initialOrders];
let mockCategoriesState = [...initialCategories];
let mockCustomersState = [...initialCustomers];
let mockTableCallsState = [...initialTableCalls];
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

  // Overview / Operations Command
  async getOverview() {
    try {
      const rawBase = env.NEXT_PUBLIC_API_BASE_URL || '';
      const res = await fetch(`${rawBase}/v1/platform/analytics/overview`, {
        headers: { 'ngrok-skip-browser-warning': 'true' },
      });
      if (res.ok) {
        const data = await res.json();
        return {
          ...mockOverviewState,
          gross_revenue: (data.total_gmv_paise ?? 14850000) / 100,
          total_restaurants: data.total_cafes ?? 18,
          total_orders: data.total_orders ?? 348,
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
      const res = await fetch(`${rawBase}/v1/platform/cafes?limit=100`, {
        headers: { 'ngrok-skip-browser-warning': 'true' },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.items?.length) {
          return data.items.map((item) => ({
            id: item.id,
            name: item.name,
            slug: item.slug,
            owner_name: 'Cafe Owner',
            phone: '+91 98000 00000',
            email: `${item.slug}@cafe.com`,
            city: 'Main City',
            platform_is_active: item.platform_is_active ?? true,
            plan: item.plan ?? 'free',
            subscription_status: item.subscription_status ?? 'active',
            tables_count: 8,
            active_tables_now: 4,
            total_orders: item.total_orders ?? 0,
            total_gmv: (item.total_gmv_paise ?? 0) / 100,
            commission_rate: 5.0,
            created_at: item.created_at || new Date().toISOString(),
            status: item.platform_is_active ? 'approved' : 'suspended',
          }));
        }
      }
    } catch {
      // Fallback
    }
    return [...mockRestaurantsState];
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
    try {
      const rawBase = env.NEXT_PUBLIC_API_BASE_URL || '';
      await fetch(`${rawBase}/v1/platform/cafes/${cafeId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform_is_active: newStatus }),
      });
    } catch {
      // ignore
    }
    return mockRestaurantsState.find((r) => r.id === cafeId);
  },

  async updateRestaurantPlan(cafeId, plan) {
    mockRestaurantsState = mockRestaurantsState.map((r) =>
      r.id === cafeId ? { ...r, plan } : r
    );
    try {
      const rawBase = env.NEXT_PUBLIC_API_BASE_URL || '';
      await fetch(`${rawBase}/v1/platform/cafes/${cafeId}/plan`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan }),
      });
    } catch {
      // ignore
    }
    return mockRestaurantsState.find((r) => r.id === cafeId);
  },

  async approveRestaurant(cafeId) {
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

  async addFood(food) {
    const newFood = {
      id: `food_${Date.now()}`,
      orders_count: 0,
      status: 'approved',
      is_available: true,
      ...food,
    };
    mockFoodsState = [newFood, ...mockFoodsState];
    return newFood;
  },

  async deleteFood(foodId) {
    mockFoodsState = mockFoodsState.filter((f) => f.id !== foodId);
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

  async markOrderPaid(orderId) {
    mockOrdersState = mockOrdersState.map((o) =>
      o.id === orderId ? { ...o, payment_status: 'paid' } : o
    );
    return mockOrdersState.find((o) => o.id === orderId);
  },

  async updateOrderStatus(orderId, newStatus) {
    mockOrdersState = mockOrdersState.map((o) =>
      o.id === orderId ? { ...o, order_status: newStatus } : o
    );
    return mockOrdersState.find((o) => o.id === orderId);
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
