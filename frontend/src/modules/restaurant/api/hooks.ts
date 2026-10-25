'use client';

import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useToast } from '@/shared/ui/toast';
import { errorMessage, panelFetch, usePanelAuth } from './client';
import type {
  AuthSession,
  Board,
  Cafe,
  Category,
  Customer,
  Deal,
  DealInput,
  FullMenu,
  LiveTable,
  MenuItem,
  MenuItemInput,
  Order,
  OrderList,
  OrderStatus,
  Overview,
  PaymentMethod,
  Report,
  StaffCall,
  StaffMember,
  Table,
} from './types';

/** Every panel query lives under this prefix so realtime events can refresh them together. */
export const panelKeys = {
  all: ['panel'] as const,
  cafe: ['panel', 'cafe'] as const,
  board: ['panel', 'board'] as const,
  overview: ['panel', 'overview'] as const,
  calls: ['panel', 'calls'] as const,
  tables: ['panel', 'tables'] as const,
  tablesLive: ['panel', 'tables-live'] as const,
  menu: ['panel', 'menu'] as const,
  orders: (filters?: OrderFilters) => ['panel', 'orders', filters ?? {}] as const,
  order: (id: string) => ['panel', 'order', id] as const,
  report: (from: string, to: string) => ['panel', 'report', from, to] as const,
  customers: (q: string, consentOnly: boolean) => ['panel', 'customers', q, consentOnly] as const,
  staff: ['panel', 'staff'] as const,
};

export interface OrderFilters {
  order_status?: string;
  payment_status?: string;
  table_number?: string;
  date_from?: string;
  date_to?: string;
  q?: string;
  skip?: number;
  limit?: number;
}

const enabled = () => Boolean(usePanelAuth.getState().session);

// ------------------------------------------------------------------ Auth

export function loginRequest(email: string, password: string) {
  return panelFetch<AuthSession>('/v1/auth/login', { method: 'POST', body: { email, password }, anonymous: true });
}

export interface RegisterOwnerInput {
  email: string;
  password: string;
  name: string;
  phone?: string;
  cafe_name: string;
  upi_id?: string;
  address?: string;
}

export function registerOwnerRequest(input: RegisterOwnerInput) {
  return panelFetch<AuthSession>('/v1/auth/register-owner', { method: 'POST', body: input, anonymous: true });
}

// ------------------------------------------------------------------ Queries

export function useCafe() {
  return useQuery({ queryKey: panelKeys.cafe, queryFn: () => panelFetch<Cafe>('/v1/cafes/me'), enabled: enabled() });
}

export function useBoard() {
  return useQuery({
    queryKey: panelKeys.board,
    queryFn: () => panelFetch<Board>('/v1/board'),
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
    queryFn: () => panelFetch<Overview>('/v1/admin/overview'),
    enabled: enabled(),
    staleTime: 10_000,
    refetchInterval: 60_000,
  });
}

export function useStaffCalls() {
  return useQuery({
    queryKey: panelKeys.calls,
    queryFn: () => panelFetch<StaffCall[]>('/v1/admin/staff-calls', { query: { status: 'active' } }),
    enabled: enabled(),
    staleTime: 5_000,
    refetchInterval: 30_000,
  });
}

export function useTables() {
  return useQuery({ queryKey: panelKeys.tables, queryFn: () => panelFetch<Table[]>('/v1/tables'), enabled: enabled() });
}

export function useLiveTables() {
  return useQuery({
    queryKey: panelKeys.tablesLive,
    queryFn: () => panelFetch<LiveTable[]>('/v1/admin/tables/live'),
    enabled: enabled(),
    staleTime: 5_000,
    refetchInterval: 60_000,
  });
}

export function useFullMenu() {
  return useQuery({ queryKey: panelKeys.menu, queryFn: () => panelFetch<FullMenu>('/v1/admin/menu'), enabled: enabled() });
}

export function useOrders(filters: OrderFilters) {
  return useQuery({
    queryKey: panelKeys.orders(filters),
    queryFn: () => panelFetch<OrderList>('/v1/admin/orders', { query: { ...filters } }),
    enabled: enabled(),
    staleTime: 10_000,
    placeholderData: (prev) => prev,
  });
}

