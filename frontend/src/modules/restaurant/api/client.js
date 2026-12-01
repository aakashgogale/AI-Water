import { create } from 'zustand';
import { env } from '@/shared/config/env';
import {
  mockBoard,
  mockCafe,
  mockCalls,
  mockCustomers,
  mockMenu,
  mockOverview,
  mockReport,
  mockStaff,
  mockTables,
  mockLiveTables,
} from './mockData';

function readStored(storageKey) {
  if (typeof window === 'undefined') return null;
  try {
    // "Remember me" logins live in localStorage; the rest only for this tab, in sessionStorage.
    // A tab-only login (sessionStorage) wins in its own tab, e.g. a support "view as" next to a normal login.
    const raw = sessionStorage.getItem(storageKey) ?? localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.access_token && !isExpired(parsed.access_token) ? parsed : null;
  } catch {
    return null;
  }
}

/** Reads the JWT `exp` claim so an expired login goes straight back to the login screen. */
function isExpired(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    // Real sessions always carry exp; anything without it (e.g. an old demo token) is not a valid login.
    return typeof payload.exp !== 'number' || payload.exp * 1000 < Date.now();
  } catch {
    return true; // an unreadable token is not a usable session
  }
}

function createAuthStore(storageKey) {
  return create((set) => ({
    session: null,
    hydrated: false,
    hydrate: () => set({ session: readStored(storageKey), hydrated: true }),
    login: (session, { remember = true, tabOnly = false } = {}) => {
      try {
        const keep = remember && !tabOnly ? localStorage : sessionStorage;
        const drop = remember && !tabOnly ? sessionStorage : localStorage;
        if (!tabOnly) drop.removeItem(storageKey);
        keep.setItem(storageKey, JSON.stringify(session));
      } catch {
        // storage blocked: the session still lives in memory for this tab
      }
      set({ session, hydrated: true });
    },
    /** Merges fresh details (a new token, a changed role) into the session, wherever it is stored. */
    update: (patch) =>
      set((state) => {
        if (!state.session) return state;
        const session = { ...state.session, ...patch };
        try {
          const store = sessionStorage.getItem(storageKey) !== null ? sessionStorage : localStorage;
          store.setItem(storageKey, JSON.stringify(session));
        } catch {
          // storage blocked: memory only
        }
        return { session };
      }),
    logout: () => {
      try {
        if (sessionStorage.getItem(storageKey) !== null) {
          sessionStorage.removeItem(storageKey); // a tab-only login ends here; the remembered one stays
        } else {
          localStorage.removeItem(storageKey);
        }
      } catch {
        // ignore
      }
      set({ session: null });
    },
  }));
}

/** Restaurant owner/staff login. */
export const usePanelAuth = createAuthStore('panel_auth');

/** Platform admin login: kept apart so signing in to one panel never affects the other. */
export const useAdminAuth = createAuthStore('admin_auth');

export class PanelApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.name = 'PanelApiError';
  }
}

function detailMessage(body, fallback) {
  const detail = body?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail) && detail.length) {
    return detail.map((d) => `${(d.loc || []).slice(-1)[0] ?? ''}: ${d.msg}`).join(', ');
  }
  return fallback;
}

function getMockFallback(path) {
  if (path.includes('/cafes/me') || path.includes('/cafes/settings')) return mockCafe;
  if (path.includes('/board')) return mockBoard;
  if (path.includes('/admin/overview')) return mockOverview;
  if (path.includes('/staff-calls')) return mockCalls;
  if (path.includes('/tables/live')) return mockLiveTables;
  if (path.includes('/admin/tables') || path.includes('/tables')) return mockTables;
  if (path.includes('/admin/reports') || path.includes('/report')) return mockReport;
  if (path.includes('/admin/customers')) return mockCustomers;
  if (path.includes('/admin/staff') || path.includes('/auth/staff')) return mockStaff;
  if (path.includes('/bills') && path.includes('/print')) return '<html><body><h1>Receipt</h1></body></html>';
  if (path.match(/\/orders\/ord_[^/]+/) || path.match(/\/orders\/[^/]+$/)) {
    const id = path.split('/').pop()?.split('?')[0];
    const found = mockBoard.orders.find((o) => o.id === id) || mockBoard.orders[0];
    return found;
  }
  if (path.includes('/admin/orders') || path.includes('/orders')) {
    return { orders: mockBoard.orders, total: mockBoard.orders.length };
  }
  if (path.includes('/menu/categories')) return mockMenu.categories[0];
  if (path.includes('/menu/deals')) return mockMenu.deals[0];
  if (path.includes('/menu/items')) return mockMenu.categories[0].items[0];
  if (path.includes('/menu')) return mockMenu;
  if (path.includes('/ws-ticket')) {
    return { ticket: 'live_ticket' };
  }
  return undefined;
}

