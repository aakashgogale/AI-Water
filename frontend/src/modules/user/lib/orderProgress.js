/**
 * Turns a tracked order (from userApiService) into what the diner sees: which step it is on, a headline,
 * a line about time ("Ready in about 6 min"), and how far along the progress bar is.
 * Times come from the server's status timeline, so they match the moments the staff tapped each button.
 */

export const TRACK_STEPS = [
  { key: 'placed', label: 'Placed' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'ready', label: 'Ready' },
  { key: 'served', label: 'Served' },
];

const STEP_OF = { awaiting_payment: 0, new: 0, preparing: 1, ready: 2, served: 3, completed: 3 };
const DEFAULT_PREP_MINUTES = 15;

// Finished orders stay on the home tracker briefly, so the diner sees "Served" / "Cancelled" land.
const SHOW_SERVED_FOR_MIN = 15;
const SHOW_CLOSED_FOR_MIN = 5;

/** Parses a server time. Old saved orders may hold naive UTC strings; treat those as UTC, not local time. */
export function serverTime(value) {
  if (!value) return null;
  const text = String(value);
  const hasZone = /([zZ]|[+-]\d\d:?\d\d)$/.test(text);
  const date = new Date(hasZone ? text : `${text}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

const minutesBetween = (from, to) => Math.max(0, Math.floor((to - from) / 60_000));

const ago = (minutes) => (minutes < 1 ? 'just now' : `${minutes} min ago`);

/** When the order entered `status` (latest entry), from the server timeline. */
function stageTime(order, status) {
  const list = order.timeline || [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (list[i].status === status) return serverTime(list[i].at);
  }
  return null;
}

export function formatClock(date) {
  if (!date) return '';
  return date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

export function describeOrder(order, now = Date.now()) {
  const status = order.orderStatus;
  const placedAt = serverTime(order.placedAt) || serverTime(order.createdAt);
  const since = serverTime(order.stageSince) || placedAt;
  const inStage = since ? minutesBetween(since, now) : 0;
  const estimate = order.prepEstimateMinutes || DEFAULT_PREP_MINUTES;
  const step = STEP_OF[status] ?? 0;
  const table = order.tableNumber ? `Table ${order.tableNumber}` : 'your table';

  let title = 'Order received';
  let detail = '';
  let tone = 'amber';
  let eta = null;
  let within = 0; // progress inside the current step, 0..1

  switch (status) {
    case 'awaiting_payment':
      if (order.paymentStatus === 'submitted') {
        title = 'Confirming your payment';
        detail = 'The restaurant is checking your UPI payment';
      } else {
        title = 'Waiting for payment';
        detail = 'Pay to send your order to the kitchen';
      }
      within = 0.06;
      break;
    case 'new': {
      // The estimate comes from the dishes ordered; the kitchen's queue says how soon it starts.
      const ahead = Number(order.ordersAhead) || 0;
      title = 'Order sent to the kitchen';
      detail = [
        ahead > 0 ? `${ahead} order${ahead === 1 ? '' : 's'} ahead of yours` : `Sent ${ago(inStage)}`,
        `about ${estimate} min to cook`,
      ].join(' · ');
      within = 0.15;
      break;
    }
    case 'preparing': {
      const left = estimate - inStage;
      title = 'Preparing your order';
      detail = left > 1 ? `Ready in about ${left} min` : 'Almost ready, final touches';
      eta = Math.max(1, left);
      tone = 'orange';
      within = Math.min(inStage / estimate, 0.92);
      break;
    }
    case 'ready':
      title = 'Your order is ready!';
      detail = `Coming to ${table}`;
      tone = 'green';
      break;
    case 'served':
    case 'completed':
      title = 'Served · Enjoy your meal!';
      detail = `Served ${ago(inStage)}`;
      tone = 'green';
      break;
    case 'cancelled':
      title = 'Order cancelled';
      detail = 'Please ask the staff if this is unexpected';
      tone = 'red';
      break;
    case 'expired':
      title = 'Order expired';
      detail = 'It was not paid in time';
      tone = 'red';
      break;
    default:
      break;
  }

  const lastStep = TRACK_STEPS.length - 1;
  const progress = ['cancelled', 'expired'].includes(status) ? 0 : Math.min(1, (step + within) / lastStep);

  const stepTimes = {
    placed: placedAt,
    preparing: stageTime(order, 'preparing'),
    ready: stageTime(order, 'ready'),
    served: stageTime(order, 'served') || stageTime(order, 'completed'),
  };

  return { status, step, title, detail, tone, eta, progress, placedAt, stepTimes, inStage, estimate };
}

/** Whether the floating tracker should show this order right now. */
export function isTrackable(order, now = Date.now()) {
  if (!order?.id || !order.trackingToken) return false;
  const status = order.orderStatus;
  if (['awaiting_payment', 'new', 'preparing', 'ready'].includes(status)) return true;
  const since = serverTime(order.stageSince) || serverTime(order.placedAt) || serverTime(order.createdAt);
  if (!since) return false;
  const minutes = minutesBetween(since, now);
  if (status === 'served' || status === 'completed') return minutes < SHOW_SERVED_FOR_MIN;
  if (status === 'cancelled' || status === 'expired') return minutes < SHOW_CLOSED_FOR_MIN;
  return false;
}
