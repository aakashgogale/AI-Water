import React, { Suspense } from 'react';
import { Route, Navigate, Outlet } from 'react-router-dom';

import { AdminShell } from '../components/AdminShell';
import { AdminGate } from '../components/AdminGate';
import { PermissionGuard } from '../components/PermissionGuard';
import { AdminAdminsView } from '../views/AdminAdminsView';
import { AdminSecurityView } from '../views/AdminSecurityView';
import { AdminBillingView } from '../views/AdminBillingView';
import { AdminHealthView } from '../views/AdminHealthView';
import { AdminJobsView } from '../views/AdminJobsView';
import { AdminRestaurantHealthView } from '../views/AdminRestaurantHealthView';
import { AdminSupportView } from '../views/AdminSupportView';
import { AdminAnnouncementsView } from '../views/AdminAnnouncementsView';
import { AdminPrivacyView } from '../views/AdminPrivacyView';
import { AdminDashboardView } from '../views/AdminDashboardView';
import { AdminOrdersView } from '../views/AdminOrdersView';
import { AdminCallsView } from '../views/AdminCallsView';
import { AdminKdsView } from '../views/AdminKdsView';
import { AdminRestaurantsView } from '../views/AdminRestaurantsView';
import { AdminJoiningRequestsView } from '../views/AdminJoiningRequestsView';
import { AdminTablesView } from '../views/AdminTablesView';
import { AdminPlansView } from '../views/AdminPlansView';
import { AdminFoodsView } from '../views/AdminFoodsView';
import { AdminCategoriesView } from '../views/AdminCategoriesView';
import { AdminFoodApprovalsView } from '../views/AdminFoodApprovalsView';
import { AdminAddonsView } from '../views/AdminAddonsView';
import { AdminAiWaiterView } from '../views/AdminAiWaiterView';
import { AdminCustomersView } from '../views/AdminCustomersView';
import { AdminSettingsView } from '../views/AdminSettingsView';
import { AdminAuditLogsView } from '../views/AdminAuditLogsView';
import { AdminUpiLabView } from '../views/AdminUpiLabView';
import { AdminLoginView } from '@/modules/restaurant/views/AuthViews';

function AdminPanelLayout() {
  return (
    <AdminGate>
      <AdminShell>
        <PermissionGuard>
          <Outlet />
        </PermissionGuard>
      </AdminShell>
    </AdminGate>
  );
}

export const adminRoutes = (
  <Route path="admin">
    <Route path="login" element={<AdminLoginView />} />
    <Route element={<AdminPanelLayout />}>
    <Route index element={<AdminDashboardView />} />
    <Route path="dashboard" element={<Navigate to="/admin" replace />} />
    
    {/* Platform Approvals Hub */}
    <Route path="approvals" element={<AdminJoiningRequestsView />} />
    <Route path="joining-requests" element={<AdminJoiningRequestsView />} />

    {/* Restaurant Tenants & Universal QR Hub */}
    <Route path="restaurants" element={<AdminRestaurantsView />} />
    <Route path="restaurant-health" element={<AdminRestaurantHealthView />} />
    <Route path="support" element={<AdminSupportView />} />
    <Route path="announcements" element={<AdminAnnouncementsView />} />
    <Route path="privacy" element={<AdminPrivacyView />} />
    <Route path="tables" element={<AdminTablesView />} />
    <Route path="plans" element={<AdminPlansView />} />
    {/* HelloTable is subscription-only: no commission, payouts or settlements; old links land on Billing. */}
    <Route path="settlements" element={<Navigate to="/admin/billing" replace />} />
    <Route path="billing" element={<AdminBillingView />} />
    <Route path="money-model" element={<Navigate to="/admin/billing" replace />} />

    {/* Orders & Audit */}
    <Route path="orders" element={<AdminOrdersView />} />
    <Route path="calls" element={<Navigate to="/admin/orders" replace />} />
    <Route path="kds" element={<Navigate to="/admin/orders" replace />} />

    {/* AI Waiter Telemetry */}
    <Route path="ai-waiter" element={<AdminAiWaiterView />} />

    {/* Diners & CRM */}
    <Route path="customers" element={<AdminCustomersView />} />

    {/* Financials & Global Settings */}
    <Route path="reports" element={<Navigate to="/admin/billing" replace />} />
    <Route path="settings" element={<AdminSettingsView />} />
    <Route path="audit-logs" element={<AdminAuditLogsView />} />
    <Route path="health" element={<AdminHealthView />} />
    <Route path="jobs" element={<AdminJobsView />} />
    <Route path="upi-lab" element={<AdminUpiLabView />} />

    {/* Access & Security */}
    <Route path="admins" element={<AdminAdminsView />} />
    <Route path="security" element={<AdminSecurityView />} />

    {/* Redirects for removed menu catalog */}
    <Route path="foods" element={<Navigate to="/admin/restaurants" replace />} />
    <Route path="categories" element={<Navigate to="/admin/restaurants" replace />} />
    <Route path="food-approvals" element={<Navigate to="/admin/approvals" replace />} />
    <Route path="addons" element={<Navigate to="/admin/restaurants" replace />} />

    {/* Fallback */}
    <Route path="*" element={<Navigate to="/admin" replace />} />
    </Route>
  </Route>
);

export default adminRoutes;
