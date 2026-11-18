import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BellRing, ChefHat, PackageX, X } from 'lucide-react';
import { useLiveOrders } from '../hooks/useLiveOrders';
import {
  alertsWanted,
  buzz,
  chime,
  enableAlerts,
  notificationsSupported,
  permission,
  primeSound,
  showLocalNotification,
  watchOrder,
} from '../lib/guestAlerts';

const ACTIVE = ['awaiting_payment', 'new', 'preparing'];
const BANNER_MS = 7_000;

const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** Staff took dishes off the order because the kitchen can't make them: what, and what happens to the money. */
export function changeMessage(order, newlyOff) {
  const names = newlyOff.map((u) => (u.quantity > 1 ? `${u.name} ×${u.quantity}` : u.name)).join(', ');
  const single = newlyOff.length === 1 && newlyOff[0].quantity === 1;
  const refund = order.refund;
  let money;
  if (order.orderStatus === 'cancelled') {
    money = refund ? `Order cancelled. ${rupees(refund.amount)} will be refunded.` : 'Order cancelled. Nothing was charged.';
  } else if (refund) {
    money = refund.method === 'online' ? `${rupees(refund.amount)} will be refunded to your account.` : `${rupees(refund.amount)} will be returned to you by the staff.`;
  } else {
    money = `Your order total is now ${rupees(order.totalAmount)}.`;
  }
  return { kind: 'change', title: `Sorry, ${names} ${single ? 'is' : 'are'} not available`, body: money };
}

function messageFor(order) {
  const table = order.tableNumber ? `Table ${order.tableNumber}` : 'your table';
  if (order.orderStatus === 'ready') {
    return { kind: 'ready', title: 'Your order is ready!', body: `Order ${order.orderId} is coming to ${table}.` };
  }
  const minutes = order.prepEstimateMinutes;
  return {
    kind: 'start',
    title: 'Your order is being prepared',
    body: minutes ? `Ready in about ${minutes} min.` : 'The kitchen has started on it.',
  };
}

/**
 * Watches this phone's orders on every diner page: when one starts cooking or is ready it chimes, buzzes, shows
 * a banner, flags the browser tab, and (if the guest allowed it) shows a phone notification. With alerts on,
 * new orders are tied to Web Push so the phone is told even when the menu is closed.
 */
export function OrderAlerts() {
  const { orders } = useLiveOrders();
  const seen = useRef(null);
  const seenOff = useRef(new Map()); // order id -> dishes already known to be off the order
  const [banner, setBanner] = useState(null);

  useEffect(() => primeSound(), []);

  useEffect(() => {
    const first = seen.current === null;
    if (first) seen.current = new Map();
    orders.forEach((o) => {
      if (!o.id) return;
      const before = seen.current.get(o.id);
      seen.current.set(o.id, o.orderStatus);
      if (ACTIVE.includes(o.orderStatus) && alertsWanted()) watchOrder(o);

      // A dish the kitchen can't make came off: tell the guest straight away, whatever stage the order is at.
      const off = o.unavailableItems || [];
      const knownOff = seenOff.current.get(o.id);
      seenOff.current.set(o.id, off.length);
      if (!first && knownOff !== undefined && off.length > knownOff) {
        const msg = changeMessage(o, off.slice(knownOff));
        chime('start');
        buzz('start');
        setBanner({ ...msg, id: o.id, at: Date.now() });
        if (document.hidden) showLocalNotification(o, msg.title, msg.body);
        return;
      }
      // Only a change seen live rings (not the status an order already had when the page opened).
      if (first || !before || before === o.orderStatus) return;
      if (o.orderStatus !== 'preparing' && o.orderStatus !== 'ready') return;
      const msg = messageFor(o);
      chime(msg.kind);
      buzz(msg.kind);
      setBanner({ ...msg, id: o.id, at: Date.now() });
      if (document.hidden) showLocalNotification(o, msg.title, msg.body);
    });
  }, [orders]);

  // The tab shows the news until the guest looks at it again.
  useEffect(() => {
    if (!banner || banner.kind !== 'ready' || !document.hidden) return undefined;
    const original = document.title;
    let flip = false;
    const timer = setInterval(() => {
      flip = !flip;
      document.title = flip ? '🔔 Your order is ready!' : original;
    }, 1200);
    const stop = () => {
      if (document.hidden) return;
      clearInterval(timer);
      document.title = original;
    };
    document.addEventListener('visibilitychange', stop);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', stop);
      document.title = original;
    };
  }, [banner]);

  useEffect(() => {
    if (!banner) return undefined;
    const t = setTimeout(() => setBanner(null), BANNER_MS);
    return () => clearTimeout(t);
  }, [banner]);

  if (!banner) return null;
  const ready = banner.kind === 'ready';
  const change = banner.kind === 'change';
  return createPortal(
    <div className="fixed inset-x-0 top-0 z-[60] mx-auto max-w-md px-3 pt-[calc(0.75rem+env(safe-area-inset-top))] pointer-events-none">
      <div
        role="alert"
        className={`pointer-events-auto flex items-start gap-3 rounded-2xl p-3.5 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.35)] ring-1 motion-safe:animate-cart-in ${
          ready ? 'bg-emerald-600 text-white ring-emerald-700' : 'bg-white text-zinc-900 ring-zinc-200'
        }`}
      >
        <span
          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
            ready ? 'bg-white/20' : change ? 'bg-rose-100 text-rose-600' : 'bg-orange-100 text-orange-600'
          }`}
        >
          {ready ? <BellRing className="h-5 w-5 motion-safe:animate-bounce" /> : change ? <PackageX className="h-5 w-5" /> : <ChefHat className="h-5 w-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold tracking-tight">{banner.title}</p>
          <p className={`text-xs font-medium ${ready ? 'text-white/85' : 'text-zinc-500'}`}>{banner.body}</p>
        </div>
        <button
          type="button"
          onClick={() => setBanner(null)}
          aria-label="Dismiss"
          className={`-m-1 rounded-lg p-1.5 ${ready ? 'hover:bg-white/15' : 'text-zinc-400 hover:bg-zinc-100'}`}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>,
    document.body,
  );
}

/**
 * "Notify me when it's ready": asks for notification permission once. Hidden where the browser can't notify
 * (e.g. iPhone Safari outside a Home Screen app) or once alerts are on; explains if notifications are blocked.
 */
export function NotifyMeButton({ orders, className = '' }) {
  const [state, setState] = useState(() => (alertsWanted() ? 'on' : permission()));
  const [busy, setBusy] = useState(false);
  if (!notificationsSupported() || state === 'on' || state === 'unsupported') return null;
  if (state === 'denied') {
    return <p className={`text-[11px] font-medium text-zinc-400 ${className}`}>Notifications are blocked for this site in your browser settings.</p>;
  }
  const turnOn = async (e) => {
    e.stopPropagation();
    setBusy(true);
    try {
      const on = await enableAlerts(orders.filter((o) => ACTIVE.includes(o.orderStatus)));
      setState(on ? 'on' : permission());
      if (on) chime('start');
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={turnOn}
      disabled={busy}
      className={`pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-zinc-900 px-3 py-1.5 text-xs font-bold text-white shadow-lg active:scale-95 transition disabled:opacity-60 ${className}`}
    >
      <BellRing className="h-3.5 w-3.5" />
      {busy ? 'Turning on…' : 'Notify me when it’s ready'}
    </button>
  );
}

export default OrderAlerts;
