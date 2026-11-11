'use client';

import * as React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  TrendingUp,
  ChefHat,
  ChevronRight,
  ClipboardList,
  CreditCard,
  Microscope,
  Newspaper,
  Star,
  HandPlatter,
  History,
  LayoutGrid,
  LogOut,
  Menu as MenuIcon,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Tag,
  UserCog,
  Users,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { errorMessage, usePanelAuth } from '../api/client';
import { useBoard, useCafe, useOpenComplaints, useStaffCalls, useUpdateCafe } from '../api/hooks';
import { usePanelConnection } from '../realtime/PanelRealtimeProvider';
import {
  isSoundEnabled,
  playAlert,
  requestNotificationPermission,
  setOrderRinging,
  setSoundEnabled,
  unlockAudio,
} from '../lib/alerts';
import { CommandPalette } from './CommandPalette';
import { OrderDetailDrawer } from './OrderDetailDrawer';
import { Button, ButtonLink, Callout, Dot, IconButton, Kbd, ThemeButton, Toggle, usePanelScope } from './ui';

const NAV = [
  {
    section: 'Service',
    items: [
      { href: '/restaurant/orders', label: 'Live orders', icon: ClipboardList, count: 'orders', tone: 'blue' },
      { href: '/restaurant/payments', label: 'Payments', icon: CreditCard, count: 'payments', tone: 'amber' },
      { href: '/restaurant/calls', label: 'Table requests', icon: HandPlatter, count: 'calls', tone: 'amber' },
      { href: '/restaurant/reviews', label: 'Guest reviews', icon: Star, count: 'complaints', tone: 'red' },
      { href: '/restaurant/tables', label: 'Tables & QR', icon: LayoutGrid },
      { href: '/restaurant/kitchen', label: 'Kitchen display', icon: ChefHat },
    ],
  },
  {
    section: 'Menu',
    items: [
      { href: '/restaurant/menu', label: 'Menu', icon: UtensilsCrossed },
      { href: '/restaurant/dish-insights', label: 'Dish insights', icon: Microscope, ownerOnly: true },
      { href: '/restaurant/deals', label: 'Deals', icon: Tag },
      { href: '/restaurant/web-design', label: 'Storefront', icon: Palette },
    ],
  },
  {
    section: 'Business',
    items: [
      { href: '/restaurant/daily-report', label: 'Daily report', icon: Newspaper, ownerOnly: true },
      { href: '/restaurant/history', label: 'Order history', icon: History },
      { href: '/restaurant/growth', label: 'Growth', icon: TrendingUp, ownerOnly: true },
      { href: '/restaurant/reports', label: 'Reports', icon: BarChart3, ownerOnly: true },
      { href: '/restaurant/customers', label: 'Guests', icon: Users, ownerOnly: true },
      { href: '/restaurant/staff', label: 'Staff', icon: UserCog, ownerOnly: true },
      { href: '/restaurant/settings', label: 'Settings', icon: Settings, ownerOnly: true },
    ],
  },
];

// Solid iOS-style count badges, so pending work stands out against the frosted sidebar.
const COUNT_PILL = {
  blue: 'bg-tone-blue text-white',
  amber: 'bg-tone-amber text-white',
  red: 'bg-tone-red text-white',
};

const COUNT_DOT = {
  blue: 'bg-tone-blue',
  amber: 'bg-tone-amber',
  red: 'bg-tone-red',
};

const CONNECTION = {
  connected: { label: 'Live', tone: 'green' },
  connecting: { label: 'Connecting', tone: 'amber' },
  reconnecting: { label: 'Reconnecting', tone: 'amber', pulse: true },
  disconnected: { label: 'Offline', tone: 'red' },
};

const CONNECTION_PILL = {
  green: 'bg-tone-green-soft text-tone-green-fg',
  amber: 'bg-tone-amber-soft text-tone-amber-fg',
  red: 'bg-tone-red-soft text-tone-red-fg',
};

const COLLAPSE_KEY = 'panel_sidebar_collapsed';

function useNavCounts() {
  const { data: board } = useBoard();
  const { data: calls } = useStaffCalls();
  const { data: complaints } = useOpenComplaints();
  const orders = board?.orders ?? [];
  return {
    complaints: (complaints ?? []).filter((c) => c.status === 'open').length,
    orders: orders.filter((o) => o.order_status === 'new').length,
    payments: orders.filter((o) => o.payment_status === 'submitted').length,
    calls: (calls ?? []).filter((c) => c.status === 'open').length,
  };
}

