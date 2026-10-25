import React, { lazy } from 'react';
import { Route } from 'react-router-dom';

const RestaurantBoundaryPlaceholder = lazy(() => import('../components/RestaurantBoundaryPlaceholder'));

export const restaurantRoutes = (
  <Route path="restaurant">
    <Route index element={<RestaurantBoundaryPlaceholder />} />
    <Route path="*" element={<RestaurantBoundaryPlaceholder />} />
  </Route>
);

export default restaurantRoutes;

