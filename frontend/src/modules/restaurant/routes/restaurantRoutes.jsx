import React, { Suspense } from 'react';
import { Route, Navigate, Outlet } from 'react-router-dom';

import { PanelGate } from '../components/PanelGate';
import { PanelShell } from '../components/PanelShell';

import { LiveOrdersView } from '../views/LiveOrdersView';
import { KitchenView } from '../views/KitchenView';
import { CaptainView } from '../views/CaptainView';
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
import { DayCloseView } from '../views/DayCloseView';
import { MenuHealthView } from '../views/MenuHealthView';
import { NewOrderView } from '../views/NewOrderView';
import { StockView } from '../views/StockView';
import { InventoryView } from '../views/InventoryView';
import { LoyaltyView } from '../views/LoyaltyView';
import { ReservationsView } from '../views/ReservationsView';
import { ScreensView } from '../views/ScreensView';
import { ExpensesView } from '../views/ExpensesView';
import { HubChannelsView } from '../views/HubChannelsView';
import { HubInboxView } from '../views/HubInboxView';
import { HubPhoneView } from '../views/HubPhoneView';
import { HubPayoutsView } from '../views/HubPayoutsView';
import { HubGrowthView } from '../views/HubGrowthView';
import { WebsiteView } from '../views/WebsiteView';
import { OnlineMenuSyncView } from '../views/OnlineMenuSyncView';
import { StaffActivityView } from '../views/StaffActivityView';
import { RequestTimesView } from '../views/RequestTimesView';
import { SettingsView } from '../views/SettingsView';
import { PrintersView } from '../views/PrintersView';
import { BillingView } from '../views/BillingView';
import { SupportView, ViewAsEntry } from '../views/SupportView';
import { UpdatesView } from '../views/UpdatesView';
import { GuestPrivacyView } from '../views/GuestPrivacyView';
import { PlanGate } from '../components/PlanGate';
import { DealsView } from '../views/DealsView';
import { CustomersView } from '../views/CustomersView';
import { StaffView } from '../views/StaffView';
import { StorefrontDesignerView } from '../views/StorefrontDesignerView';
import { CampaignsView } from '../views/CampaignsView';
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
    <Route path="view-as" element={<ViewAsEntry />} />

    {/* Protected Restaurant Back-office operations - Instant SPA tab switching */}
    <Route element={<RestaurantPanelLayout />}>
      <Route index element={<Navigate to="/restaurant/orders" replace />} />
      <Route path="orders" element={<LiveOrdersView />} />
      <Route path="new-order" element={<NewOrderView />} />
      <Route path="kitchen" element={<KitchenView />} />
      <Route path="captain" element={<CaptainView />} />
      <Route path="tables" element={<TablesView />} />
      <Route path="menu" element={<HubMenuView />} />
      <Route path="menu/item/:id" element={<ItemDetailsView />} />
      <Route path="menu/categories" element={<MenuCategoriesView />} />
      <Route path="menu-health" element={<PlanGate feature="ai_menu_tools" mode="banner"><MenuHealthView /></PlanGate>} />
      <Route path="stock" element={<StockView />} />
      <Route path="inventory" element={<Navigate to="/restaurant/inventory/today" replace />} />
      <Route path="inventory/:tab" element={<InventoryView />} />
      <Route path="loyalty" element={<LoyaltyView />} />
      <Route path="reservations" element={<ReservationsView />} />
      <Route path="screens" element={<ScreensView />} />
      <Route path="expenses" element={<ExpensesView />} />
      <Route path="online/channels" element={<HubChannelsView />} />
      <Route path="online/inbox" element={<HubInboxView />} />
      <Route path="online/phone" element={<HubPhoneView />} />
      <Route path="online/payouts" element={<HubPayoutsView />} />
      <Route path="online/growth" element={<HubGrowthView />} />
      <Route path="online/website" element={<WebsiteView />} />
      <Route path="online/menu" element={<OnlineMenuSyncView />} />
      <Route path="staff-activity" element={<StaffActivityView />} />
      <Route path="request-times" element={<RequestTimesView />} />
      <Route path="menu/import" element={<PlanGate feature="ai_menu_tools"><MenuImportUploadView /></PlanGate>} />
      <Route path="menu/import/:id" element={<MenuImportReviewView />} />
      <Route path="web-design" element={<PlanGate feature="storefront_design"><StorefrontDesignerView /></PlanGate>} />
      <Route path="designer" element={<Navigate to="/restaurant/web-design" replace />} />
      <Route path="storefront" element={<Navigate to="/restaurant/web-design" replace />} />
      <Route path="qr" element={<Navigate to="/restaurant/tables" replace />} />
      <Route path="calls" element={<CallsView />} />
      <Route path="payments" element={<PaymentsView />} />
      <Route path="history" element={<HistoryView />} />
      <Route path="reports" element={<ReportsView />} />
      <Route path="growth" element={<PlanGate feature="advanced_analytics"><GrowthView /></PlanGate>} />
      <Route path="reviews" element={<ReviewsView />} />
      <Route path="dish-insights" element={<PlanGate feature="advanced_analytics"><DishInsightsView /></PlanGate>} />
      <Route path="daily-report" element={<PlanGate feature="whatsapp_daily_report" mode="banner"><DailyReportView /></PlanGate>} />
      <Route path="day-close" element={<DayCloseView />} />
      <Route path="settings" element={<SettingsView />} />
      <Route path="printers" element={<PrintersView />} />
      <Route path="billing" element={<BillingView />} />
      <Route path="support" element={<SupportView />} />
      <Route path="updates" element={<UpdatesView />} />
      <Route path="privacy" element={<GuestPrivacyView />} />
      <Route path="deals" element={<PlanGate feature="deals" mode="banner"><DealsView /></PlanGate>} />
      <Route path="customers" element={<PlanGate feature="guest_crm"><CustomersView /></PlanGate>} />
      <Route path="campaigns" element={<PlanGate feature="whatsapp_campaigns"><CampaignsView /></PlanGate>} />
      <Route path="staff" element={<StaffView />} />
    </Route>
  </Route>
);

export default restaurantRoutes;