function useVisibleNav() {
  const role = usePanelAuth((s) => s.session?.role);
  return React.useMemo(
    () =>
      NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.ownerOnly || role !== 'staff') })).filter((g) => g.items.length),
    [role]
  );
}

function isActive(href, pathname) {
  if (href === '/restaurant/orders') return pathname === '/restaurant' || pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function PanelShell({ children }) {
  const { pathname } = useLocation();
  const nav = useVisibleNav();
  const counts = useNavCounts();
  const cafeQuery = useCafe();
  const cafe = cafeQuery.data;
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [paletteOrderId, setPaletteOrderId] = React.useState(null);

  usePanelScope();

  React.useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1');
    } catch {
      // storage unavailable: default expanded
    }
  }, []);

  React.useEffect(() => setMobileOpen(false), [pathname]);

  React.useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Ring on every panel page while any order is waiting to be accepted; accepting (or cancelling)
  // the last one, here or on another device, stops it via the live board.
  const ordersWaiting = counts.orders > 0;
  React.useEffect(() => {
    setOrderRinging(ordersWaiting);
  }, [ordersWaiting]);
  React.useEffect(() => () => setOrderRinging(false), []);

  React.useEffect(() => {
    const pending = counts.orders + counts.payments + counts.calls + counts.complaints;
    document.title = `${pending ? `(${pending}) ` : ''}${cafe?.name ?? 'Restaurant'} · Panel`;
  }, [counts.orders, counts.payments, counts.calls, counts.complaints, cafe?.name]);

  const toggleCollapsed = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        // ignore
      }
      return !c;
    });

  const current = nav.flatMap((g) => g.items).find((i) => isActive(i.href, pathname));
  const pages = React.useMemo(() => nav.flatMap((g) => g.items.map((i) => ({ ...i, section: g.section }))), [nav]);

  return (
    <div
      className={cn(
        'min-h-dvh bg-bg text-text transition-[padding] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]',
        collapsed ? 'lg:pl-[64px]' : 'lg:pl-60'
      )}
    >
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-border/80 bg-sidebar/85 text-text backdrop-blur-2xl backdrop-saturate-150 transition-[width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] lg:flex',
          collapsed ? 'w-[64px]' : 'w-60'
        )}
      >
        <Sidebar nav={nav} counts={counts} pathname={pathname} collapsed={collapsed} onToggleCollapse={toggleCollapsed} />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 animate-overlay-in bg-black/20 backdrop-blur-[2px] dark:bg-black/55"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="absolute inset-y-2 left-2 flex w-[272px] max-w-[85vw] flex-col overflow-hidden rounded-sheet border border-border/70 bg-sidebar text-text shadow-pop">
            <IconButton label="Close menu" size="icon-sm" onClick={() => setMobileOpen(false)} className="absolute right-3 top-3.5 z-10">
              <X />
            </IconButton>
            <Sidebar nav={nav} counts={counts} pathname={pathname} collapsed={false} />
          </aside>
        </div>
      )}

      <TopBar
        section={current?.label ?? 'Dashboard'}
        cafeName={cafe?.name}
        onMenu={() => setMobileOpen(true)}
        onSearch={() => setPaletteOpen(true)}
      />

      <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {cafeQuery.isError && !cafe && (
          <Callout
            tone="red"
            icon={<WifiOff />}
            title="Can't reach the restaurant server"
            className="mb-6"
            actions={
              <Button size="sm" onClick={() => cafeQuery.refetch()} loading={cafeQuery.isFetching}>
                Retry
              </Button>
            }
          >
            {errorMessage(cafeQuery.error)} Orders and actions on this page won't update until the connection is back.
          </Callout>
        )}
        {/* Keyed on the path so each page settles in with a short fade, like a macOS window change. */}
        <div key={pathname} className="animate-page-in">
          {children}
        </div>
      </main>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        pages={pages}
        onOpenOrder={(id) => setPaletteOrderId(id)}
      />
      <OrderDetailDrawer orderId={paletteOrderId} onClose={() => setPaletteOrderId(null)} />
    </div>
  );
}

