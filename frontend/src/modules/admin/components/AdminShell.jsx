import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  HeartPulse,
  ListChecks,
  HeartHandshake,
  Headset,
  Megaphone,
  FileLock2,
  Bell,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  CreditCard,
  DollarSign,
  Flame,
  History,
  KeyRound,
  Layers,
  LayoutGrid,
  LogOut,
  Menu as MenuIcon,
  QrCode,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Tag,
  TrendingUp,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  UtensilsCrossed,
  Wallet,
  X,
  ExternalLink,
  FlaskConical,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { ThemeToggle } from '@/shared/ui/theme-toggle';
import { HelloTableLogo, HelloTableMark, PRODUCT_NAME } from '@/shared/brand';
import { adminService } from '../services/adminService';
import { adminSecurity, hasPermission, ROLE_LABELS } from '../services/adminSecurity';
import { panelFetch, useAdminAuth } from '@/modules/restaurant/api/client';

const ADMIN_NAV = [
  {
    section: 'Platform Command',
    items: [
      { href: '/admin', label: 'Dashboard Overview', icon: LayoutGrid, exact: true, perm: 'dashboard.view' },
      { href: '/admin/joining-requests', label: 'Approvals Hub (KYC & Payouts)', icon: CheckCircle2, perm: 'restaurants.manage' },
    ],
  },
  {
    section: 'Restaurant Tenants',
    items: [
      { href: '/admin/restaurants', label: 'All Partner Cafes', icon: Store, perm: 'restaurants.view' },
      { href: '/admin/restaurant-health', label: 'Restaurant Health (who needs help)', icon: HeartHandshake, perm: 'restaurants.view' },
      { href: '/admin/support', label: 'Support Desk (tickets)', icon: Headset, perm: 'support.view' },
      { href: '/admin/announcements', label: 'Announcements', icon: Megaphone, perm: 'announcements.view' },
      { href: '/admin/tables', label: 'Master QR & Standee Hub', icon: QrCode, perm: 'restaurants.view' },
      { href: '/admin/plans', label: 'SaaS Plans & Billing', icon: ShieldCheck, perm: 'plans.view' },
      { href: '/admin/billing', label: 'Subscriptions & Billing', icon: CreditCard, perm: 'billing.view' },
    ],
  },
  {
    section: 'Orders & Audit',
    items: [
      { href: '/admin/orders', label: 'Platform Invoices & Orders', icon: ClipboardList, perm: 'orders.view' },
    ],
  },
  {
    section: 'AI Waiter Engine',
    items: [
      { href: '/admin/ai-waiter', label: 'AI Waiter Telemetry & Rules', icon: Bot, perm: 'ai.view' },
    ],
  },
  {
    section: 'Diners & Guests',
    items: [
      { href: '/admin/customers', label: 'Registered Diners CRM', icon: Users, perm: 'customers.view' },
      { href: '/admin/privacy', label: 'Diner Privacy (DPDP)', icon: FileLock2, perm: 'privacy.view' },
    ],
  },
  {
    section: 'System Configuration',
    items: [
      { href: '/admin/settings', label: 'Platform Global Settings', icon: Settings, perm: 'settings.view' },
      { href: '/admin/health', label: 'Platform Health & Alerts', icon: HeartPulse, perm: 'health.view' },
      { href: '/admin/jobs', label: 'Background Jobs', icon: ListChecks, perm: 'ops.view' },
      { href: '/admin/upi-lab', label: 'UPI Link Lab', icon: FlaskConical, perm: 'settings.view' },
      { href: '/admin/audit-logs', label: 'Audit Trail', icon: ScrollText, perm: 'audit.view' },
    ],
  },
  {
    section: 'Access & Security',
    items: [
      { href: '/admin/admins', label: 'Admins & Roles', icon: UserCog, perm: 'admins.manage' },
      { href: '/admin/security', label: 'My Security & Sign-ins', icon: KeyRound },
    ],
  },
];

/** The menu this admin's role allows (sections with nothing left are dropped). */
export function navFor(session) {
  return ADMIN_NAV.map((g) => ({ ...g, items: g.items.filter((i) => hasPermission(session, i.perm)) })).filter(
    (g) => g.items.length
  );
}

/** The permission a page needs, for the route guard. */
export function permissionForPath(pathname) {
  const item = ADMIN_NAV.flatMap((g) => g.items).find((i) =>
    i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(`${i.href}/`)
  );
  return item?.perm;
}

