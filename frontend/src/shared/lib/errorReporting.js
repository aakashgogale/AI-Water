import { env } from '@/shared/config/env';

/**
 * Sends browser crashes to the backend, where they are grouped on the admin Platform Health page. Kept light:
 * the same error is sent once, at most a few per minute, and a failing report is dropped silently.
 */
const sent = new Set();
let windowStart = 0;
let inWindow = 0;
const MAX_PER_MINUTE = 5;

function sourceForPath(pathname) {
  if (pathname.startsWith('/admin')) return 'admin';
  if (pathname.startsWith('/restaurant')) return 'panel';
  return 'diner';
}

export function reportClientError(error, extra = {}) {
  try {
    const message = String(error?.message || error || 'Unknown error').slice(0, 500);
    const kind = String(error?.name || extra.kind || 'Error').slice(0, 80);
    if (!message || /ResizeObserver loop|Script error\.?$/i.test(message)) return; // browser noise, not our bugs
    const key = `${kind}:${message}`;
    if (sent.has(key)) return;
    const now = Date.now();
    if (now - windowStart > 60_000) {
      windowStart = now;
      inWindow = 0;
    }
    if (inWindow >= MAX_PER_MINUTE) return;
    inWindow += 1;
    sent.add(key);
    const base = env.NEXT_PUBLIC_API_BASE_URL || '';
    const url = new URL(`${base}/v1/public/client-errors`, window.location.origin);
    fetch(url.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        source: sourceForPath(window.location.pathname),
        kind,
        message,
        stack: String(error?.stack || extra.componentStack || '').slice(0, 4000) || undefined,
        url: window.location.href.slice(0, 300),
      }),
    }).catch(() => {});
  } catch {
    // reporting must never cause another error
  }
}

/** Uncaught errors and unhandled promise rejections anywhere in the app. */
export function installGlobalErrorReporting() {
  if (typeof window === 'undefined' || window.__errorReportingInstalled) return;
  window.__errorReportingInstalled = true;
  window.addEventListener('error', (e) => reportClientError(e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => {
    const reason = e.reason;
    // Refused API calls are shown to the user already; only real crashes are reported.
    if (reason && (reason.name === 'PanelApiError' || typeof reason.status === 'number')) return;
    reportClientError(reason instanceof Error ? reason : new Error(String(reason)), { kind: 'UnhandledRejection' });
  });
}