export function useOrder(id: string | null) {
  return useQuery({
    queryKey: panelKeys.order(id ?? ''),
    queryFn: () => panelFetch<Order>(`/v1/admin/orders/${id}`),
    enabled: enabled() && Boolean(id),
    staleTime: 5_000,
  });
}

export function useReport(from: string, to: string) {
  return useQuery({
    queryKey: panelKeys.report(from, to),
    queryFn: () => panelFetch<Report>('/v1/admin/reports/summary', { query: { date_from: from, date_to: to } }),
    enabled: enabled(),
  });
}

export function useCustomers(q: string, consentOnly: boolean) {
  return useQuery({
    queryKey: panelKeys.customers(q, consentOnly),
    queryFn: () => panelFetch<Customer[]>('/v1/admin/customers', { query: { q, consent_only: consentOnly, limit: 500 } }),
    enabled: enabled(),
    placeholderData: (prev) => prev,
  });
}

export function useStaff() {
  return useQuery({ queryKey: panelKeys.staff, queryFn: () => panelFetch<StaffMember[]>('/v1/admin/staff'), enabled: enabled() });
}

// ------------------------------------------------------------------ Mutations

/** Wraps a mutation with error toasts and refreshes the given query groups on success. */
function usePanelMutation<TVars, TResult>(
  fn: (vars: TVars) => Promise<TResult>,
  opts: { invalidate: QueryKey[]; success?: string | ((r: TResult, v: TVars) => string) }
) {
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

const ORDER_GROUPS: QueryKey[] = [panelKeys.board, panelKeys.overview, panelKeys.tablesLive, ['panel', 'orders'], ['panel', 'order']];

export function useTransitionOrder() {
  return usePanelMutation(
    (v: { orderId: string; to: OrderStatus; notes?: string }) =>
      panelFetch<Order>(`/v1/orders/${v.orderId}/transition`, { method: 'POST', body: { to_status: v.to, notes: v.notes } }),
    { invalidate: ORDER_GROUPS }
  );
}

export function useVerifyPayment() {
  return usePanelMutation(
    (v: { orderId: string; approve: boolean; reason?: string }) =>
      panelFetch<Order>(`/v1/orders/${v.orderId}/verify-payment`, {
        method: 'POST',
        body: { action: v.approve ? 'approve' : 'reject', rejection_reason: v.reason },
      }),
    { invalidate: ORDER_GROUPS, success: (_, v) => (v.approve ? 'Payment approved, sent to kitchen' : 'Payment rejected, customer notified') }
  );
}

export function useMarkPaid() {
  return usePanelMutation(
    (v: { orderId: string; method: PaymentMethod }) =>
      panelFetch<Order>(`/v1/admin/orders/${v.orderId}/mark-paid`, { method: 'POST', body: { method: v.method } }),
    { invalidate: ORDER_GROUPS, success: 'Payment recorded' }
  );
}

export function useUpdateCall() {
  return usePanelMutation(
    (v: { callId: string; action: 'acknowledge' | 'resolve' }) =>
      panelFetch<StaffCall>(`/v1/admin/staff-calls/${v.callId}/${v.action}`, { method: 'POST' }),
    { invalidate: [panelKeys.calls, panelKeys.overview, panelKeys.tablesLive] }
  );
}

export function useUpdateCafe() {
  return usePanelMutation(
    (patch: Partial<Omit<Cafe, 'id' | 'slug' | 'created_at'>>) => panelFetch<Cafe>('/v1/cafes/settings', { method: 'PATCH', body: patch }),
    { invalidate: [panelKeys.cafe], success: 'Settings saved' }
  );
}

export function useCreateTable() {
  return usePanelMutation(
    (v: { number: string; name?: string; capacity: number }) =>
      panelFetch<Table>('/v1/tables', { method: 'POST', body: { ...v, is_active: true } }),
    { invalidate: [panelKeys.tables, panelKeys.tablesLive], success: (t) => `Table ${t.number} added` }
  );
}

export function useUpdateTable() {
  return usePanelMutation(
    (v: { id: string; patch: { name?: string; capacity?: number; is_active?: boolean } }) =>
      panelFetch<Table>(`/v1/admin/tables/${v.id}`, { method: 'PATCH', body: v.patch }),
    { invalidate: [panelKeys.tables, panelKeys.tablesLive], success: 'Table updated' }
  );
}

export function useRegenerateQr() {
  return usePanelMutation(
    (id: string) => panelFetch<Table>(`/v1/admin/tables/${id}/regenerate-qr`, { method: 'POST' }),
    { invalidate: [panelKeys.tables, panelKeys.tablesLive], success: 'New QR issued. Reprint it; the old one no longer works.' }
  );
}

export function useSaveMenuItem() {
  return usePanelMutation(
    (v: { id?: string; data: Partial<MenuItemInput> }) =>
      v.id
        ? panelFetch<MenuItem>(`/v1/menu/items/${v.id}`, { method: 'PATCH', body: v.data })
        : panelFetch<MenuItem>('/v1/menu/items', { method: 'POST', body: v.data }),
    { invalidate: [panelKeys.menu] }
  );
}

export function useDeleteMenuItem() {
  return usePanelMutation((id: string) => panelFetch(`/v1/admin/menu/items/${id}`, { method: 'DELETE' }), {
    invalidate: [panelKeys.menu],
    success: 'Item deleted',
  });
}

export function useCreateCategory() {
  return usePanelMutation(
    (v: { name: string; sort_order: number }) =>
      panelFetch<Category>('/v1/menu/categories', { method: 'POST', body: { ...v, is_active: true } }),
    { invalidate: [panelKeys.menu], success: (c) => `Category "${c.name}" added` }
  );
}

export function useUpdateCategory() {
  return usePanelMutation(
    (v: { id: string; patch: Partial<Omit<Category, 'id'>> }) =>
      panelFetch<Category>(`/v1/admin/menu/categories/${v.id}`, { method: 'PATCH', body: v.patch }),
    { invalidate: [panelKeys.menu] }
  );
}

export function useDeleteCategory() {
  return usePanelMutation((id: string) => panelFetch(`/v1/admin/menu/categories/${id}`, { method: 'DELETE' }), {
    invalidate: [panelKeys.menu],
    success: 'Category deleted',
  });
}

export function useSaveDeal() {
  return usePanelMutation(
    (v: { id?: string; data: Partial<DealInput> }) =>
      v.id
        ? panelFetch<Deal>(`/v1/admin/menu/deals/${v.id}`, { method: 'PATCH', body: v.data })
        : panelFetch<Deal>('/v1/menu/deals', { method: 'POST', body: v.data }),
    { invalidate: [panelKeys.menu], success: 'Offer saved' }
  );
}

export function useDeleteDeal() {
  return usePanelMutation((id: string) => panelFetch(`/v1/admin/menu/deals/${id}`, { method: 'DELETE' }), {
    invalidate: [panelKeys.menu],
    success: 'Offer deleted',
  });
}

export function useCreateStaff() {
  return usePanelMutation(
    (v: { email: string; password: string; name: string; role: 'staff' | 'owner' }) =>
      panelFetch<StaffMember>('/v1/auth/staff', {
        method: 'POST',
        body: { ...v, cafe_id: usePanelAuth.getState().session?.cafe_id },
      }),
    { invalidate: [panelKeys.staff], success: (s) => `${s.name} can now log in` }
  );
}

export function useUpdateStaff() {
  return usePanelMutation(
    (v: { id: string; patch: Partial<Pick<StaffMember, 'name' | 'role' | 'is_active'>> }) =>
      panelFetch<StaffMember>(`/v1/admin/staff/${v.id}`, { method: 'PATCH', body: v.patch }),
    { invalidate: [panelKeys.staff], success: 'Staff updated' }
  );
}

export function useResetStaffPassword() {
  return usePanelMutation(
    (v: { id: string; password: string }) =>
      panelFetch(`/v1/admin/staff/${v.id}/reset-password`, { method: 'POST', body: { password: v.password } }),
    { invalidate: [], success: 'Password changed' }
  );
}

// ------------------------------------------------------------------ Bills

/** Opens the printable bill. The window opens synchronously so popup blockers allow it. */
export async function printBill(orderId: string): Promise<void> {
  const win = window.open('', '_blank', 'width=420,height=720');
  try {
    const html = await panelFetch<string>(`/v1/admin/bills/${orderId}/print`, { asText: true });
    if (!win) throw new Error('Allow pop-ups for this site to print bills');
    win.document.open();
    win.document.write(html);
    win.document.close();
  } catch (err) {
    win?.close();
    throw err;
  }
}
