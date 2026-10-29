import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  Bot,
  CheckCircle2,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  Coffee,
  CreditCard,
  DollarSign,
  Flame,
  History,
  Layers,
  LayoutGrid,
  LogOut,
  Menu as MenuIcon,
  QrCode,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Tag,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  UtensilsCrossed,
  X,
  ExternalLink,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { ThemeToggle } from '@/shared/ui/theme-toggle';
import { adminService } from '../services/adminService';

const ADMIN_NAV = [
  {
    section: 'Platform Command',
    items: [
      { href: '/admin', label: 'Dashboard Overview', icon: LayoutGrid, exact: true },
      { href: '/admin/joining-requests', label: 'Approvals Hub (KYC & Payouts)', icon: CheckCircle2, badge: 2 },
    ],
  },
  {
    section: 'Restaurant Tenants',
    items: [
      { href: '/admin/restaurants', label: 'All Partner Cafes', icon: Store },
      { href: '/admin/tables', label: 'Master QR & Standee Hub', icon: QrCode },
      { href: '/admin/plans', label: 'SaaS Plans & Billing', icon: ShieldCheck },
      { href: '/admin/settlements', label: 'Cafe Payouts & Settlements', icon: DollarSign },
    ],
  },
  {
    section: 'Orders & Audit',
    items: [
      { href: '/admin/orders', label: 'Platform Invoices & Orders', icon: ClipboardList, badge: 3 },
    ],
  },
  {
    section: 'AI Waiter Engine',
    items: [
      { href: '/admin/ai-waiter', label: 'AI Waiter Telemetry & Rules', icon: Bot },
    ],
  },
  {
    section: 'Diners & Guests',
    items: [
      { href: '/admin/customers', label: 'Registered Diners CRM', icon: Users },
    ],
  },
  {
    section: 'Financial Intelligence',
    items: [
      { href: '/admin/reports', label: 'Revenue & Commission Reports', icon: TrendingUp },
    ],
  },
  {
    section: 'System Configuration',
    items: [
      { href: '/admin/settings', label: 'Platform Global Settings', icon: Settings },
    ],
  },
];

export function AdminShell({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const pathname = location.pathname;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [cafeFilter, setCafeFilter] = useState('All Partner Cafes');
  const [period, setPeriod] = useState('Overall');

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const toggleCollapsed = () => setCollapsed((c) => !c);

  const handleLogout = () => {
    adminService.logout();
    navigate('/restaurant/login');
  };

  const currentNav = ADMIN_NAV.flatMap((g) => g.items).find((i) =>
    i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(`${i.href}/`)
  );

  return (
    <div
      className={cn(
        'min-h-dvh bg-[#F6F7F9] dark:bg-zinc-950 transition-all text-zinc-900 dark:text-zinc-100',
        collapsed ? 'lg:pl-[76px]' : 'lg:pl-[280px]'
      )}
    >
      {/* Desktop Sidebar (Eatiefy / FoodGo Clean Light Theme) */}
      <aside
        className={cn(
          'hidden lg:flex fixed inset-y-0 left-0 z-30 flex-col border-r border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 shadow-xs transition-[width] duration-200',
          collapsed ? 'w-[76px]' : 'w-[280px]'
        )}
      >
        <AdminSidebarContent
          collapsed={collapsed}
          pathname={pathname}
          onToggleCollapse={toggleCollapsed}
          onLogout={handleLogout}
        />
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 animate-in fade-in duration-200">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[300px] max-w-[88vw] bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 flex flex-col shadow-2xl border-r border-zinc-200 dark:border-zinc-800">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3.5 top-4 p-2 rounded-xl text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors z-10"
              aria-label="Close menu"
            >
              <X className="w-5 h-5" />
            </button>
            <AdminSidebarContent
              collapsed={false}
              pathname={pathname}
              onLogout={handleLogout}
            />
          </aside>
        </div>
      )}

      {/* Top Navbar */}
      <header className="sticky top-0 z-20 h-16 border-b border-zinc-200/90 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => setMobileOpen(true)}
            className="lg:hidden p-2 -ml-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-900 dark:text-zinc-100 transition-colors cursor-pointer"
            aria-label="Open menu"
          >
            <MenuIcon className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-zinc-800 dark:text-zinc-100 tracking-tight truncate">
              {currentNav?.label ?? 'Platform Operations'}
            </h1>
          </div>
        </div>

        {/* Global Search Pill (Eatiefy Style) */}
        <div className="hidden md:flex items-center gap-2 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200/90 dark:border-zinc-700/80 px-4 py-2 rounded-full text-xs text-zinc-500 w-72 lg:w-84 transition-all focus-within:border-zinc-400 shadow-2xs">
          <Search className="w-4 h-4 text-zinc-400 shrink-0" />
          <span className="flex-1 text-xs font-medium text-zinc-400 truncate select-none">
            Search...
          </span>
          <kbd className="px-2 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-[10px] font-mono font-bold text-zinc-400 shadow-2xs">
            Ctrl+K
          </kbd>
        </div>

        {/* Right Station Controls */}
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          {/* Cafe Hub Filter */}
          <select
            value={cafeFilter}
            onChange={(e) => setCafeFilter(e.target.value)}
            className="hidden sm:inline-block text-xs font-semibold bg-white dark:bg-zinc-800 border border-zinc-200/90 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-zinc-700 dark:text-zinc-200 cursor-pointer focus:outline-none shadow-2xs"
          >
            <option>All Partner Cafes</option>
            <option>The Good Food House</option>
            <option>Blue Lagoon Bistro</option>
            <option>Chai & Samosa Junction</option>
            <option>Woodfire Artisan Pizza</option>
          </select>

          {/* Time Period Filter */}
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="hidden sm:inline-block text-xs font-semibold bg-white dark:bg-zinc-800 border border-zinc-200/90 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-zinc-700 dark:text-zinc-200 cursor-pointer focus:outline-none shadow-2xs"
          >
            <option>Overall</option>
            <option>Today</option>
            <option>This Week</option>
            <option>This Month</option>
          </select>

          <ThemeToggle />

          {/* Notification Bell with Badge (Eatiefy Style) */}
          <div className="relative">
            <button
              className="w-9 h-9 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 flex items-center justify-center text-zinc-600 dark:text-zinc-300 transition-colors shadow-2xs"
              title="Notifications"
            >
              <Bell className="w-4 h-4" />
            </button>
            <span className="absolute -top-1 -right-1 px-1.5 py-0.2 rounded-full bg-amber-500 text-white font-bold text-[9px] shadow-xs">
              9+
            </span>
          </div>

          {/* Quick link to Live Cafe Floor */}
          <Link
            to="/restaurant/orders"
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 text-xs font-medium shadow-xs transition-all active:scale-95"
            title="Open Cafe Live Floor Panel"
          >
            <Store className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Cafe Panel</span>
          </Link>

          {/* Profile Pill */}
          <div className="flex items-center gap-2 pl-2 border-l border-zinc-200 dark:border-zinc-800">
            <div className="w-8 h-8 rounded-full bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 flex items-center justify-center font-bold text-xs shadow-2xs">
              CA
            </div>
            <div className="hidden lg:block leading-tight text-left">
              <p className="text-xs font-bold text-zinc-800 dark:text-zinc-200 leading-none">
                Platform Admin
              </p>
              <span className="text-[10px] text-zinc-400 font-medium">admin@cafeai.com</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content View Container */}
      <main className="px-4 py-5 sm:px-6 lg:px-8 lg:py-6 max-w-[1700px] mx-auto">
        {children}
      </main>
    </div>
  );
}

