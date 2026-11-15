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
          Loading Dining Experience...
        </span>
      </div>
    </div>
  );
}

export function AppRoutes() {
  return (
    <Suspense fallback={<RouteLoader />}>
      <Routes>
        {/* Diners only ever arrive through a restaurant's table QR (/user/welcome?cafe=…&table=…), so the bare
            domain belongs to restaurants: it opens the restaurant sign-in. */}
        <Route path="/" element={<Navigate to="/restaurant/login" replace />} />

        {/* 3 Isolated Architectural Modules */}
        {userRoutes}
        {restaurantRoutes}
        {adminRoutes}

        {/* Unknown URLs go to the root rather than to a diner page with no restaurant behind it. */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default AppRoutes;

