import { useEffect, useRef, useState } from 'react';

/**
 * Kiosk mode of the diner app (a tablet at the counter). Active only when the kiosk launcher (/screen) set it up:
 * full screen and screen kept awake after the first touch, back to a fresh start after `idle` seconds without a
 * touch, and a hidden exit for staff (tap the top-left corner three times, then the PIN).
 */
const KEY = 'ht_kiosk';

export function kioskConfig() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
}

export function setKioskConfig(cfg) {
  try {
    if (cfg) localStorage.setItem(KEY, JSON.stringify(cfg));
    else localStorage.removeItem(KEY);
  } catch {
    // storage blocked: kiosk mode can't persist
  }
}

export function KioskGuard() {
  const [cfg] = useState(kioskConfig);
  const last = useRef(Date.now());
  const taps = useRef([]);
  useEffect(() => {
    if (!cfg) return undefined;
    let lock = null;
    const touch = async () => {
      last.current = Date.now();
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
      if (!lock && navigator.wakeLock?.request) {
        try {
          lock = await navigator.wakeLock.request('screen');
          lock.addEventListener?.('release', () => { lock = null; });
        } catch {
          lock = null;
        }
      }
    };
    window.addEventListener('pointerdown', touch, true);
    const id = setInterval(() => {
      if ((Date.now() - last.current) / 1000 > (cfg.idle_seconds || 90)) {
        window.location.assign('/screen'); // the launcher opens a fresh session: empty cart, next guest
      }
    }, 3000);
    const noBack = () => window.history.pushState(null, '', window.location.href);
    noBack();
    window.addEventListener('popstate', noBack);
    return () => {
      window.removeEventListener('pointerdown', touch, true);
      window.removeEventListener('popstate', noBack);
      clearInterval(id);
      lock?.release?.();
    };
  }, [cfg]);
  if (!cfg) return null;
  const corner = () => {
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < 1500), now];
    if (taps.current.length < 3) return;
    taps.current = [];
    const pin = window.prompt('Staff PIN to leave kiosk mode');
    if (pin && cfg.exit_pin && pin === cfg.exit_pin) {
      setKioskConfig(null);
      document.exitFullscreen?.().catch(() => {});
      window.location.assign('/restaurant/login');
    }
  };
  return <button type="button" aria-label="Staff" onClick={corner} className="fixed left-0 top-0 z-[100] size-12 opacity-0" />;
}

export default KioskGuard;
