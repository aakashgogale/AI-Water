import React, { lazy } from 'react';
import { Route, Navigate, Outlet } from 'react-router-dom';

const PanelGate = lazy(() => import('../components/PanelGate').then((m) => ({ default: m.PanelGate })));
const PanelShell = lazy(() => import('../components/PanelShell').then((m) => ({ default: m.PanelShell })));

const LiveOrdersView = lazy(() => import('../views/LiveOrdersView').then((m) => ({ default: m.LiveOrdersView })));
const KitchenView = lazy(() => import('../views/KitchenView').then((m) => ({ default: m.KitchenView })));
const TablesView = lazy(() => import('../views/TablesView').then((m) => ({ default: m.TablesView })));
const MenuView = lazy(() => import('../views/MenuView').then((m) => ({ default: m.MenuView })));
const CallsView = lazy(() => import('../views/CallsView').then((m) => ({ default: m.CallsView })));
const PaymentsView = lazy(() => import('../views/PaymentsView').then((m) => ({ default: m.PaymentsView })));
const HistoryView = lazy(() => import('../views/HistoryView').then((m) => ({ default: m.HistoryView })));
const ReportsView = lazy(() => import('../views/ReportsView').then((m) => ({ default: m.ReportsView })));
const SettingsView = lazy(() => import('../views/SettingsView').then((m) => ({ default: m.SettingsView })));
const DealsView = lazy(() => import('../views/DealsView').then((m) => ({ default: m.DealsView })));
const CustomersView = lazy(() => import('../views/CustomersView').then((m) => ({ default: m.CustomersView })));
const StaffView = lazy(() => import('../views/StaffView').then((m) => ({ default: m.StaffView })));
const LoginView = lazy(() => import('../views/AuthViews').then((m) => ({ default: m.LoginView })));
const RegisterView = lazy(() => import('../views/AuthViews').then((m) => ({ default: m.RegisterView })));

function RestaurantPanelLayout() {
  return (
    <PanelGate>
      <PanelShell>
        <Outlet />
      </PanelShell>
    </PanelGate>
  );
}

export const restaurantRoutes = (
  <Route path="restaurant">
    {/* Unprotected Auth routes */}
    <Route path="login" element={<LoginView />} />
    <Route path="register" element={<RegisterView />} />

    {/* Protected Restaurant Back-office operations */}
    <Route element={<RestaurantPanelLayout />}>
      <Route index element={<Navigate to="/restaurant/orders" replace />} />
      <Route path="orders" element={<LiveOrdersView />} />
      <Route path="kitchen" element={<KitchenView />} />
      <Route path="tables" element={<TablesView />} />
      <Route path="menu" element={<MenuView />} />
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
