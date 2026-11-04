import * as React from 'react';
import { Navigate } from 'react-router-dom';
import { useAdminAuth } from '@/modules/restaurant/api/client';

/** Only a signed-in platform admin may see anything under /admin. Restaurant logins are never read here. */
export function AdminGate({ children }) {
  const { session, hydrated, hydrate } = useAdminAuth();

  React.useEffect(() => {
    if (!hydrated) hydrate();
  }, [hydrated, hydrate]);

  if (!hydrated) {
    return <div className="min-h-dvh flex items-center justify-center text-sm text-zinc-500">Loading…</div>;
  }
  if (!session || session.role !== 'platform_admin') return <Navigate to="/admin/login" replace />;

  return children;
}

export default AdminGate;
