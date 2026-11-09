import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { QrCode } from 'lucide-react';
import { SESSION_ENDED_EVENT, SESSION_STARTED_EVENT, tableSessionEnded } from '../services/userApiService';

/**
 * Shown once the 4-hour table session has ended (the server refused it, or its time ran out). The diner
 * scans the table QR again to start a new one; nothing renews it silently. They can still look at the menu.
 */
export function SessionEndedNotice() {
  const { pathname } = useLocation();
  const [ended, setEnded] = useState(() => tableSessionEnded());
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const onEnd = () => {
      setEnded(true);
      setDismissed(false);
    };
    const onStart = () => setEnded(false);
    window.addEventListener(SESSION_ENDED_EVENT, onEnd);
    window.addEventListener(SESSION_STARTED_EVENT, onStart);
    return () => {
      window.removeEventListener(SESSION_ENDED_EVENT, onEnd);
      window.removeEventListener(SESSION_STARTED_EVENT, onStart);
    };
  }, []);

  if (!ended || dismissed || pathname.startsWith('/user/welcome') || pathname.startsWith('/user/preview')) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-zinc-950/40 p-4" role="dialog" aria-modal="true" aria-labelledby="session-ended-title">
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-center shadow-xl space-y-3">
        <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
          <QrCode className="w-6 h-6" />
        </div>
        <h2 id="session-ended-title" className="text-sm font-bold text-zinc-900">Your table session has ended</h2>
        <p className="text-xs text-zinc-500">
          Sessions last 4 hours from the scan. Scan the QR code on your table again to keep ordering or chatting with the AI waiter.
        </p>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="w-full rounded-xl border border-zinc-200 py-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
        >
          Just browse the menu
        </button>
      </div>
    </div>
  );
}

export default SessionEndedNotice;
