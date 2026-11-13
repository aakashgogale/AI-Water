import { panelFetch } from '@/modules/restaurant/api/client';

/** Restaurant subscriptions for platform admins. Every call throws on failure. */
const ADMIN = { noMock: true, admin: true };
const post = (path, body) => panelFetch(path, { ...ADMIN, method: 'POST', body });

export const adminBilling = {
  overview: () => panelFetch('/v1/admin/billing/overview', ADMIN),
  cafes: (status) => panelFetch('/v1/admin/billing/cafes', { ...ADMIN, query: { status } }),
  cafe: (id) => panelFetch(`/v1/admin/billing/cafes/${id}`, ADMIN),
  invoices: (cafe_id) => panelFetch('/v1/admin/billing/invoices', { ...ADMIN, query: { cafe_id } }),
  webhooks: () => panelFetch('/v1/admin/billing/webhooks', ADMIN),
  trial: (id, body) => post(`/v1/admin/billing/cafes/${id}/trial`, body),
  manualPlan: (id, plan_key) => post(`/v1/admin/billing/cafes/${id}/manual-plan`, { plan_key }),
  cancel: (id, at_cycle_end) => post(`/v1/admin/billing/cafes/${id}/cancel`, { at_cycle_end }),
  pause: (id) => post(`/v1/admin/billing/cafes/${id}/pause`),
  resume: (id) => post(`/v1/admin/billing/cafes/${id}/resume`),
  sync: (id) => post(`/v1/admin/billing/cafes/${id}/sync`),
  restoreOrdering: (id, days) => post(`/v1/admin/billing/cafes/${id}/restore-ordering`, { days }),
  markUnpaid: (id) => post(`/v1/admin/billing/cafes/${id}/mark-unpaid`),
  saveSettings: (body) => panelFetch('/v1/admin/settings', { ...ADMIN, method: 'PUT', body }),
  plans: () => panelFetch('/v1/admin/plans', ADMIN),
  async openInvoice(id) {
    const win = window.open('', '_blank');
    try {
      const html = await panelFetch(`/v1/billing/invoices/${id}/print`, { ...ADMIN, asText: true });
      if (win) {
        win.document.write(html);
        win.document.close();
      }
    } catch (err) {
      win?.close();
      throw err;
    }
  },
};

export const STATUS_META = {
  free: { label: 'Free', cls: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300' },
  trialing: { label: 'Trial', cls: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300' },
  active: { label: 'Paying', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' },
  past_due: { label: 'Payment failed', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300' },
  unpaid: { label: 'Unpaid', cls: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300' },
  paused: { label: 'Paused', cls: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300' },
  cancelled: { label: 'Cancelled', cls: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300' },
  manual: { label: 'Manual (not billed)', cls: 'bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300' },
};

export const rupees = (paise) =>
  `₹${((Number(paise) || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export const day = (ts) =>
  ts ? new Date(ts).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }) : '—';
