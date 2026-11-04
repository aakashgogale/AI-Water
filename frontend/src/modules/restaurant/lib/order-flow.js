/** Short, speakable order number ("#4F2A1") for kitchen tickets and the floor. */
export function orderNo(id) {
  const str = String(id ?? '');
  if (!str) return '#00000';
  return `#${str.slice(-5).toUpperCase()}`;
}

export const ORDER_STATUS_META = {
  awaiting_payment: { label: 'Awaiting payment', tone: 'warning' },
  new: { label: 'New', tone: 'info' },
  preparing: { label: 'Preparing', tone: 'brand' },
  ready: { label: 'Ready', tone: 'success' },
  served: { label: 'Served', tone: 'neutral' },
  completed: { label: 'Completed', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
  expired: { label: 'Expired', tone: 'neutral' },
};

// Amber means "someone must act"; an unpaid pay-at-counter order is normal, so it stays neutral.
export const PAYMENT_STATUS_META = {
  unpaid: { label: 'Unpaid', tone: 'neutral' },
  submitted: { label: 'UTR to verify', tone: 'warning' },
  verified: { label: 'Paid (UPI)', tone: 'success' },
  paid: { label: 'Paid', tone: 'success' },
  rejected: { label: 'Payment rejected', tone: 'danger' },
  bill_requested: { label: 'Bill requested', tone: 'warning' },
};

export const PAYMENT_METHOD_LABEL = {
  manual_upi: 'UPI',
  cash: 'Cash',
  card: 'Card',
};

export const CALL_REASON_LABEL = {
  help: 'Needs help',
  water: 'Water',
  bill: 'Wants the bill',
  cutlery: 'Cutlery / napkins',
  other: 'Assistance',
};

/** Kitchen flow, mirroring OrderService.transition_order on the backend. */
export const NEXT_STEP = {
  new: { to: 'preparing', label: 'Start preparing' },
  preparing: { to: 'ready', label: 'Mark ready' },
  ready: { to: 'served', label: 'Mark served' },
  served: { to: 'completed', label: 'Complete' },
};

export const CANCELLABLE = ['awaiting_payment', 'new', 'preparing', 'ready'];

export function isPaid(order) {
  return order?.payment_status === 'paid' || order?.payment_status === 'verified';
}

export function needsVerification(order) {
  return order?.payment_status === 'submitted';
}

/** The most recent payment attempt (where the customer's UTR lives). */
export function latestPayment(order) {
  return order?.payments?.length ? order.payments[order.payments.length - 1] : undefined;
}

export function itemCount(order) {
  return (order?.items ?? []).reduce((n, i) => n + (i?.quantity ?? 1), 0);
}

/** Rupee text field <-> integer paise without floating point drift. */
export function rupeesToPaise(value) {
  const n = Number.parseFloat(String(value ?? '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export function paiseToRupeesInput(paise) {
  if (!paise) return '';
  return (paise / 100).toFixed(paise % 100 === 0 ? 0 : 2);
}

/** Minutes after which a ticket turns amber / red on the board. */
export const AGE_WARN_MIN = 10;
export const AGE_LATE_MIN = 20;

