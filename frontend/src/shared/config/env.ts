const viteEnv = (typeof import.meta !== 'undefined' && (import.meta as any).env) || {};
const isProd = Boolean(viteEnv.PROD);

function trimSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

/**
 * API origin, e.g. https://api.example.com (no trailing slash, no /v1: endpoints already include it).
 * In development it defaults to the local backend. A production build with no value uses the page's own
 * origin, which only works behind a reverse proxy that forwards /v1, so set VITE_API_BASE_URL for static hosts.
 */
const apiBase = trimSlash(
  viteEnv.VITE_API_BASE_URL ||
    (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_API_BASE_URL) ||
    (isProd ? '' : 'http://localhost:8000'),
);

function deriveWsUrl(): string {
  const explicit =
    viteEnv.VITE_WS_URL || (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_WS_URL);
  if (explicit) return trimSlash(explicit);
  if (/^https?:\/\//.test(apiBase)) return apiBase.replace(/^http/, 'ws');
  if (typeof window !== 'undefined') {
    return `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`;
  }
  return 'ws://localhost:8000';
}

export const env = {
  NEXT_PUBLIC_API_BASE_URL: apiBase,
  NEXT_PUBLIC_WS_URL: deriveWsUrl(),
  NEXT_PUBLIC_CUSTOMER_APP_URL:
    viteEnv.VITE_CUSTOMER_APP_URL ||
    (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_CUSTOMER_APP_URL) ||
    '',
  /** Canned demo data when the API is unreachable. Never enable in production. */
  ENABLE_DEMO_FALLBACK: !isProd && viteEnv.VITE_ENABLE_DEMO_FALLBACK === 'true',
  /**
   * Shows a "Demo payment" button on the diner's UPI step that submits a fake DEMO… reference instead of
   * paying, so the full order flow (payment to verify -> new order -> kitchen) can be tested without money.
   * Staff still verify it in the panel. Turn it off before real diners use the app.
   */
  ENABLE_DEMO_PAYMENTS: viteEnv.VITE_ENABLE_DEMO_PAYMENTS === 'true',
};

export default env;
