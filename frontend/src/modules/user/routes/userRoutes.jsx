import React, { lazy } from 'react';
import { Route, Navigate } from 'react-router-dom';

const WelcomeTablePage = lazy(() => import('../pages/WelcomeTablePage'));
const MenuHomePage = lazy(() => import('../pages/MenuHomePage'));
const MenuCategoriesPage = lazy(() => import('../pages/MenuCategoriesPage'));
const CartPage = lazy(() => import('../pages/CartPage'));
const OrdersPage = lazy(() => import('../pages/OrdersPage'));
const ProfilePage = lazy(() => import('../pages/ProfilePage'));
const AiWaiterPage = lazy(() => import('../pages/AiWaiterPage'));
const StorefrontPreviewPage = lazy(() => import('../pages/StorefrontPreviewPage'));

export const userRoutes = (
  <Route path="user">
    <Route index element={<Navigate to="/user/welcome" replace />} />
    <Route path="welcome" element={<WelcomeTablePage />} />
    <Route path="home" element={<MenuHomePage />} />
    <Route path="menu" element={<MenuCategoriesPage />} />
    <Route path="cart" element={<CartPage />} />
    <Route path="orders" element={<OrdersPage />} />
    <Route path="ai-waiter" element={<AiWaiterPage />} />
    <Route path="profile" element={<ProfilePage />} />
    {/* Loaded only inside the restaurant panel's Storefront preview iframe. */}
    <Route path="preview" element={<StorefrontPreviewPage />} />
  </Route>
);

export default userRoutes;

