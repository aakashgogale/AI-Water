import React, { Suspense } from 'react';
import { Route, Navigate, Outlet } from 'react-router-dom';

import { PanelGate } from '../components/PanelGate';
import { PanelShell } from '../components/PanelShell';

import { LiveOrdersView } from '../views/LiveOrdersView';
import { KitchenView } from '../views/KitchenView';
import { TablesView } from '../views/TablesView';
import { MenuView } from '../views/MenuView';
import { CallsView } from '../views/CallsView';
import { PaymentsView } from '../views/PaymentsView';
import { HistoryView } from '../views/HistoryView';
import { ReportsView } from '../views/ReportsView';
import { SettingsView } from '../views/SettingsView';
import { DealsView } from '../views/DealsView';
import { CustomersView } from '../views/CustomersView';
import { StaffView } from '../views/StaffView';
import { StorefrontDesignerView } from '../views/StorefrontDesignerView';
import { LoginView, RegisterView } from '../views/AuthViews';

function RestaurantPanelLayout() {
  return (
    <PanelGate>
      <PanelShell>
        <Suspense fallback={
          <div className="py-20 flex flex-col items-center justify-center text-center">
            <div className="w-8 h-8 rounded-full border-2 border-zinc-300 border-t-zinc-900 dark:border-zinc-700 dark:border-t-white animate-spin mb-3" />
            <p className="text-xs font-semibold text-zinc-400">Loading section…</p>
          </div>
        }>
          <Outlet />
        </Suspense>
      </PanelShell>
    </PanelGate>
  );
}

export const restaurantRoutes = (
  <Route path="restaurant">
    {/* Unprotected Auth routes */}
    <Route path="login" element={<LoginView />} />
    <Route path="register" element={<RegisterView />} />

    {/* Protected Restaurant Back-office operations - Instant SPA tab switching */}
    <Route element={<RestaurantPanelLayout />}>
      <Route index element={<Navigate to="/restaurant/orders" replace />} />
      <Route path="orders" element={<LiveOrdersView />} />
      <Route path="kitchen" element={<KitchenView />} />
      <Route path="tables" element={<TablesView />} />
      <Route path="menu" element={<MenuView />} />
      <Route path="web-design" element={<StorefrontDesignerView />} />
      <Route path="designer" element={<Navigate to="/restaurant/web-design" replace />} />
      <Route path="storefront" element={<Navigate to="/restaurant/web-design" replace />} />
      <Route path="qr" element={<Navigate to="/restaurant/tables" replace />} />
      <Route path="calls" element={<CallsView />} />
      <Route path="payments" element={<PaymentsView />} />
      <Route path="history" element={<HistoryView />} />
      <Route path="reports" element={<ReportsView />} />
      <Route path="settings" element={<SettingsView />} />
      <Route path="deals" element={<DealsView />} />
      <Route path="customers" element={<CustomersView />} />
      <Route path="staff" element={<StaffView />} />
    </Route>
  </Route>
);

export default restaurantRoutes;