function AdminSidebarContent({ collapsed, pathname, onToggleCollapse, onLogout }) {
  return (
    <>
      {/* Brand Header */}
      <div
        className={cn(
          'flex items-center h-16 border-b border-zinc-200/90 dark:border-zinc-800 shrink-0 px-4',
          collapsed ? 'justify-center px-2' : 'gap-3 justify-between'
        )}
      >
        <Link to="/admin" className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-emerald-500 to-teal-400 flex items-center justify-center text-white font-black text-base shadow-sm">
            <Coffee className="w-5 h-5 text-white" />
          </div>
          {!collapsed && (
            <div>
              <span className="font-extrabold text-base text-zinc-900 dark:text-white tracking-tight leading-none block">
                Cafe AI
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mt-0.5 block">
                Platform Command Hub
              </span>
            </div>
          )}
        </Link>

        {onToggleCollapse && !collapsed && (
          <button
            onClick={onToggleCollapse}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:text-white dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Collapse sidebar"
          >
            <ChevronsLeft className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto no-scrollbar py-2">
        {/* Search Input Box */}
        {!collapsed && (
          <div className="px-3 pt-1 pb-2">
            <div className="flex items-center gap-2 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/90 dark:border-zinc-700/60 rounded-xl px-3 py-2 text-xs text-zinc-500">
              <Search className="w-3.5 h-3.5 text-zinc-400" />
              <span className="flex-1 text-[11px] font-medium text-zinc-400">Search Command...</span>
            </div>
          </div>
        )}

        {/* Navigation Groups */}
        <nav className={cn('flex flex-col gap-3 pb-3', collapsed ? 'px-2 pt-2' : 'px-3')}>
          {ADMIN_NAV.map((group) => (
            <div key={group.section} className="space-y-1">
              {!collapsed && (
                <p className="px-3 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 select-none">
                  {group.section}
                </p>
              )}
              {collapsed && <div className="mx-2 my-2 border-t border-zinc-200/70 dark:border-zinc-800 first:hidden" />}

              {group.items.map((item) => {
                const active = item.exact
                  ? pathname === item.href
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;

                return (
                  <Link
                    key={item.href}
                    to={item.href}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      'relative flex items-center rounded-xl text-xs sm:text-sm font-semibold transition-colors duration-100 group cursor-pointer pointer-events-auto',
                      collapsed ? 'justify-center h-10 w-10 mx-auto' : 'gap-3 px-3 py-2',
                      active
                        ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-2xs font-bold border border-zinc-200/90 dark:border-zinc-700'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 hover:text-zinc-900 dark:hover:text-white'
                    )}
                  >
                    <Icon
                      className={cn(
                        'w-4 h-4 shrink-0 transition-colors duration-100',
                        active ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-400 group-hover:text-zinc-700 dark:text-zinc-500 dark:group-hover:text-zinc-300'
                      )}
                    />
                    {!collapsed && <span className="flex-1 truncate">{item.label}</span>}

                    {item.badge && (
                      <span
                        className={cn(
                          'min-w-4 h-4 px-1 rounded-full text-white text-[10px] font-bold flex items-center justify-center shadow-xs',
                          item.badge > 1 ? 'bg-amber-500' : 'bg-emerald-500'
                        )}
                      >
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      {/* Footer User Profile & Logout */}
      <div className="border-t border-zinc-200/90 dark:border-zinc-800 p-3 bg-zinc-50/60 dark:bg-zinc-900/60">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 flex items-center justify-center text-xs font-bold shrink-0">
            CA
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-zinc-800 dark:text-zinc-200 truncate leading-tight">Platform Admin</p>
              <span className="inline-block text-[9px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 mt-0.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-1.5 py-0.5 rounded-md">
                SUPER ADMIN
              </span>
            </div>
          )}
          <button
            onClick={onLogout}
            title="Log out"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );
}

export default AdminShell;
