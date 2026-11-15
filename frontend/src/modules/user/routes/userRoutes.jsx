import React, { lazy, useEffect, useLayoutEffect } from 'react';
import { PrivacyPage } from '../pages/PrivacyPage';
import { Route, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useLenis } from '@/core/providers/SmoothScrollProvider';
import { SessionEndedNotice } from '../components/SessionEndedNotice';
import { useUserSession } from '../context/UserSessionContext';

const pages = {
  welcome: () => import('../pages/WelcomeTablePage'),
  home: () => import('../pages/MenuHomePage'),
  menu: () => import('../pages/MenuCategoriesPage'),
  cart: () => import('../pages/CartPage'),
  orders: () => import('../pages/OrdersPage'),
  profile: () => import('../pages/ProfilePage'),
  aiWaiter: () => import('../pages/AiWaiterPage'),
};

const WelcomeTablePage = lazy(pages.welcome);
const MenuHomePage = lazy(pages.home);
const MenuCategoriesPage = lazy(pages.menu);
const CartPage = lazy(pages.cart);
const OrdersPage = lazy(pages.orders);
const ProfilePage = lazy(pages.profile);
const AiWaiterPage = lazy(pages.aiWaiter);
const StorefrontPreviewPage = lazy(() => import('../pages/StorefrontPreviewPage'));

/**
 * Wraps every diner page: once the first page is up, the other pages are fetched in the background so moving
 * between Home, Menu, Orders and the rest never waits on a download; each page change starts at the top.
 */
function DinerShell() {
  const { pathname } = useLocation();
  const lenis = useLenis();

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
      <SessionEndedNotice />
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
      <Route path="ai-waiter" element={<AiWaiterPage />} />
      <Route path="profile" element={<ProfilePage />} />
    </Route>
    {/* Loaded only inside the restaurant panel's Storefront preview iframe. */}
    <Route path="preview" element={<StorefrontPreviewPage />} />
  </Route>
);

export default userRoutes;

