'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { usePanelAuth } from '../api/client';
import { PanelRealtimeProvider } from '../realtime/PanelRealtimeProvider';

/** Requires a staff login, then opens the live socket for everything below it. */
export function PanelGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { session, hydrated, hydrate } = usePanelAuth();

  React.useEffect(() => {
    if (!hydrated) hydrate();
  }, [hydrated, hydrate]);

  React.useEffect(() => {
    if (hydrated && !session) router.replace('/restaurant/login');
  }, [hydrated, session, router]);

  if (!hydrated || !session) {
    return (
      <div className="min-h-dvh flex items-center justify-center text-sm text-text-muted">Loading panel…</div>
    );
  }

  // Keyed by cafe so switching accounts never leaks the previous cafe's cache or socket.
  return <PanelRealtimeProvider key={session.cafe_id}>{children}</PanelRealtimeProvider>;
}
