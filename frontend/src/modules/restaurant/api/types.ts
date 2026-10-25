/**
 * Restaurant panel contract. Mirrors the FastAPI models in
 * Cafe-AI/backend/app/modules/{orders,cafes,menu,staff_calls,admin}.
 * All money is integer paise; all timestamps are UTC (see parseServerDate).
 */

export type Role = 'owner' | 'staff' | 'platform_admin';

export type OrderStatus =
  | 'awaiting_payment'
  | 'new'
  | 'preparing'
  | 'ready'
  | 'served'
  | 'completed'
  | 'cancelled'
  | 'expired';

export type PaymentStatus = 'unpaid' | 'submitted' | 'verified' | 'rejected' | 'bill_requested' | 'paid';
export type PaymentMethod = 'manual_upi' | 'cash' | 'card';

export interface AuthSession {
  access_token: string;
  role: Role;
  cafe_id: string;
  name: string;
}

export interface PaymentAttempt {
  attempt_id: string;
  method: PaymentMethod;
  amount_paise: number;
  utr?: string | null;
  screenshot_url?: string | null;
  submitted_at: string;
  verified_by?: string | null;
  verified_at?: string | null;
  rejection_reason?: string | null;
}

export interface OrderItem {
  item_id: string;
  name: string;
  quantity: number;
  unit_price_paise: number;
  selected_add_ons: { id?: string; name: string; price_paise?: number }[];
  special_instructions?: string | null;
  line_total_paise: number;
}

export interface StatusHistoryEntry {
  status: string;
  actor_type: string;
  actor_id?: string | null;
  actor_name?: string | null;
  timestamp: string;
  notes?: string | null;
}

export interface Order {
  id: string;
  cafe_id: string;
  table_id: string;
  table_number: string;
  session_id: string;
  order_status: OrderStatus;
  payment_status: PaymentStatus;
  items: OrderItem[];
  subtotal_paise: number;
  discount_paise: number;
  tax_paise: number;
  service_charge_paise: number;
  total_paise: number;
  special_instructions?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  payments: PaymentAttempt[];
  status_history: StatusHistoryEntry[];
  created_at: string;
  updated_at: string;
}

export interface Board {
  as_of_seq: number;
  orders: Order[];
}

export interface OrderList {
  orders: Order[];
  total: number;
}

export interface TaxConfig {
  gst_enabled: boolean;
  gst_rate_percent: number;
  service_charge_percent: number;
  is_composition_scheme: boolean;
  gstin?: string | null;
}

export type UpsellLevel = 'off' | 'light' | 'normal' | 'aggressive';

export interface Cafe {
  id: string;
  name: string;
  slug: string;
  upi_id: string;
  payment_mode: 'pay_now' | 'pay_after';
  upsell_level: UpsellLevel;
  tax_config: TaxConfig;
  auto_expire_unpaid_minutes: number;
  is_accepting_orders: boolean;
  currency: string;
  phone?: string | null;
  address?: string | null;
  created_at: string;
}

export interface Table {
  id: string;
  cafe_id: string;
  number: string;
  name?: string | null;
  capacity: number;
  is_active: boolean;
  qr_token: string;
}

export interface LiveTable {
  id: string;
  number: string;
  name?: string | null;
  capacity: number;
  is_active: boolean;
  qr_token: string;
  state: 'free' | 'occupied' | 'attention';
  active_orders: number;
  unpaid_paise: number;
  open_calls: { id: string; reason: string; status: string }[];
  order_ids: string[];
}

export interface AddOn {
  id: string;
  name: string;
  price_paise: number;
}

export interface AllergenInfo {
  contains: string[];
  is_verified: boolean;
  verified_by?: string | null;
  verified_at?: string | null;
  notes?: string | null;
}

export interface MenuItem {
  id: string;
  name: string;
  description: string;
  category: string;
  price_paise: number;
  is_available: boolean;
  is_promoted: boolean;
  dietary_tags: string[];
  allergens: AllergenInfo;
  add_ons: AddOn[];
  image_url?: string | null;
  status: 'draft' | 'published';
}

export type MenuItemInput = Omit<MenuItem, 'id'>;

export interface Category {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
}

export interface Deal {
  id: string;
  title: string;
  description: string;
  code: string;
  discount_type: 'percentage' | 'flat_paise';
  discount_value: number;
  max_discount_paise?: number | null;
  condition: { min_cart_total_paise: number; required_item_ids: string[] };
  is_active: boolean;
  valid_from?: string | null;
  valid_until?: string | null;
}

export type DealInput = Omit<Deal, 'id'>;

export interface FullMenu {
  items: MenuItem[];
  categories: Category[];
  deals: Deal[];
}

export type StaffCallReason = 'help' | 'water' | 'bill' | 'cutlery' | 'other';

export interface StaffCall {
  id: string;
  table_number: string;
  table_id?: string | null;
  reason: StaffCallReason;
  note?: string | null;
  status: 'open' | 'acknowledged' | 'resolved';
  created_at: string;
  acknowledged_by?: string | null;
  resolved_by?: string | null;
}

export interface StaffMember {
  id: string;
  email: string;
  name: string;
  role: Role;
  phone?: string | null;
  is_active: boolean;
  created_at?: string | null;
}

export interface Customer {
  id: string;
  name?: string | null;
  phone: string;
  marketing_consent: boolean;
  visits: number;
  orders: number;
  total_spend_paise: number;
  last_order_at?: string | null;
  first_seen_at?: string | null;
}

export interface SalesBucket {
  orders: number;
  revenue_paise: number;
}

export interface Report {
  orders: number;
  gross_sales_paise: number;
  collected_paise: number;
  outstanding_paise: number;
  discounts_paise: number;
  taxes_paise: number;
  avg_order_value_paise: number;
  status_counts: Record<string, number>;
  avg_prep_minutes: number | null;
  avg_order_to_ready_minutes: number | null;
  payment_methods: Record<string, number>;
  top_items: ({ name: string; quantity: number } & Pick<SalesBucket, 'revenue_paise'>)[];
  hourly: ({ hour: number } & SalesBucket)[];
  daily: ({ date: string } & SalesBucket)[];
  tables: ({ table_number: string } & SalesBucket)[];
  truncated: boolean;
}

export interface Bill {
  id: string;
  bill_number: string;
  order_id: string;
  table_number: string;
  total_paise: number;
  created_at: string;
}

export interface Overview {
  orders: number;
  gross_sales_paise: number;
  collected_paise: number;
  outstanding_paise: number;
  avg_order_value_paise: number;
  avg_prep_minutes: number | null;
  cancelled: number;
  active: Partial<Record<OrderStatus, number>>;
  payments_to_verify: number;
  open_calls: number;
}