// A server that is restarting, or waking from sleep (Render's free plan), refuses or drops the first
// connections. Reads and sign-in are safe to send again; other writes are not retried.
const NETWORK_RETRY_DELAYS_MS = [1500, 4000];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function unreachableMessage() {
  const base = env.NEXT_PUBLIC_API_BASE_URL || '';
  if (/localhost|127\.0\.0\.1/.test(base)) {
    return `The backend at ${base} is not running. Start it with run_backend.bat (or run_all.bat) and try again.`;
  }
  return 'Cannot reach the server. It may be waking up, so please try again in a minute and check your internet connection.';
}

export async function panelFetch(path, opts = {}) {
  // Canned data is a local-development convenience only; real failures must surface to the user.
  const demoFallback = (p) => (env.ENABLE_DEMO_FALLBACK && !opts.noMock ? getMockFallback(p) : undefined);

  let url;
  try {
    const rawBase = env.NEXT_PUBLIC_API_BASE_URL || '';
    if (rawBase.startsWith('http://') || rawBase.startsWith('https://')) {
      url = new URL(`${rawBase}${path}`);
    } else if (typeof window !== 'undefined') {
      url = new URL(`${window.location.origin}${rawBase}${path}`);
    } else {
      url = new URL(`http://localhost:8000${rawBase}${path}`);
    }
  } catch {
    const fallback = demoFallback(path);
    if (fallback !== undefined) return fallback;
    throw new PanelApiError(0, 'Invalid API URL configuration');
  }

  Object.entries(opts.query ?? {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  });

  const headers = { 'ngrok-skip-browser-warning': 'true' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  // `rawBody`: a file's text sent as it is (e.g. a payout CSV), with its own content type.
  if (opts.rawBody !== undefined) headers['Content-Type'] = opts.contentType || 'text/plain';
  const auth = opts.admin ? useAdminAuth : usePanelAuth;
  const token = auth.getState().session?.access_token;
  if (token && !opts.anonymous) headers.Authorization = `Bearer ${token}`;

  const method = opts.method ?? 'GET';
  const retries = method === 'GET' || opts.retry ? NETWORK_RETRY_DELAYS_MS : [];
  let res;
  for (let attempt = 0; ; attempt += 1) {
    try {
      res = await fetch(url.toString(), {
        method,
        headers,
        // `formData` is for file uploads; the browser sets the multipart Content-Type itself.
        body: opts.formData ?? opts.rawBody ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      });
      break;
    } catch {
      if (attempt < retries.length) {
        await sleep(retries[attempt]);
        continue;
      }
      const fallback = demoFallback(path);
      if (fallback !== undefined) return fallback;
      throw new PanelApiError(0, unreachableMessage());
    }
  }

  if (res.status === 401 && !opts.anonymous) {
    auth.getState().logout();
    throw new PanelApiError(401, 'Your login has expired. Please sign in again.');
  }

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message = detailMessage(body, `Request failed (${res.status})`);
    if (res.status === 402 && !opts.admin && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('plan-limit', {
        detail: { message, feature: res.headers.get('X-Plan-Limit'), plan: res.headers.get('X-Upgrade-Plan') },
      }));
    }
    throw new PanelApiError(res.status, message);
  }

  if (opts.asText) return await res.text();
  if (opts.asBlob) return await res.blob();
  if (res.status === 204) return undefined;
  return await res.json();
}

export function errorMessage(err) {
  if (err instanceof PanelApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong';
}

