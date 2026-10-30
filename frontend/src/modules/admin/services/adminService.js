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
    tagline: 'Artisan Bistro & Handcrafted Sourdough',
    owner_name: 'Aakash Sharma',
    phone: '+91 98765 43210',
    email: 'owner@goodfood.com',
    city: 'Bengaluru',
    address: '12, 100ft Road, Indiranagar, Bengaluru - 560038',
    fssai_no: '11223344556677',
    gstin: '29ABCDE1234F1Z5',
    upi_id: 'goodfoodhouse@icici',
    bank_name: 'HDFC Bank (A/C: 501002341928, IFSC: HDFC0001234)',
    opening_time: '10:00 AM',
    closing_time: '11:30 PM',
    cuisine: 'North Indian, Continental, Burgers, Coffee',
    rating: 4.8,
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
    tables: [
      { id: 1, name: 'Table 1', capacity: 2, status: 'occupied', qr_url: 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=https://order.cafeai.com/t1' },
      { id: 2, name: 'Table 2', capacity: 4, status: 'occupied', qr_url: 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=https://order.cafeai.com/t2' },
      { id: 3, name: 'Table 3', capacity: 4, status: 'free', qr_url: 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=https://order.cafeai.com/t3' },
      { id: 4, name: 'Table 4', capacity: 6, status: 'occupied', qr_url: 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=https://order.cafeai.com/t4' },
      { id: 5, name: 'Table 5', capacity: 2, status: 'free', qr_url: 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=https://order.cafeai.com/t5' },
      { id: 6, name: 'Table 6', capacity: 4, status: 'occupied', qr_url: 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=https://order.cafeai.com/t6' },
      { id: 7, name: 'Table 7', capacity: 4, status: 'free', qr_url: 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=https://order.cafeai.com/t7' },
      { id: 8, name: 'Table 8', capacity: 8, status: 'free', qr_url: 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=https://order.cafeai.com/t8' },
    ],
    staff: [
      { id: 's1', name: 'Rahul Sharma', role: 'Head Waiter', phone: '+91 98765 11111' },
      { id: 's2', name: 'Chef Sanjeev', role: 'Head Chef (KDS)', phone: '+91 98765 22222' },
      { id: 's3', name: 'Deepak V.', role: 'Cashier', phone: '+91 98765 33333' },
    ],
  },
  {
    id: 'cafe_02',
    name: 'Blue Lagoon Bistro',
    slug: 'blue-lagoon-bistro',
    tagline: 'Mediterranean Dining & Craft Mocktails',
    owner_name: 'Vikram Malhotra',
    phone: '+91 98223 44556',
    email: 'vikram@bluelagoon.in',
    city: 'Mumbai',
    address: '45, Hill Road, Bandra West, Mumbai - 400050',
    fssai_no: '11445566778899',
    gstin: '27AABCB9876E1Z2',
    upi_id: 'bluelagoon@kotak',
    bank_name: 'Kotak Mahindra (A/C: 4410293819, IFSC: KKBK0000456)',
    opening_time: '11:00 AM',
    closing_time: '12:00 AM',
    cuisine: 'Mediterranean, Italian, Seafood, Desserts',
    rating: 4.9,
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
    tables: [
      { id: 1, name: 'Table 1', capacity: 2, status: 'occupied' },
      { id: 2, name: 'Table 2', capacity: 4, status: 'free' },
      { id: 3, name: 'Table 3', capacity: 4, status: 'occupied' },
      { id: 4, name: 'Table 4', capacity: 6, status: 'occupied' },
      { id: 5, name: 'Table 5', capacity: 4, status: 'occupied' },
    ],
    staff: [
      { id: 's4', name: 'Arjun K.', role: 'General Manager', phone: '+91 98223 99999' },
    ],
  },
  {
    id: 'cafe_03',
    name: 'Chai & Samosa Junction',
    slug: 'chai-samosa-junction',
    tagline: 'Desi Street Treats & Kullad Chai',
    owner_name: 'Ramesh Patel',
    phone: '+91 97112 33445',
    email: 'ramesh@chaijunction.com',
    city: 'Delhi',
    address: 'Shop 4, Block M, Connaught Place, New Delhi - 110001',
    fssai_no: '11556677889900',
    gstin: '07AAACR1234C1Z1',
    upi_id: 'chaijunction@paytm',
    bank_name: 'State Bank of India (A/C: 20192837465, IFSC: SBIN0000691)',
    opening_time: '08:00 AM',
    closing_time: '10:00 PM',
    cuisine: 'Chaat, Snacks, Tea, Street Food',
    rating: 4.6,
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
    tables: [
      { id: 1, name: 'Table 1', capacity: 2, status: 'free' },
      { id: 2, name: 'Table 2', capacity: 4, status: 'occupied' },
    ],
    staff: [],
  },
  {
    id: 'cafe_04',
    name: 'Woodfire Artisan Pizza',
    slug: 'woodfire-artisan-pizza',
    tagline: 'Napoli Style Sourdough Crust & Craft Cheeses',
    owner_name: 'Siddharth Rao',
    phone: '+91 99887 76655',
    email: 'sid@woodfire.co',
    city: 'Hyderabad',
    address: 'Plot 72, Road No 36, Jubilee Hills, Hyderabad - 500033',
    fssai_no: '11998877665544',
    gstin: '36AABCS4321A1Z8',
    upi_id: 'woodfire@axis',
    bank_name: 'Axis Bank (A/C: 918020048192, IFSC: UTIB0000123)',
    opening_time: '12:00 PM',
    closing_time: '11:00 PM',
    cuisine: 'Italian, Pizza, Garlic Breads, Shakes',
    rating: 4.7,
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
    tables: [],
    staff: [],
  },
  {
    id: 'cafe_05',
    name: 'The Waffle & Crepe Co.',
    slug: 'waffle-crepe-co',
    tagline: 'Belgian Waffles & French Crepes',
    owner_name: 'Ananya Roy',
    phone: '+91 98450 11223',
    email: 'ananya@waffleco.com',
    city: 'Pune',
    address: 'Shop 8, Lane 7, Koregaon Park, Pune - 411001',
    fssai_no: '11887766554433',
    gstin: '27AABCW5678B1Z4',
    upi_id: 'waffleco@okhdfcbank',
    bank_name: 'HDFC Bank (A/C: 501009988776, IFSC: HDFC0000052)',
    opening_time: '11:00 AM',
    closing_time: '11:30 PM',
    cuisine: 'Desserts, Waffles, Ice Creams, Shakes',
    rating: 4.9,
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
    tables: [],
    staff: [],
  },
];

export const initialFoods = [
  {
    id: 'food_1',
    name: 'Classic Veg Burger',
    description: 'Crisp seasoned vegetable patty loaded with English cheddar, crisp lettuce, farm tomatoes and in-house smoky mayo.',
    category: 'Burgers',
    cafe_id: 'cafe_01',
    cafe_name: 'The Good Food House',
    price: 149.0,
    cost_price: 65.0,
    is_veg: true,
    prep_time_mins: 12,
    spice_level: 'Mild',
    is_available: true,
    status: 'approved',
    image_url: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=400&auto=format&fit=crop&q=80',
    orders_count: 38,
    badges: ['Best Seller', 'Chef Recommended'],
  },
  {
    id: 'food_2',
    name: 'Farmhouse Special Pizza (10")',
    description: 'Fresh hand-tossed crust smeared with san marzano tomato gravy, mozzarella, bell peppers, golden corn, and olives.',
    category: 'Pizzas',
    cafe_id: 'cafe_01',
    cafe_name: 'The Good Food House',
    price: 389.0,
    cost_price: 160.0,
    is_veg: true,
    prep_time_mins: 18,
    spice_level: 'Medium',
    is_available: true,
    status: 'approved',
    image_url: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=400&auto=format&fit=crop&q=80',
    orders_count: 24,
    badges: ['Top Rated'],
  },
  {
    id: 'food_3',
    name: 'Paneer Tikka Roll',
    description: 'Clay-oven charred cottage cheese cubes folded into butter laccha paratha with mint glaze and pickled onions.',
    category: 'Rolls & Wraps',
    cafe_id: 'cafe_01',
    cafe_name: 'The Good Food House',
    price: 189.0,
    cost_price: 80.0,
    is_veg: true,
    prep_time_mins: 14,
    spice_level: 'Spicy',
    is_available: true,
    status: 'approved',
    image_url: 'https://images.unsplash.com/photo-1626777552726-4a6b54c97e46?w=400&auto=format&fit=crop&q=80',
    orders_count: 21,
    badges: ['Spicy Favorite'],
  },
  {
    id: 'food_4',
    name: 'Masala Chai (Kullad)',
    description: 'Brewed with whole crushed green cardamom, ginger, cloves and full-cream milk in earthen clay kullad.',
    category: 'Beverages & Shakes',
    cafe_id: 'cafe_03',
    cafe_name: 'Chai & Samosa Junction',
    price: 49.0,
    cost_price: 15.0,
    is_veg: true,
    prep_time_mins: 5,
    spice_level: 'Mild',
    is_available: true,
    status: 'approved',
    image_url: 'https://images.unsplash.com/photo-1576092768241-dec231879fc3?w=400&auto=format&fit=crop&q=80',
    orders_count: 56,
    badges: ['All-Time Classic'],
  },
  {
    id: 'food_5',
    name: 'Truffle Mushroom Risotto',
    description: 'Arborio rice cooked slow with wild porcini broth, parmesan foam and drizzled with white truffle oil.',
    category: 'Continental Mains',
    cafe_id: 'cafe_02',
    cafe_name: 'Blue Lagoon Bistro',
    price: 495.0,
    cost_price: 210.0,
    is_veg: true,
    prep_time_mins: 22,
    spice_level: 'Mild',
    is_available: true,
    status: 'pending_approval',
    image_url: 'https://images.unsplash.com/photo-1633964913295-ceb43826e7c9?w=400&auto=format&fit=crop&q=80',
    orders_count: 0,
    badges: ['New Recipe'],
  },
  {
    id: 'food_6',
    name: 'Crispy Peri Peri Fries',
    description: 'Double-fried hand cut potatoes tossed in spicy tangy peri peri rub served with garlic aioli dip.',
    category: 'Appetizers & Fries',
    cafe_id: 'cafe_01',
    cafe_name: 'The Good Food House',
    price: 119.0,
    cost_price: 40.0,
    is_veg: true,
    prep_time_mins: 8,
    spice_level: 'Medium',
    is_available: true,
    status: 'approved',
    image_url: 'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?w=400&auto=format&fit=crop&q=80',
    orders_count: 42,
    badges: ['Quick Snack'],
  },
];

export const initialOrders = [
  {
    id: 'ord_101',
    order_no: '#D_101',
    cafe_name: 'The Good Food House',
    cafe_id: 'cafe_01',
    table_number: '4',
    customer_name: 'Aakash G.',
    customer_phone: '+91 98765 43210',
    items_summary: '2× Classic Veg Burger, 2× Masala Chai',
    items: [
      { name: 'Classic Veg Burger', quantity: 2, price: 149.0, options: 'Extra Cheddar Cheese' },
      { name: 'Masala Chai (Kullad)', quantity: 2, price: 49.0, options: 'Less Sugar' },
    ],
    subtotal: 473.33,
    tax: 23.67,
    discount: 0,
    total_amount: 497.0,
    payment_method: 'UPI QR',
    payment_status: 'unpaid',
    order_status: 'new',
    notes: 'Crispy patty, extra mayo please',
    created_at: new Date(Date.now() - 4 * 60000).toISOString(),
  },
  {
    id: 'ord_102',
    order_no: '#D_102',
    cafe_name: 'The Good Food House',
    cafe_id: 'cafe_01',
    table_number: '2',
    customer_name: 'Priya Verma',
    customer_phone: '+91 98223 11223',
    items_summary: '1× Paneer Tikka Roll, 1× Cold Coffee',
    items: [
      { name: 'Paneer Tikka Roll', quantity: 1, price: 189.0, options: 'Spicy mint chutney' },
      { name: 'Cold Coffee with Ice Cream', quantity: 1, price: 160.0, options: 'Vanilla scoop' },
    ],
    subtotal: 332.38,
    tax: 16.62,
    discount: 0,
    total_amount: 349.0,
    payment_method: 'UPI QR',
    payment_status: 'paid',
    order_status: 'preparing',
    notes: '',
    created_at: new Date(Date.now() - 14 * 60000).toISOString(),
  },
  {
    id: 'ord_103',
    order_no: '#D_103',
    cafe_name: 'The Good Food House',
    cafe_id: 'cafe_01',
    table_number: '6',
    customer_name: 'Rohit Mehta',
    customer_phone: '+91 91234 56789',
    items_summary: '1× Farmhouse Special Pizza, 1× Loaded Nachos',
    items: [
      { name: 'Farmhouse Special Pizza (10")', quantity: 1, price: 389.0, options: 'Extra Mozzarella' },
      { name: 'Loaded Nachos Supreme', quantity: 1, price: 300.0, options: 'Jalapeno dip on side' },
    ],
    subtotal: 656.19,
    tax: 32.81,
    discount: 0,
    total_amount: 689.0,
    payment_method: 'UPI (UTR: 429188291044)',
    utr_number: '429188291044',
    payment_status: 'submitted',
    order_status: 'ready',
    notes: 'Crispy thin crust',
    created_at: new Date(Date.now() - 22 * 60000).toISOString(),
  },
  {
    id: 'ord_104',
    order_no: '#D_104',
    cafe_name: 'The Good Food House',
    cafe_id: 'cafe_01',
    table_number: '1',
    customer_name: 'Ananya Roy',
    customer_phone: '+91 98450 11223',
    items_summary: '1× Crispy Veg Dimsums, 1× Iced Lemon Mint Tea',
    items: [
      { name: 'Crispy Veg Dimsums (6 pcs)', quantity: 1, price: 189.0, options: 'Schezwan dip' },
      { name: 'Iced Lemon Mint Tea', quantity: 1, price: 90.0, options: 'Extra ice' },
    ],
    subtotal: 265.71,
    tax: 13.29,
    discount: 0,
    total_amount: 279.0,
    payment_method: 'Cash at Counter',
    payment_status: 'unpaid',
    order_status: 'served',
    notes: '',
    created_at: new Date(Date.now() - 35 * 60000).toISOString(),
  },
  {
    id: 'ord_105',
    order_no: '#D_105',
    cafe_name: 'Blue Lagoon Bistro',
    cafe_id: 'cafe_02',
    table_number: '5',
    customer_name: 'Vikram Rao',
    customer_phone: '+91 97112 33445',
    items_summary: '2× Truffle Mushroom Risotto, 2× Mojito',
    items: [
      { name: 'Truffle Mushroom Risotto', quantity: 2, price: 495.0, options: 'Extra Parmesan' },
      { name: 'Virgin Mint Mojito', quantity: 2, price: 125.0, options: 'Less ice' },
    ],
    subtotal: 1180.95,
    tax: 59.05,
    discount: 0,
    total_amount: 1240.0,
    payment_method: 'UPI QR',
    payment_status: 'paid',
    order_status: 'preparing',
    notes: '',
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

export const initialPlans = [
  {
    id: 'plan_free',
    name: 'Starter Free',
    tagline: 'Ideal for small cafes, chai stalls & quick popups',
    price_monthly: 0,
    price_annual: 0,
    max_tables: 6,
    ai_waiter_enabled: false,
    kds_screens: 1,
    commission_rate: 6.0,
    features: ['Up to 6 QR Tables', 'Basic Digital Menu', '1 Kitchen KDS Screen', 'Daily Sales Report'],
    cafes_count: 2,
    badge: 'FREE TIER',
  },
  {
    id: 'plan_pro',
    name: 'Growth Pro',
    tagline: 'Best for busy casual dining, bistros & gastro-pubs',
    price_monthly: 2499,
    price_annual: 24990,
    max_tables: 15,
    ai_waiter_enabled: true,
    kds_screens: 3,
    commission_rate: 5.0,
    features: ['Up to 15 QR Tables', 'Full AI Waiter Assistant', 'Dynamic Upsell Prompts', '3 Kitchen KDS Stations', 'Real-time Table Call Bells', '5% Platform Take-Rate'],
    cafes_count: 12,
    badge: 'MOST POPULAR',
  },
  {
    id: 'plan_enterprise',
    name: 'Omni Enterprise',
    tagline: 'For multi-floor fine dine, luxury bars & chains',
    price_monthly: 5999,
    price_annual: 59990,
    max_tables: 50,
    ai_waiter_enabled: true,
    kds_screens: 8,
    commission_rate: 4.0,
    features: ['Up to 50 QR Tables', 'Custom AI Waiter Model', 'Multi-Floor Floor Plan Layouts', '8 Kitchen KDS Screens', 'Dedicated Account Manager', 'Lowest 4% Commission'],
    cafes_count: 4,
    badge: 'MAX SCALE',
  },
];

export const initialAddons = [
  { id: 'add_1', name: 'Extra Cheddar Cheese Slice', category: 'Burgers & Pizzas', price: 40.0, is_veg: true, in_stock: true },
  { id: 'add_2', name: 'Signature Garlic Mayo Dip', category: 'Appetizers & Fries', price: 25.0, is_veg: true, in_stock: true },
  { id: 'add_3', name: 'Peri Peri Spice Shaker Dust', category: 'Appetizers & Fries', price: 15.0, is_veg: true, in_stock: true },
  { id: 'add_4', name: 'French Vanilla Whipped Cream', category: 'Beverages & Shakes', price: 35.0, is_veg: true, in_stock: true },
  { id: 'add_5', name: 'Sourdough Stuffed Crust Upgrade', category: 'Pizzas', price: 60.0, is_veg: true, in_stock: true },
  { id: 'add_6', name: 'Jalapeno Cheesy Dip', category: 'Appetizers & Fries', price: 30.0, is_veg: true, in_stock: true },
  { id: 'add_7', name: 'Extra Mozzarella Melt', category: 'Pizzas', price: 55.0, is_veg: true, in_stock: true },
];

export const initialAiLogs = [
  {
    id: 'ai_1',
    cafe_name: 'The Good Food House',
    table_number: '4',
    customer_query: 'Suggest a light vegetarian snack for 2 people with hot drinks',
    ai_response: 'I recommend our Crispy Peri Peri Fries paired with 2 Kullad Masala Chais! It is crunchy, medium-spiced and comforting.',
    items_recommended: ['Crispy Peri Peri Fries', 'Masala Chai (Kullad)'],
    converted_to_order: true,
    upsell_amount: 217.0,
    timestamp: '12 mins ago',
  },
  {
    id: 'ai_2',
    cafe_name: 'The Good Food House',
    table_number: '2',
    customer_query: 'Is the Paneer Tikka Roll very spicy?',
    ai_response: 'Our Paneer Tikka Roll has a medium spice kick from our signature clay-oven mint glaze. You can also ask our chef for mild spice during checkout!',
    items_recommended: ['Paneer Tikka Roll', 'Cold Coffee with Ice Cream'],
    converted_to_order: true,
    upsell_amount: 349.0,
    timestamp: '24 mins ago',
  },
  {
    id: 'ai_3',
    cafe_name: 'Blue Lagoon Bistro',
    table_number: '5',
    customer_query: 'Which pasta or risotto has zero mushrooms?',
    ai_response: 'Our Mediterranean Pesto Penne is completely mushroom-free and cooked with fresh basil pesto, sundried tomatoes and pine nuts.',
    items_recommended: ['Mediterranean Pesto Penne', 'Virgin Mint Mojito'],
    converted_to_order: false,
    upsell_amount: 0.0,
    timestamp: '45 mins ago',
  },
  {
    id: 'ai_4',
    cafe_name: 'The Good Food House',
    table_number: '6',
    customer_query: 'What goes best with Farmhouse Special Pizza?',
    ai_response: 'Our Loaded Nachos Supreme with jalapeno dip pairs exceptionally well with the 10" Farmhouse Pizza for sharing!',
    items_recommended: ['Loaded Nachos Supreme'],
    converted_to_order: true,
    upsell_amount: 300.0,
    timestamp: '1 hour ago',
  },
];

export const initialSettlements = [
  {
    id: 'stl_01',
    cafe_id: 'cafe_01',
    cafe_name: 'The Good Food House',
    period: 'Oct 15 - Oct 21, 2026',
    gross_gmv: 48500.0,
    commission_paise: 2425.0,
    gateway_fee: 970.0,
    net_payable: 45105.0,
    status: 'pending',
    utr: '',
    payout_date: 'Expected Oct 28, 2026',
  },
  {
    id: 'stl_02',
    cafe_id: 'cafe_02',
    cafe_name: 'Blue Lagoon Bistro',
    period: 'Oct 15 - Oct 21, 2026',
    gross_gmv: 72400.0,
    commission_paise: 3620.0,
    gateway_fee: 1448.0,
    net_payable: 67332.0,
    status: 'settled',
    utr: 'UTR983210492819',
    payout_date: 'Paid Oct 23, 2026',
  },
  {
    id: 'stl_03',
    cafe_id: 'cafe_03',
    cafe_name: 'Chai & Samosa Junction',
    period: 'Oct 15 - Oct 21, 2026',
    gross_gmv: 14200.0,
    commission_paise: 852.0,
    gateway_fee: 284.0,
    net_payable: 13064.0,
    status: 'settled',
    utr: 'UTR771928301928',
    payout_date: 'Paid Oct 23, 2026',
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
    dietary_preference: 'Veg Only',
    favorite_dish: 'Classic Veg Burger',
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
    dietary_preference: 'No Preference',
    favorite_dish: 'Paneer Tikka Roll',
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
    dietary_preference: 'Veg Only',
    favorite_dish: 'Farmhouse Special Pizza',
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
    dietary_preference: 'Jain Food',
    favorite_dish: 'Belgian Waffle',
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
    dietary_preference: 'Non-Veg',
    favorite_dish: 'Woodfire Artisan Pizza',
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
    dietary_preference: 'No Preference',
    favorite_dish: 'Masala Chai',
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
        if (Array.isArray(data) && data.length > 0) {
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
