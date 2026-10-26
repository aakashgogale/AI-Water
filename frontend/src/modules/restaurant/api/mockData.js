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
  gross_sales_paise: 485e4,
  orders: 48,
  collected_paise: 421e4,
  outstanding_paise: 64e3,
  avg_order_value_paise: 41200,
  avg_prep_minutes: 12.4,
  cancelled: 1,
  active: {
    new: 1,
    preparing: 1,
    ready: 1,
    served: 3,
    awaiting_payment: 0
  },
  payments_to_verify: 1,
  open_calls: 1
};
export const mockBoard = {
  as_of_seq: 1,
  orders: [
    {
      id: "ord_101",
      cafe_id: "cafe_demo_01",
      table_id: "tbl_4",
      table_number: "4",
      session_id: "sess_101",
      order_status: "new",
      payment_status: "unpaid",
      total_paise: 49700,
      subtotal_paise: 47333,
      discount_paise: 0,
      tax_paise: 2367,
      service_charge_paise: 0,
      created_at: new Date(Date.now() - 3 * 6e4).toISOString(),
      updated_at: new Date(Date.now() - 3 * 6e4).toISOString(),
      customer_name: "Aakash G.",
      customer_phone: "+91 98765 43210",
      items: [
        {
          item_id: "dish_1",
          name: "Classic Veg Burger",
          unit_price_paise: 14900,
          line_total_paise: 29800,
          quantity: 2,
          special_instructions: "Crispy patty, extra mayo",
          selected_add_ons: [{ id: "ao_1", name: "Extra Cheddar Cheese", price_paise: 3e3 }]
        },
        {
          item_id: "dish_4",
          name: "Masala Chai",
          unit_price_paise: 4900,
          line_total_paise: 9800,
          quantity: 2,
          special_instructions: "Less sugar",
          selected_add_ons: []
        }
      ],
      payments: [],
      status_history: [
        {
          status: "order:new",
          actor_type: "customer",
          actor_name: "Aakash G.",
          timestamp: new Date(Date.now() - 3 * 6e4).toISOString(),
          notes: "Order placed via Table 4 QR code"
        }
      ]
    },
    {
      id: "ord_102",
      cafe_id: "cafe_demo_01",
      table_id: "tbl_2",
      table_number: "2",
      session_id: "sess_102",
      order_status: "preparing",
      payment_status: "paid",
      total_paise: 34900,
      subtotal_paise: 33238,
      discount_paise: 0,
      tax_paise: 1662,
      service_charge_paise: 0,
      created_at: new Date(Date.now() - 11 * 6e4).toISOString(),
      updated_at: new Date(Date.now() - 9 * 6e4).toISOString(),
      customer_name: "Priya Verma",
      customer_phone: "+91 98223 11223",
      items: [
        {
          item_id: "dish_2",
          name: "Paneer Tikka Roll",
          unit_price_paise: 22e3,
          line_total_paise: 22e3,
          quantity: 1,
          special_instructions: "Spicy mint chutney",
          selected_add_ons: []
        },
        {
          item_id: "dish_5",
          name: "Cold Coffee with Ice Cream",
          unit_price_paise: 12900,
          line_total_paise: 12900,
          quantity: 1,
          special_instructions: "",
          selected_add_ons: []
        }
      ],
      payments: [
        {
          attempt_id: "pay_102_1",
          method: "manual_upi",
          amount_paise: 34900,
          submitted_at: new Date(Date.now() - 10 * 6e4).toISOString(),
          verified_by: "Cashier Staff",
          verified_at: new Date(Date.now() - 9 * 6e4).toISOString()
        }
      ],
      status_history: [
        {
          status: "order:new",
          actor_type: "customer",
          actor_name: "Priya Verma",
          timestamp: new Date(Date.now() - 11 * 6e4).toISOString()
        },
        {
          status: "order:preparing",
          actor_type: "staff",
          actor_name: "Kitchen Staff",
          timestamp: new Date(Date.now() - 9 * 6e4).toISOString(),
          notes: "Started prep in kitchen station"
        }
      ]
    },
    {
      id: "ord_103",
      cafe_id: "cafe_demo_01",
      table_id: "tbl_6",
      table_number: "6",
      session_id: "sess_103",
      order_status: "ready",
      payment_status: "submitted",
      total_paise: 68900,
      subtotal_paise: 65619,
      discount_paise: 0,
      tax_paise: 3281,
      service_charge_paise: 0,
      created_at: new Date(Date.now() - 19 * 6e4).toISOString(),
      updated_at: new Date(Date.now() - 4 * 6e4).toISOString(),
      customer_name: "Rohit Mehta",
      customer_phone: "+91 91234 56789",
      items: [
        {
          item_id: "dish_3",
          name: 'Farmhouse Special Pizza (10")',
          unit_price_paise: 38900,
          line_total_paise: 43900,
          quantity: 1,
          special_instructions: "Crispy thin crust",
          selected_add_ons: [{ id: "ao_moz", name: "Extra Mozzarella", price_paise: 5e3 }]
        },
        {
          item_id: "dish_6",
          name: "Loaded Nachos Supreme",
          unit_price_paise: 25e3,
          line_total_paise: 25e3,
          quantity: 1,
          special_instructions: "Jalapeno cheese dip on side",
          selected_add_ons: []
        }
      ],
      payments: [
        {
          attempt_id: "pay_103_1",
          method: "manual_upi",
          amount_paise: 68900,
          utr: "429188291044",
          submitted_at: new Date(Date.now() - 2 * 6e4).toISOString()
        }
      ],
      status_history: [
        {
          status: "order:new",
          actor_type: "customer",
          actor_name: "Rohit Mehta",
          timestamp: new Date(Date.now() - 19 * 6e4).toISOString()
        },
        {
          status: "order:preparing",
          actor_type: "staff",
          actor_name: "Chef Dev",
          timestamp: new Date(Date.now() - 15 * 6e4).toISOString()
        },
        {
          status: "order:ready",
          actor_type: "staff",
          actor_name: "Chef Dev",
          timestamp: new Date(Date.now() - 4 * 6e4).toISOString(),
          notes: "All items plated and ready for pickup"
        }
      ]
    },
    {
      id: "ord_104",
      cafe_id: "cafe_demo_01",
      table_id: "tbl_1",
      table_number: "1",
      session_id: "sess_104",
      order_status: "served",
      payment_status: "unpaid",
      total_paise: 27900,
      subtotal_paise: 26571,
      discount_paise: 0,
      tax_paise: 1329,
      service_charge_paise: 0,
      created_at: new Date(Date.now() - 32 * 6e4).toISOString(),
      updated_at: new Date(Date.now() - 18 * 6e4).toISOString(),
      customer_name: "Ananya Roy",
      customer_phone: "+91 99887 66554",
      items: [
        {
          item_id: "dish_7",
          name: "Crispy Veg Dimsums (6 pcs)",
          unit_price_paise: 18900,
          line_total_paise: 18900,
          quantity: 1,
          special_instructions: "Extra spicy garlic dip",
          selected_add_ons: []
        },
        {
          item_id: "dish_8",
          name: "Iced Lemon Mint Tea",
          unit_price_paise: 9e3,
          line_total_paise: 9e3,
          quantity: 1,
          special_instructions: "Less ice",
          selected_add_ons: []
        }
      ],
      payments: [],
      status_history: [
        {
          status: "order:new",
          actor_type: "customer",
          actor_name: "Ananya Roy",
          timestamp: new Date(Date.now() - 32 * 6e4).toISOString()
        },
        {
          status: "order:preparing",
          actor_type: "staff",
          timestamp: new Date(Date.now() - 28 * 6e4).toISOString()
        },
        {
          status: "order:ready",
          actor_type: "staff",
          timestamp: new Date(Date.now() - 20 * 6e4).toISOString()
        },
        {
          status: "order:served",
          actor_type: "staff",
          actor_name: "Waiter Rahul",
          timestamp: new Date(Date.now() - 18 * 6e4).toISOString(),
          notes: "Served to table 1"
        }
      ]
    }
  ]
};
export const mockCalls = [
  {
    id: "call_1",
    table_number: 4,
    reason: "water",
    note: "Cold water bottle please",
    status: "open",
    created_at: new Date(Date.now() - 2 * 6e4).toISOString()
  },
  {
    id: "call_2",
    table_number: 6,
    reason: "bill",
    note: "Settle bill via UPI QR",
    status: "acknowledged",
    acknowledged_by: "Rahul",
    created_at: new Date(Date.now() - 5 * 6e4).toISOString()
  }
];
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
  {
    id: "tbl_1",
    number: "1",
    name: "Table 1",
    capacity: 2,
    is_active: true,
    qr_token: "demo_qr_tbl_1",
    state: "free",
    active_orders: 0,
    unpaid_paise: 0,
    open_calls: [],
    order_ids: []
  },
  {
    id: "tbl_2",
    number: "2",
    name: "Table 2",
    capacity: 4,
    is_active: true,
    qr_token: "demo_qr_tbl_2",
    state: "occupied",
    active_orders: 1,
    unpaid_paise: 34900,
    open_calls: [],
    order_ids: ["ord_102"]
  },
  {
    id: "tbl_3",
    number: "3",
    name: "Table 3",
    capacity: 4,
    is_active: true,
    qr_token: "demo_qr_tbl_3",
    state: "free",
    active_orders: 0,
    unpaid_paise: 0,
    open_calls: [],
    order_ids: []
  },
  {
    id: "tbl_4",
    number: "4",
    name: "Table 4",
    capacity: 6,
    is_active: true,
    qr_token: "demo_qr_tbl_4",
    state: "attention",
    active_orders: 1,
    unpaid_paise: 49700,
    open_calls: [{ id: "call_1", reason: "water", status: "open" }],
    order_ids: ["ord_101"]
  },
  {
    id: "tbl_5",
    number: "5",
    name: "Table 5",
    capacity: 2,
    is_active: true,
    qr_token: "demo_qr_tbl_5",
    state: "free",
    active_orders: 0,
    unpaid_paise: 0,
    open_calls: [],
    order_ids: []
  },
  {
    id: "tbl_6",
    number: "6",
    name: "Table 6",
    capacity: 8,
    is_active: true,
    qr_token: "demo_qr_tbl_6",
    state: "occupied",
    active_orders: 1,
    unpaid_paise: 0,
    open_calls: [],
    order_ids: ["ord_103"]
  }
];
export const mockReport = {
  gross_sales_paise: 485e4,
  collected_paise: 421e4,
  outstanding_paise: 64e3,
  avg_order_value_paise: 41200,
  discounts_paise: 32e3,
  orders: 48,
  avg_prep_minutes: 12.4,
  avg_order_to_ready_minutes: 15.8,
  daily: [
    { date: "2026-10-22", revenue_paise: 74e4, orders: 18 },
    { date: "2026-10-23", revenue_paise: 91e4, orders: 22 },
    { date: "2026-10-24", revenue_paise: 135e4, orders: 31 },
    { date: "2026-10-25", revenue_paise: 185e4, orders: 48 }
  ],
  hourly: [
    { hour: 12, revenue_paise: 48e4, orders: 8 },
    { hour: 13, revenue_paise: 92e4, orders: 14 },
    { hour: 14, revenue_paise: 65e4, orders: 9 },
    { hour: 19, revenue_paise: 84e4, orders: 11 },
    { hour: 20, revenue_paise: 128e4, orders: 17 },
    { hour: 21, revenue_paise: 68e4, orders: 9 }
  ],
  top_items: [
    { name: "Classic Veg Burger", quantity: 38, revenue_paise: 566200 },
    { name: "Farmhouse Special Pizza", quantity: 24, revenue_paise: 933600 },
    { name: "Paneer Tikka Roll", quantity: 21, revenue_paise: 462e3 },
    { name: "Masala Chai", quantity: 56, revenue_paise: 274400 }
  ],
  payment_methods: {
    upi_intent: 285e4,
    cash: 86e4,
    manual_upi: 5e5
  },
  tables: [
    { table_number: 4, revenue_paise: 112e4, orders: 11 },
    { table_number: 2, revenue_paise: 94e4, orders: 9 },
    { table_number: 6, revenue_paise: 88e4, orders: 7 }
  ],
  status_counts: {
    completed: 42,
    served: 3,
    ready: 1,
    preparing: 1,
    new: 1
  },
  truncated: false
};
export const mockCustomers = [
  {
    id: "cust_1",
    name: "Aakash Sharma",
    phone: "+91 98765 43210",
    visits: 6,
    orders: 8,
    total_spend_paise: 389e3,
    marketing_consent: true,
    last_order_at: new Date(Date.now() - 40 * 6e4).toISOString()
  },
  {
    id: "cust_2",
    name: "Priya Verma",
    phone: "+91 98223 11223",
    visits: 3,
    orders: 4,
    total_spend_paise: 182e3,
    marketing_consent: true,
    last_order_at: new Date(Date.now() - 3 * 36e5).toISOString()
  },
  {
    id: "cust_3",
    name: "Rohit Mehta",
    phone: "+91 91234 56789",
    visits: 1,
    orders: 1,
    total_spend_paise: 68900,
    marketing_consent: false,
    last_order_at: new Date(Date.now() - 19 * 6e4).toISOString()
  }
];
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
