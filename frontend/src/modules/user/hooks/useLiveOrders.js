import { useCallback, useEffect, useState } from 'react';
import { TERMINAL_ORDER_STATUSES, userApiService } from '../services/userApiService';

const TICK_MS = 4_000;

/*
 * One poller for the whole diner app, shared by everything that shows or watches orders (the floating tracker,
 * the order alerts): while any order on this phone is still with the kitchen its status is fetched every few
 * seconds (only while the page is visible), and once more whenever the guest comes back to the tab.
 */
const listeners = new Set();
let latest = null;
let inflight = null;
let timer = null;

const signature = (orders) => (orders || []).map((o) => `${o.id}:${o.orderStatus}:${o.paymentStatus}`).join('|');
const hasActive = (orders) => orders.some((o) => o.trackingToken && !TERMINAL_ORDER_STATUSES.includes(o.orderStatus));

function emit(orders) {
  latest = orders;
  listeners.forEach((fn) => fn(orders));
}

function refreshShared() {
  if (!inflight) {
    inflight = userApiService
      .refreshOrders()
      .then(emit)
      .catch(() => {}) // offline for a moment: keep showing the last known status
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

function tick() {
  // A newly placed order is in local storage at once; pick it up without waiting for a page change.
  const local = userApiService.peekOrderHistory();
  if (hasActive(local) && !document.hidden) refreshShared();
  else if (signature(local) !== signature(latest)) emit(local);
}

function onVisible() {
  if (!document.hidden) refreshShared();
}

function start() {
  if (timer) return;
  timer = setInterval(tick, TICK_MS);
  document.addEventListener('visibilitychange', onVisible);
}

function stop() {
  clearInterval(timer);
  timer = null;
  document.removeEventListener('visibilitychange', onVisible);
}

/** This phone's orders at the current restaurant, kept live. */
export function useLiveOrders() {
  const [orders, setOrders] = useState(() => latest || userApiService.peekOrderHistory());

  useEffect(() => {
    listeners.add(setOrders);
    start();
    refreshShared();
    return () => {
      listeners.delete(setOrders);
      if (!listeners.size) stop();
    };
  }, []);

  const refresh = useCallback(() => refreshShared(), []);
  return { orders, refresh, setOrders };
}

/** Re-renders on an interval so "3 min ago" and countdowns stay current between server updates. */
export function useTick(intervalMs = 15_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
