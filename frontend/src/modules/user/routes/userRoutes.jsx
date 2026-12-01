import React, { lazy, useEffect, useLayoutEffect } from 'react';
import { KioskGuard } from '../components/KioskGuard';
import { PrivacyPage } from '../pages/PrivacyPage';
import { Route, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useLenis } from '@/core/providers/SmoothScrollProvider';
import { SessionEndedNotice } from '../components/SessionEndedNotice';
import { OrderAlerts } from '../components/OrderAlerts';
import { GroupOrderSheet } from '../components/GroupOrderSheet';
import { GroupOrderOverlays } from '../components/GroupOrderOverlays';
import { useUserSession } from '../context/UserSessionContext';

const pages = {
  welcome: () => import('../pages/WelcomeTablePage'),
  home: () => import('../pages/MenuHomePage'),
  menu: () => import('../pages/MenuCategoriesPage'),
  cart: () => import('../pages/CartPage'),
  orders: () => import('../pages/OrdersPage'),
  bill: () => import('../pages/TableBillPage'),
  profile: () => import('../pages/ProfilePage'),
  aiWaiter: () => import('../pages/AiWaiterPage'),
};

const WelcomeTablePage = lazy(pages.welcome);
const MenuHomePage = lazy(pages.home);
const MenuCategoriesPage = lazy(pages.menu);
const CartPage = lazy(pages.cart);
const OrdersPage = lazy(pages.orders);
const TableBillPage = lazy(pages.bill);
const ProfilePage = lazy(pages.profile);
const AiWaiterPage = lazy(pages.aiWaiter);
const StorefrontPreviewPage = lazy(() => import('../pages/StorefrontPreviewPage'));

/**
 * Wraps every diner page: once the first page is up, the other pages are fetched in the background so moving
 * between Home, Menu, Orders and the rest never waits on a download; each page change starts at the top.
 */
/**
 * Guests see the restaurant, not the software: the browser tab carries its name and logo ("CrushCoffe · Menu"),
 * and goes back to HelloTable's when the diner pages are left. The panel's storefront preview is left alone.
 */
function useRestaurantTab(pathname) {
  const { session } = useUserSession();
  const name = session?.cafeName || '';
  const logo = session?.storefront?.logo_url || '';
  const preview = pathname.startsWith('/user/preview');

  useEffect(() => {
    if (preview || !name) return undefined;
    const title = document.title;
    const icons = [...document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]')];
    const hrefs = icons.map((el) => el.getAttribute('href'));
    document.title = `${name} · Menu`;
    if (logo) icons.forEach((el) => el.setAttribute('href', logo));
    return () => {
      document.title = title;
      icons.forEach((el, i) => el.setAttribute('href', hrefs[i]));
    };
  }, [name, logo, preview]);
}

function DinerShell() {
  const { pathname } = useLocation();
  const lenis = useLenis();
  useRestaurantTab(pathname);

  useLayoutEffect(() => {
    if (lenis) lenis.scrollTo(0, { immediate: true });
    else window.scrollTo(0, 0);
  }, [pathname]);

  useEffect(() => {
    if (pathname.startsWith('/user/preview')) return undefined;
    const preload = () => Object.values(pages).forEach((load) => load().catch(() => {}));
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(preload, { timeout: 2000 });
      return () => window.cancelIdleCallback(id);
    }
    const t = setTimeout(preload, 1200);
    return () => clearTimeout(t);
  }, []);

  return (
    <>
      <Outlet />
      <KioskGuard />
      <SessionEndedNotice />
      {/* Chime, buzz and phone notification when an order starts cooking or is ready, on every diner page. */}
      {!pathname.startsWith('/user/preview') && <OrderAlerts />}
      {!pathname.startsWith('/user/preview') && <GroupOrderSheet />}
      {!pathname.startsWith('/user/preview') && <GroupOrderOverlays />}
    </>
  );
}

/**
 * The diner pages only make sense inside a restaurant: a table QR scan (via /user/welcome) sets it. Without one
 * the visitor did not come from a restaurant, so they leave the diner area instead of seeing empty pages.
 */
function RequireRestaurant() {
  const { session } = useUserSession();
  return session.cafeId ? <Outlet /> : <Navigate to="/" replace />;
}

export const userRoutes = (
  <Route path="user" element={<DinerShell />}>
    <Route index element={<Navigate to="/user/welcome" replace />} />
    {/* The QR landing: it checks the restaurant in the link itself (and leaves if there is none). */}
    <Route path="welcome" element={<WelcomeTablePage />} />
    <Route path="privacy" element={<PrivacyPage />} />
    <Route element={<RequireRestaurant />}>
      <Route path="home" element={<MenuHomePage />} />
      <Route path="menu" element={<MenuCategoriesPage />} />
      <Route path="cart" element={<CartPage />} />
      <Route path="orders" element={<OrdersPage />} />
      <Route path="bill" element={<TableBillPage />} />
      <Route path="ai-waiter" element={<AiWaiterPage />} />
      <Route path="profile" element={<ProfilePage />} />
    </Route>
    {/* Loaded only inside the restaurant panel's Storefront preview iframe. */}
    <Route path="preview" element={<StorefrontPreviewPage />} />
  </Route>
);

export default userRoutes;

