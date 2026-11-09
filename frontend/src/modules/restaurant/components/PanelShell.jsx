'use client';

import * as React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  TrendingUp,
  ChefHat,
  ClipboardList,
  CreditCard,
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
import { useBoard, useCafe, useStaffCalls, useUpdateCafe } from '../api/hooks';
import { usePanelConnection } from '../realtime/PanelRealtimeProvider';
import { isSoundEnabled, playAlert, requestNotificationPermission, setSoundEnabled, unlockAudio } from '../lib/alerts';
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
      { href: '/restaurant/tables', label: 'Tables & QR', icon: LayoutGrid },
      { href: '/restaurant/kitchen', label: 'Kitchen display', icon: ChefHat },
    ],
  },
  {
    section: 'Menu',
    items: [
      { href: '/restaurant/menu', label: 'Menu', icon: UtensilsCrossed },
      { href: '/restaurant/deals', label: 'Deals', icon: Tag },
      { href: '/restaurant/web-design', label: 'Storefront', icon: Palette },
    ],
  },
  {
    section: 'Business',
    items: [
      { href: '/restaurant/history', label: 'Order history', icon: History },
      { href: '/restaurant/growth', label: 'Growth', icon: TrendingUp, ownerOnly: true },
      { href: '/restaurant/reports', label: 'Reports', icon: BarChart3, ownerOnly: true },
      { href: '/restaurant/customers', label: 'Guests', icon: Users, ownerOnly: true },
      { href: '/restaurant/staff', label: 'Staff', icon: UserCog, ownerOnly: true },
      { href: '/restaurant/settings', label: 'Settings', icon: Settings, ownerOnly: true },
    ],
  },
];

const COUNT_PILL = {
  blue: 'bg-tone-blue-soft text-tone-blue-fg',
  amber: 'bg-tone-amber-soft text-tone-amber-fg',
};

const CONNECTION = {
  connected: { label: 'Live', tone: 'green' },
  connecting: { label: 'Connecting', tone: 'amber' },
  reconnecting: { label: 'Reconnecting', tone: 'amber', pulse: true },
  disconnected: { label: 'Offline', tone: 'red' },
};

const COLLAPSE_KEY = 'panel_sidebar_collapsed';

function useNavCounts() {
  const { data: board } = useBoard();
  const { data: calls } = useStaffCalls();
  const orders = board?.orders ?? [];
  return {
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

  React.useEffect(() => {
    const pending = counts.orders + counts.payments + counts.calls;
    document.title = `${pending ? `(${pending}) ` : ''}${cafe?.name ?? 'Restaurant'} · Panel`;
  }, [counts.orders, counts.payments, counts.calls, cafe?.name]);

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
    <div className={cn('min-h-dvh bg-bg text-text transition-[padding] duration-200', collapsed ? 'lg:pl-[60px]' : 'lg:pl-60')}>
      <aside
        className={cn(
          'ui-dark fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-border bg-surface text-text transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[60px]' : 'w-60'
        )}
      >
        <Sidebar nav={nav} counts={counts} pathname={pathname} collapsed={collapsed} onToggleCollapse={toggleCollapsed} />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/30 dark:bg-black/60" onClick={() => setMobileOpen(false)} aria-hidden="true" />
          <aside className="ui-dark absolute inset-y-0 left-0 flex w-[272px] max-w-[85vw] flex-col border-r border-border bg-surface text-text shadow-pop">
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
        {children}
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
      <div className={cn('flex h-14 shrink-0 items-center gap-2.5 border-b border-border px-3', collapsed && 'justify-center px-0')}>
        <Workspace collapsed={collapsed} />
        {onToggleCollapse && !collapsed && (
          <IconButton label="Collapse sidebar" size="icon-sm" onClick={onToggleCollapse} className="ml-auto text-text-subtle">
            <PanelLeftClose />
          </IconButton>
        )}
      </div>

      {!collapsed && <OrderingSwitch />}

      <nav className={cn('flex-1 overflow-y-auto pb-4', collapsed ? 'px-2.5' : 'px-3')} aria-label="Panel">
        {nav.map((group) => (
          <div key={group.section} className="mt-5 first:mt-3">
            {collapsed ? (
              <div className="mx-1 mb-2 border-t border-border" />
            ) : (
              <p className="mb-1 px-2 text-xs font-medium text-text-subtle">{group.section}</p>
            )}
            <ul className="space-y-px">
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
                        'group relative flex h-8 items-center rounded-md text-[13px] font-medium transition-colors',
                        collapsed ? 'justify-center' : 'gap-2.5 px-2',
                        active
                          ? 'bg-surface-strong text-text'
                          : 'text-text-muted hover:bg-surface-alt hover:text-text'
                      )}
                    >
                      <Icon className={cn('size-4 shrink-0', active ? 'text-text' : 'text-text-subtle group-hover:text-text-muted')} />
                      {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                      {count > 0 &&
                        (collapsed ? (
                          <span className={cn('absolute right-1 top-1 size-1.5 rounded-full', item.tone === 'blue' ? 'bg-tone-blue' : 'bg-tone-amber')} />
                        ) : (
                          <span className={cn('min-w-5 rounded px-1.5 text-center text-xs font-semibold leading-5 tabular-nums', COUNT_PILL[item.tone])}>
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
        className="flex size-7 shrink-0 items-center justify-center rounded-md bg-inverse text-[13px] font-semibold text-inverse-fg"
        title={collapsed ? name : undefined}
        aria-hidden={!collapsed}
      >
        {initial}
      </div>
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          {name ? (
            <p className="truncate text-[13px] font-semibold text-text">{name}</p>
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
    <div className="mx-3 mt-3 rounded-lg border border-border bg-surface-alt px-3 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-text">Accepting orders</p>
          <p className={cn('mt-0.5 truncate text-xs', cafe && !accepting ? 'text-tone-amber-fg' : 'text-text-subtle')}>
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
      playAlert('order');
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
      <div className="flex flex-col items-center gap-1 border-t border-border py-3">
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
    <div className="flex items-center gap-2.5 border-t border-border px-3 py-3">
      <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-strong text-[11px] font-semibold text-text-muted">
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
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border bg-bg/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
      <IconButton label="Open menu" onClick={onMenu} className="-ml-2 lg:hidden">
        <MenuIcon />
      </IconButton>

      <div className="flex min-w-0 items-center gap-2 text-[13px]">
        {cafeName && <span className="hidden truncate text-text-subtle sm:inline">{cafeName}</span>}
        {cafeName && <span className="hidden text-border-strong sm:inline">/</span>}
        <span className="truncate font-medium text-text">{section}</span>
      </div>

      <span
        className="ml-1 inline-flex items-center gap-1.5 text-xs font-medium text-text-muted"
        title={conn.tone === 'green' ? 'Live updates are on' : 'Live updates are not connected'}
      >
        <Dot tone={conn.tone} pulse={conn.pulse} />
        {conn.label}
      </span>

      <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={onSearch}
          className="hidden h-8 w-60 items-center gap-2 rounded-md border border-border bg-surface px-2.5 text-[13px] text-text-subtle shadow-hairline transition-colors hover:border-border-strong md:flex"
        >
          <Search className="size-3.5" />
          <span className="flex-1 text-left">Search…</span>
          <Kbd>Ctrl K</Kbd>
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
