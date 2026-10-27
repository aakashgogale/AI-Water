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
    
    {/* Operations */}
    <Route path="orders" element={<AdminOrdersView />} />
    <Route path="calls" element={<AdminCallsView />} />
    <Route path="kds" element={<AdminKdsView />} />

    {/* Restaurant Tenants */}
    <Route path="restaurants" element={<AdminRestaurantsView />} />
    <Route path="joining-requests" element={<AdminJoiningRequestsView />} />
    <Route path="tables" element={<AdminTablesView />} />
    <Route path="plans" element={<AdminPlansView />} />
    <Route path="settlements" element={<AdminSettlementsView />} />

    {/* Menu & Catalog */}
    <Route path="foods" element={<AdminFoodsView />} />
    <Route path="categories" element={<AdminCategoriesView />} />
    <Route path="food-approvals" element={<AdminFoodApprovalsView />} />
    <Route path="addons" element={<AdminAddonsView />} />

    {/* AI Waiter */}
    <Route path="ai-waiter" element={<AdminAiWaiterView />} />

    {/* Diners & Customers */}
    <Route path="customers" element={<AdminCustomersView />} />

    {/* Financials & Settings */}
    <Route path="reports" element={<AdminReportsView />} />
    <Route path="settings" element={<AdminSettingsView />} />

    {/* Fallback */}
    <Route path="*" element={<Navigate to="/admin" replace />} />
  </Route>
);

export default adminRoutes;
