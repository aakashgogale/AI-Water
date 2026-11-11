'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/shared/ui/toast';
import { errorMessage, panelFetch, usePanelAuth } from './client';

/** Every panel query lives under this prefix so realtime events can refresh them together. */
export const panelKeys = {
  all: ['panel'],
  cafe: ['panel', 'cafe'],
  board: ['panel', 'board'],
  overview: ['panel', 'overview'],
  growth: ['panel', 'growth'],
  calls: ['panel', 'calls'],
  tables: ['panel', 'tables'],
  tablesLive: ['panel', 'tables-live'],
  menu: ['panel', 'menu'],
  menuImports: ['panel', 'menu-imports'],
  menuImport: (id) => ['panel', 'menu-import', id],
  orders: (filters) => ['panel', 'orders', filters ?? {}],
  order: (id) => ['panel', 'order', id],
  report: (from, to) => ['panel', 'report', from, to],
  customers: (q, consentOnly) => ['panel', 'customers', q, consentOnly],
  staff: ['panel', 'staff'],
  feedback: ['panel', 'feedback'],
  feedbackSummary: (days) => ['panel', 'feedback', 'summary', days],
  feedbackList: (status, days) => ['panel', 'feedback', 'list', status, days],
  openComplaints: ['panel', 'feedback', 'list', 'open', 0],
  dishInsights: (days) => ['panel', 'dish-insights', days],
  brief: (date) => ['panel', 'brief', date ?? 'today'],
  briefHistory: (days) => ['panel', 'brief-history', days],
};

const enabled = () => Boolean(usePanelAuth.getState().session);

// ------------------------------------------------------------------ Auth

export function loginRequest(email, password) {
  // Signing in twice is harmless, so a dropped first attempt (server waking up) is retried.
  return panelFetch('/v1/auth/login', { method: 'POST', body: { email, password }, anonymous: true, retry: true });
}

/** Uploads a JPEG/PNG/WebP (max 5MB) and returns `{ url }`; local uploads come back as `/uploads/...`. */
export function uploadImageRequest(file) {
  const formData = new FormData();
  formData.append('file', file);
  return panelFetch('/v1/uploads/image', { method: 'POST', formData, noMock: true });
}

export function registerOwnerRequest(input) {
  return panelFetch('/v1/auth/register-owner', { method: 'POST', body: input, anonymous: true });
}

// ------------------------------------------------------------------ Queries

export function useCafe() {
  return useQuery({ queryKey: panelKeys.cafe, queryFn: () => panelFetch('/v1/cafes/me'), enabled: enabled() });
}

export function useBoard() {
  return useQuery({
    queryKey: panelKeys.board,
    queryFn: () => panelFetch('/v1/board'),
    enabled: enabled(),
    staleTime: 5_000,
    // Safety net if the socket silently drops: the board never goes stale for long.
    refetchInterval: 30_000,
  });
}

/** Today's numbers for the sidebar; refreshed by realtime events and a 60s safety poll. */
export function useOverview() {
  return useQuery({
    queryKey: panelKeys.overview,
    queryFn: () => panelFetch('/v1/admin/overview'),
    enabled: enabled(),
    staleTime: 10_000,
    refetchInterval: 60_000,
  });
}

export function useStaffCalls() {
  return useQuery({
    queryKey: panelKeys.calls,
    queryFn: () => panelFetch('/v1/admin/staff-calls', { query: { status: 'active' } }),
    enabled: enabled(),
    staleTime: 5_000,
    refetchInterval: 30_000,
  });
}

export function useTables() {
  return useQuery({ queryKey: panelKeys.tables, queryFn: () => panelFetch('/v1/tables'), enabled: enabled() });
}

export function useLiveTables() {
  return useQuery({
    queryKey: panelKeys.tablesLive,
    queryFn: () => panelFetch('/v1/admin/tables/live'),
    enabled: enabled(),
    staleTime: 5_000,
    refetchInterval: 60_000,
  });
}

export function useFullMenu() {
  return useQuery({ queryKey: panelKeys.menu, queryFn: () => panelFetch('/v1/admin/menu'), enabled: enabled() });
}

export function useOrders(filters = {}) {
  return useQuery({
    queryKey: panelKeys.orders(filters),
    queryFn: () => panelFetch('/v1/admin/orders', { query: { ...filters } }),
    enabled: enabled(),
    staleTime: 10_000,
    placeholderData: (prev) => prev,
  });
}

export function useOrder(id) {
  return useQuery({
    queryKey: panelKeys.order(id ?? ''),
    queryFn: () => panelFetch(`/v1/admin/orders/${id}`),
    enabled: enabled() && Boolean(id),
    staleTime: 5_000,
  });
}

