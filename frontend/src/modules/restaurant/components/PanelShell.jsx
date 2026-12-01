'use client';

import * as React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  BellRing,
  Bike,
  Boxes,
  Scale,
  Globe2,
  RefreshCw,
  Inbox,
  ShoppingCart,
  ClipboardCheck,
  TrendingUp,
  ChefHat,
  ChevronRight,
  ClipboardList,
  CreditCard,
  Microscope,
  Newspaper,
  Star,
  HandPlatter,
  HeartPulse,
  History,
  LayoutGrid,
  LogOut,
  Menu as MenuIcon,
  Palette,
  Plus,
  ReceiptText,
  ConciergeBell,
  CalendarClock,
  UserCheck,
  Landmark,
  MonitorSmartphone,
  Crown,
  Warehouse,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Send,
  Settings,
  Printer,
  Eye,
  Gem,
  LifeBuoy,
  Lock,
  Megaphone,
  FileLock2,
  Tag,
  UserCog,
  Users,
  UtensilsCrossed,
  Volume2,
  Wallet,
  VolumeX,
  WifiOff,
  Store,
  ShieldCheck,
  X,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { HelloTableLockup, PRODUCT_NAME } from '@/shared/brand';
import { assetUrl } from '../views/menu/menuShared';
import { errorMessage, panelFetch, usePanelAuth } from '../api/client';
import {
  useAccess,
  useAnnouncements,
  useBoard,
  useCafe,
  useMarkAnnouncement,
  useOpenComplaints,
  useStaffCalls,
  useSupportUnread,
  useTables,
  useUpdateCafe,
} from '../api/hooks';
import { usePanelConnection } from '../realtime/PanelRealtimeProvider';
import {
  isAudioReady,
  isSoundEnabled,
  playAlert,
  requestNotificationPermission,
  setOrderRinging,
  setSoundEnabled,
  subscribeAlertState,
  unlockAudio,
} from '../lib/alerts';
import { CommandPalette } from './CommandPalette';
import { OrderDetailDrawer } from './OrderDetailDrawer';
import { PhoneAlertsDrawer, usePushResync } from './PhoneAlerts';
import { Button, ButtonLink, Callout, Dot, IconButton, Kbd, ThemeButton, Toggle, usePanelScope } from './ui';
import { UpgradeDialog, usePlan } from './PlanGate';

/**
 * The panel's map. Each sidebar entry is one job; related pages sit under it as tabs (shown above the page),
 * so the sidebar stays short: Service is the floor during service, Menu is what guests can order, Business is
 * how the restaurant is doing, Manage is the account. A tab's `title` is its full name in search and the top bar.
 * `ownerOnly` pages are hidden from staff logins; `feature` pages show a lock when the plan doesn't include them;
 * `perm` pages need that permission (any of a list) on a staff login, as ticked by the owner in Staff.
 */
const MENU_ANY = ['menu_edit', 'menu_availability'];

