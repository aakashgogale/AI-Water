import React, { Suspense } from 'react';
import { Route, Navigate, Outlet } from 'react-router-dom';

import { AdminShell } from '../components/AdminShell';
import { AdminDashboardView } from '../views/AdminDashboardView';
import { AdminOrdersView } from '../views/AdminOrdersView';
import { AdminCallsView } from '../views/AdminCallsView';
import { AdminKdsView } from '../views/AdminKdsView';
import { AdminRestaurantsView } from '../views/AdminRestaurantsView';
import { AdminJoiningRequestsView } from '../views/AdminJoiningRequestsView';
import { AdminTablesView } from '../views/AdminTablesView';
import { AdminPlansView } from '../views/AdminPlansView';
import { AdminSettlementsView } from '../views/AdminSettlementsView';
import { AdminFoodsView } from '../views/AdminFoodsView';
import { AdminCategoriesView } from '../views/AdminCategoriesView';
import { AdminFoodApprovalsView } from '../views/AdminFoodApprovalsView';
import { AdminAddonsView } from '../views/AdminAddonsView';
import { AdminAiWaiterView } from '../views/AdminAiWaiterView';
import { AdminCustomersView } from '../views/AdminCustomersView';
import { AdminReportsView } from '../views/AdminReportsView';
import { AdminSettingsView } from '../views/AdminSettingsView';

function AdminPanelLayout() {
  return (
    <AdminShell>
      <Suspense
        fallback={
          <div className="py-20 flex flex-col items-center justify-center text-center">
            <div className="w-8 h-8 rounded-full border-2 border-zinc-300 border-t-zinc-900 dark:border-zinc-700 dark:border-t-white animate-spin mb-3" />
            <p className="text-xs font-semibold text-zinc-400">Loading command console…</p>
          </div>
        }
      >
        <Outlet />
      </Suspense>
    </AdminShell>
  );
}

export const adminRoutes = (
  <Route path="admin" element={<AdminPanelLayout />}>
    <Route index element={<AdminDashboardView />} />
    <Route path="dashboard" element={<Navigate to="/admin" replace />} />
    
    {/* Platform Approvals Hub */}
    <Route path="approvals" element={<AdminJoiningRequestsView />} />
    <Route path="joining-requests" element={<AdminJoiningRequestsView />} />

    {/* Restaurant Tenants & Universal QR Hub */}
    <Route path="restaurants" element={<AdminRestaurantsView />} />
    <Route path="tables" element={<AdminTablesView />} />
    <Route path="plans" element={<AdminPlansView />} />
    <Route path="settlements" element={<AdminSettlementsView />} />

    {/* Orders & Audit */}
    <Route path="orders" element={<AdminOrdersView />} />
    <Route path="calls" element={<Navigate to="/admin/orders" replace />} />
    <Route path="kds" element={<Navigate to="/admin/orders" replace />} />

    {/* AI Waiter Telemetry */}
    <Route path="ai-waiter" element={<AdminAiWaiterView />} />

    {/* Diners & CRM */}
    <Route path="customers" element={<AdminCustomersView />} />

    {/* Financials & Global Settings */}
    <Route path="reports" element={<AdminReportsView />} />
    <Route path="settings" element={<AdminSettingsView />} />

    {/* Redirects for removed menu catalog */}
    <Route path="foods" element={<Navigate to="/admin/restaurants" replace />} />
    <Route path="categories" element={<Navigate to="/admin/restaurants" replace />} />
    <Route path="food-approvals" element={<Navigate to="/admin/approvals" replace />} />
    <Route path="addons" element={<Navigate to="/admin/restaurants" replace />} />

    {/* Fallback */}
    <Route path="*" element={<Navigate to="/admin" replace />} />
  </Route>
);

export default adminRoutes;
