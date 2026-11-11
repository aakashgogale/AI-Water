import React, { Suspense } from 'react';
import { Route, Navigate, Outlet } from 'react-router-dom';

import { PanelGate } from '../components/PanelGate';
import { PanelShell } from '../components/PanelShell';

import { LiveOrdersView } from '../views/LiveOrdersView';
import { KitchenView } from '../views/KitchenView';
import { TablesView } from '../views/TablesView';
import { HubMenuView } from '../views/menu/HubMenuView';
import { ItemDetailsView } from '../views/menu/ItemDetailsView';
import { MenuCategoriesView } from '../views/menu/MenuCategoriesView';
import { MenuImportReviewView, MenuImportUploadView } from '../views/menu/MenuImportView';
import { CallsView } from '../views/CallsView';
import { PaymentsView } from '../views/PaymentsView';
import { HistoryView } from '../views/HistoryView';
import { ReportsView } from '../views/ReportsView';
import { GrowthView } from '../views/GrowthView';
import { ReviewsView } from '../views/ReviewsView';
import { DishInsightsView } from '../views/DishInsightsView';
import { DailyReportView } from '../views/DailyReportView';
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
          <div className="flex items-center justify-center gap-2 py-24 text-[13px] text-text-subtle">
            <span className="size-4 animate-spin rounded-full border-2 border-border border-t-text-muted" aria-hidden="true" />
            Loading…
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
      <Route path="menu" element={<HubMenuView />} />
      <Route path="menu/item/:id" element={<ItemDetailsView />} />
      <Route path="menu/categories" element={<MenuCategoriesView />} />
      <Route path="menu/import" element={<MenuImportUploadView />} />
      <Route path="menu/import/:id" element={<MenuImportReviewView />} />
      <Route path="web-design" element={<StorefrontDesignerView />} />
      <Route path="designer" element={<Navigate to="/restaurant/web-design" replace />} />
      <Route path="storefront" element={<Navigate to="/restaurant/web-design" replace />} />
      <Route path="qr" element={<Navigate to="/restaurant/tables" replace />} />
      <Route path="calls" element={<CallsView />} />
      <Route path="payments" element={<PaymentsView />} />
      <Route path="history" element={<HistoryView />} />
      <Route path="reports" element={<ReportsView />} />
      <Route path="growth" element={<GrowthView />} />
      <Route path="reviews" element={<ReviewsView />} />
      <Route path="dish-insights" element={<DishInsightsView />} />
      <Route path="daily-report" element={<DailyReportView />} />
      <Route path="settings" element={<SettingsView />} />
      <Route path="deals" element={<DealsView />} />
      <Route path="customers" element={<CustomersView />} />
      <Route path="staff" element={<StaffView />} />
    </Route>
  </Route>
);

export default restaurantRoutes;
