'use client';

import * as React from 'react';
import { ChefHat, Maximize2, Minimize2, Printer, Volume2, VolumeX } from 'lucide-react';
import { isKotAutoPrint, setKotAutoPrint } from '../lib/kot';
import { cn } from '@/shared/lib/cn';
import { useBoard, useKdsStations, useKotPrinting } from '../api/hooks';
import { BumpTimes, PassBoard, StationBoard } from '../components/StationBoard';
import { OrderCard, useNow } from '../components/OrderCard';
import { OrderDetailDrawer } from '../components/OrderDetailDrawer';
import { usePanelConnection } from '../realtime/PanelRealtimeProvider';
import { isSoundEnabled, playAlert, setSoundEnabled, unlockAudio } from '../lib/alerts';
import { Badge, Button, ButtonLink, ChipToggle, Dot, EmptyState, PageHeader, Skeleton } from '../components/ui';

const KDS_COLUMNS = [
  { status: 'new', title: 'New', tone: 'blue', empty: 'No new tickets' },
  { status: 'preparing', title: 'Preparing', tone: 'violet', empty: 'Nothing on the stove' },
  { status: 'ready', title: 'Ready', tone: 'green', empty: 'Nothing waiting for pickup' },
];

const CONNECTION = {
  connected: { label: 'Live', tone: 'green' },
  connecting: { label: 'Connecting', tone: 'amber' },
  reconnecting: { label: 'Reconnecting', tone: 'amber' },
  disconnected: { label: 'Offline', tone: 'red' },
};

const VIEW_KEY = 'panel_kds_view'; // per device: this tablet is the bar's screen, that one the pass

export function KitchenView() {
  const { data: board, isLoading } = useBoard();
  // Station screens (plan + switch): without them, the single kitchen board below, exactly as before.
  const { data: stations, isError: noStations } = useKdsStations();
  const hasStations = !noStations && Array.isArray(stations);
  const [view, setViewState] = React.useState(() => {
    try {
      return localStorage.getItem(VIEW_KEY) || 'all';
    } catch {
      return 'all';
    }
  });
  const setView = (v) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      // storage unavailable: the choice lasts until the page reloads
    }
  };
  const stationView = hasStations && view !== 'all' && view !== 'pass' && stations.some((st) => st.id === view);
  const passView = hasStations && view === 'pass';
  const [openId, setOpenId] = React.useState(null);
  const [isFullscreen, setIsFullscreen] = React.useState(false);
  const now = useNow(15_000);
  const conn = CONNECTION[usePanelConnection()] ?? CONNECTION.disconnected;
  const [sound, setSound] = React.useState(true);

  React.useEffect(() => {
    setSound(isSoundEnabled());
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    setSoundEnabled(next);
    if (next) {
      unlockAudio();
      playAlert('preview');
    }
  };

  // Per device, like the sound: usually only the kitchen's own screen is next to the KOT printer.
  const [autoKot, setAutoKot] = React.useState(() => isKotAutoPrint());
  const kotPrinting = useKotPrinting();
  const toggleAutoKot = () => {
    setKotAutoPrint(!autoKot);
    setAutoKot(!autoKot);
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  };

  const clock = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(now);

  const orders = board?.orders ?? [];
  const kitchenOrders = orders.filter((o) => ['new', 'preparing', 'ready'].includes(o.order_status));

  return (
    <div className={cn(isFullscreen && 'fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-bg p-6')}>
      <PageHeader
        title="Kitchen display"
        description="New tickets arrive here in real time. Tap a ticket to move it along."
        meta={
          <>
            <Badge>{kitchenOrders.length} active</Badge>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted">
              <Dot tone={conn.tone} />
              {conn.label}
            </span>
          </>
        }
        actions={
          <>
            <span className="mr-1 text-sm font-medium tabular-nums text-text-muted">{clock}</span>
            <Button onClick={toggleSound} aria-label={sound ? 'Mute new-ticket sound' : 'Turn on new-ticket sound'}>
              {sound ? <Volume2 /> : <VolumeX />}
              {sound ? 'Sound on' : 'Muted'}
            </Button>
            {kotPrinting.ready && kotPrinting.autoPrint ? (
              <ButtonLink to="/restaurant/printers" title="KOTs print on the kitchen printer by themselves. Change it on the Printers page.">
                <Printer /> KOT printer on
              </ButtonLink>
            ) : (
            <Button
              onClick={toggleAutoKot}
              aria-pressed={autoKot}
              title="Print the KOT automatically when an order is accepted on this device"
              className={cn(autoKot && 'border-tone-green-line bg-tone-green-soft text-tone-green-fg')}
            >
              <Printer />
              {autoKot ? 'Auto KOT on' : 'Auto KOT off'}
            </Button>
            )}
            <Button variant="primary" onClick={toggleFullscreen}>
              {isFullscreen ? <Minimize2 /> : <Maximize2 />}
              {isFullscreen ? 'Exit full screen' : 'Full screen'}
            </Button>
          </>
        }
      />

      {hasStations && (
        <>
          <div className="no-scrollbar -mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1">
            <ChipToggle active={!stationView && !passView} onClick={() => setView('all')} className="shrink-0">All orders</ChipToggle>
            {stations.map((st) => (
              <ChipToggle key={st.id} active={view === st.id} onClick={() => setView(st.id)} className="shrink-0">{st.name}</ChipToggle>
            ))}
            <ChipToggle active={passView} onClick={() => setView('pass')} className="shrink-0">Pass</ChipToggle>
          </div>
          <BumpTimes />
        </>
      )}

      {stationView ? (
        <StationBoard stationId={view} now={now} />
      ) : passView ? (
        <PassBoard orders={orders} now={now} />
      ) : isLoading ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 lg:grid-cols-3">
          {KDS_COLUMNS.map((c) => (
            <Skeleton key={c.status} className="h-80 rounded-card" />
          ))}
        </div>
      ) : kitchenOrders.length === 0 ? (
        <EmptyState
          icon={<ChefHat />}
          title="The kitchen is clear"
          description="Accepted orders appear here instantly, with a sound alert if it's turned on."
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 lg:grid-cols-3">
          {KDS_COLUMNS.map((col) => {
            const columnOrders = orders.filter((o) => o.order_status === col.status);
            return (
              <section key={col.status} aria-label={col.title} className="flex flex-col rounded-card bg-surface-alt/60 p-2">
                <header className="flex items-center gap-2 px-2 pb-2.5 pt-1.5">
                  <Dot tone={col.tone} />
                  <h2 className="text-base font-semibold text-text">{col.title}</h2>
                  <span className="text-base tabular-nums text-text-subtle">{columnOrders.length}</span>
                </header>
                <div className={cn('space-y-2 md:overflow-y-auto', isFullscreen ? 'md:max-h-[calc(100dvh-10rem)]' : 'md:max-h-[calc(100dvh-16rem)]')}>
                  {columnOrders.map((o) => (
                    <OrderCard key={o.id} order={o} now={now} onOpen={setOpenId} kitchen />
                  ))}
                  {columnOrders.length === 0 && <p className="px-2 py-12 text-center text-sm text-text-subtle">{col.empty}</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <OrderDetailDrawer orderId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}

export default KitchenView;
