/**
 * Restaurant panel constants and types.
 */

export const ROLES = ['owner', 'staff', 'platform_admin'];

export const ORDER_STATUSES = [
  'awaiting_payment',
  'new',
  'preparing',
  'ready',
  'served',
  'completed',
  'cancelled',
  'expired',
];

export const PAYMENT_STATUSES = ['unpaid', 'submitted', 'verified', 'rejected', 'bill_requested', 'paid'];
export const PAYMENT_METHODS = ['manual_upi', 'cash', 'card'];

