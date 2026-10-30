export const mockCafe = {
  id: "cafe_demo_01",
  name: "The Good Food House",
  phone: "+91 98765 43210",
  address: "Shop 14, High Street Avenue, Indiranagar, Bengaluru",
  is_accepting_orders: true,
  payment_mode: "pay_after",
  upi_id: "goodfoodhouse@okhdfcbank",
  auto_expire_unpaid_minutes: 20,
  upsell_level: "normal",
  tax_config: {
    gst_enabled: true,
    gst_rate_percent: 5,
    is_composition_scheme: false,
    service_charge_percent: 0,
    gstin: "29ABCDE1234F1Z5"
  }
};
export const mockOverview = {
  gross_sales_paise: 0,
  orders: 0,
  collected_paise: 0,
  outstanding_paise: 0,
  avg_order_value_paise: 0,
  avg_prep_minutes: 0,
  cancelled: 0,
  active: {
    new: 0,
    preparing: 0,
    ready: 0,
    served: 0,
    awaiting_payment: 0
  },
  payments_to_verify: 0,
  open_calls: 0
};
export const mockBoard = {
  as_of_seq: 1,
  orders: [],
};
export const mockCalls = [];
export const mockMenu = {
  categories: [
    { id: "cat_1", name: "Burgers & Wraps", sort_order: 1, is_active: true },
    { id: "cat_2", name: "Chaat & Street Specials", sort_order: 2, is_active: true },
    { id: "cat_3", name: "Artisan Pizzas", sort_order: 3, is_active: true },
    { id: "cat_4", name: "Beverages & Shakes", sort_order: 4, is_active: true },
    { id: "cat_5", name: "Desserts", sort_order: 5, is_active: true }
  ],
  items: [
    {
      id: "dish_1",
      name: "Classic Veg Burger",
      category: "Burgers & Wraps",
      description: "Crisp vegetable patty with garden fresh lettuce, vine tomatoes, and signature herb mayo.",
      price_paise: 14900,
      is_available: true,
      is_promoted: true,
      dietary_tags: ["veg"],
      allergens: { contains: ["gluten", "dairy"], is_verified: true, verified_by: "Head Chef" },
      add_ons: [{ id: "ao_1", name: "Extra Cheddar Cheese", price_paise: 3e3 }],
      image_url: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=600&auto=format&fit=crop&q=80",
      status: "published"
    },
    {
      id: "dish_2",
      name: "Paneer Tikka Roll",
      category: "Burgers & Wraps",
      description: "Char-grilled cottage cheese cubes wrapped in flaky parotta with laccha onion and mint chutney.",
      price_paise: 22e3,
      is_available: true,
      is_promoted: false,
      dietary_tags: ["veg"],
      allergens: { contains: ["dairy", "gluten"], is_verified: true, verified_by: "Head Chef" },
      add_ons: [{ id: "ao_2", name: "Spicy Dip", price_paise: 2500 }],
      image_url: "https://images.unsplash.com/photo-1626777552726-4a6b54c97e46?w=600&auto=format&fit=crop&q=80",
      status: "published"
    },
    {
      id: "dish_3",
      name: "Mumbai Bhelpuri Bowl",
      category: "Chaat & Street Specials",
      description: "Golden puffed rice, sev, potatoes, onions tossed with tangy tamarind and fiery green chutneys.",
      price_paise: 12e3,
      is_available: true,
      is_promoted: true,
      dietary_tags: ["veg", "vegan"],
      allergens: { contains: ["peanuts"], is_verified: true, verified_by: "Staff" },
      add_ons: [],
      image_url: "https://images.unsplash.com/photo-1601050690597-df0568f70950?w=600&auto=format&fit=crop&q=80",
      status: "published"
    },
    {
      id: "dish_4",
      name: "Tandoori Soya Chaap",
      category: "Chaat & Street Specials",
      description: "Juicy soya chaap marinated in spiced curd and mustard oil, roasted to smoky perfection.",
      price_paise: 19900,
      is_available: true,
      is_promoted: false,
      dietary_tags: ["veg"],
      allergens: { contains: ["soy", "dairy"], is_verified: true, verified_by: "Staff" },
      add_ons: [],
      image_url: "https://images.unsplash.com/photo-1599488615731-7e5c2823ff28?w=600&auto=format&fit=crop&q=80",
      status: "published"
    }
  ],
  deals: [
    {
      id: "deal_1",
      code: "FIRST50",
      title: "Flat \u20B950 Off for New Diners",
      description: "Special welcome discount on tables above \u20B9300.",
      discount_type: "flat_paise",
      discount_value: 5e3,
      condition: { min_cart_total_paise: 3e4, required_item_ids: [] },
      is_active: true,
      valid_from: null,
      valid_until: null
    },
    {
      id: "deal_2",
      code: "BURGER20",
      title: "20% Off on Gourmet Combos",
      description: "Applicable during lunch hours 12 PM - 4 PM.",
      discount_type: "percentage",
      discount_value: 20,
      max_discount_paise: 12e3,
      condition: { min_cart_total_paise: 4e4, required_item_ids: [] },
      is_active: true,
      valid_from: null,
      valid_until: null
    }
  ]
};
export const mockTables = [
  { id: "tbl_1", cafe_id: "cafe_demo_01", number: "1", capacity: 2, is_active: true, qr_token: "demo_qr_tbl_1" },
  { id: "tbl_2", cafe_id: "cafe_demo_01", number: "2", capacity: 4, is_active: true, qr_token: "demo_qr_tbl_2" },
  { id: "tbl_3", cafe_id: "cafe_demo_01", number: "3", capacity: 4, is_active: true, qr_token: "demo_qr_tbl_3" },
  { id: "tbl_4", cafe_id: "cafe_demo_01", number: "4", capacity: 6, is_active: true, qr_token: "demo_qr_tbl_4" },
  { id: "tbl_5", cafe_id: "cafe_demo_01", number: "5", capacity: 2, is_active: true, qr_token: "demo_qr_tbl_5" },
  { id: "tbl_6", cafe_id: "cafe_demo_01", number: "6", capacity: 8, is_active: true, qr_token: "demo_qr_tbl_6" }
];
export const mockLiveTables = [
  { id: "tbl_1", number: "1", name: "Table 1", capacity: 4, is_active: true, qr_token: "tbl_1", state: "free", active_orders: 0, unpaid_paise: 0, open_calls: [], order_ids: [] },
  { id: "tbl_2", number: "2", name: "Table 2", capacity: 4, is_active: true, qr_token: "tbl_2", state: "free", active_orders: 0, unpaid_paise: 0, open_calls: [], order_ids: [] },
  { id: "tbl_3", number: "3", name: "Table 3", capacity: 4, is_active: true, qr_token: "tbl_3", state: "free", active_orders: 0, unpaid_paise: 0, open_calls: [], order_ids: [] },
  { id: "tbl_4", number: "4", name: "Table 4", capacity: 4, is_active: true, qr_token: "tbl_4", state: "free", active_orders: 0, unpaid_paise: 0, open_calls: [], order_ids: [] },
];
export const mockReport = {
  gross_sales_paise: 0,
  collected_paise: 0,
  outstanding_paise: 0,
  avg_order_value_paise: 0,
  discounts_paise: 0,
  orders: 0,
  avg_prep_minutes: 0,
  avg_order_to_ready_minutes: 0,
  daily: [],
  hourly: [],
  top_items: [],
  payment_methods: { upi_intent: 0, cash: 0, manual_upi: 0 },
  tables: [],
  status_counts: { completed: 0, served: 0, ready: 0, preparing: 0, new: 0 },
  truncated: false
};
export const mockCustomers = [];
export const mockStaff = [
  {
    id: "staff_1",
    name: "Aakash Sharma",
    email: "owner@goodfood.com",
    role: "owner",
    is_active: true
  },
  {
    id: "staff_2",
    name: "Rahul Cook",
    email: "kitchen@goodfood.com",
    role: "staff",
    is_active: true
  }
];