const NAV = [
  {
    section: 'Service',
    items: [
      {
        label: 'Orders',
        icon: ClipboardList,
        tabs: [
          { href: '/restaurant/orders', label: 'Live', title: 'Live orders', count: 'orders', tone: 'blue', perm: 'orders' },
          { href: '/restaurant/history', label: 'History', title: 'Order history', icon: History, perm: 'orders' },
        ],
      },
      { href: '/restaurant/kitchen', label: 'Kitchen display', icon: ChefHat, perm: 'orders' },
      { href: '/restaurant/new-order', label: 'New order', icon: ReceiptText, perm: 'new_order' },
      { href: '/restaurant/captain', label: 'Captain', icon: ConciergeBell, perm: 'captain' },
      { href: '/restaurant/reservations', label: 'Reservations', icon: CalendarClock, perm: ['reservations', 'tables'], feature: 'reservations' },
      {
        label: 'Payments',
        icon: CreditCard,
        tabs: [
          { href: '/restaurant/payments', label: 'Payments', title: 'Payments', count: 'payments', tone: 'amber', perm: 'payments' },
          { href: '/restaurant/day-close', label: 'Day close', title: 'Day close', icon: Wallet, perm: 'payments' },
        ],
      },
    ],
  },
  {
    // Online orders (Aggregator Hub): Swiggy, Zomato, ONDC and your own channels in one place.
    section: 'Online orders',
    items: [
      { href: '/restaurant/online/inbox', label: 'Inbox · इनबॉक्स', icon: Inbox, perm: ['orders', 'new_order'], feature: 'aggregator_hub' },
      { href: '/restaurant/online/phone', label: 'Phone & delivery', icon: Bike, perm: ['orders', 'new_order'] },
      { href: '/restaurant/online/website', label: 'Your website', icon: Store, ownerOnly: true },
      { href: '/restaurant/online/growth', label: 'Growth', icon: TrendingUp, ownerOnly: true, feature: 'aggregator_hub' },
      { href: '/restaurant/online/payouts', label: 'Payouts', icon: Scale, ownerOnly: true, feature: 'aggregator_hub' },
      { href: '/restaurant/online/menu', label: 'Menu sync', icon: RefreshCw, ownerOnly: true, feature: 'aggregator_hub' },
      { href: '/restaurant/online/channels', label: 'Channels', icon: Globe2, perm: ['orders', 'new_order'], feature: 'aggregator_hub' },
    ],
  },
  {
    section: 'Menu',
    items: [
      {
        label: 'Menu',
        icon: UtensilsCrossed,
        tabs: [
          { href: '/restaurant/menu', label: 'Dishes', title: 'Menu', perm: MENU_ANY },
          { href: '/restaurant/menu-health', label: 'Menu health', title: 'Menu health', icon: HeartPulse, perm: 'menu_edit' },
        ],
      },
      { href: '/restaurant/deals', label: 'Deals', icon: Tag, feature: 'deals', perm: 'deals' },
      { href: '/restaurant/web-design', label: 'Storefront', icon: Palette, feature: 'storefront_design' },
    ],
  },
  {
    // Inventory & stock: the daily routine first, then the setup pieces. Each shows only to whoever has the right.
    section: 'Inventory',
    items: [
      { href: '/restaurant/inventory/today', label: 'Today · आज', icon: ClipboardCheck, perm: 'inventory', feature: 'inventory_advanced' },
      {
        label: 'Stock',
        icon: Boxes,
        tabs: [
          { href: '/restaurant/inventory/stock', label: 'Current stock', title: 'Current stock', perm: 'inventory', feature: 'inventory_advanced' },
          { href: '/restaurant/inventory/wastage', label: 'Wastage', title: 'Wastage', perm: 'inventory', feature: 'inventory_advanced' },
          { href: '/restaurant/stock', label: 'Portions per dish', title: 'Portions', perm: MENU_ANY },
        ],
      },
      {
        label: 'Raw materials & recipes',
        icon: Warehouse,
        tabs: [
          { href: '/restaurant/inventory/ingredients', label: 'Raw materials', title: 'Raw materials', perm: 'inventory', feature: 'inventory_advanced' },
          { href: '/restaurant/inventory/recipes', label: 'Recipes', title: 'Recipes', perm: 'inventory', feature: 'inventory_advanced' },
        ],
      },
      {
        label: 'Purchases',
        icon: ShoppingCart,
        tabs: [
          { href: '/restaurant/inventory/purchases', label: 'Purchases', title: 'Purchases', perm: 'inventory', feature: 'inventory_advanced' },
          { href: '/restaurant/inventory/vendors', label: 'Vendors', title: 'Vendors', perm: 'inventory', feature: 'inventory_advanced' },
        ],
      },
      {
        label: 'Stock reports',
        icon: BarChart3,
        tabs: [
          { href: '/restaurant/inventory/reports', label: 'Reports', title: 'Inventory reports', perm: 'inventory', feature: 'inventory_advanced' },
          { href: '/restaurant/inventory/ledger', label: 'Stock ledger', title: 'Stock ledger', perm: 'inventory', feature: 'inventory_advanced' },
        ],
      },
    ],
  },
  {
    section: 'Business',
    items: [
      {
        label: 'Reports',
        icon: BarChart3,
        tabs: [
          { href: '/restaurant/reports', label: 'Sales', title: 'Sales report', perm: 'reports' },
          { href: '/restaurant/daily-report', label: 'Daily report', title: 'Daily report', icon: Newspaper, perm: 'reports' },
          { href: '/restaurant/dish-insights', label: 'Dishes', title: 'Dish insights', icon: Microscope, ownerOnly: true, feature: 'advanced_analytics' },
          { href: '/restaurant/growth', label: 'Growth', title: 'Growth', icon: TrendingUp, ownerOnly: true, feature: 'advanced_analytics' },
        ],
      },
      {
        label: 'Guests & reviews',
        icon: Users,
        tabs: [
          { href: '/restaurant/reviews', label: 'Reviews', title: 'Guest reviews', icon: Star, count: 'complaints', tone: 'red', perm: 'reviews' },
          { href: '/restaurant/customers', label: 'Guests', title: 'Guest list', ownerOnly: true, feature: 'guest_crm' },
          { href: '/restaurant/privacy', label: 'Privacy', title: 'Guest privacy', icon: FileLock2, ownerOnly: true },
        ],
      },
      { href: '/restaurant/campaigns', label: 'Campaigns', icon: Send, ownerOnly: true, feature: 'whatsapp_campaigns' },
      { href: '/restaurant/loyalty', label: 'Loyalty', icon: Crown, ownerOnly: true, feature: 'loyalty' },
      { href: '/restaurant/expenses', label: 'Expenses & P&L', icon: Landmark, perm: 'expenses', feature: 'expenses' },
    ],
  },
  {
    // Table, staff and employee management: each entry and tab shows only to whoever has the right for it.
    section: 'Table & staff',
    items: [
      { href: '/restaurant/tables', label: 'Table view', icon: LayoutGrid, perm: ['tables', 'captain'] },
      {
        label: 'Table requests',
        icon: HandPlatter,
        tabs: [
          { href: '/restaurant/calls', label: 'Live', title: 'Table requests', count: 'calls', tone: 'amber', perm: 'tables' },
          { href: '/restaurant/request-times', label: 'Response times', title: 'Response times', perm: 'reports' },
        ],
      },
      {
        label: 'Employees',
        icon: UserCog,
        tabs: [
          { href: '/restaurant/staff', label: 'Staff & rights', title: 'Staff & user rights', ownerOnly: true },
          { href: '/restaurant/staff-activity', label: 'Staff activity', title: 'Staff activity', icon: UserCheck, perm: 'reports' },
        ],
      },
    ],
  },
  {
    section: 'Manage',
    items: [
      { href: '/restaurant/settings', label: 'Settings', icon: Settings, ownerOnly: true },
      { href: '/restaurant/printers', label: 'Printers', icon: Printer, perm: 'printers' },
      { href: '/restaurant/screens', label: 'Screens', icon: MonitorSmartphone, ownerOnly: true, feature: 'screens' },
      { href: '/restaurant/billing', label: 'Plan & payouts', icon: Gem, ownerOnly: true },
      {
        label: 'Help & support',
        icon: LifeBuoy,
        tabs: [
          { href: '/restaurant/support', label: 'Help', title: 'Help & support', count: 'support', tone: 'blue' },
          { href: '/restaurant/updates', label: "What's new", title: "What's new", icon: Megaphone, count: 'updates', tone: 'blue' },
        ],
      },
    ],
  },
];

