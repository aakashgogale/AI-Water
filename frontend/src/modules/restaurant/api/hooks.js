'use client';

import * as React from 'react';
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
  dayCloseAll: ['panel', 'day-close'],
  dayClose: (day) => ['panel', 'day-close', 'day', day ?? 'today'],
  dayCloseHistory: ['panel', 'day-close', 'history'],
  menuHealth: ['panel', 'menu-health'],
  stock: ['panel', 'stock'],
  tableBill: (number) => ['panel', 'table-bill', String(number)],
  pushConfig: ['panel', 'push', 'config'],
  pushDevices: ['panel', 'push', 'devices'],
  campaigns: ['panel', 'campaigns'],
  campaignOverview: ['panel', 'campaigns', 'overview'],
  campaignIdeas: ['panel', 'campaigns', 'ideas'],
  campaign: (id) => ['panel', 'campaigns', 'detail', id],
  campaignAudience: (segment, days, dish) => ['panel', 'campaigns', 'audience', segment, days ?? null, dish ?? null],
  printing: ['panel', 'printing'],
  printJobs: (orderId) => ['panel', 'printing', 'jobs', orderId ?? 'all'],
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
  // Refreshed every minute: whether the diner menu is open follows the clock (opening hours).
  return useQuery({ queryKey: panelKeys.cafe, queryFn: () => panelFetch('/v1/cafes/me'), enabled: enabled(), refetchInterval: 60_000 });
}

/** Feature flags for this restaurant ({"pos.fast_billing": true, ...}); unknown or loading = default on the server. */
export function useFlags() {
  return useQuery({ queryKey: ['panel', 'flags'], queryFn: () => panelFetch('/v1/flags', { noMock: true }), enabled: enabled(), staleTime: 60_000 });
}

// ------------------------------------------------------------------ Kitchen stations & captain (M10)
/** Stations for the kitchen screens; errors (plan or switched off) leave the plain kitchen display. */
export function useKdsStations() {
  return useQuery({
    queryKey: ['panel', 'kds', 'stations'],
    queryFn: () => panelFetch('/v1/kds/stations', { noMock: true }),
    enabled: enabled(),
    retry: false,
    staleTime: 60_000,
  });
}

export function useKdsBoard(stationId) {
  return useQuery({
    queryKey: ['panel', 'kds', 'board', stationId],
    queryFn: () => panelFetch('/v1/kds/board', { noMock: true, query: { station_id: stationId } }),
    enabled: enabled() && Boolean(stationId),
    refetchInterval: 4_000,
  });
}

export function useKdsStats() {
  return useQuery({ queryKey: ['panel', 'kds', 'stats'], queryFn: () => panelFetch('/v1/kds/stats', { noMock: true }), enabled: enabled(), retry: false, refetchInterval: 60_000 });
}

export function useKdsBump() {
  return usePanelMutation(
    (v) => panelFetch(`/v1/kds/orders/${v.orderId}/bump`, { method: 'POST', body: { station_id: v.stationId, status: v.status } }),
    { invalidate: [['panel', 'kds'], ['panel', 'board']] }
  );
}

/** Captain: send held dishes (one course, or all) to the kitchen. */
export function useFireCourse() {
  return usePanelMutation(
    (v) => panelFetch(`/v1/kds/orders/${v.orderId}/fire`, { method: 'POST', body: v.course ? { course: v.course } : {} }),
    { invalidate: [['panel', 'kds'], ['panel', 'board'], ['panel', 'tables-live']], success: (r) => `Sent ${r.fired} dish${r.fired === 1 ? '' : 'es'} to the kitchen` }
  );
}

// ------------------------------------------------------------------ Advanced inventory (M5)
const INV = ['panel', 'inventory'];
const invGet = (path, query) => panelFetch(`/v1/inventory${path}`, { noMock: true, query });

export function useInventorySettings() {
  return useQuery({ queryKey: [...INV, 'settings'], queryFn: () => invGet('/settings'), enabled: enabled(), retry: false });
}
export function useInventorySetup() {
  return useQuery({ queryKey: [...INV, 'setup'], queryFn: () => invGet('/setup'), enabled: enabled(), retry: false });
}
export function useKeySuggestions(on = true) {
  return useQuery({ queryKey: [...INV, 'suggestions'], queryFn: () => invGet('/setup/suggestions'), enabled: enabled() && on, retry: false });
}
export function useIngredients(on = true) {
  return useQuery({ queryKey: [...INV, 'ingredients'], queryFn: () => invGet('/ingredients'), enabled: enabled() && on, retry: false });
}
export function useRecipes(on = true) {
  return useQuery({ queryKey: [...INV, 'recipes'], queryFn: () => invGet('/recipes'), enabled: enabled() && on, retry: false });
}
export function useInventoryReport(name, query, on = true) {
  return useQuery({ queryKey: [...INV, 'report', name, query], queryFn: () => invGet(`/reports/${name}`, query), enabled: enabled() && on, retry: false });
}
export function useStockMovements(on = true) {
  return useQuery({ queryKey: [...INV, 'movements'], queryFn: () => invGet('/movements', { limit: 100 }), enabled: enabled() && on, retry: false });
}
/** Any inventory read (vendors, purchase orders, receipts...). */
export function useInventoryData(path, query, on = true) {
  return useQuery({ queryKey: [...INV, 'data', path, query], queryFn: () => invGet(path, query), enabled: enabled() && on, retry: false });
}
/** Photo of a supplier's bill -> a draft receipt to check (nothing is saved). */
export function scanPurchaseBill(file) {
  const formData = new FormData();
  formData.append('file', file);
  return panelFetch('/v1/inventory/receipts/scan', { method: 'POST', formData, noMock: true });
}
/** Every inventory write: settings, ingredients, recipes, stock in/out, rebuild. `v` = {path, method, body}. */
export function useInventoryWrite(success) {
  return usePanelMutation((v) => panelFetch(`/v1/inventory${v.path}`, { method: v.method || 'POST', body: v.body, query: v.query }), {
    invalidate: [INV],
    success,
  });
}

