'use client';

import * as React from 'react';
import { Navigate } from 'react-router-dom';
import { usePanelAuth } from '../api/client';
import { PanelRealtimeProvider } from '../realtime/PanelRealtimeProvider';

/** Requires a staff login, then opens the live socket for everything below it. */
export function PanelGate({ children }) {
  const { session, hydrated, hydrate } = usePanelAuth();

  React.useEffect(() => {
    if (!hydrated) hydrate();
  }, [hydrated, hydrate]);

  if (!hydrated) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg text-[13px] text-text-subtle">Loading…</div>
    );
  }

  // A platform admin session left over from before the panels were split is not a restaurant login.
  if (!session || session.role === 'platform_admin') {
    return <Navigate to="/restaurant/login" replace />;
  }

  return <PanelRealtimeProvider key={session.cafe_id}>{children}</PanelRealtimeProvider>;
}

export default PanelGate;