const TONE_RANK = { red: 3, amber: 2, blue: 1 };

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
  const { can } = useAccess();
  const { data: board } = useBoard();
  const { data: calls } = useStaffCalls();
  const { data: complaints } = useOpenComplaints({ enabled: can('reviews') });
  const { data: support } = useSupportUnread();
  const { data: announcements } = useAnnouncements();
  const orders = board?.orders ?? [];
  return {
    support: support?.unread ?? 0,
    updates: announcements?.unread ?? 0,
    complaints: (complaints ?? []).filter((c) => c.status === 'open').length,
    orders: orders.filter((o) => o.order_status === 'new').length,
    payments: orders.filter((o) => o.payment_status === 'submitted').length,
    calls: (calls ?? []).filter((c) => c.status === 'open').length,
  };
}

/**
 * The map for this login: every entry gets its `tabs` (a single page is a one-tab entry), staff lose the
 * owner-only tabs, and an entry with no tab left disappears. The entry links to its first visible tab.
 */
function useVisibleNav() {
  const role = usePanelAuth((s) => s.session?.role);
  const { can } = useAccess();
  return React.useMemo(
    () =>
      NAV.map((g) => ({
        ...g,
        items: g.items
          .map((item) => {
            const tabs = (item.tabs ?? [{ ...item, title: item.label }]).filter(
              (t) => (!t.ownerOnly || role !== 'staff') && can(t.perm)
            );
            return tabs.length ? { ...item, tabs, href: tabs[0].href } : null;
          })
          .filter(Boolean),
      })).filter((g) => g.items.length),
    [role, can]
  );
}

// Pages reached from inside another page (not in the sidebar) and the permission each needs.
const INNER_PAGES = [
  { prefix: '/restaurant/menu/item', perm: 'menu_edit' },
  { prefix: '/restaurant/menu/categories', perm: 'menu_edit' },
  { prefix: '/restaurant/menu/import', perm: 'menu_edit' },
];

/** The permission the page at `pathname` needs, or null when any login may open it. */
function permissionFor(pathname) {
  const inner = INNER_PAGES.find((p) => pathname === p.prefix || pathname.startsWith(`${p.prefix}/`));
  if (inner) return inner.perm;
  for (const g of NAV) {
    for (const item of g.items) {
      for (const t of item.tabs ?? [item]) {
        if (t.href && t.perm && isActive(t.href, pathname)) return t.perm;
      }
    }
  }
  return null;
}

/** A staff login opened a page the owner hasn't given them: say so, and offer the pages they can use. */
function NoAccess({ nav }) {
  const first = nav.flatMap((g) => g.items)[0];
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-20 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-surface-alt text-text-muted">
        <Lock className="size-5" />
      </span>
      <h1 className="text-lg font-semibold text-text">You don't have access to this page</h1>
      <p className="text-[13px] text-text-muted">The owner chooses what each staff login can use. Ask them to give you access in Staff.</p>
      {first && (
        <ButtonLink href={first.href} variant="primary">
          Go to {first.label}
        </ButtonLink>
      )}
    </div>
  );
}