export function useBoard() {
  return useQuery({
    queryKey: panelKeys.board,
    queryFn: () => panelFetch('/v1/board'),
    enabled: enabled(),
    staleTime: 5_000,
    // Safety net if the socket silently drops: the board never goes stale for long. Keep polling in a
    // background tab too, so a new order still rings when the panel isn't the window in front.
    refetchInterval: 30_000,
    refetchIntervalInBackground: true,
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

const offlineCache = {
  read(key) {
    try {
      return JSON.parse(localStorage.getItem(`panel_offline:${key}`) || 'null') ?? undefined;
    } catch {
      return undefined;
    }
  },
  write(key, value) {
    try {
      localStorage.setItem(`panel_offline:${key}`, JSON.stringify(value));
    } catch {
      // full: the screen just won't open offline
    }
    return value;
  },
};

export function useTables() {
  return useQuery({
    queryKey: panelKeys.tables,
    queryFn: async () => offlineCache.write('tables', await panelFetch('/v1/tables')),
    placeholderData: () => offlineCache.read('tables'), // shown at once and when offline (captain at the table)
    enabled: enabled(),
  });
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
  return useQuery({
    queryKey: panelKeys.menu,
    queryFn: async () => offlineCache.write('menu', await panelFetch('/v1/admin/menu')),
    placeholderData: () => offlineCache.read('menu'),
    enabled: enabled(),
  });
}

/** Combo ideas learnt from the restaurant's orders; fetched only once the owner opens the ideas panel. */
export function useComboIdeas(open) {
  return useQuery({
    queryKey: ['panel', 'combo-ideas'],
    queryFn: () => panelFetch('/v1/menu/combos/ideas', { noMock: true }),
    enabled: enabled() && Boolean(open),
    staleTime: 60_000,
  });
}

/** Whether this restaurant can sell combos now: its plan includes them and Settings has them on. */
export function useCombosAvailable() {
  const { data: cafe } = useCafe();
  const plan = cafe?.plan_info;
  return {
    inPlan: !plan || Boolean(plan.entitlements?.combos),
    switchedOn: cafe?.combos_enabled !== false,
    active: (!plan || Boolean(plan.entitlements?.combos)) && cafe?.combos_enabled !== false,
  };
}

export function useSuggestMenuItemMeta() {
  return useMutation({
    mutationFn: (payload) => panelFetch('/v1/menu/items/suggest-meta', { method: 'POST', body: payload, noMock: true }),
  });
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

/** Sales and growth since the restaurant started HelloTable (refreshes every minute while open). */
export function useGrowth(funnelDays = 30) {
  return useQuery({
    queryKey: [...panelKeys.growth, funnelDays],
    queryFn: () => panelFetch('/v1/growth', { query: { funnel_days: funnelDays } }),
    enabled: enabled(),
    placeholderData: (prev) => prev,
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
/**
 * The signed-in user and what they may use: `permissions` is the list the owner ticked for a staff login
 * (null for owners: everything) and `catalog` names every staff permission. Re-read often, so an owner's change
 * reaches an open panel within seconds; the server enforces it regardless.
 */
export function useMe() {
  return useQuery({
    queryKey: ['panel', 'me'],
    queryFn: () => panelFetch('/v1/auth/me', { noMock: true }),
    enabled: enabled(),
    staleTime: 15_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}

/**
 * `can('payments')` or `can(['menu_edit', 'menu_availability'])` (any one is enough). Owners can do everything;
 * a staff login can do what the owner ticked. Until it is known nothing is hidden (the server still refuses).
 */
export function useAccess() {
  const role = usePanelAuth((s) => s.session?.role);
  const { data: me } = useMe();
  const permissions = me?.permissions;
  const can = React.useCallback(
    (need) => {
      if (!need || role !== 'staff' || !Array.isArray(permissions)) return true;
      return (Array.isArray(need) ? need : [need]).some((p) => permissions.includes(p));
    },
    [role, permissions]
  );
  return { can, known: role !== 'staff' || Boolean(me), catalog: me?.catalog ?? [] };
}

export function useOpenComplaints({ enabled: allowed = true } = {}) {
  return useQuery({
    queryKey: panelKeys.openComplaints,
    queryFn: () => panelFetch('/v1/feedback', { query: { status: 'open' } }),
    enabled: enabled() && allowed,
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

/** One day's recorded collections, unpaid orders and saved close. Live via realtime events, plus a 60s safety poll. */
export function useDayClose(day) {
  return useQuery({
    queryKey: panelKeys.dayClose(day),
    queryFn: () => panelFetch('/v1/day-close', { query: { day: day || undefined } }),
    enabled: enabled(),
    refetchInterval: 60_000,
  });
}

export function useDayCloseHistory() {
  return useQuery({
    queryKey: panelKeys.dayCloseHistory,
    queryFn: () => panelFetch('/v1/day-close/history', { query: { limit: 30 } }),
    enabled: enabled(),
  });
}

export function useCloseDay() {
  return usePanelMutation((body) => panelFetch('/v1/day-close', { method: 'POST', body }), {
    invalidate: [panelKeys.dayCloseAll],
    success: 'Day closed',
  });
}

// ------------------------------------------------------------------ Menu health

/** Open menu problems with a 0-100 score; refreshed whenever the screen opens so edits elsewhere show up. */
export function useMenuHealth() {
  return useQuery({
    queryKey: panelKeys.menuHealth,
    queryFn: () => panelFetch('/v1/menu-health'),
    enabled: enabled(),
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

/** Mutations that answer with the refreshed report: show it at once and refresh the menu screens. */
function useHealthMutation(fn, success) {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: (report) => {
      if (report?.issues) qc.setQueryData(panelKeys.menuHealth, report);
      qc.invalidateQueries({ queryKey: panelKeys.menu });
      if (success) toast(success, 'success', 2200);
    },
    onError: (err) => toast(errorMessage(err), 'danger', 7000),
  });
}

export function useMenuHealthFix() {
  return useHealthMutation((body) => panelFetch('/v1/menu-health/fix', { method: 'POST', body }), 'Fixed');
}

export function useMenuHealthAiReview() {
  return useHealthMutation(() => panelFetch('/v1/menu-health/ai-review', { method: 'POST' }), 'AI check finished');
}

export function useMenuHealthDismiss() {
  return useHealthMutation((body) => panelFetch('/v1/menu-health/dismiss', { method: 'POST', body }));
}

export function useMenuHealthRestore() {
  return useHealthMutation(() => panelFetch('/v1/menu-health/dismissed/clear', { method: 'POST' }));
}

/** AI description drafts for up to 20 dishes ({ drafts: { itemId: text } }); nothing is saved. */
export function draftDescriptionsRequest(itemIds) {
  return panelFetch('/v1/menu-health/descriptions', { method: 'POST', body: { item_ids: itemIds } });
}

/** Draws and saves an AI photo for one dish; slow (10-30 s). */
export function createDishPhotoRequest(itemId) {
  return panelFetch(`/v1/menu-health/photo/${itemId}`, { method: 'POST' });
}

// ------------------------------------------------------------------ Phone alerts (Web Push)

export function usePushConfig() {
  return useQuery({ queryKey: panelKeys.pushConfig, queryFn: () => panelFetch('/v1/push/config'), enabled: enabled(), staleTime: Infinity });
}

export function usePushDevices() {
  return useQuery({ queryKey: panelKeys.pushDevices, queryFn: () => panelFetch('/v1/push/devices'), enabled: enabled() });
}

export function savePushSubscription(body) {
  return panelFetch('/v1/push/subscribe', { method: 'POST', body });
}

export function removePushSubscription(endpoint) {
  return panelFetch('/v1/push/unsubscribe', { method: 'POST', body: { endpoint } });
}

export function sendTestPush(endpoint) {
  return panelFetch('/v1/push/test', { method: 'POST', body: { endpoint } });
}

// ------------------------------------------------------------------ KOT printing

export function usePrinting({ poll = true } = {}) {
  return useQuery({
    queryKey: panelKeys.printing,
    queryFn: () => panelFetch('/v1/printing/overview', { noMock: true }),
    enabled: enabled(),
    refetchInterval: poll ? 15000 : false, // device online/offline and printer status
    staleTime: poll ? 0 : 60000,
  });
}

/** Whether KOTs go through the print device (a printer is set up) and print by themselves on the server. */
export function useKotPrinting() {
  const { data } = usePrinting({ poll: false });
  return {
    ready: (data?.printers ?? []).some((p) => p.enabled),
    autoPrint: Boolean(data?.settings?.auto_print),
  };
}

/** The printer bills go to: the one chosen in Printers, or the only printer there is. Null when bills use the browser. */
export function useBillPrinter() {
  const { data } = usePrinting({ poll: false });
  const printers = (data?.printers ?? []).filter((p) => p.enabled);
  return printers.find((p) => p.id === data?.settings?.bill_printer_id) ?? (printers.length === 1 ? printers[0] : null);
}

export function usePrintOrderBill() {
  return usePanelMutation((orderId) => panelFetch(`/v1/printing/orders/${orderId}/bill`, { method: 'POST' }), {
    invalidate: [['panel', 'printing', 'jobs']],
    success: (job) => `Bill sent to ${job?.printer_name ?? 'the printer'}`,
  });
}

export function usePrintTableBill() {
  return usePanelMutation((number) => panelFetch(`/v1/printing/tables/${encodeURIComponent(number)}/bill`, { method: 'POST' }), {
    invalidate: [['panel', 'printing', 'jobs']],
    success: (job) => `Bill sent to ${job?.printer_name ?? 'the printer'}`,
  });
}

export function usePrintJobs(orderId, { enabled: on = true } = {}) {
  return useQuery({
    queryKey: panelKeys.printJobs(orderId),
    queryFn: () => panelFetch('/v1/printing/jobs', { query: { order_id: orderId, limit: orderId ? 20 : 100 }, noMock: true }),
    enabled: enabled() && on,
    // One order's jobs: check every 3s while a KOT is still on its way, so "printing…" turns into "printed".
    refetchInterval: orderId
      ? (query) => ((query.state.data || []).some((j) => j.status === 'queued' || j.status === 'sent') ? 3000 : false)
      : 10000,
  });
}

/** PNG of a ticket (previews need the login header, so they're fetched rather than linked). */
export function printPreviewBlob(path) {
  return panelFetch(path, { asBlob: true, noMock: true });
}

const PRINT_GROUPS = [panelKeys.printing];

export function useSavePrintSettings() {
  return usePanelMutation((patch) => panelFetch('/v1/printing/settings', { method: 'PATCH', body: patch }), {
    invalidate: PRINT_GROUPS,
    success: 'Printing settings saved',
  });
}

export function useSavePrinter() {
  return usePanelMutation(
    ({ id, ...body }) => panelFetch(id ? `/v1/printing/printers/${id}` : '/v1/printing/printers', { method: id ? 'PUT' : 'POST', body }),
    { invalidate: PRINT_GROUPS, success: (_, v) => (v.id ? 'Printer saved' : 'Printer added. Press Test print to check it.') }
  );
}

export function useDeletePrinter() {
  return usePanelMutation((id) => panelFetch(`/v1/printing/printers/${id}`, { method: 'DELETE' }), {
    invalidate: PRINT_GROUPS,
    success: 'Printer removed',
  });
}

export function useTestPrint() {
  return usePanelMutation((id) => panelFetch(`/v1/printing/printers/${id}/test`, { method: 'POST' }), {
    invalidate: [['panel', 'printing', 'jobs']],
    success: 'Test print sent',
  });
}

export function useSaveStation() {
  return usePanelMutation(
    ({ id, ...body }) => panelFetch(id ? `/v1/printing/stations/${id}` : '/v1/printing/stations', { method: id ? 'PUT' : 'POST', body }),
    { invalidate: PRINT_GROUPS, success: 'Station saved' }
  );
}

export function useDeleteStation() {
  return usePanelMutation((id) => panelFetch(`/v1/printing/stations/${id}`, { method: 'DELETE' }), {
    invalidate: PRINT_GROUPS,
    success: 'Station removed',
  });
}

export function createPairingCode() {
  return panelFetch('/v1/printing/pairing-code', { method: 'POST' });
}

export function useRevokeAgent() {
  return usePanelMutation((id) => panelFetch(`/v1/printing/agents/${id}`, { method: 'DELETE' }), {
    invalidate: PRINT_GROUPS,
    success: 'Device removed. It can no longer print.',
  });
}

export function useRetryPrint() {
  return usePanelMutation((id) => panelFetch(`/v1/printing/jobs/${id}/retry`, { method: 'POST' }), {
    invalidate: [['panel', 'printing', 'jobs']],
    success: 'Sent to the printer again',
  });
}

export function useReprintKot() {
  return usePanelMutation((orderId) => panelFetch(`/v1/printing/orders/${orderId}/reprint`, { method: 'POST' }), {
    invalidate: [['panel', 'printing', 'jobs']],
    success: 'KOT sent to the printer',
  });
}

export function usePrintNodePrinters(on) {
  return useQuery({
    queryKey: ['panel', 'printing', 'printnode'],
    queryFn: () => panelFetch('/v1/printing/printnode/printers', { noMock: true }),
    enabled: enabled() && on,
    staleTime: 60000,
  });
}

// ------------------------------------------------------------------ Floor (tables)

/** Everything open at one table as a single bill, with each dish's exact share (for splitting). */
export function useTableBill(number, { enabled: on = true } = {}) {
  return useQuery({
    queryKey: panelKeys.tableBill(number),
    queryFn: () => panelFetch(`/v1/floor/tables/${encodeURIComponent(number)}/bill`),
    enabled: enabled() && on && number != null,
  });
}

const FLOOR_GROUPS = [panelKeys.tablesLive, panelKeys.board, panelKeys.overview, ['panel', 'orders'], ['panel', 'order'], ['panel', 'table-bill'], panelKeys.dayCloseAll];

/** { from_table, to_table, merge }: into a free table it moves, into a seated table it merges (merge: true). */
export function useMoveTable() {
  return usePanelMutation((body) => panelFetch('/v1/floor/move', { method: 'POST', body }), {
    invalidate: FLOOR_GROUPS,
    success: (r) => (r.merged ? `Table ${r.from_table} merged into Table ${r.to_table}` : `Moved to Table ${r.to_table}`),
  });
}

/** { number, payments: [{ method, amount_paise, utr?, label? }] } adding up to exactly what is due. */
export function useSettleTable() {
  return usePanelMutation((v) => panelFetch(`/v1/floor/tables/${encodeURIComponent(v.number)}/settle`, { method: 'POST', body: { payments: v.payments } }), {
    invalidate: FLOOR_GROUPS,
    success: (_, v) => `Table ${v.number} paid`,
  });
}

export function useClearTable() {
  return usePanelMutation((number) => panelFetch(`/v1/floor/tables/${encodeURIComponent(number)}/clear`, { method: 'POST' }), {
    invalidate: FLOOR_GROUPS,
    success: (_, number) => `Table ${number} is free`,
  });
}

// ------------------------------------------------------------------ Stock

/** Every dish with its count: sold out first, then low, then the rest, then dishes not counted. */
export function useStock() {
  return useQuery({ queryKey: panelKeys.stock, queryFn: () => panelFetch('/v1/stock'), enabled: enabled(), refetchInterval: 60_000 });
}

/** { itemId, set } for an exact count or { itemId, add } for +/-; turns counting on for that dish. */
export function useChangeStock() {
  return usePanelMutation((v) => panelFetch(`/v1/stock/${v.itemId}`, { method: 'POST', body: v.set != null ? { set: v.set } : { add: v.add } }), {
    invalidate: [panelKeys.stock, panelKeys.menu],
  });
}

// ------------------------------------------------------------------ POS (staff-entered orders)

/** Live price of a ticket being built (lines, deal, GST, service charge, total). Nothing is saved. */
/** A guest's points at the counter (and the most they can use on a bill of `billPaise`). */
export function loyaltyGuest(phone, billPaise = 0) {
  return panelFetch(`/v1/loyalty/guests/${encodeURIComponent(phone)}`, { noMock: true, query: { bill_paise: Math.max(0, billPaise || 0) } });
}

export function useLoyaltyRules() {
  return useQuery({ queryKey: ['panel', 'loyalty', 'rules'], queryFn: () => panelFetch('/v1/loyalty/settings', { noMock: true }), enabled: enabled(), retry: false });
}
export function useLoyaltyMembers() {
  return useQuery({ queryKey: ['panel', 'loyalty', 'members'], queryFn: () => panelFetch('/v1/loyalty/members', { noMock: true }), enabled: enabled(), retry: false });
}
export function useLoyaltyWrite(success) {
  return usePanelMutation((v) => panelFetch(`/v1/loyalty${v.path}`, { method: v.method || 'POST', body: v.body }), { invalidate: [['panel', 'loyalty']], success });
}

// ------------------------------------------------------------------ expenses and P&L (M17)
export function useExpenseCategories() {
  return useQuery({ queryKey: ['panel', 'expenses', 'categories'], queryFn: () => panelFetch('/v1/expenses/categories', { noMock: true }), enabled: enabled(), retry: false });
}
export function useExpenses(month) {
  return useQuery({ queryKey: ['panel', 'expenses', 'list', month], queryFn: () => panelFetch('/v1/expenses', { noMock: true, query: { month } }), enabled: enabled(), retry: false });
}
export function useRecurringExpenses(on = true) {
  return useQuery({ queryKey: ['panel', 'expenses', 'recurring'], queryFn: () => panelFetch('/v1/expenses/recurring', { noMock: true }), enabled: enabled() && on, retry: false });
}
export function usePnl(month, on = true) {
  return useQuery({ queryKey: ['panel', 'expenses', 'pnl', month], queryFn: () => panelFetch('/v1/expenses/pnl', { noMock: true, query: { month } }), enabled: enabled() && on, retry: false });
}
export function usePnlTrend(on = true) {
  return useQuery({ queryKey: ['panel', 'expenses', 'trend'], queryFn: () => panelFetch('/v1/expenses/pnl/trend', { noMock: true, query: { months: 12 } }), enabled: enabled() && on, retry: false });
}
/** { path, method?, body? } under /v1/expenses. */
export function useExpenseWrite(success) {
  return usePanelMutation((v) => panelFetch(`/v1/expenses${v.path}`, { method: v.method || 'POST', body: v.body }), { invalidate: [['panel', 'expenses']], success });
}
/** A receipt (photo or PDF, up to 10 MB); returns `{ url }`. */
export function uploadDocumentRequest(file) {
  const formData = new FormData();
  formData.append('file', file);
  return panelFetch('/v1/uploads/document', { method: 'POST', formData, noMock: true });
}
/** Downloads a CSV the server builds (with the login's token) as a file. */
export async function downloadCsv(path, query, filename) {
  const blob = await panelFetch(path, { query, asBlob: true, noMock: true });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ------------------------------------------------------------------ front-of-house screens (M15)
export function useScreens() {
  return useQuery({ queryKey: ['panel', 'screens'], queryFn: () => panelFetch('/v1/screens', { noMock: true }), enabled: enabled(), refetchInterval: 30_000, retry: false });
}
/** { path, method?, body? } under /v1/screens. */
export function useScreenWrite(success) {
  return usePanelMutation((v) => panelFetch(`/v1/screens${v.path}`, { method: v.method || 'POST', body: v.body }), { invalidate: [['panel', 'screens']], success });
}

// ------------------------------------------------------------------ reservations and waitlist (M9)
export function useReservationSettings() {
  return useQuery({ queryKey: ['panel', 'reservations', 'settings'], queryFn: () => panelFetch('/v1/reservations/settings', { noMock: true }), enabled: enabled(), retry: false });
}
export function useReservations(date) {
  return useQuery({
    queryKey: ['panel', 'reservations', 'day', date],
    queryFn: () => panelFetch('/v1/reservations', { noMock: true, query: { date } }),
    enabled: enabled() && Boolean(date),
    refetchInterval: 30_000,
    retry: false,
  });
}
export function useReservationSlots(date, party, on = true) {
  return useQuery({
    queryKey: ['panel', 'reservations', 'slots', date, party],
    queryFn: () => panelFetch('/v1/reservations/availability', { noMock: true, query: { date, party } }),
    enabled: enabled() && on && Boolean(date) && party > 0,
    retry: false,
  });
}
export function useWaitlist(on = true) {
  return useQuery({ queryKey: ['panel', 'reservations', 'waitlist'], queryFn: () => panelFetch('/v1/reservations/waitlist', { noMock: true }), enabled: enabled() && on, refetchInterval: 20_000, retry: false });
}
/** Every reservations write: { path, method?, body? }. `success` may be a function of the result (to show warnings). */
export function useReservationWrite(success) {
  return usePanelMutation((v) => panelFetch(`/v1/reservations${v.path}`, { method: v.method || 'POST', body: v.body }), {
    invalidate: [['panel', 'reservations']],
    success,
  });
}

export function posQuoteRequest(body) {
  return panelFetch('/v1/pos/quote', { method: 'POST', body });
}

export function useCreateStaffOrder() {
  return usePanelMutation((body) => panelFetch('/v1/pos/orders', { method: 'POST', body }), { invalidate: ORDER_GROUPS });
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
    // A plan limit (402) opens the upgrade dialog instead of an error toast.
    onError: (err) => err?.status !== 402 && toast(errorMessage(err), 'danger', 6000),
  });
}

// Day close is included so collecting a payment from any screen updates its unpaid list and totals.
const ORDER_GROUPS = [
  panelKeys.board,
  panelKeys.overview,
  panelKeys.tablesLive,
  ['panel', 'orders'],
  ['panel', 'order'],
  panelKeys.dayCloseAll,
];

/** A manual discount on an unpaid order: { orderId, kind: 'percent'|'amount', value (bp or paise), reason }; value 0 removes it. */
export function useManualDiscount() {
  return usePanelMutation(
    (v) => panelFetch(`/v1/pos/orders/${v.orderId}/discount`, { method: 'POST', body: { kind: v.kind, value: v.value, reason: v.reason } }),
    { invalidate: ORDER_GROUPS, success: (o) => (o.manual_discount ? 'Discount applied' : 'Discount removed') }
  );
}

/** Bill format (owner): header / footer lines, logo, guest name, UPI QR. */
export function useBillFormat() {
  return useQuery({ queryKey: ['panel', 'bill-format'], queryFn: () => panelFetch('/v1/bill-format', { noMock: true }), enabled: enabled(), retry: false });
}
export function useSaveBillFormat() {
  return usePanelMutation((body) => panelFetch('/v1/bill-format', { method: 'PUT', body }), { invalidate: [['panel', 'bill-format']], success: 'Bill format saved' });
}
export function useStaffActivity(from, to) {
  return useQuery({ queryKey: ['panel', 'staff-activity', from, to], queryFn: () => panelFetch('/v1/staff-activity', { noMock: true, query: { date_from: from, date_to: to } }), enabled: enabled(), retry: false });
}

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

/**
 * The kitchen can't make some of an order: those portions come off it, anything paid for them is refunded, the
 * guest is told, and (optionally) the dish is switched off on the menu.
 */
export function useMarkUnavailable() {
  return usePanelMutation(
    (v) =>
      panelFetch(`/v1/orders/${v.orderId}/unavailable`, {
        method: 'POST',
        body: { lines: v.lines, reason: v.reason || undefined, sold_out: v.soldOut || undefined },
        noMock: true,
      }),
    {
      invalidate: [...ORDER_GROUPS, panelKeys.menu],
      success: (order) => {
        const refund = (order?.refunds ?? []).at(-1);
        if (order?.order_status === 'cancelled') return 'Nothing left to make: order cancelled. The guest has been told.';
        if (refund?.status === 'failed') return 'Taken off. The online refund failed: retry it under Payment.';
        return 'Taken off the order. The guest has been told.';
      },
    }
  );
}

/** A cash / UPI / card refund handed back to the guest, or an online refund tried again. */
/** Owner only: keep a payment that arrived after the order closed, instead of refunding it. */
export function useKeepLatePayment() {
  return usePanelMutation(
    (v) => panelFetch(`/v1/orders/${v.orderId}/refunds/${v.refundId}/keep`, { method: 'POST', noMock: true }),
    { invalidate: ORDER_GROUPS, success: 'Payment kept. No refund will be sent.' },
  );
}

export function useCompleteRefund() {
  return usePanelMutation(
    (v) => panelFetch(`/v1/orders/${v.orderId}/refunds/${v.refundId}/done`, { method: 'POST', noMock: true }),
    {
      invalidate: ORDER_GROUPS,
      success: (order, v) => {
        const refund = (order?.refunds ?? []).find((r) => r.refund_id === v.refundId);
        if (refund?.status === 'failed') return 'Razorpay refused the refund.';
        return refund?.gateway_payment_id ? 'Refund sent to the guest' : 'Refund recorded';
      },
    }
  );
}

export function useUpdateCall() {
  return usePanelMutation(
    (v) =>
      panelFetch(`/v1/admin/staff-calls/${v.callId}/${v.action}`, { method: 'POST' }),
    { invalidate: [panelKeys.calls, panelKeys.overview, panelKeys.tablesLive] }
  );
}

/** The owner's monthly sales and orders from before HelloTable, which Growth compares against. */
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

// ----------------------------------------------------------------------------- online payments (own Razorpay)

const GATEWAY_KEY = ['panel', 'payment-gateway'];
const GATEWAY_GROUPS = [GATEWAY_KEY, panelKeys.cafe];

export function usePaymentGateway(on = true) {
  return useQuery({
    queryKey: GATEWAY_KEY,
    queryFn: () => panelFetch('/v1/cafes/payment-gateway', { noMock: true }),
    enabled: enabled() && on,
  });
}

export function useConnectGateway() {
  return usePanelMutation((keys) => panelFetch('/v1/cafes/payment-gateway', { method: 'PUT', body: keys, noMock: true }), {
    invalidate: GATEWAY_GROUPS,
    success: 'Razorpay connected. Guests can now pay inside the menu.',
  });
}

export function useSwitchGateway() {
  return usePanelMutation((enabled) => panelFetch('/v1/cafes/payment-gateway', { method: 'PATCH', body: { enabled }, noMock: true }), {
    invalidate: GATEWAY_GROUPS,
    success: (_, on) => (on ? 'Online payment is on' : 'Online payment is paused'),
  });
}

/** Owner's gateway settings other than on/off, e.g. { auto_refund_late: false }. */
export function useGatewaySettings() {
  return usePanelMutation((changes) => panelFetch('/v1/cafes/payment-gateway', { method: 'PATCH', body: changes, noMock: true }), {
    invalidate: GATEWAY_GROUPS,
    success: (_, changes) =>
      changes.auto_refund_late === false
        ? 'Late payments now wait for you to refund or keep them'
        : 'Late payments are refunded automatically',
  });
}

export function useCheckGateway() {
  return usePanelMutation(() => panelFetch('/v1/cafes/payment-gateway/check', { method: 'POST', noMock: true }), {
    invalidate: GATEWAY_GROUPS,
    success: (r) => (r?.status === 'connected' ? 'Your keys work' : 'Razorpay did not accept the saved keys'),
  });
}

export function useDisconnectGateway() {
  return usePanelMutation(() => panelFetch('/v1/cafes/payment-gateway', { method: 'DELETE', noMock: true }), {
    invalidate: GATEWAY_GROUPS,
    success: 'Razorpay disconnected',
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

// ----------------------------------------------------------------------------- announcements from the platform

const ANNOUNCE_KEY = ['panel', 'announcements'];

export function useAnnouncements() {
  return useQuery({ queryKey: ANNOUNCE_KEY, queryFn: () => panelFetch('/v1/announcements'), enabled: enabled(), refetchInterval: 5 * 60_000 });
}

export function useMarkAnnouncement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }) => panelFetch(`/v1/announcements/${id}/${action}`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ANNOUNCE_KEY }),
  });
}

// ----------------------------------------------------------------------------- help & support

const SUPPORT_KEY = ['panel', 'support'];

export function useSupportTickets() {
  return useQuery({ queryKey: [...SUPPORT_KEY, 'list'], queryFn: () => panelFetch('/v1/support/tickets'), enabled: enabled() });
}

export function useSupportTicket(id) {
  return useQuery({
    queryKey: [...SUPPORT_KEY, 'ticket', id],
    queryFn: () => panelFetch(`/v1/support/tickets/${id}`),
    enabled: enabled() && Boolean(id),
    refetchInterval: 30_000,
  });
}

export function useSupportUnread() {
  return useQuery({ queryKey: [...SUPPORT_KEY, 'unread'], queryFn: () => panelFetch('/v1/support/unread'), enabled: enabled(), refetchInterval: 60_000 });
}

export function useViewAsLog(isOwner) {
  return useQuery({ queryKey: [...SUPPORT_KEY, 'view-as'], queryFn: () => panelFetch('/v1/support/view-as-log'), enabled: enabled() && isOwner });
}

export function useCreateTicket() {
  return usePanelMutation((v) => panelFetch('/v1/support/tickets', { method: 'POST', body: v }), {
    invalidate: [SUPPORT_KEY],
    success: (t) => `Request ${t.number} sent. HelloTable support will reply here.`,
  });
}

export function useReplyTicket() {
  return usePanelMutation((v) => panelFetch(`/v1/support/tickets/${v.id}/messages`, { method: 'POST', body: { body: v.body } }), {
    invalidate: [SUPPORT_KEY],
  });
}

export function useCloseTicket() {
  return usePanelMutation((id) => panelFetch(`/v1/support/tickets/${id}/close`, { method: 'POST' }), {
    invalidate: [SUPPORT_KEY],
    success: 'Marked as solved',
  });
}

// ----------------------------------------------------------------------------- plan & billing (owner)

const BILLING_KEY = ['panel', 'billing'];
const BILLING_GROUPS = [BILLING_KEY, panelKeys.cafe];

export function useBilling() {
  return useQuery({ queryKey: BILLING_KEY, queryFn: () => panelFetch('/v1/billing/me'), enabled: enabled() });
}

export function useSaveBillingDetails() {
  return usePanelMutation((v) => panelFetch('/v1/billing/details', { method: 'PUT', body: v }), {
    invalidate: BILLING_GROUPS,
    success: 'Billing details saved',
  });
}

export function useStartTrial() {
  return usePanelMutation((planKey) => panelFetch('/v1/billing/trial', { method: 'POST', body: { plan_key: planKey } }), {
    invalidate: BILLING_GROUPS,
    success: 'Your free trial has started',
  });
}

export function useCancelSubscription() {
  return usePanelMutation(() => panelFetch('/v1/billing/cancel', { method: 'POST' }), {
    invalidate: BILLING_GROUPS,
    success: 'Subscription cancelled. No further charges.',
  });
}

export const billingCheckout = (planKey) => panelFetch('/v1/billing/checkout', { method: 'POST', body: { plan_key: planKey } });
export const billingVerify = (body) => panelFetch('/v1/billing/verify', { method: 'POST', body });

/** Adds `count` tables (numbered on from the highest in use), each with its own QR code. */
export function useCreateTablesBulk() {
  return usePanelMutation(
    (v) => panelFetch('/v1/tables/bulk', { method: 'POST', body: v }),
    {
      invalidate: [panelKeys.tables, panelKeys.tablesLive, panelKeys.cafe],
      success: (list) =>
        list.length === 1
          ? `Table ${list[0].number} added`
          : `${list.length} tables added (${list[0].number}–${list[list.length - 1].number}). Their QR codes are ready to print.`,
    }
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

/** Gives every dish without a counter short code the next free number (codes already set never change). */
export function useAutoShortCodes() {
  return usePanelMutation(() => panelFetch('/v1/menu/short-codes/auto', { method: 'POST' }), {
    invalidate: [panelKeys.menu],
    success: (res) => (res?.assigned ? `Gave ${res.assigned} dish${res.assigned === 1 ? '' : 'es'} a short code` : 'Every dish already has a short code'),
  });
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
/**
 * Opens WhatsApp on the guest's number with the bill written out (items, total, UPI ID and a link to the full
 * bill), ready to send. The server writes it: the link carries the order's private token. The tab opens first,
 * inside the tap, so pop-up blockers let it through.
 */
export async function shareBillOnWhatsApp({ orderId, tableNumber }) {
  const win = window.open('', '_blank');
  try {
    const share = await panelFetch(
      orderId ? `/v1/floor/orders/${orderId}/bill/share` : `/v1/floor/tables/${encodeURIComponent(tableNumber)}/bill/share`
    );
    const url = `https://wa.me/${share.phone || ''}?text=${encodeURIComponent(share.text)}`;
    if (win) win.location.href = url;
    else window.location.href = url;
    return share;
  } catch (err) {
    win?.close();
    throw err;
  }
}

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


// ------------------------------------------------------------------ WhatsApp campaigns

export function useCampaignOverview() {
  return useQuery({ queryKey: panelKeys.campaignOverview, queryFn: () => panelFetch('/v1/campaigns/overview', { noMock: true }), enabled: enabled() });
}

export function useCampaigns() {
  // Sending campaigns move on their own: refresh while the page is open.
  return useQuery({ queryKey: panelKeys.campaigns, queryFn: () => panelFetch('/v1/campaigns', { noMock: true }), enabled: enabled(), refetchInterval: 20_000 });
}

export function useCampaign(id) {
  return useQuery({
    queryKey: panelKeys.campaign(id),
    queryFn: () => panelFetch(`/v1/campaigns/${id}`, { noMock: true }),
    enabled: enabled() && Boolean(id),
    refetchInterval: 15_000,
  });
}

export function useCampaignIdeas() {
  return useQuery({ queryKey: panelKeys.campaignIdeas, queryFn: () => panelFetch('/v1/campaigns/ideas', { noMock: true }), enabled: enabled(), staleTime: 60_000 });
}

export function useCampaignAudience(segment, days, dish) {
  return useQuery({
    queryKey: panelKeys.campaignAudience(segment, days, dish),
    queryFn: () => panelFetch('/v1/campaigns/audience', { query: { segment, days, dish }, noMock: true }),
    enabled: enabled() && Boolean(segment) && (segment !== 'dish' || Boolean(dish)),
    staleTime: 30_000,
  });
}

export function composeCampaignRequest(body) {
  return panelFetch('/v1/campaigns/compose', { method: 'POST', body, noMock: true });
}

export function campaignPreviewRequest(message, dealCode) {
  return panelFetch('/v1/campaigns/preview', { query: { message, deal_code: dealCode || undefined }, noMock: true });
}

export function useCreateCampaign() {
  return usePanelMutation((body) => panelFetch('/v1/campaigns', { method: 'POST', body, noMock: true }), {
    invalidate: [panelKeys.campaigns, panelKeys.campaignOverview],
    success: (c) => c.note || (new Date(c.scheduled_at).getTime() > Date.now() + 60_000 ? 'Campaign scheduled' : 'Campaign is sending'),
  });
}

export function useCancelCampaign() {
  return usePanelMutation((id) => panelFetch(`/v1/campaigns/${id}/cancel`, { method: 'POST', noMock: true }), {
    invalidate: [panelKeys.campaigns],
    success: 'Campaign cancelled',
  });
}