export function AdminShell({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const pathname = location.pathname;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [overview, setOverview] = useState(() => adminService.getOverviewSync());
  const [errorBanner, setErrorBanner] = useState('');
  const session = useAdminAuth((s) => s.session);
  const nav = navFor(session);
  const canSeeDashboard = hasPermission(session, 'dashboard.view');
  const canSeeHealth = hasPermission(session, 'health.view');
  const canSeeSupport = hasPermission(session, 'support.view');
  const [health, setHealth] = useState({ critical: 0, warning: 0 });
  const [support, setSupport] = useState({ unread: 0 });

  // Restaurants' unread support messages, for the menu badge and the bell.
  useEffect(() => {
    if (!canSeeSupport) return undefined;
    let alive = true;
    const load = () =>
      panelFetch('/v1/admin/support/summary', { noMock: true, admin: true })
        .then((s) => alive && setSupport(s))
        .catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [canSeeSupport, pathname]);

  // Open platform alerts in the top bar, refreshed every minute and on every page change.
  useEffect(() => {
    if (!canSeeHealth) return undefined;
    let alive = true;
    const load = () =>
      panelFetch('/v1/admin/health/summary', { noMock: true, admin: true })
        .then((s) => alive && setHealth(s))
        .catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [canSeeHealth, pathname]);

  // Role and 2FA state come from the server on every page change, so a role a super admin changes applies
  // here within a page load, without signing out.
  useEffect(() => {
    adminSecurity.refreshMe().catch(() => {});
  }, [pathname]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => adminService.subscribeErrors(setErrorBanner), []);

  useEffect(() => {
    setErrorBanner('');
    let active = true;
    if (!canSeeDashboard) return undefined;
    adminService.getOverview().then((data) => {
      if (active) setOverview(data);
    });
    return () => {
      active = false;
    };
  }, [pathname, canSeeDashboard]);

  const badges = {
    '/admin/joining-requests': overview.restaurant_request_pending || 0,
    '/admin/orders': overview.utr_verification_pending || 0,
    '/admin/health': (health.critical || 0) + (health.warning || 0),
    '/admin/support': support.unread || 0,
  };
  const healthCount = (health.critical || 0) + (health.warning || 0);
  const supportCount = support.unread || 0;
  const attention = (overview.restaurant_request_pending || 0) + (overview.utr_verification_pending || 0) + healthCount + supportCount;
  const displayName = session?.name || 'Platform Admin';
  const initials = displayName
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const [navQuery, setNavQuery] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef(null);

  // Ctrl+K / Cmd+K jumps to the menu search.
  const focusNavSearch = () => {
    if (window.matchMedia('(max-width: 1023px)').matches) setMobileOpen(true);
    else setCollapsed(false);
    setTimeout(() => [...document.querySelectorAll('[data-admin-nav-search]')].find((el) => el.getClientRects().length)?.focus(), 60);
  };
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        focusNavSearch();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (!profileOpen) return undefined;
    const close = (e) => profileRef.current && !profileRef.current.contains(e.target) && setProfileOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [profileOpen]);
  useEffect(() => {
    setProfileOpen(false);
  }, [pathname]);

  const q = navQuery.trim().toLowerCase();
  const shownNav = q
    ? nav
        .map((g) => ({ ...g, items: g.section.toLowerCase().includes(q) ? g.items : g.items.filter((i) => i.label.toLowerCase().includes(q)) }))
        .filter((g) => g.items.length)
    : nav;
  const maskedEmail = (session?.email || '').replace(/^(.{2})[^@]*(@.*)$/, '$1•••$2');
  const roleLabel = ROLE_LABELS[session?.admin_role] || 'Admin';
  const sidebarProps = {
    pathname,
    onLogout: () => handleLogout(),
    badges,
    displayName,
    initials,
    nav: shownNav,
    roleLabel,
    navQuery,
    setNavQuery,
  };

  const toggleCollapsed = () => setCollapsed((c) => !c);

  const handleLogout = () => {
    adminService.logout();
    navigate('/admin/login', { replace: true });
  };

  const currentNav = nav.flatMap((g) => g.items).find((i) =>
    i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(`${i.href}/`)
  );

  return (
    <div
      className={cn(
        'min-h-dvh bg-[#F2F2F4] dark:bg-black text-[#1D1D1F] dark:text-zinc-100 antialiased transition-[padding] duration-300 ease-out',
        collapsed ? 'lg:pl-[76px]' : 'lg:pl-[272px]'
      )}
      style={{ fontFamily: APPLE_FONT }}
    >
      {/* Desktop sidebar */}
      <aside
        className={cn(
          'hidden lg:flex fixed inset-y-0 left-0 z-30 flex-col bg-[#111111] text-zinc-300 border-r border-white/[0.06] transition-[width] duration-300 ease-out',
          collapsed ? 'w-[76px]' : 'w-[272px]'
        )}
      >
        <AdminSidebarContent {...sidebarProps} collapsed={collapsed} onToggleCollapse={toggleCollapsed} />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 animate-in fade-in duration-200">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[290px] max-w-[86vw] bg-[#111111] text-zinc-300 flex flex-col shadow-2xl animate-in slide-in-from-left duration-300">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 p-2 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors z-10"
              aria-label="Close menu"
            >
              <X className="w-4.5 h-4.5" />
            </button>
            <AdminSidebarContent {...sidebarProps} collapsed={false} />
          </aside>
        </div>
      )}

      {/* Top bar */}
      <header className="sticky top-0 z-20 h-16 bg-white/80 dark:bg-zinc-950/75 backdrop-blur-xl backdrop-saturate-150 border-b border-black/[0.06] dark:border-white/[0.07] flex items-center gap-3 sm:gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-2.5 min-w-0 md:w-56 lg:w-64 shrink-0">
          <button
            onClick={() => setMobileOpen(true)}
            className="lg:hidden p-2 -ml-2 rounded-full hover:bg-black/[0.05] dark:hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Open menu"
          >
            <MenuIcon className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <p className="hidden sm:block text-[11px] font-medium text-zinc-400 leading-none mb-1">{PRODUCT_NAME} Admin</p>
            <h1 className="text-[15px] sm:text-[17px] font-semibold tracking-[-0.01em] truncate leading-tight">
              {currentNav?.label ?? 'Platform Operations'}
            </h1>
          </div>
        </div>

        {/* Search pill */}
        <button
          type="button"
          onClick={focusNavSearch}
          className="hidden md:flex flex-1 max-w-xl mx-auto items-center gap-2.5 h-10 px-4 rounded-full bg-[#F2F2F4] dark:bg-white/[0.06] border border-black/[0.05] dark:border-white/[0.06] text-left hover:bg-[#ECECEF] dark:hover:bg-white/[0.09] transition-colors cursor-pointer"
        >
          <Search className="w-4 h-4 text-zinc-400 shrink-0" />
          <span className="flex-1 text-[13px] text-zinc-400 truncate">Search menu…</span>
          <kbd className="px-1.5 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-black/[0.08] dark:border-white/10 text-[10.5px] font-medium text-zinc-500 shadow-[0_1px_0_rgba(0,0,0,0.04)]">
            Ctrl K
          </kbd>
        </button>

        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 ml-auto md:ml-0">
          <ThemeToggle />

          {/* Bell */}
          <div className="relative">
            <button
              className="w-10 h-10 rounded-full bg-white dark:bg-white/[0.06] border border-black/[0.08] dark:border-white/10 flex items-center justify-center text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/10 transition-colors"
              title={attention ? `${attention} item(s) need attention` : 'Nothing needs attention'}
              onClick={() =>
                navigate(healthCount ? '/admin/health' : supportCount ? '/admin/support' : overview.restaurant_request_pending ? '/admin/joining-requests' : '/admin/orders')
              }
            >
              <Bell className="w-[17px] h-[17px]" />
            </button>
            {attention > 0 && (
              <span
                className={cn(
                  'absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-white font-semibold text-[10px] leading-none flex items-center justify-center ring-2 ring-white dark:ring-zinc-950',
                  health.critical ? 'bg-[#FF3B30]' : 'bg-[#FF9500]'
                )}
              >
                {attention > 9 ? '9+' : attention}
              </span>
            )}
          </div>

          <Link
            to="/restaurant/orders"
            className="hidden sm:inline-flex items-center gap-1.5 h-10 px-3.5 rounded-full bg-[#1D1D1F] hover:bg-black text-white dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200 text-[13px] font-medium transition-all active:scale-[0.97]"
            title="Open the cafe panel"
          >
            <Store className="w-4 h-4" />
            <span className="hidden xl:inline">Cafe Panel</span>
          </Link>

          {/* Profile */}
          <div ref={profileRef} className="relative pl-2.5 sm:pl-3 border-l border-black/[0.08] dark:border-white/10">
            <button
              type="button"
              onClick={() => setProfileOpen((o) => !o)}
              className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-2 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
              aria-expanded={profileOpen}
            >
              <span className="w-8 h-8 rounded-full bg-gradient-to-b from-zinc-700 to-zinc-900 text-white flex items-center justify-center text-[11px] font-semibold">
                {initials}
              </span>
              <span className="hidden lg:block text-left leading-tight">
                <span className="block text-[13px] font-semibold">{displayName}</span>
                <span className="block text-[11px] text-zinc-400">{maskedEmail || roleLabel}</span>
              </span>
              <ChevronDown className={cn('hidden sm:block w-4 h-4 text-zinc-400 transition-transform', profileOpen && 'rotate-180')} />
            </button>
            {profileOpen && (
              <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-white/95 dark:bg-zinc-900/95 backdrop-blur-xl border border-black/[0.06] dark:border-white/10 shadow-[0_12px_40px_-12px_rgba(0,0,0,0.25)] p-1.5 animate-in fade-in zoom-in-95 duration-150 origin-top-right">
                <div className="px-3 py-2.5">
                  <p className="text-[13px] font-semibold truncate">{displayName}</p>
                  <p className="text-[11px] text-zinc-400 truncate">{session?.email || ''}</p>
                  <span className="mt-1.5 inline-block rounded-full bg-zinc-100 dark:bg-white/10 px-2 py-0.5 text-[10.5px] font-medium text-zinc-600 dark:text-zinc-300">{roleLabel}</span>
                </div>
                <div className="my-1 h-px bg-black/[0.06] dark:bg-white/10" />
                <Link to="/admin/security" className="flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]">
                  <ShieldCheck className="w-4 h-4 text-zinc-400" /> My security
                </Link>
                <button type="button" onClick={handleLogout} className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] text-[#FF3B30] hover:bg-[#FF3B30]/[0.07] cursor-pointer">
                  <LogOut className="w-4 h-4" /> Log out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Content */}
      <main className="p-3 sm:p-5 lg:p-6">
        <div className="mx-auto max-w-[1700px] min-h-[calc(100dvh-7rem)] rounded-[24px] sm:rounded-[28px] bg-white dark:bg-zinc-950 border border-black/[0.05] dark:border-white/[0.07] shadow-[0_1px_2px_rgba(0,0,0,0.03),0_12px_32px_-16px_rgba(0,0,0,0.08)] p-4 sm:p-6 lg:p-8">
          {errorBanner && (
            <div
              role="alert"
              className="mb-4 flex items-start justify-between gap-3 px-4 py-3 rounded-2xl bg-[#FF3B30]/[0.07] text-[#D70015] dark:text-rose-300 text-[13px] font-medium"
            >
              <span>{errorBanner}</span>
              <button onClick={() => setErrorBanner('')} aria-label="Dismiss" className="shrink-0 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {session && session.require_2fa === true && session.mfa_enabled === false && !pathname.startsWith('/admin/security') && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#FF9500]/[0.09] px-4 py-3 text-[13px] font-medium text-[#A05A00] dark:text-amber-300">
              <span>Your admin account has no two-factor sign-in. Anyone with your password can get in.</span>
              <Link to="/admin/security" className="rounded-full bg-[#FF9500] px-3.5 py-1.5 text-white hover:brightness-95">
                Turn on 2FA
              </Link>
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}

const APPLE_FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Inter", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';

function AdminSidebarContent({ collapsed, pathname, onToggleCollapse, onLogout, badges, displayName, initials, nav, roleLabel, navQuery, setNavQuery }) {
  return (
    <>
      {/* Brand */}
      <div className={cn('flex items-center h-16 shrink-0', collapsed ? 'justify-center px-2' : 'justify-between px-5')}>
        {collapsed ? (
          <button onClick={onToggleCollapse} title="Expand sidebar" className="group relative cursor-pointer" aria-label="Expand sidebar">
            <HelloTableMark className="w-9 h-9 rounded-[10px] ring-1 ring-white/10 group-hover:opacity-0 transition-opacity" />
            <ChevronsRight className="absolute inset-0 m-auto w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
          </button>
        ) : (
          <Link to="/admin" className="flex items-center" aria-label={`${PRODUCT_NAME} admin home`}>
            <HelloTableLogo tone="light" className="h-[19px] block" />
          </Link>
        )}
        {onToggleCollapse && !collapsed && (
          <button
            onClick={onToggleCollapse}
            className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            title="Collapse sidebar"
          >
            <ChevronsLeft className="w-4 h-4" />
          </button>
        )}
      </div>

      {!collapsed && (
        <div className="px-4 pb-3">
          <p className="px-1 pb-2.5 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-zinc-500 select-none">Admin Panel</p>
          <label className="flex items-center gap-2 h-9 rounded-xl bg-white/[0.05] border border-white/[0.08] px-3 focus-within:border-white/20 focus-within:bg-white/[0.07] transition-colors">
            <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <input
              data-admin-nav-search
              value={navQuery}
              onChange={(e) => setNavQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setNavQuery('')}
              placeholder="Search menu…"
              className="flex-1 min-w-0 bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-500 outline-none"
            />
            {navQuery && (
              <button type="button" onClick={() => setNavQuery('')} className="text-zinc-500 hover:text-zinc-200" aria-label="Clear search">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </label>
        </div>
      )}

      <div className="flex-1 overflow-y-auto no-scrollbar pb-3">
        <nav className={cn('flex flex-col gap-4', collapsed ? 'px-2 pt-1' : 'px-3')}>
          {!nav.length && <p className="px-3 py-6 text-center text-[12px] text-zinc-500">No menu item matches “{navQuery}”.</p>}
          {nav.map((group) => {
            const groupHasBadge = group.items.some((i) => badges?.[i.href] > 0);
            return (
              <div key={group.section} className="space-y-0.5">
                {!collapsed ? (
                  <p className="flex items-center gap-1.5 px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-zinc-500 select-none">
                    <span className="truncate">{group.section}</span>
                    {groupHasBadge && <span className="w-1.5 h-1.5 rounded-full bg-[#FF3B30] shrink-0" />}
                  </p>
                ) : (
                  <div className="mx-3 mb-2 h-px bg-white/[0.06] first:hidden" />
                )}

                {group.items.map((item) => {
                  const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const Icon = item.icon;
                  const count = badges?.[item.href] || 0;
                  return (
                    <Link
                      key={item.href}
                      to={item.href}
                      title={collapsed ? item.label : undefined}
                      className={cn(
                        'relative flex items-center rounded-xl text-[13.5px] transition-all duration-150 group cursor-pointer',
                        collapsed ? 'justify-center h-10 w-10 mx-auto' : 'gap-3 px-3 h-9',
                        active
                          ? 'bg-white/[0.09] text-white font-semibold ring-1 ring-inset ring-white/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.4)]'
                          : 'text-zinc-400 font-medium hover:bg-white/[0.045] hover:text-zinc-100'
                      )}
                    >
                      <Icon
                        className={cn('w-[17px] h-[17px] shrink-0 transition-colors', active ? 'text-white' : 'text-zinc-500 group-hover:text-zinc-200')}
                        strokeWidth={active ? 2.2 : 1.9}
                      />
                      {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                      {count > 0 &&
                        (collapsed ? (
                          <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#FF3B30] ring-2 ring-[#111111]" />
                        ) : (
                          <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#FF3B30] text-white text-[10.5px] font-semibold flex items-center justify-center">
                            {count > 99 ? '99+' : count}
                          </span>
                        ))}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>
      </div>

      {/* Account */}
      <div className={cn('border-t border-white/[0.06] p-3', collapsed && 'px-2')}>
        <div className={cn('flex items-center gap-2.5 rounded-xl p-1.5', !collapsed && 'hover:bg-white/[0.04] transition-colors', collapsed && 'flex-col')}>
          <div className="w-8 h-8 rounded-full bg-gradient-to-b from-zinc-600 to-zinc-800 text-white flex items-center justify-center text-[11px] font-semibold shrink-0 ring-1 ring-white/10">
            {initials}
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-[13px] font-semibold text-zinc-100 truncate">{displayName}</p>
              <p className="text-[11px] text-zinc-500 truncate">{roleLabel}</p>
            </div>
          )}
          <button
            onClick={onLogout}
            title="Log out"
            className="p-1.5 rounded-lg text-zinc-500 hover:text-[#FF453A] hover:bg-[#FF453A]/10 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );
}

export default AdminShell;