export function useReport(from, to) {
  return useQuery({
    queryKey: panelKeys.report(from, to),
    queryFn: () => panelFetch('/v1/admin/reports/summary', { query: { date_from: from, date_to: to } }),
    enabled: enabled(),
  });
}

/** Sales and growth since the restaurant started FoodGo (refreshes every minute while open). */
export function useGrowth() {
  return useQuery({
    queryKey: panelKeys.growth,
    queryFn: () => panelFetch('/v1/growth'),
    enabled: enabled(),
    refetchInterval: 60_000,
  });
}

// ------------------------------------------------------------------ Guest reviews, dish insights, daily report

export function useFeedbackSummary(days) {
  return useQuery({
    queryKey: panelKeys.feedbackSummary(days),
    queryFn: () => panelFetch('/v1/feedback/summary', { query: { days } }),
    enabled: enabled(),
    placeholderData: (prev) => prev,
    refetchInterval: 60_000,
  });
}

export function useFeedbackList(status, days) {
  return useQuery({
    queryKey: panelKeys.feedbackList(status, days),
    queryFn: () => panelFetch('/v1/feedback', { query: { status, days } }),
    enabled: enabled(),
    placeholderData: (prev) => prev,
  });
}

/** Complaints nobody has closed yet, for the sidebar count and the Live orders banner. */
export function useOpenComplaints() {
  return useQuery({
    queryKey: panelKeys.openComplaints,
    queryFn: () => panelFetch('/v1/feedback', { query: { status: 'open' } }),
    enabled: enabled(),
    staleTime: 5_000,
    refetchInterval: 60_000,
  });
}

export function useDishInsights(days) {
  return useQuery({
    queryKey: panelKeys.dishInsights(days),
    queryFn: () => panelFetch('/v1/growth/dishes', { query: { days } }),
    enabled: enabled(),
    placeholderData: (prev) => prev,
    refetchInterval: 5 * 60_000,
  });
}

export function useDailyBrief(date) {
  return useQuery({
    queryKey: panelKeys.brief(date),
    queryFn: () => panelFetch('/v1/briefs/daily', { query: { date } }),
    enabled: enabled(),
    placeholderData: (prev) => prev,
    refetchInterval: date ? false : 60_000,
  });
}

export function useBriefHistory(days = 14) {
  return useQuery({
    queryKey: panelKeys.briefHistory(days),
    queryFn: () => panelFetch('/v1/briefs/history', { query: { days } }),
    enabled: enabled(),
    refetchInterval: 5 * 60_000,
  });
}

export function useCustomers(q, consentOnly) {
  return useQuery({
    queryKey: panelKeys.customers(q, consentOnly),
    queryFn: () => panelFetch('/v1/admin/customers', { query: { q, consent_only: consentOnly, limit: 500 } }),
    enabled: enabled(),
    placeholderData: (prev) => prev,
  });
}

export function useStaff() {
  return useQuery({ queryKey: panelKeys.staff, queryFn: () => panelFetch('/v1/admin/staff'), enabled: enabled() });
}

// ------------------------------------------------------------------ Mutations

/** Wraps a mutation with error toasts and refreshes the given query groups on success. */
function usePanelMutation(fn, opts) {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result, vars) => {
      opts.invalidate.forEach((queryKey) => qc.invalidateQueries({ queryKey }));
      if (opts.success) toast(typeof opts.success === 'string' ? opts.success : opts.success(result, vars), 'success', 2500);
    },
    onError: (err) => toast(errorMessage(err), 'danger', 6000),
  });
}

const ORDER_GROUPS = [panelKeys.board, panelKeys.overview, panelKeys.tablesLive, ['panel', 'orders'], ['panel', 'order']];

export function useTransitionOrder() {
  return usePanelMutation(
    (v) =>
      panelFetch(`/v1/orders/${v.orderId}/transition`, { method: 'POST', body: { to_status: v.to, notes: v.notes } }),
    { invalidate: ORDER_GROUPS }
  );
}

export function useVerifyPayment() {
  return usePanelMutation(
    (v) =>
      panelFetch(`/v1/orders/${v.orderId}/verify-payment`, {
        method: 'POST',
        body: { action: v.approve ? 'approve' : 'reject', rejection_reason: v.reason },
      }),
    { invalidate: ORDER_GROUPS, success: (_, v) => (v.approve ? 'Payment approved, sent to kitchen' : 'Payment rejected, customer notified') }
  );
}

export function useMarkPaid() {
  return usePanelMutation(
    (v) =>
      panelFetch(`/v1/admin/orders/${v.orderId}/mark-paid`, { method: 'POST', body: { method: v.method } }),
    { invalidate: ORDER_GROUPS, success: 'Payment recorded' }
  );
}

