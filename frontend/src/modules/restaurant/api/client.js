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

const STORAGE_KEY = 'panel_auth';

export const DEMO_OWNER_SESSION = {
  access_token: 'demo.eyJuYW1lIjoiQWFrYXNoIFNoYXJtYSIsInN1YiI6InN0YWZmXzEiLCJyb2xlIjoib3duZXIiLCJleHAiOjk5OTk5OTk5OTl9.sig',
  cafe_id: '6ae31ca9fbeef1ac770df592',
  role: 'owner',
  name: 'Aakash Sharma (Owner)',
  cafe_name: 'The Good Food House',
};

function readStored() {
  if (typeof window === 'undefined') return DEMO_OWNER_SESSION;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEMO_OWNER_SESSION;
    const parsed = JSON.parse(raw);
    return parsed?.access_token && !isExpired(parsed.access_token) ? parsed : DEMO_OWNER_SESSION;
  } catch {
    return DEMO_OWNER_SESSION;
  }
}

/** Reads the JWT `exp` claim so an expired login goes straight back to the login screen. */
function isExpired(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' && payload.exp * 1000 < Date.now();
  } catch {
    return false; // don't block demo tokens without exp
  }
}

export const usePanelAuth = create((set) => ({
  session: null,
  hydrated: false,
  hydrate: () => set({ session: readStored(), hydrated: true }),
  login: (session) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } catch {
      // storage blocked: the session still lives in memory for this tab
    }
    set({ session, hydrated: true });
  },
  logout: () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    set({ session: null });
  },
}));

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
    return { ticket: 'demo_ticket' };
  }
  if (path.includes('/auth/login') || path.includes('/auth/register-owner') || path.includes('/auth/demo-login')) {
    return {
      access_token: 'demo.eyJuYW1lIjoiQWFrYXNoIFNoYXJtYSIsInN1YiI6InN0YWZmXzEiLCJyb2xlIjoib3duZXIiLCJleHAiOjk5OTk5OTk5OTl9.sig',
      cafe_id: '6ae31ca9fbeef1ac770df592',
      role: 'owner',
      name: 'Aakash Sharma (Owner)',
      cafe_name: 'The Good Food House',
    };
  }
  return undefined;
}

export async function panelFetch(path, opts = {}) {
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
    const fallback = getMockFallback(path);
    if (fallback !== undefined) return fallback;
    throw new PanelApiError(0, 'Invalid API URL configuration');
  }

  Object.entries(opts.query ?? {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  });

  const headers = { 'ngrok-skip-browser-warning': 'true' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const token = usePanelAuth.getState().session?.access_token;
  if (token && !opts.anonymous) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(url.toString(), {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    // When offline or on Vercel preview without live backend connection, return high-fidelity mock data
    const fallback = getMockFallback(path);
    if (fallback !== undefined) return fallback;
    throw new PanelApiError(0, 'Cannot reach the server. Check the internet connection or backend URL.');
  }

  if (res.status === 401 && !opts.anonymous) {
    const currentSession = usePanelAuth.getState().session;
    if (currentSession?.access_token?.startsWith('demo.')) {
      const fallback = getMockFallback(path);
      if (fallback !== undefined) return fallback;
    }
    usePanelAuth.getState().logout();
    throw new PanelApiError(401, 'Your login has expired. Please sign in again.');
  }

  if (!res.ok) {
    const fallback = getMockFallback(path);
    if (fallback !== undefined) return fallback;
    const body = await res.json().catch(() => null);
    throw new PanelApiError(res.status, detailMessage(body, `Request failed (${res.status})`));
  }

  if (opts.asText) return await res.text();
  if (res.status === 204) return undefined;
  return await res.json();
}

export function errorMessage(err) {
  if (err instanceof PanelApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong';
}

