import React, { Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { userRoutes } from '@/modules/user/routes/userRoutes';
import { restaurantRoutes } from '@/modules/restaurant/routes/restaurantRoutes';
import { adminRoutes } from '@/modules/admin/routes/adminRoutes';
import { Spinner } from '@/shared/components/Spinner';

const BillPage = React.lazy(() => import('@/modules/user/pages/BillPage'));
// Reservations (M9): the booking link, the guest's booking, and the waitlist.
const reservationPage = (name) => React.lazy(() => import('@/modules/user/pages/ReservationPages').then((m) => ({ default: m[name] })));
const BookTablePage = reservationPage('BookTablePage');
const BookingManagePage = reservationPage('BookingManagePage');
const WaitlistJoinPage = reservationPage('WaitlistJoinPage');
const WaitlistStatusPage = reservationPage('WaitlistStatusPage');
// Front-of-house screens (M15): a TV / tablet pairs here, then shows the token board, menu board or kiosk.
const ScreenPage = React.lazy(() => import('@/modules/screens/ScreenPage'));
// A delivery rider's page (Hub): a link, no login.
const RiderPage = React.lazy(() => import('@/modules/user/pages/RiderPage'));
// The restaurant's own website (add-on 7).
const SitePage = React.lazy(() => import('@/modules/user/pages/SitePage'));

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
        {/* The bill link a restaurant sends on WhatsApp: opens on any phone, no table session needed. */}
        <Route path="/bill/:orderId" element={<BillPage />} />
        <Route path="/book/:slug" element={<BookTablePage />} />
        <Route path="/booking/:token" element={<BookingManagePage />} />
        <Route path="/waitlist/:slug" element={<WaitlistJoinPage />} />
        <Route path="/waiting/:token" element={<WaitlistStatusPage />} />
        <Route path="/screen" element={<ScreenPage />} />
        <Route path="/rider/:token" element={<RiderPage />} />
        <Route path="/s/:slug" element={<SitePage />} />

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