export function useUpdateCall() {
  return usePanelMutation(
    (v) =>
      panelFetch(`/v1/admin/staff-calls/${v.callId}/${v.action}`, { method: 'POST' }),
    { invalidate: [panelKeys.calls, panelKeys.overview, panelKeys.tablesLive] }
  );
}

/** The owner's monthly sales and orders from before FoodGo, which Growth compares against. */
export function useSaveBaseline() {
  return usePanelMutation((b) => panelFetch('/v1/growth/baseline', { method: 'PUT', body: b }), {
    invalidate: [panelKeys.growth],
    success: 'Saved. Growth now compares against these figures.',
  });
}

export function useClearBaseline() {
  return usePanelMutation(() => panelFetch('/v1/growth/baseline', { method: 'DELETE' }), {
    invalidate: [panelKeys.growth],
    success: 'Removed your earlier figures.',
  });
}

export function useFeedbackAction() {
  return usePanelMutation(
    (v) => panelFetch(`/v1/feedback/${v.id}/action`, { method: 'POST', body: { action: v.action, note: v.note } }),
    {
      invalidate: [panelKeys.feedback, ['panel', 'brief']],
      success: (_, v) => ({ acknowledge: 'Marked as on your way', resolve: 'Complaint closed', reopen: 'Complaint reopened' })[v.action],
    }
  );
}

export function useSendBrief() {
  return usePanelMutation((v) => panelFetch('/v1/briefs/daily/send', { method: 'POST', query: { date: v?.date } }), {
    invalidate: [['panel', 'brief'], ['panel', 'brief-history']],
    success: 'Sent to your WhatsApp',
  });
}

export function useUpdateCafe() {
  return usePanelMutation(
    (patch) => panelFetch('/v1/cafes/settings', { method: 'PATCH', body: patch }),
    {
      invalidate: [panelKeys.cafe],
      success: (_, patch) =>
        patch.storefront ? 'Published. Diners now see the new look on every table link and QR code.' : 'Settings saved',
    }
  );
}

export function useCreateTable() {
  return usePanelMutation(
    (v) =>
      panelFetch('/v1/tables', { method: 'POST', body: { ...v, is_active: true } }),
    { invalidate: [panelKeys.tables, panelKeys.tablesLive], success: (t) => `Table ${t.number} added` }
  );
}

export function useUpdateTable() {
  return usePanelMutation(
    (v) =>
      panelFetch(`/v1/admin/tables/${v.id}`, { method: 'PATCH', body: v.patch }),
    { invalidate: [panelKeys.tables, panelKeys.tablesLive], success: 'Table updated' }
  );
}

export function useRegenerateQr() {
  return usePanelMutation(
    (id) => panelFetch(`/v1/admin/tables/${id}/regenerate-qr`, { method: 'POST' }),
    { invalidate: [panelKeys.tables, panelKeys.tablesLive], success: 'New QR issued. Reprint it; the old one no longer works.' }
  );
}

export function useSaveMenuItem() {
  return usePanelMutation(
    (v) =>
      v.id
        ? panelFetch(`/v1/menu/items/${v.id}`, { method: 'PATCH', body: v.data })
        : panelFetch('/v1/menu/items', { method: 'POST', body: v.data }),
    { invalidate: [panelKeys.menu] }
  );
}

export function useDeleteMenuItem() {
  return usePanelMutation((id) => panelFetch(`/v1/admin/menu/items/${id}`, { method: 'DELETE' }), {
    invalidate: [panelKeys.menu],
    success: 'Item deleted',
  });
}

// ------------------------------------------------------------------ Menu photo import
// Photos are read into a draft; nothing reaches the live menu until the owner publishes it.

export function useMenuImportConfig() {
  return useQuery({
    queryKey: ['panel', 'menu-import-config'],
    queryFn: () => panelFetch('/v1/menu/imports/config', { noMock: true }),
    enabled: enabled(),
    staleTime: 5 * 60_000,
  });
}

export function useMenuImports() {
  return useQuery({ queryKey: panelKeys.menuImports, queryFn: () => panelFetch('/v1/menu/imports', { noMock: true }), enabled: enabled() });
}

export function useMenuImport(id) {
  return useQuery({
    queryKey: panelKeys.menuImport(id),
    queryFn: () => panelFetch(`/v1/menu/imports/${id}`, { noMock: true }),
    enabled: enabled() && Boolean(id),
    // The review screen keeps its own copy of the edits; refetching only refreshes AI photo progress.
    staleTime: Infinity,
    refetchInterval: (query) => (query.state.data?.images_status === 'running' ? 3000 : false),
  });
}