function isActive(href, pathname) {
  if (href === '/restaurant/orders') return pathname === '/restaurant' || pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

const itemActive = (item, pathname) => item.tabs.some((t) => isActive(t.href, pathname));

/** Pending work across an entry's tabs, in the most urgent tab's colour (complaints before payments before news). */
function itemCount(item, counts) {
  let total = 0;
  let tone = null;
  item.tabs.forEach((t) => {
    const n = t.count ? counts[t.count] || 0 : 0;
    if (n > 0) {
      total += n;
      if (!tone || TONE_RANK[t.tone] > TONE_RANK[tone]) tone = t.tone;
    }
  });
  return { total, tone };
}

/**
 * The tabs of the current sidebar entry (e.g. Reports: Sales · Daily report · Dishes · Growth), above the page.
 * Only shown when the entry has more than one page for this login.
 */
function SectionTabs({ item, counts, pathname }) {
  const plan = usePlan();
  if (!item || item.tabs.length < 2) return null;
  return (
    <nav aria-label={item.label} className="-mx-4 mb-6 overflow-x-auto px-4 sm:mx-0 sm:px-0 no-scrollbar touch-pan-x">
      <ul className="flex w-max min-w-full gap-1 border-b border-border/80">
        {item.tabs.map((tab) => {
          const active = isActive(tab.href, pathname);
          const n = tab.count ? counts[tab.count] || 0 : 0;
          const locked = tab.feature && !plan.has(tab.feature);
          return (
            <li key={tab.href}>
              <Link
                to={tab.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  '-mb-px flex h-10 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-[13.5px] transition-colors',
                  active ? 'border-accent font-semibold text-text' : 'border-transparent font-medium text-text-muted hover:text-text'
                )}
              >
                {tab.label}
                {locked && <Lock className="size-3 text-text-subtle" aria-label="Not in your plan" />}
                {n > 0 && (
                  <span className={cn('min-w-[18px] rounded-full px-1.5 text-center text-[10.5px] font-semibold leading-[18px] tabular-nums', COUNT_PILL[tab.tone])}>
                    {n}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function PanelShell({ children }) {
  const { pathname } = useLocation();
  const nav = useVisibleNav();
  const access = useAccess();
  const counts = useNavCounts();
  const cafeQuery = useCafe();
  const cafe = cafeQuery.data;
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [paletteOrderId, setPaletteOrderId] = React.useState(null);

  usePanelScope();
  usePushResync();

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
  const viewAs = usePanelAuth((st) => st.session?.view_as);
  const ordersWaiting = counts.orders > 0 && !viewAs; // a support view never rings
  React.useEffect(() => {
    setOrderRinging(ordersWaiting);
  }, [ordersWaiting]);
  React.useEffect(() => () => setOrderRinging(false), []);

  React.useEffect(() => {
    const pending = counts.orders + counts.payments + counts.calls + counts.complaints;
    document.title = `${pending ? `(${pending}) ` : ''}${cafe?.name ?? 'Restaurant'} · ${PRODUCT_NAME}`;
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

  const current = nav.flatMap((g) => g.items).find((i) => itemActive(i, pathname));
  const currentTab = current?.tabs.find((t) => isActive(t.href, pathname));
  // Search finds every page by its full name ("Order history", "Day close"), not just the sidebar entries.
  const pages = React.useMemo(
    () =>
      nav.flatMap((g) =>
        g.items.flatMap((item) =>
          item.tabs.map((t) => ({ href: t.href, label: t.title || t.label, icon: t.icon || item.icon, section: g.section }))
        )
      ),
    [nav]
  );

  return (
    <div
      className={cn(
        'min-h-dvh max-w-full overflow-x-hidden bg-bg text-text transition-[padding] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]',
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
        section={currentTab?.title ?? current?.label ?? 'Dashboard'}
        cafeName={cafe?.name}
        onMenu={() => setMobileOpen(true)}
        onSearch={() => setPaletteOpen(true)}
      />

      <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {viewAs && <ViewAsBanner viewAs={viewAs} cafeName={cafe?.name} />}
        {!viewAs && <SoundBlockedBanner ordersWaiting={counts.orders} />}
        <AnnouncementBanners readOnly={Boolean(viewAs)} />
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
        {!pathname.startsWith('/restaurant/billing') && <BillingBanner />}
        {!pathname.startsWith('/restaurant/tables') && <TablesSetupNudge />}
        <SectionTabs item={current} counts={counts} pathname={pathname} />
        {/* Keyed on the path so each page settles in with a short fade, like a macOS window change. */}
        <div key={pathname} className="animate-page-in">
          {access.known && !access.can(permissionFor(pathname)) ? <NoAccess nav={nav} /> : children}
        </div>
      </main>

      <UpgradeDialog />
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

/**
 * Browsers stay silent until someone taps the page once. Until then, say so plainly, so a freshly
 * opened or refreshed panel doesn't miss the next order without anyone noticing.
 */
function SoundBlockedBanner({ ordersWaiting }) {
  const ready = React.useSyncExternalStore(subscribeAlertState, isAudioReady, () => true);
  const enabled = React.useSyncExternalStore(subscribeAlertState, isSoundEnabled, () => true);
  if (ready || !enabled) return null;
  const urgent = ordersWaiting > 0;
  return (
    <Callout
      tone={urgent ? 'red' : 'amber'}
      icon={<VolumeX />}
      title={urgent ? `${ordersWaiting} new ${ordersWaiting === 1 ? 'order is' : 'orders are'} waiting, but sound is blocked` : 'New-order sound is not on yet'}
      className="mb-6"
      actions={
        <Button
          size="sm"
          onClick={() => {
            unlockAudio();
            playAlert('preview');
          }}
        >
          <Volume2 /> Turn on sound
        </Button>
      }
    >
      The browser plays sound only after you tap this page once. Tap the button so new orders ring.
    </Callout>
  );
}

const BANNER_TONE = { info: 'blue', warning: 'amber', critical: 'red' };

/** Platform notices marked "show as banner", on every page until someone at the restaurant dismisses them. */
function AnnouncementBanners({ readOnly }) {
  const { data } = useAnnouncements();
  const mark = useMarkAnnouncement();
  const banners = data?.banners ?? [];
  if (!banners.length) return null;
  return (
    <div className="mb-6 space-y-2">
      {banners.slice(0, 3).map((b) => (
        <Callout
          key={b.id}
          tone={BANNER_TONE[b.severity] || 'blue'}
          icon={<Megaphone />}
          title={`${b.kind_label}: ${b.title}`}
          actions={
            <>
              <ButtonLink to={`/restaurant/updates?open=${b.id}`} size="sm">Read</ButtonLink>
              {!readOnly && (
                <Button size="sm" variant="ghost" onClick={() => mark.mutate({ id: b.id, action: 'dismiss' })}>Dismiss</Button>
              )}
            </>
          }
        >
          <span className="line-clamp-2">{b.body}</span>
        </Callout>
      ))}
    </div>
  );
}

/** Shown on every page while a platform admin looks at this panel through a support or super admin manage session. */
function ViewAsBanner({ viewAs, cafeName }) {
  const logout = usePanelAuth((st) => st.logout);
  const [left, setLeft] = React.useState('');
  const isManage = viewAs.mode === 'manage';
  React.useEffect(() => {
    const tick = () => {
      const ms = new Date(viewAs.expires_at).getTime() - Date.now();
      setLeft(ms > 0 ? `${Math.ceil(ms / 60000)} min left` : 'ended');
    };
    tick();
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
  }, [viewAs.expires_at]);
  const exit = async () => {
    try {
      await panelFetch('/v1/support/view-as/end', { method: 'POST', noMock: true });
    } catch {
      // already ended or expired
    }
    logout();
    window.close();
    window.location.href = '/admin/restaurants';
  };
  return (
    <div
      className={cn(
        'sticky top-2 z-30 mb-5 flex flex-wrap items-center gap-3 rounded-xl border px-4 py-2.5 text-sm text-white shadow-lg transition-colors',
        isManage
          ? 'border-emerald-500 bg-emerald-700 shadow-emerald-700/20'
          : 'border-violet-300 bg-violet-600 shadow-violet-600/20'
      )}
    >
      {isManage ? <ShieldCheck className="size-4 shrink-0 text-emerald-200" /> : <Eye className="size-4 shrink-0" />}
      <p className="min-w-0 flex-1">
        <strong>{isManage ? 'Super Admin Manage Mode' : 'Support view of'}: {cafeName || 'this restaurant'}</strong> · {isManage ? 'Full Edit Access' : 'read-only'} · {viewAs.admin} · {left}
        <span className={cn('block text-xs', isManage ? 'text-emerald-100' : 'text-violet-100')}>
          {isManage
            ? 'Root edit mode active. Changes to dishes, prices, categories, and settings go live on table menus immediately.'
            : `Reason: ${viewAs.reason}. Nothing can be changed, and this visit is recorded.`}
        </span>
      </p>
      <button type="button" onClick={exit} className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold hover:bg-white/25">
        {isManage ? 'Exit Manage Mode' : 'Exit support view'}
      </button>
    </div>
  );
}

/** A new restaurant has no tables until it says how many it has; until then, diners have no QR code to scan. */
function TablesSetupNudge() {
  const { data: tables, isSuccess } = useTables();
  if (!isSuccess || (Array.isArray(tables) && tables.length > 0)) return null;
  return (
    <Callout
      tone="blue"
      icon={<LayoutGrid />}
      title="How many tables does your restaurant have?"
      className="mb-6"
      actions={
        <ButtonLink to="/restaurant/tables" size="sm" variant="primary">
          Set up tables
        </ButtonLink>
      }
    >
      Tell us once and each table gets its own QR code to print. Guests can't scan and order until then.
    </Callout>
  );
}

const shortDate = (ts) =>
  ts ? new Date(ts).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }) : '';

/** Subscription problems (and a trial about to end) on every panel page; only the owner gets the button. */
function BillingBanner() {
  const { data: cafe } = useCafe();
  const isOwner = usePanelAuth((s) => s.session?.role) === 'owner';
  const b = cafe?.billing;
  if (!b) return null;
  const action = isOwner ? (
    <ButtonLink to="/restaurant/billing" size="sm" variant="primary">
      {b.status === 'trialing' ? 'Choose a plan' : 'Fix payment'}
    </ButtonLink>
  ) : null;

  if (b.status === 'unpaid') {
    return (
      <Callout
        tone={b.ordering_paused ? 'red' : 'amber'}
        icon={<CreditCard />}
        title={b.ordering_paused ? 'Online ordering is paused: the subscription is unpaid' : 'Moved to the free plan: the subscription is unpaid'}
        className="mb-6"
        actions={action}
      >
        {isOwner ? 'Pay from Plan & billing and everything comes back at once.' : 'Ask the owner to settle the subscription payment.'}
      </Callout>
    );
  }
  if (b.status === 'past_due') {
    return (
      <Callout tone="amber" icon={<CreditCard />} title="The subscription payment failed" className="mb-6" actions={action}>
        Razorpay is retrying. {b.grace_ends_at ? `If it is not paid by ${shortDate(b.grace_ends_at)}, the restaurant's plan is affected.` : ''}
      </Callout>
    );
  }
  if (b.status === 'trialing' && !b.mandate && isOwner && b.trial_ends_at) {
    const days = Math.max(0, Math.ceil((new Date(b.trial_ends_at).getTime() - Date.now()) / 86_400_000));
    if (days > 5) return null;
    return (
      <Callout tone="blue" icon={<CreditCard />} title={`Your free trial ends ${days <= 1 ? 'tomorrow' : `in ${days} days`}`} className="mb-6" actions={action}>
        Set up payment to keep your plan. Nothing is charged before {shortDate(b.trial_ends_at)}.
      </Callout>
    );
  }
  return null;
}

// Which sections are closed and which entries are opened, remembered on this device.
function useStoredSet(key) {
  const [set, setSet] = React.useState(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) || '[]'));
    } catch {
      return new Set();
    }
  });
  const toggle = React.useCallback((name) => {
    setSet((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      try {
        localStorage.setItem(key, JSON.stringify([...next]));
      } catch {
        // storage unavailable: it just isn't remembered
      }
      return next;
    });
  }, [key]);
  return [set, toggle];
}

/**
 * The sidebar as a tree: each section opens and closes (its header), and an entry with several pages opens to show
 * them as sub-items. The section and entry holding the current page always stay open. Icons-only mode is flat.
 */
function NavTree({ nav, counts, pathname, collapsed, plan }) {
  const [closed, toggleSection] = useStoredSet('ht_nav_closed_sections');
  const [opened, toggleItem] = useStoredSet('ht_nav_open_items');
  return nav.map((group) => {
    const here = group.items.some((item) => itemActive(item, pathname));
    const open = collapsed || here || !closed.has(group.section);
    const groupCount = group.items.reduce((n, item) => n + itemCount(item, counts).total, 0);
    return (
      <div key={group.section} className="mt-4 first:mt-3">
        {collapsed ? (
          <div className="mx-2 mb-2 border-t border-border" />
        ) : (
          <button
            type="button"
            onClick={() => toggleSection(group.section)}
            aria-expanded={open}
            className="mb-1 flex w-full items-center gap-1.5 rounded-md px-2.5 py-1 text-left text-[11px] font-semibold tracking-[0.01em] text-text-subtle hover:bg-text/[0.04] hover:text-text-muted"
          >
            <ChevronRight className={cn('size-3 shrink-0 transition-transform duration-150', open && 'rotate-90')} aria-hidden="true" />
            <span className="flex-1 uppercase">{group.section}</span>
            {!open && groupCount > 0 && <span className="size-1.5 rounded-full bg-tone-red" aria-label="Something needs attention" />}
          </button>
        )}
        {open && (
          <ul className="space-y-0.5">
            {group.items.map((item) => (
              <NavEntry key={item.href} item={item} counts={counts} pathname={pathname} collapsed={collapsed} plan={plan}
                expanded={!collapsed && item.tabs.length > 1 && (itemActive(item, pathname) || opened.has(item.label))}
                onToggle={() => toggleItem(item.label)} />
            ))}
          </ul>
        )}
      </div>
    );
  });
}

function NavEntry({ item, counts, pathname, collapsed, plan, expanded, onToggle }) {
  const active = itemActive(item, pathname);
  const { total: count, tone } = itemCount(item, counts);
  const Icon = item.icon;
  const locked = item.tabs.every((t) => t.feature && !plan.has(t.feature));
  const hasSubs = !collapsed && item.tabs.length > 1;
  return (
    <li>
      <div className="relative flex items-center">
        <Link
          to={item.href}
          title={collapsed ? item.label : undefined}
          aria-current={active && !hasSubs ? 'page' : undefined}
          onClick={() => hasSubs && !expanded && onToggle()}
          className={cn(
            'group relative flex h-[34px] flex-1 items-center rounded-[9px] text-[13.5px] transition-all duration-150 active:scale-[0.98]',
            collapsed ? 'justify-center' : 'gap-2.5 px-2.5',
            hasSubs && 'pr-8',
            active && !hasSubs
              ? 'bg-surface font-semibold text-text shadow-apple dark:bg-surface-alt'
              : active
                ? 'font-semibold text-text'
                : 'font-medium text-text-muted hover:bg-text/[0.05] hover:text-text'
          )}
        >
          <Icon strokeWidth={active ? 2 : 1.75} className={cn('size-[17px] shrink-0 transition-colors', active ? 'text-accent' : 'text-text-subtle group-hover:text-text-muted')} />
          {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
          {!collapsed && locked && <Lock className="size-3.5 shrink-0 text-text-subtle" aria-label="Not in your plan" />}
          {count > 0 && !(hasSubs && expanded) &&
            (collapsed ? (
              <span className={cn('absolute right-1.5 top-1.5 size-2 rounded-full ring-2 ring-sidebar', COUNT_DOT[tone])} />
            ) : (
              <span className={cn('min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold leading-5 tabular-nums', COUNT_PILL[tone])}>{count}</span>
            ))}
        </Link>
        {hasSubs && (
          <button type="button" onClick={onToggle} aria-expanded={expanded} aria-label={`${expanded ? 'Close' : 'Open'} ${item.label}`}
            className="absolute right-1 flex size-7 items-center justify-center rounded-md text-text-subtle hover:bg-text/[0.06] hover:text-text">
            <ChevronRight className={cn('size-3.5 transition-transform duration-150', expanded && 'rotate-90')} />
          </button>
        )}
      </div>
      {hasSubs && expanded && (
        <ul className="relative ml-[21px] mt-0.5 space-y-0.5 border-l border-border pl-2.5">
          {item.tabs.map((t) => {
            const on = isActive(t.href, pathname);
            const n = t.count ? counts[t.count] || 0 : 0;
            const subLocked = t.feature && !plan.has(t.feature);
            return (
              <li key={t.href}>
                <Link to={t.href} aria-current={on ? 'page' : undefined}
                  className={cn('flex h-[30px] items-center gap-2 rounded-[8px] px-2 text-[13px] transition-colors',
                    on ? 'bg-surface font-semibold text-text shadow-apple dark:bg-surface-alt' : 'text-text-muted hover:bg-text/[0.05] hover:text-text')}>
                  <span className="flex-1 truncate">{t.label}</span>
                  {subLocked && <Lock className="size-3 shrink-0 text-text-subtle" aria-label="Not in your plan" />}
                  {n > 0 && <span className={cn('min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold leading-5 tabular-nums', COUNT_PILL[t.tone])}>{n}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

function Sidebar({ nav, counts, pathname, collapsed, onToggleCollapse }) {
  const plan = usePlan();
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
        <NavTree nav={nav} counts={counts} pathname={pathname} collapsed={collapsed} plan={plan} />
      </nav>

      {!collapsed && (
        <div className="px-5 pb-2.5 pt-1 text-text-subtle">
          <HelloTableLockup markClassName="h-[18px]" wordmarkClassName="h-[11px]" className="gap-1.5" />
        </div>
      )}
      <UserFooter collapsed={collapsed} onExpand={collapsed ? onToggleCollapse : undefined} />
    </>
  );
}

function Workspace({ collapsed }) {
  const { data: cafe } = useCafe();
  const role = usePanelAuth((s) => s.session?.role);
  const name = cafe?.name ?? '';
  const initial = (name.trim()[0] || 'R').toUpperCase();
  // The restaurant's own logo (Settings → Restaurant profile); its initial until one is uploaded or if it fails.
  const logo = assetUrl(cafe?.logo_url || cafe?.storefront?.logo_url);
  const [broken, setBroken] = React.useState(false);
  React.useEffect(() => setBroken(false), [logo]);

  return (
    <div className="flex min-w-0 items-center gap-2.5">
      {logo && !broken ? (
        <img
          src={logo}
          alt={collapsed ? name : ''}
          title={collapsed ? name : undefined}
          onError={() => setBroken(true)}
          className="size-8 shrink-0 rounded-[9px] bg-white object-cover shadow-[0_1px_2px_rgb(0_0_0/0.15)] ring-1 ring-black/5"
        />
      ) : (
        <div
          className="flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-gradient-to-b from-accent/80 to-accent text-[14px] font-semibold text-accent-fg shadow-[0_1px_2px_rgb(0_0_0/0.15),inset_0_0.5px_0_rgb(255_255_255/0.25)]"
          title={collapsed ? name : undefined}
          aria-hidden={!collapsed}
        >
          {initial}
        </div>
      )}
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
  const { can } = useAccess();
  const mayPause = can('pause_ordering');
  const accepting = cafe?.is_accepting_orders !== false;
  // Opening hours can close the diner menu even while the switch is on.
  const closedByHours = accepting && cafe?.ordering_state?.reason === 'closed';
  const opensAt = cafe?.ordering_state?.next_open
    ? new Date(cafe.ordering_state.next_open).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', hour: 'numeric', minute: '2-digit' })
    : null;
  const live = accepting && !closedByHours;

  return (
    <div className="mx-3 mb-1 mt-1 rounded-xl border border-border/60 bg-surface px-3 py-3 shadow-apple dark:border-border dark:bg-surface-alt">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold leading-5 text-text">
            {cafe && <Dot tone={live ? 'green' : 'amber'} pulse={live} />}
            Accepting orders
          </p>
          <p
            className={cn(
              'mt-1 truncate text-xs leading-4',
              cafe && !live ? 'text-tone-amber-fg' : 'text-text-muted',
              cafe && 'pl-3'
            )}
          >
            {!cafe
              ? '—'
              : closedByHours
                ? `Closed (opening hours)${opensAt ? ` · opens ${opensAt}` : ''}`
                : accepting
                  ? cafe.payment_mode === 'pay_after'
                    ? 'Pay after the meal'
                    : 'Pay first by UPI'
                  : 'Paused for new diners'}
          </p>
        </div>
        <Toggle
          label={mayPause ? 'Accept new orders' : 'Only the owner (or staff given Pause ordering) can change this'}
          checked={accepting}
          disabled={!cafe || updateCafe.isPending || !mayPause}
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
  const [alertsOpen, setAlertsOpen] = React.useState(false);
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
    <>
      <IconButton label="Phone alerts" size="icon-sm" onClick={() => setAlertsOpen(true)}>
        <BellRing />
      </IconButton>
      <IconButton label={sound ? 'Mute new-order sound' : 'Turn on new-order sound'} size="icon-sm" onClick={toggleSound}>
        {sound ? <Volume2 /> : <VolumeX />}
      </IconButton>
      {alertsOpen && <PhoneAlertsDrawer open onClose={() => setAlertsOpen(false)} />}
    </>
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
    <header className="sticky top-0 z-20 flex h-14 items-center gap-2 sm:gap-3 border-b border-border/70 bg-bg/70 px-3 sm:px-6 lg:px-8 backdrop-blur-xl backdrop-saturate-150">
      <IconButton label="Open menu" onClick={onMenu} className="-ml-1 lg:hidden shrink-0">
        <MenuIcon />
      </IconButton>

      <div className="flex min-w-0 items-center gap-1.5 text-[13.5px]">
        {cafeName && <span className="hidden truncate max-w-[140px] sm:max-w-[180px] md:max-w-[220px] text-text-subtle sm:inline">{cafeName}</span>}
        {cafeName && <ChevronRight className="hidden size-3.5 shrink-0 text-text-subtle/70 sm:inline" aria-hidden="true" />}
        <span className="truncate font-semibold text-text max-w-[150px] sm:max-w-[220px] md:max-w-none">{section}</span>
      </div>

      <span
        className={cn(
          'ml-1 inline-flex h-[22px] items-center gap-1.5 rounded-full px-2 text-xs font-medium shrink-0',
          CONNECTION_PILL[conn.tone]
        )}
        title={conn.tone === 'green' ? 'Live updates are on' : 'Live updates are not connected'}
      >
        <Dot tone={conn.tone} pulse={conn.pulse} />
        {conn.label}
      </span>

      <div className="ml-auto flex items-center gap-1 sm:gap-2 shrink-0">
        <button
          type="button"
          onClick={onSearch}
          className="hidden h-8 w-36 md:w-44 lg:w-60 items-center gap-2 rounded-[9px] bg-text/[0.05] px-2.5 text-[13px] text-text-subtle transition-colors hover:bg-text/[0.08] md:flex dark:bg-surface-alt dark:hover:bg-surface-strong"
        >
          <Search className="size-3.5 shrink-0" strokeWidth={2} />
          <span className="flex-1 text-left truncate">Search</span>
          <Kbd className="border-transparent bg-surface/70 dark:bg-surface shrink-0 hidden lg:inline-flex">Ctrl K</Kbd>
        </button>
        <IconButton label="Search" onClick={onSearch} className="md:hidden shrink-0">
          <Search />
        </IconButton>
        <Clock />
        <ThemeButton />
        <ButtonLink to="/restaurant/new-order" size="md" variant="primary" className="hidden sm:inline-flex shrink-0">
          <Plus />
          New order
        </ButtonLink>
        <ButtonLink to="/restaurant/kitchen" size="md" className="hidden xl:inline-flex shrink-0">
          <ChefHat />
          Kitchen display
        </ButtonLink>
      </div>
    </header>
  );
}

export default PanelShell;
