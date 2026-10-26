import type { Order, OrderStatus, PaymentMethod, PaymentStatus, StaffCallReason } from '../api/types';

/** Short, speakable order number ("#4F2A1") for kitchen tickets and the floor. */
export function orderNo(id: string | number | undefined | null): string {
  const str = String(id ?? '');
  if (!str) return '#00000';
  return `#${str.slice(-5).toUpperCase()}`;
}

export const ORDER_STATUS_META: Record<OrderStatus, { label: string; tone: 'warning' | 'info' | 'brand' | 'success' | 'neutral' | 'danger' }> = {
  awaiting_payment: { label: 'Awaiting payment', tone: 'warning' },
  new: { label: 'New', tone: 'info' },
  preparing: { label: 'Preparing', tone: 'brand' },
  ready: { label: 'Ready', tone: 'success' },
  served: { label: 'Served', tone: 'neutral' },
  completed: { label: 'Completed', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
  expired: { label: 'Expired', tone: 'neutral' },
};

export const PAYMENT_STATUS_META: Record<PaymentStatus, { label: string; tone: 'warning' | 'info' | 'success' | 'danger' }> = {
  unpaid: { label: 'Unpaid', tone: 'warning' },
  submitted: { label: 'UTR to verify', tone: 'info' },
  verified: { label: 'Paid (UPI)', tone: 'success' },
  paid: { label: 'Paid', tone: 'success' },
  rejected: { label: 'Payment rejected', tone: 'danger' },
  bill_requested: { label: 'Bill requested', tone: 'warning' },
};

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  manual_upi: 'UPI',
  cash: 'Cash',
  card: 'Card',
};

export const CALL_REASON_LABEL: Record<StaffCallReason, string> = {
  help: 'Needs help',
  water: 'Water',
  bill: 'Wants the bill',
  cutlery: 'Cutlery / napkins',
  other: 'Assistance',
};

/** Kitchen flow, mirroring OrderService.transition_order on the backend. */
export const NEXT_STEP: Partial<Record<OrderStatus, { to: OrderStatus; label: string }>> = {
  new: { to: 'preparing', label: 'Start preparing' },
  preparing: { to: 'ready', label: 'Mark ready' },
  ready: { to: 'served', label: 'Mark served' },
  served: { to: 'completed', label: 'Complete' },
};

export const CANCELLABLE: OrderStatus[] = ['awaiting_payment', 'new', 'preparing', 'ready'];

export function isPaid(order: Pick<Order, 'payment_status'>): boolean {
  return order.payment_status === 'paid' || order.payment_status === 'verified';
}

export function needsVerification(order: Pick<Order, 'payment_status'>): boolean {
  return order.payment_status === 'submitted';
}

/** The most recent payment attempt (where the customer's UTR lives). */
export function latestPayment(order: Order) {
  return order?.payments?.length ? order.payments[order.payments.length - 1] : undefined;
}

export function itemCount(order: Order): number {
  return (order?.items ?? []).reduce((n, i) => n + (i?.quantity ?? 1), 0);
}

/** Rupee text field <-> integer paise without floating point drift. */
export function rupeesToPaise(value: string): number {
  const n = Number.parseFloat(value.replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export function paiseToRupeesInput(paise: number | undefined | null): string {
  if (!paise) return '';
  return (paise / 100).toFixed(paise % 100 === 0 ? 0 : 2);
}

/** Minutes after which a ticket turns amber / red on the board. */
export const AGE_WARN_MIN = 10;
export const AGE_LATE_MIN = 20;