export function useCreateMenuImport() {
  return usePanelMutation(
    ({ files, generateImages }) => {
      const formData = new FormData();
      files.forEach((file) => formData.append('files', file));
      formData.append('generate_images', generateImages ? 'true' : 'false');
      return panelFetch('/v1/menu/imports', { method: 'POST', formData, noMock: true });
    },
    { invalidate: [panelKeys.menuImports] }
  );
}

export function useSaveMenuImport() {
  return usePanelMutation(
    (v) => panelFetch(`/v1/menu/imports/${v.id}`, { method: 'PUT', body: { items: v.items }, noMock: true }),
    { invalidate: [panelKeys.menuImports] }
  );
}

export function useCreateMissingImportPhotos() {
  // Refetching the import picks up the "running" state, which starts the progress polling.
  return usePanelMutation((id) => panelFetch(`/v1/menu/imports/${id}/images`, { method: 'POST', noMock: true }), {
    invalidate: [['panel', 'menu-import']],
    success: 'Creating the missing photos…',
  });
}

export function usePublishMenuImport() {
  return usePanelMutation((id) => panelFetch(`/v1/menu/imports/${id}/publish`, { method: 'POST', noMock: true }), {
    invalidate: [panelKeys.menu, panelKeys.menuImports],
    success: (r) => `${r.published_item_count} dish${r.published_item_count === 1 ? ' is' : 'es are'} now live on your menu`,
  });
}

export function useDiscardMenuImport() {
  return usePanelMutation((id) => panelFetch(`/v1/menu/imports/${id}`, { method: 'DELETE', noMock: true }), {
    invalidate: [panelKeys.menuImports],
    success: 'Import discarded. Nothing was added to your menu.',
  });
}

export function useCreateCategory() {
  return usePanelMutation(
    (v) =>
      panelFetch('/v1/menu/categories', { method: 'POST', body: { is_active: true, ...v } }),
    { invalidate: [panelKeys.menu], success: (c) => `Category "${c.name}" added` }
  );
}

export function useUpdateCategory() {
  return usePanelMutation(
    (v) =>
      panelFetch(`/v1/admin/menu/categories/${v.id}`, { method: 'PATCH', body: v.patch }),
    { invalidate: [panelKeys.menu] }
  );
}

export function useDeleteCategory() {
  return usePanelMutation((id) => panelFetch(`/v1/admin/menu/categories/${id}`, { method: 'DELETE' }), {
    invalidate: [panelKeys.menu],
    success: 'Category deleted',
  });
}

export function useSaveDeal() {
  return usePanelMutation(
    (v) =>
      v.id
        ? panelFetch(`/v1/admin/menu/deals/${v.id}`, { method: 'PATCH', body: v.data })
        : panelFetch('/v1/menu/deals', { method: 'POST', body: v.data }),
    { invalidate: [panelKeys.menu], success: 'Offer saved' }
  );
}

export function useDeleteDeal() {
  return usePanelMutation((id) => panelFetch(`/v1/admin/menu/deals/${id}`, { method: 'DELETE' }), {
    invalidate: [panelKeys.menu],
    success: 'Offer deleted',
  });
}

export function useCreateStaff() {
  return usePanelMutation(
    (v) =>
      panelFetch('/v1/auth/staff', {
        method: 'POST',
        body: { ...v, cafe_id: usePanelAuth.getState().session?.cafe_id },
      }),
    { invalidate: [panelKeys.staff], success: (s) => `${s.name} can now log in` }
  );
}

export function useUpdateStaff() {
  return usePanelMutation(
    (v) =>
      panelFetch(`/v1/admin/staff/${v.id}`, { method: 'PATCH', body: v.patch }),
    { invalidate: [panelKeys.staff], success: 'Staff updated' }
  );
}

export function useResetStaffPassword() {
  return usePanelMutation(
    (v) =>
      panelFetch(`/v1/admin/staff/${v.id}/reset-password`, { method: 'POST', body: { password: v.password } }),
    { invalidate: [], success: 'Password changed' }
  );
}

// ------------------------------------------------------------------ Bills

/** Opens the printable bill. The window opens synchronously so popup blockers allow it. */
export async function printBill(orderId) {
  const win = window.open('', '_blank', 'width=420,height=720');
  try {
    const html = await panelFetch(`/v1/admin/bills/${orderId}/print`, { asText: true });
    if (!win) throw new Error('Allow pop-ups for this site to print bills');
    win.document.open();
    win.document.write(html);
    win.document.close();
  } catch (err) {
    win?.close();
    throw err;
  }
}