function Sidebar({ nav, counts, pathname, collapsed, onToggleCollapse }) {
  return (
    <>
      <div className={cn('flex h-14 shrink-0 items-center gap-2.5 px-3', collapsed && 'justify-center px-0')}>
        <Workspace collapsed={collapsed} />
        {onToggleCollapse && !collapsed && (
          <IconButton label="Collapse sidebar" size="icon-sm" onClick={onToggleCollapse} className="ml-auto text-text-subtle">
            <PanelLeftClose strokeWidth={1.75} />
          </IconButton>
        )}
      </div>

      {!collapsed && <OrderingSwitch />}

      <nav className={cn('flex-1 overflow-y-auto overscroll-contain pb-4', collapsed ? 'px-2.5' : 'px-3')} aria-label="Panel">
        {nav.map((group) => (
          <div key={group.section} className="mt-5 first:mt-4">
            {collapsed ? (
              <div className="mx-2 mb-2 border-t border-border" />
            ) : (
              <p className="mb-1 px-2.5 text-[11px] font-semibold tracking-[0.01em] text-text-subtle">{group.section}</p>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(item.href, pathname);
                const count = item.count ? counts[item.count] : 0;
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      to={item.href}
                      title={collapsed ? item.label : undefined}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'group relative flex h-[34px] items-center rounded-[9px] text-[13.5px] transition-all duration-150 active:scale-[0.98]',
                        collapsed ? 'justify-center' : 'gap-2.5 px-2.5',
                        active
                          ? 'bg-surface font-semibold text-text shadow-apple dark:bg-surface-alt'
                          : 'font-medium text-text-muted hover:bg-text/[0.05] hover:text-text'
                      )}
                    >
                      <Icon
                        strokeWidth={active ? 2 : 1.75}
                        className={cn(
                          'size-[17px] shrink-0 transition-colors',
                          active ? 'text-accent' : 'text-text-subtle group-hover:text-text-muted'
                        )}
                      />
                      {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                      {count > 0 &&
                        (collapsed ? (
                          <span
                            className={cn(
                              'absolute right-1.5 top-1.5 size-2 rounded-full ring-2 ring-sidebar',
                              COUNT_DOT[item.tone]
                            )}
                          />
                        ) : (
                          <span className={cn('min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold leading-5 tabular-nums', COUNT_PILL[item.tone])}>
                            {count}
                          </span>
                        ))}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <UserFooter collapsed={collapsed} onExpand={collapsed ? onToggleCollapse : undefined} />
    </>
  );
}

function Workspace({ collapsed }) {
  const { data: cafe } = useCafe();
  const role = usePanelAuth((s) => s.session?.role);
  const name = cafe?.name ?? '';
  const initial = (name.trim()[0] || 'R').toUpperCase();

  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <div
        className="flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-gradient-to-b from-accent/80 to-accent text-[14px] font-semibold text-accent-fg shadow-[0_1px_2px_rgb(0_0_0/0.15),inset_0_0.5px_0_rgb(255_255_255/0.25)]"
        title={collapsed ? name : undefined}
        aria-hidden={!collapsed}
      >
        {initial}
      </div>
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          {name ? (
            <p className="truncate text-[14px] font-semibold tracking-[-0.015em] text-text">{name}</p>
          ) : (
            <div className="h-3.5 w-24 animate-pulse rounded bg-surface-strong" />
          )}
          <p className="mt-0.5 text-xs capitalize text-text-subtle">{role ?? ''}</p>
        </div>
      )}
    </div>
  );
}

/** The one switch staff must trust during a rush: whether diners can place new orders. */
function OrderingSwitch() {
  const { data: cafe } = useCafe();
  const updateCafe = useUpdateCafe();
  const accepting = cafe?.is_accepting_orders !== false;

  return (
    <div className="mx-3 mb-1 mt-1 rounded-xl border border-border/60 bg-surface px-3 py-3 shadow-apple dark:border-border dark:bg-surface-alt">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold leading-5 text-text">
            {cafe && <Dot tone={accepting ? 'green' : 'amber'} pulse={accepting} />}
            Accepting orders
          </p>
          <p
            className={cn(
              'mt-1 truncate text-xs leading-4',
              cafe && !accepting ? 'text-tone-amber-fg' : 'text-text-muted',
              cafe && 'pl-3'
            )}
          >
            {!cafe ? '—' : accepting ? (cafe.payment_mode === 'pay_after' ? 'Pay after the meal' : 'Pay first by UPI') : 'Paused for new diners'}
          </p>
        </div>
        <Toggle
          label="Accept new orders"
          checked={accepting}
          disabled={!cafe || updateCafe.isPending}
          onChange={(next) => updateCafe.mutate({ is_accepting_orders: next })}
        />
      </div>
    </div>
  );
}

function useLogout() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const logout = usePanelAuth((s) => s.logout);
  return () => {
    logout();
    qc.removeQueries({ queryKey: ['panel'] });
    navigate('/restaurant/login', { replace: true });
  };
}

