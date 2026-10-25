import React, { lazy } from 'react';
import { Route } from 'react-router-dom';

const AdminBoundaryPlaceholder = lazy(() => import('../components/AdminBoundaryPlaceholder'));

export const adminRoutes = (
  <Route path="admin">
    <Route index element={<AdminBoundaryPlaceholder />} />
    <Route path="*" element={<AdminBoundaryPlaceholder />} />
  </Route>
);

export default adminRoutes;

