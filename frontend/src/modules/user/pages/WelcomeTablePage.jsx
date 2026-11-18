import React, { useState, useEffect } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Utensils, AlertCircle } from 'lucide-react';
import { UserHeader } from '../components/UserHeader';
import { TableCard } from '../components/TableCard';
import { WifiCard } from '../components/WifiCard';
import { Button } from '@/shared/components/Button';
import { useUserSession } from '../context/UserSessionContext';
import { savePendingGroupCode } from '../context/GroupOrderContext';
import { setActiveCafe, startTableSession, trackVisit, userApiService } from '../services/userApiService';

const INVALID_LINK_MESSAGE = "This link isn't valid. Please scan the QR code on your table again.";

/**
 * Where the table QR lands. It checks the link, opens the table session and goes straight to the menu: no
 * form to fill first. The diner's name and number are asked at checkout, when there is a reason to give them.
 */
export function WelcomeTablePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { session, updateSession } = useUserSession();
  // status: loading | ready | pick (ask for the table number) | invalid | error
  const [link, setLink] = useState({ status: 'loading', info: null, message: '' });
  const [retryKey, setRetryKey] = useState(0);

  const fromScan = Boolean(searchParams.get('cafe') && searchParams.get('table'));
  const groupCodeParam = searchParams.get('group') || '';
  const slug = searchParams.get('cafe') || session.cafeId || '';

  // Persist a shared invite link's ?group=CODE so GroupOrderContext auto-opens the Join prompt once on the menu.
  useEffect(() => {
    if (groupCodeParam) savePendingGroupCode(groupCodeParam);
  }, [groupCodeParam]);
  // A scanned link names the restaurant; without a table it is a restaurant-wide QR, so the guest confirms the
  // table instead of silently reusing one from an earlier visit. Coming back here inside the app (no ?cafe)
  // keeps the current table.
  const scannedWithoutTable = Boolean(searchParams.get('cafe')) && !searchParams.get('table');
  const table = searchParams.get('table') || (!scannedWithoutTable && slug === session.cafeId ? session.tableNumber : '') || '';

  // Resolve the cafe and table from the link against the server instead of trusting the URL.
  useEffect(() => {
    if (!slug) return undefined; // no restaurant: the page redirects away below
    let active = true;
    setLink({ status: 'loading', info: null, message: '' });
    userApiService
      .getCafeInfo(slug, table || undefined)
      .then((info) => {
        if (!active) return;
        // A restaurant-wide QR (counter, door, menu card) has no table: ask which table the guest is at.
        if (!table) {
          setLink({ status: 'pick', info, message: '' });
          return;
        }
        // A table that doesn't exist (an old QR, or a typo): let the guest type the right one.
        if (info.table_valid === false) {
          setLink({
            status: 'pick',
            info,
            message: `Table ${table} isn't at ${info.cafe_name || 'this restaurant'}. Check the number on your table.`,
          });
          return;
        }
        const tableNumber = String(info.table_number || table);
        updateSession({
          cafeId: info.cafe_slug,
          cafeName: info.cafe_name,
          cafeTagline: info.tagline || '',
          tableNumber,
          isTableVerified: info.table_valid === true,
          isAcceptingOrders: info.is_accepting_orders !== false,
          storefront: info.storefront || null,
        });
        // The panel's Storefront preview renders this page too; it must never open a real table session.
        if (session.isPreview) {
          setLink({ status: 'ready', info, message: '' });
          return undefined;
        }
        setActiveCafe(info.cafe_slug);
        // Counts toward the restaurant's Growth funnel (once per phone per day).
        if (fromScan) trackVisit('scan', { tableNumber });
        // Arriving from the table QR / link opens the 4-hour table session (or picks up the one this phone has).
        // Coming back to this page without a scan only reuses an open session: an ended one needs a new scan.
        return startTableSession(info.cafe_slug, tableNumber, { allowNew: fromScan }).then((started) => {
          if (!active) return;
          // A scan (or a table picked above) goes straight to the menu. Opened from inside the app (Back,
          // Profile), the page stays so the diner can see or change their table.
          if (started && fromScan) navigate('/user/home', { replace: true });
          else setLink({ status: 'ready', info, message: '' });
        });
      })
      .catch((err) => {
        if (!active) return;
        if (err.status === 404) setLink({ status: 'invalid', info: null, message: INVALID_LINK_MESSAGE });
        else setLink({ status: 'error', info: null, message: err.message || 'Could not reach the restaurant.' });
      });
    return () => {
      active = false;
    };
  }, [slug, table, retryKey]);

  // The table is checked with the server again once it is in the link, then the session opens for it.
  const chooseTable = (number) => setSearchParams({ cafe: slug, table: number }, { replace: true });

  const isReady = link.status === 'ready';
  const activeCafeName = link.info?.cafe_name || (slug === session.cafeId ? session.cafeName : '');
  const picking = link.status === 'pick';
  const tables = link.info?.tables || []; // this restaurant's active tables, from the server
  // In the panel's Storefront preview the unsaved look comes from the preview session, not the server.
  const activeTagline = session.isPreview ? session.cafeTagline : link.info?.tagline || '';
  const storefront = session.isPreview
    ? session.storefront
    : link.info?.storefront || (slug === session.cafeId ? session.storefront : null);

  // Neither a scanned restaurant link nor a table session on this phone: this visit didn't come through a
  // restaurant's QR, so there is no diner page to show.
  if (!slug) return <Navigate to="/" replace />;

  return (
    <div className="min-h-dvh bg-zinc-100 sm:bg-zinc-200/60 flex justify-center items-start transition-colors">
      {/* Mobile-first card container: Fullscreen on mobile, elevated card on desktop */}
      <div className="w-full max-w-md bg-white min-h-dvh sm:border-x sm:border-zinc-200/80 sm:shadow-xl flex flex-col justify-between p-5 sm:p-7 pb-8 transition-all">
        <div className="space-y-6">
          {/* Top Status & Action Bar */}
          <UserHeader variant="welcome" />

          {/* Restaurant Branding Header */}
          <div className="flex flex-col items-center text-center space-y-2 pt-1 pb-1">
            {storefront?.logo_url ? (
              <img
                src={storefront.logo_url}
                alt={activeCafeName ? `${activeCafeName} logo` : 'Restaurant logo'}
                className="w-16 h-16 rounded-2xl object-cover border border-zinc-200 shadow-sm bg-white"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-zinc-950 text-white flex items-center justify-center shadow-sm">
                <Utensils className="w-8 h-8 stroke-[2.2]" />
              </div>
            )}
            <div>
              {activeCafeName ? (
                <h1 className="text-xl sm:text-2xl font-black text-zinc-900 tracking-tight">
                  {activeCafeName}
                </h1>
              ) : (
                <div className="h-7 w-40 rounded-lg bg-zinc-100 animate-pulse mx-auto" aria-hidden="true" />
              )}
              {activeTagline && (
                <p className="text-xs text-zinc-400 font-medium mt-0.5">
                  {activeTagline}
                </p>
              )}
              {isReady && storefront?.welcome_message && (
                <p className="text-sm text-zinc-600 font-medium mt-2 max-w-xs mx-auto">{storefront.welcome_message}</p>
              )}
            </div>
          </div>

          {link.status === 'loading' && (
            <div className="space-y-3" aria-busy="true">
              <div className="h-24 rounded-2xl bg-zinc-100 animate-pulse" />
              <div className="h-12 rounded-xl bg-zinc-100 animate-pulse" />
            </div>
          )}

          {picking && (
            <section aria-labelledby="pick-table" className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4 space-y-3">
              <div>
                <h2 id="pick-table" className="text-sm font-bold text-zinc-900">
                  Which table are you at?
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">Tap the number printed on your table.</p>
              </div>
              {link.message && (
                <p role="alert" className="flex items-start gap-1.5 text-xs font-medium text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {link.message}
                </p>
              )}
              {tables.length > 0 ? (
                <div className="grid grid-cols-4 gap-2 max-h-64 overflow-y-auto p-0.5">
                  {tables.map((t) => {
                    const lastTime = slug === session.cafeId && String(session.tableNumber) === t.number;
                    return (
                      <button
                        key={t.number}
                        type="button"
                        onClick={() => chooseTable(t.number)}
                        aria-label={t.name}
                        title={t.name}
                        className={`relative h-14 rounded-xl border bg-white flex flex-col items-center justify-center transition active:scale-95 cursor-pointer ${
                          lastTime ? 'border-zinc-900 ring-1 ring-zinc-900' : 'border-zinc-200 hover:border-zinc-400'
                        }`}
                      >
                        <span className="text-base font-bold text-zinc-900 leading-none">{t.number}</span>
                        {lastTime && <span className="mt-1 text-[9px] font-semibold uppercase tracking-wide text-zinc-500">Last time</span>}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs font-medium text-zinc-600">
                  This restaurant hasn&apos;t set up its tables yet. Please ask the staff for help.
                </p>
              )}
            </section>
          )}

          {(link.status === 'invalid' || link.status === 'error') && (
            <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-center space-y-3">
              <AlertCircle className="w-6 h-6 text-rose-500 mx-auto" />
              <p className="text-sm font-semibold text-rose-800">{link.message}</p>
              {link.status === 'error' && (
                <Button variant="secondary" size="sm" onClick={() => setRetryKey((k) => k + 1)}>
                  Try again
                </Button>
              )}
            </div>
          )}

          {isReady && link.info?.is_accepting_orders === false && (
            <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] font-semibold text-amber-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{link.info?.ordering?.message || 'This restaurant is not accepting new orders right now.'} You can still browse the menu.</span>
            </div>
          )}

          {isReady && <TableCard />}

          {isReady && <WifiCard storefront={storefront} />}
        </div>

        {/* Seen in the panel's Storefront preview, or when coming back here without scanning */}
        {isReady && (
          <div className="pt-8 space-y-3 text-center">
            <Button
              variant="primary"
              size="full"
              onClick={() => navigate('/user/home')}
              className="rounded-full shadow-md text-sm font-bold py-3.5"
            >
              View menu
            </Button>
            <p className="text-[11px] text-zinc-400 font-normal">No account or signup needed</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default WelcomeTablePage;
