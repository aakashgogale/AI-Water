import React, { Suspense } from 'react';
import { Route, Navigate, Outlet } from 'react-router-dom';

import { AdminShell } from '../components/AdminShell';
import { AdminDashboardView } from '../views/AdminDashboardView';
import { AdminOrdersView } from '../views/AdminOrdersView';
import { AdminCallsView } from '../views/AdminCallsView';
import { AdminFoodsView } from '../views/AdminFoodsView';
import { AdminCategoriesView } from '../views/AdminCategoriesView';
import { AdminRestaurantsView } from '../views/AdminRestaurantsView';
import { AdminJoiningRequestsView } from '../views/AdminJoiningRequestsView';
import { AdminReportsView } from '../views/AdminReportsView';
import { AdminCustomersView } from '../views/AdminCustomersView';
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
    <Route path="orders" element={<AdminOrdersView />} />
    <Route path="calls" element={<AdminCallsView />} />
    <Route path="foods" element={<AdminFoodsView />} />
    <Route path="categories" element={<AdminCategoriesView />} />
    <Route path="restaurants" element={<AdminRestaurantsView />} />
    <Route path="joining-requests" element={<AdminJoiningRequestsView />} />
    <Route path="reports" element={<AdminReportsView />} />
    <Route path="customers" element={<AdminCustomersView />} />
    <Route path="settings" element={<AdminSettingsView />} />
    <Route path="*" element={<Navigate to="/admin" replace />} />
  </Route>
);

export default adminRoutes;
