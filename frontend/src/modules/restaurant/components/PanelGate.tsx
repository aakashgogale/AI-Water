'use client';

import * as React from 'react';
import { Navigate } from 'react-router-dom';
import { usePanelAuth } from '../api/client';
import { PanelRealtimeProvider } from '../realtime/PanelRealtimeProvider';

/** Requires a staff login, then opens the live socket for everything below it. */
export function PanelGate({ children }: { children: React.ReactNode }) {
  const { session, hydrated, hydrate } = usePanelAuth();

  React.useEffect(() => {
    if (!hydrated) hydrate();
  }, [hydrated, hydrate]);

  if (!hydrated) {
    return (
      <div className="min-h-dvh flex items-center justify-center text-sm text-text-muted">Loading panel…</div>
    );
  }

  if (!session) {
    return <Navigate to="/restaurant/login" replace />;
  }

  return <PanelRealtimeProvider key={session.cafe_id}>{children}</PanelRealtimeProvider>;
}

export default PanelGate;
