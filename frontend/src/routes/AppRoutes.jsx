import React, { Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { userRoutes } from '@/modules/user/routes/userRoutes';
import { restaurantRoutes } from '@/modules/restaurant/routes/restaurantRoutes';
import { adminRoutes } from '@/modules/admin/routes/adminRoutes';
import { Spinner } from '@/shared/components/Spinner';

function RouteLoader() {
  return (
    <div className="min-h-screen bg-zinc-100 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-white min-h-[60vh] flex flex-col items-center justify-center rounded-2xl shadow-xs gap-3">
        <Spinner size="lg" />
        <span className="text-xs text-zinc-400 font-medium tracking-tight">
          Loading The Good Food House...
        </span>
      </div>
    </div>
  );
}

export function AppRoutes() {
  return (
    <Suspense fallback={<RouteLoader />}>
      <Routes>
        {/* Root Redirects directly into User Module Welcome / Table Info Screen */}
        <Route path="/" element={<Navigate to="/user/welcome" replace />} />

        {/* 3 Isolated Architectural Modules */}
        {userRoutes}
        {restaurantRoutes}
        {adminRoutes}

        {/* Catch-all 404 Route */}
        <Route path="*" element={<Navigate to="/user/welcome" replace />} />
      </Routes>
    </Suspense>
  );
}

export default AppRoutes;

