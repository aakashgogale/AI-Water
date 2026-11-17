/**
 * Order alerts for guests: a chime, a buzz and a phone notification when the order starts cooking and when
 * it is ready. Notifications are opt-in (the guest taps "Notify me"); once allowed, later orders on this phone
 * are covered without asking again. Everything degrades quietly where the browser can't do it.
 */
import { userApiService } from '../services/userApiService';

const SW_URL = '/guest-sw.js';
const SW_SCOPE = '/user/';
const PREF_KEY = 'ht_guest_order_alerts';

export function notificationsSupported() {
  return typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator;
}

/** Push needs PushManager; on iPhone only for a menu added to the Home Screen. */
export function pushSupported() {
  return notificationsSupported() && 'PushManager' in window;
}

export function permission() {
  return notificationsSupported() ? Notification.permission : 'unsupported';
}

export function alertsWanted() {
  try {
    return localStorage.getItem(PREF_KEY) === 'on' && permission() === 'granted';
  } catch {
    return false;
  }
}

function remember(on) {
  try {
    if (on) localStorage.setItem(PREF_KEY, 'on');
    else localStorage.removeItem(PREF_KEY);
  } catch {
    // private mode: the guest is simply asked again next time
  }
}

async function registration() {
  const existing = await navigator.serviceWorker.getRegistration(SW_SCOPE);
  return existing || navigator.serviceWorker.register(SW_URL, { scope: SW_SCOPE });
}

function keyBytes(base64url) {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function pushSubscription() {
  const reg = await registration();
  const current = await reg.pushManager.getSubscription();
  if (current) return current;
  const key = await userApiService.getGuestPushKey();
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
}

const subscribed = new Set();

/** Ties this phone to an order's alerts on the server (once per order per page load). */
export async function watchOrder(order) {
  if (!order?.id || !order.trackingToken || subscribed.has(order.id) || !pushSupported() || permission() !== 'granted') return;
  subscribed.add(order.id);
  try {
    await userApiService.subscribeOrderAlerts(order, await pushSubscription());
  } catch {
    subscribed.delete(order.id); // try again on the next status update
  }
}

/** The guest tapped "Notify me": ask permission, then cover these orders (and later ones). Returns true if on. */
export async function enableAlerts(orders = []) {
  if (!notificationsSupported()) return false;
  const result = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (result !== 'granted') {
    remember(false);
    return false;
  }
  remember(true);
  await Promise.all(orders.map((o) => watchOrder(o)));
  return true;
}

/** Shown from the page itself (while it is open, e.g. in another tab). Same tag as the push, so never twice. */
export async function showLocalNotification(order, title, body) {
  if (permission() !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.getRegistration(SW_SCOPE);
    const options = { body, tag: `guest-order-${order.id}`, icon: '/apple-touch-icon.png', badge: '/favicon-48x48.png', data: { url: '/user/orders' } };
    if (reg) await reg.showNotification(title, options);
    else new Notification(title, options); // eslint-disable-line no-new
  } catch {
    // some browsers only allow notifications from a service worker; the chime and buzz still happen
  }
}

let audio = null;

/** A short two-note chime (no sound file to download). Higher and three notes when the food is ready. */
export function chime(kind = 'ready') {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audio = audio || new Ctx();
    if (audio.state === 'suspended') audio.resume();
    const notes = kind === 'ready' ? [784, 988, 1319] : [659, 880];
    const start = audio.currentTime + 0.02;
    notes.forEach((freq, i) => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = start + i * 0.16;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.5);
    });
  } catch {
    // sound is optional
  }
}

/** Browsers only allow sound after the guest has touched the page; this unlocks it on the first tap. */
export function primeSound() {
  const unlock = () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        audio = audio || new Ctx();
        if (audio.state === 'suspended') audio.resume();
      }
    } catch {
      // ignore
    }
  };
  window.addEventListener('pointerdown', unlock, { once: true, passive: true });
  window.addEventListener('keydown', unlock, { once: true });
  return () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
}

export function buzz(kind = 'ready') {
  try {
    navigator.vibrate?.(kind === 'ready' ? [300, 120, 300, 120, 500] : [160, 80, 160]);
  } catch {
    // vibration is optional
  }
}
