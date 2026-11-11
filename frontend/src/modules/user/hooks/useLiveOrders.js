import { useCallback, useEffect, useState } from 'react';
import { TERMINAL_ORDER_STATUSES, userApiService } from '../services/userApiService';

const ACTIVE_POLL_MS = 4_000;

/**
 * This phone's orders at the current restaurant, kept live: shown from storage at once, then refreshed
 * every few seconds while any order is still with the kitchen, and again whenever the tab comes back.
 */
export function useLiveOrders() {
  const [orders, setOrders] = useState(() => userApiService.peekOrderHistory());

  const refresh = useCallback(async () => {
    try {
      setOrders(await userApiService.refreshOrders());
    } catch {
      // offline for a moment: keep showing the last known status
    }
  }, []);

  useEffect(() => {
    refresh();
    const onVisible = () => !document.hidden && refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refresh]);

  const hasActive = orders.some((o) => o.trackingToken && !TERMINAL_ORDER_STATUSES.includes(o.orderStatus));
  useEffect(() => {
    if (!hasActive) return undefined;
    const timer = setInterval(() => !document.hidden && refresh(), ACTIVE_POLL_MS);
    return () => clearInterval(timer);
  }, [hasActive, refresh]);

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