function UserFooter({ collapsed, onExpand }) {
  const session = usePanelAuth((s) => s.session);
  const logout = useLogout();
  const [sound, setSound] = React.useState(true);
  React.useEffect(() => setSound(isSoundEnabled()), []);

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    setSoundEnabled(next);
    if (next) {
      unlockAudio();
      playAlert('preview');
      requestNotificationPermission();
    }
  };

  const initials = (session?.name ?? '?')
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const soundButton = (
    <IconButton label={sound ? 'Mute new-order sound' : 'Turn on new-order sound'} size="icon-sm" onClick={toggleSound}>
      {sound ? <Volume2 /> : <VolumeX />}
    </IconButton>
  );

  if (collapsed) {
    return (
      <div className="flex flex-col items-center gap-1 border-t border-border/80 py-3">
        {soundButton}
        <IconButton label="Sign out" size="icon-sm" onClick={logout}>
          <LogOut />
        </IconButton>
        {onExpand && (
          <IconButton label="Expand sidebar" size="icon-sm" onClick={onExpand}>
            <PanelLeftOpen />
          </IconButton>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 border-t border-border/80 px-3 py-3">
      <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-[#A1A1A6] to-[#7C7C80] text-[12px] font-semibold text-white shadow-[inset_0_0.5px_0_rgb(255_255_255/0.3)]">
        {initials || '?'}
      </div>
      <div className="min-w-0 flex-1 leading-tight">
        <p className="truncate text-[13px] font-medium text-text">{session?.name}</p>
        <p className="mt-0.5 truncate text-xs text-text-subtle">{session?.email ?? session?.role}</p>
      </div>
      {soundButton}
      <IconButton label="Sign out" size="icon-sm" onClick={logout}>
        <LogOut />
      </IconButton>
    </div>
  );
}


function Clock() {
  const [now, setNow] = React.useState('');
  React.useEffect(() => {
    const fmt = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
    const tick = () => setNow(fmt.format(new Date()));
    tick();
    const id = setInterval(tick, 20_000);
    return () => clearInterval(id);
  }, []);
  return <span className="hidden text-xs tabular-nums text-text-subtle xl:inline">{now}</span>;
}

function TopBar({ section, cafeName, onMenu, onSearch }) {
  const conn = CONNECTION[usePanelConnection()] ?? CONNECTION.disconnected;

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border/70 bg-bg/70 px-4 backdrop-blur-xl backdrop-saturate-150 sm:px-6 lg:px-8">
      <IconButton label="Open menu" onClick={onMenu} className="-ml-2 lg:hidden">
        <MenuIcon />
      </IconButton>

      <div className="flex min-w-0 items-center gap-1.5 text-[13.5px]">
        {cafeName && <span className="hidden truncate text-text-subtle sm:inline">{cafeName}</span>}
        {cafeName && <ChevronRight className="hidden size-3.5 shrink-0 text-text-subtle/70 sm:inline" aria-hidden="true" />}
        <span className="truncate font-semibold text-text">{section}</span>
      </div>

      <span
        className={cn(
          'ml-1 inline-flex h-[22px] items-center gap-1.5 rounded-full px-2 text-xs font-medium',
          CONNECTION_PILL[conn.tone]
        )}
        title={conn.tone === 'green' ? 'Live updates are on' : 'Live updates are not connected'}
      >
        <Dot tone={conn.tone} pulse={conn.pulse} />
        {conn.label}
      </span>

      <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={onSearch}
          className="hidden h-8 w-60 items-center gap-2 rounded-[9px] bg-text/[0.05] px-2.5 text-[13px] text-text-subtle transition-colors hover:bg-text/[0.08] md:flex dark:bg-surface-alt dark:hover:bg-surface-strong"
        >
          <Search className="size-3.5" strokeWidth={2} />
          <span className="flex-1 text-left">Search</span>
          <Kbd className="border-transparent bg-surface/70 dark:bg-surface">Ctrl K</Kbd>
        </button>
        <IconButton label="Search" onClick={onSearch} className="md:hidden">
          <Search />
        </IconButton>
        <Clock />
        <ThemeButton />
        <ButtonLink to="/restaurant/kitchen" size="md" className="hidden sm:inline-flex">
          <ChefHat />
          Kitchen display
        </ButtonLink>
      </div>
    </header>
  );
}

export default PanelShell;
