'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Bell,
  BellOff,
  ChefHat,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  Coffee,
  CreditCard,
  HandPlatter,
  History,
  LayoutGrid,
  LogOut,
  Menu as MenuIcon,
  Settings,
  Tag,
  UserCog,
  Users,
  UtensilsCrossed,
  X,
  Volume2,
  VolumeX,
  Sparkles,
  ExternalLink,
  Search,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { usePanelAuth } from '../api/client';
import { useBoard, useCafe, useOverview, useStaffCalls, useUpdateCafe } from '../api/hooks';
import { usePanelConnection } from '../realtime/PanelRealtimeProvider';
import { isSoundEnabled, playAlert, requestNotificationPermission, setSoundEnabled, unlockAudio } from '../lib/alerts';
import { Toggle } from './ui';
import { ThemeToggle } from '@/shared/ui/theme-toggle';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  ownerOnly?: boolean;
  badge?: 'orders' | 'payments' | 'calls';
}

const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: 'Live Floor',
    items: [
      { href: '/restaurant/orders', label: 'Live Orders', icon: ClipboardList, badge: 'orders' },
      { href: '/restaurant/payments', label: 'Payments & UTR', icon: CreditCard, badge: 'payments' },
      { href: '/restaurant/calls', label: 'Table Requests', icon: HandPlatter, badge: 'calls' },
      { href: '/restaurant/tables', label: 'Tables & Floor', icon: LayoutGrid },
      { href: '/restaurant/kitchen', label: 'Kitchen KDS', icon: ChefHat },
    ],
  },
  {
    section: 'Menu & Offers',
    items: [
      { href: '/restaurant/menu', label: 'Menu Catalog', icon: UtensilsCrossed },
      { href: '/restaurant/deals', label: 'Discounts & Deals', icon: Tag },
      { href: '/restaurant/history', label: 'Order History', icon: History },
    ],
  },
  {
    section: 'Business Ops',
    items: [
      { href: '/restaurant/reports', label: 'Sales Reports', icon: BarChart3, ownerOnly: true },
      { href: '/restaurant/customers', label: 'Guest Directory', icon: Users, ownerOnly: true },
      { href: '/restaurant/staff', label: 'Staff Management', icon: UserCog, ownerOnly: true },
      { href: '/restaurant/settings', label: 'Store Settings', icon: Settings, ownerOnly: true },
    ],
  },
];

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

function useLogout() {
  const router = useRouter();
  const qc = useQueryClient();
  const logout = usePanelAuth((s) => s.logout);
  return () => {
    logout();
    qc.removeQueries({ queryKey: ['panel'] });
    router.replace('/restaurant/login');
  };
}

export function PanelShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);
  const counts = useNavCounts();
  const { data: cafe } = useCafe();

  React.useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1');
    } catch {
      // ignore
    }
  }, []);

  const toggleCollapsed = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        // ignore
      }
      return !c;
    });

  React.useEffect(() => setMobileOpen(false), [pathname]);

  // Tab title shows pending work so a background tab still gets attention.
  React.useEffect(() => {
    const pending = counts.orders + counts.payments + counts.calls;
    document.title = `${pending ? `(${pending}) ` : ''}${cafe?.name ?? 'Restaurant'} · Restaurant Panel`;
  }, [counts.orders, counts.payments, counts.calls, cafe?.name]);

  const current = NAV.flatMap((g) => g.items).find((i) => pathname === i.href || pathname?.startsWith(`${i.href}/`));

  return (
    <div className={cn('min-h-dvh bg-[#F8F9FA] dark:bg-zinc-950 transition-all text-zinc-900 dark:text-zinc-100', collapsed ? 'lg:pl-[76px]' : 'lg:pl-[280px]')}>
      {/* Desktop sidebar - Eatiefy dark theme */}
      <aside
        className={cn(
          'hidden lg:flex fixed inset-y-0 left-0 z-30 flex-col border-r border-[#202226] bg-[#121316] text-zinc-200 shadow-xl transition-[width] duration-200 select-none',
          collapsed ? 'w-[76px]' : 'w-[280px]'
        )}
      >
        <SidebarContent collapsed={collapsed} counts={counts} pathname={pathname} onToggleCollapse={toggleCollapsed} />
      </aside>

      {/* Mobile / tablet drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 animate-in fade-in duration-200">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[300px] max-w-[88vw] bg-[#121316] text-zinc-200 flex flex-col shadow-2xl border-r border-[#202226] animate-in slide-in-from-left duration-250">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3.5 top-4 p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors z-10"
              aria-label="Close menu"
            >
              <X className="w-5 h-5" />
            </button>
            <SidebarContent collapsed={false} counts={counts} pathname={pathname} />
          </aside>
        </div>
      )}

      {/* Top Header */}
      <TopBar title={current?.label ?? 'Dashboard'} onMenu={() => setMobileOpen(true)} />
      
      {/* Main Content Area */}
      <main className="px-4 py-5 sm:px-6 lg:px-8 lg:py-6 max-w-[1700px] mx-auto animate-in fade-in-50 duration-200">
        {children}
      </main>
    </div>
  );
}

function SidebarContent({
  collapsed,
  counts,
  pathname,
  onToggleCollapse,
}: {
  collapsed: boolean;
  counts: Record<'orders' | 'payments' | 'calls', number>;
  pathname: string | null;
  onToggleCollapse?: () => void;
}) {
  const session = usePanelAuth((s) => s.session);

  return (
    <>
      {/* Restaurant Header & Brand */}
      <div className={cn('flex items-center h-16 border-b border-[#202226] shrink-0 px-4', collapsed ? 'justify-center px-2' : 'gap-3')}>
        <CafeBrand collapsed={collapsed} />
        {onToggleCollapse && !collapsed && (
          <button 
            onClick={onToggleCollapse} 
            className="ml-auto p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer" 
            title="Collapse sidebar" 
            aria-label="Collapse sidebar"
          >
            <ChevronsLeft className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto no-scrollbar py-2">
        {/* Search Menu Box (Like Eatiefy) */}
        {!collapsed && (
          <div className="px-3 pt-1 pb-2">
            <div className="flex items-center gap-2 bg-[#1a1c20] border border-[#26282e] rounded-xl px-3 py-2 text-xs text-zinc-400">
              <Search className="w-3.5 h-3.5 text-zinc-500" />
              <span className="flex-1 text-[11px] font-medium">Search Menu...</span>
            </div>
          </div>
        )}

        {!collapsed && (
          <div className="px-3 pb-2">
            <StatusCard />
          </div>
        )}

        {/* Navigation Categories */}
        <nav className={cn('flex flex-col gap-3 pb-3', collapsed ? 'px-2 pt-2' : 'px-3')}>
          {NAV.map((group) => {
            const items = group.items.filter((i) => !i.ownerOnly || session?.role !== 'staff');
            if (!items.length) return null;
            return (
              <div key={group.section} className="space-y-1">
                {!collapsed && (
                  <p className="px-3 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500 select-none">
                    {group.section}
                  </p>
                )}
                {collapsed && <div className="mx-2 my-2 border-t border-[#202226] first:hidden" />}
                
                {items.map((item) => {
                  const active = pathname === item.href || (item.href !== '/restaurant/orders' && pathname?.startsWith(`${item.href}/`)) || (item.href === '/restaurant/orders' && (pathname === '/restaurant' || pathname === '/restaurant/orders'));
                  const count = item.badge ? counts[item.badge] : 0;
                  const Icon = item.icon;

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={collapsed ? item.label : undefined}
                      className={cn(
                        'relative flex items-center rounded-xl text-xs sm:text-sm font-semibold transition-all duration-150 group select-none',
                        collapsed ? 'justify-center h-10 w-10 mx-auto' : 'gap-3 px-3 py-2',
                        active 
                          ? 'bg-[#22252a] text-white shadow-xs font-bold border border-zinc-700/60' 
                          : 'text-zinc-400 hover:bg-[#1a1c20] hover:text-white'
                      )}
                    >
                      <Icon className={cn('w-4 h-4 shrink-0 transition-transform duration-150', active ? 'text-white scale-105' : 'text-zinc-500 group-hover:text-white')} />
                      {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                      
                      {count > 0 && (
                        collapsed ? (
                          <span className={cn(
                            'absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full text-white text-[10px] font-extrabold flex items-center justify-center shadow-xs',
                            item.badge === 'orders' ? 'bg-rose-500 animate-pulse' : item.badge === 'calls' ? 'bg-amber-500' : 'bg-sky-500'
                          )}>
                            {count}
                          </span>
                        ) : (
                          <span className={cn(
                            'min-w-5 h-5 px-1.5 rounded-full text-white text-[10px] font-black flex items-center justify-center tabular-nums shadow-xs',
                            item.badge === 'orders' ? 'bg-rose-500 animate-pulse' : item.badge === 'calls' ? 'bg-amber-500' : 'bg-sky-500'
                          )}>
                            {count}
                          </span>
                        )
                      )}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>
      </div>

      <SidebarFooter collapsed={collapsed} onExpand={collapsed ? onToggleCollapse : undefined} />
    </>
  );
}

function CafeBrand({ collapsed }: { collapsed: boolean }) {
  const { data: cafe } = useCafe();
  return (
    <>
      <div 
        className="w-10 h-10 rounded-xl bg-zinc-800 text-white flex items-center justify-center shrink-0 shadow-xs border border-zinc-700" 
        title={collapsed ? cafe?.name : undefined}
      >
        <Coffee className="w-5 h-5" />
      </div>
      {!collapsed && (
        <div className="min-w-0 flex-1">
          <p className="font-extrabold text-sm text-white truncate leading-tight tracking-tight">
            {cafe?.name ?? 'Restaurant'}
          </p>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <p className="text-[11px] text-zinc-400 font-medium">Panel Hub</p>
          </div>
        </div>
      )}
    </>
  );
}

const CONNECTION = {
  connected: { label: 'Live Floor', dot: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-400' },
  connecting: { label: 'Connecting…', dot: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-400' },
  reconnecting: { label: 'Reconnecting…', dot: 'bg-amber-500 animate-ping', text: 'text-amber-600 dark:text-amber-400' },
  disconnected: { label: 'Offline', dot: 'bg-rose-500', text: 'text-rose-600 dark:text-rose-400' },
} as const;

/** Ordering on/off, payment mode and realtime health: the three things staff must trust at a glance. */
function StatusCard() {
  const { data: cafe } = useCafe();
  const session = usePanelAuth((s) => s.session);
  const updateCafe = useUpdateCafe();
  const conn = CONNECTION[usePanelConnection()] ?? CONNECTION.disconnected;

  return (
    <div className="rounded-xl border border-[#26282e] bg-[#181a1e] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className={cn('text-xs font-bold uppercase tracking-tight', cafe?.is_accepting_orders === false ? 'text-rose-400' : 'text-emerald-400')}>
            {cafe ? (cafe.is_accepting_orders ? 'Taking Orders' : 'Orders Paused') : '…'}
          </p>
          <p className="text-[10px] text-zinc-400 font-medium mt-0.5">
            {session?.role === 'staff' ? 'Managed by Owner' : 'Pause during rush hour'}
          </p>
        </div>
        {cafe && (
          <Toggle
            label="Accept new orders"
            checked={cafe.is_accepting_orders}
            disabled={session?.role === 'staff' || updateCafe.isPending}
            onChange={(next) => updateCafe.mutate({ is_accepting_orders: next })}
          />
        )}
      </div>

      <div className="flex items-center justify-between text-xs pt-1.5 border-t border-[#26282e]">
        <span className="text-[11px] text-zinc-400 font-medium truncate max-w-[140px]">
          {cafe?.payment_mode === 'pay_after' ? 'Dine-in (Pay After)' : 'Pay First (UPI)'}
        </span>
        <span className={cn('inline-flex items-center gap-1.5 text-[11px] font-semibold shrink-0', conn.text)}>
          <span className={cn('w-1.5 h-1.5 rounded-full', conn.dot)} /> {conn.label}
        </span>
      </div>
    </div>
  );
}

function TodayCard({ isOwner }: { isOwner: boolean }) {
  const { data: o } = useOverview();
  const stats = [
    { label: 'Gross Sales', value: o ? formatCurrency(o.gross_sales_paise) : '—' },
    { label: 'Orders', value: o ? String(o.orders) : '—' },
    { label: 'Uncollected', value: o ? formatCurrency(o.outstanding_paise) : '—', warn: (o?.outstanding_paise ?? 0) > 0 },
    { label: 'Avg Kitchen', value: o?.avg_prep_minutes != null ? `${o.avg_prep_minutes}m` : '—' },
  ];
  const inKitchen = (o?.active?.new ?? 0) + (o?.active?.preparing ?? 0);

  return (
    <div className="rounded-2xl border border-border/80 bg-surface p-3.5 shadow-2xs space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-amber-500" />
          <p className="text-[10px] font-black uppercase tracking-wider text-text-subtle">Today's Summary</p>
        </div>
        {isOwner && (
          <Link href="/restaurant/reports" className="text-[10px] font-bold text-brand-600 hover:text-brand-700 hover:underline">
            Reports →
          </Link>
        )}
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
        {stats.map((s) => (
          <div key={s.label} className="bg-surface-alt/40 rounded-xl p-2 border border-border/40">
            <p className="text-[10px] text-text-muted font-medium">{s.label}</p>
            <p className={cn('text-sm font-black tabular-nums leading-tight mt-0.5', s.warn ? 'text-amber-600 dark:text-amber-400' : 'text-text')}>
              {s.value}
            </p>
          </div>
        ))}
      </div>

      {o && (
        <div className="pt-1.5 border-t border-border/60 text-[10px] font-medium text-text-muted flex items-center justify-between">
          <span><b>{inKitchen}</b> in prep · <b>{o.active?.ready ?? 0}</b> ready</span>
          {Boolean(o.open_calls && o.open_calls > 0) && (
            <span className="text-amber-600 font-bold bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 rounded-md">
              {o.open_calls} table calls
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function SidebarFooter({ collapsed, onExpand }: { collapsed: boolean; onExpand?: () => void }) {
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
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  if (collapsed) {
    return (
      <div className="border-t border-border/80 p-2 flex flex-col items-center gap-1.5">
        <IconButton label={sound ? 'Mute alert sound' : 'Turn alert sound on'} onClick={toggleSound}>
          {sound ? <Volume2 className="w-[18px] h-[18px] text-emerald-600" /> : <VolumeX className="w-[18px] h-[18px] text-text-muted" />}
        </IconButton>
        <IconButton label="Log out" onClick={logout}>
          <LogOut className="w-[18px] h-[18px] text-text-muted hover:text-rose-600" />
        </IconButton>
        {onExpand && (
          <IconButton label="Expand sidebar" onClick={onExpand}>
            <ChevronsRight className="w-[18px] h-[18px]" />
          </IconButton>
        )}
      </div>
    );
  }

  return (
    <div className="border-t border-[#202226] p-3 bg-[#16181c]">
      <div className="flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-zinc-800 text-white flex items-center justify-center text-xs font-black shrink-0 border border-zinc-700">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-zinc-200 truncate leading-tight">{session?.name}</p>
          <span className="inline-block text-[9px] font-bold uppercase tracking-wider text-zinc-400 mt-0.5 bg-[#22252a] border border-[#2e3138] px-1.5 py-0.5 rounded-md">
            {session?.role}
          </span>
        </div>
        
        {/* Alert sound toggle button */}
        <button
          onClick={toggleSound}
          title={sound ? 'Live audio alert active (click to mute)' : 'Muted (click to enable)'}
          aria-label="Toggle alert sound"
          className={cn(
            'p-2 rounded-xl transition-colors cursor-pointer',
            sound ? 'bg-emerald-950/60 text-emerald-400 hover:bg-emerald-900/60' : 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300'
          )}
        >
          {sound ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
        </button>

        {/* Logout */}
        <button
          onClick={logout}
          title="Sign out of panel"
          aria-label="Sign out"
          className="p-2 rounded-xl text-zinc-500 hover:text-rose-400 hover:bg-rose-950/40 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick?: () => void; children: React.ReactNode }) {
  return (
    <button 
      onClick={onClick} 
      title={label} 
      aria-label={label} 
      className="p-2 rounded-xl text-text-muted hover:bg-surface-alt hover:text-text transition-colors cursor-pointer"
    >
      {children}
    </button>
  );
}

/** Desktop: page title, live clock, kitchen shortcut. Mobile: menu button + live status. */
function TopBar({ title, onMenu }: { title: string; onMenu: () => void }) {
  const conn = CONNECTION[usePanelConnection()] ?? CONNECTION.disconnected;
  const [clock, setClock] = React.useState('');

  React.useEffect(() => {
    const fmt = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const tick = () => setClock(fmt.format(new Date()));
    tick();
    const id = setInterval(tick, 20_000);
    return () => clearInterval(id);
  }, []);

  return (
    <header className="sticky top-0 z-20 h-16 border-b border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 shadow-xs">
      <div className="flex items-center gap-3 min-w-0">
        <button 
          onClick={onMenu} 
          className="lg:hidden p-2 -ml-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-900 dark:text-zinc-100 transition-colors cursor-pointer" 
          aria-label="Open menu"
        >
          <MenuIcon className="w-5 h-5" />
        </button>
        <h1 className="text-base sm:text-lg font-black text-zinc-950 dark:text-zinc-50 tracking-tight truncate">
          {title}
        </h1>
        <span className={cn('inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/60', conn.text)}>
          <span className={cn('w-2 h-2 rounded-full', conn.dot)} /> {conn.label}
        </span>
      </div>

      {/* Global Search Pill (Like Eatiefy) */}
      <div className="hidden md:flex items-center gap-2 bg-zinc-100/80 dark:bg-zinc-800/80 border border-zinc-200/80 dark:border-zinc-700/80 px-3.5 py-1.5 rounded-full text-xs text-zinc-500 w-72 lg:w-88 transition-all focus-within:border-zinc-400">
        <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
        <span className="flex-1 text-[11px] font-medium truncate select-none">Search orders, tables, items...</span>
        <kbd className="px-1.5 py-0.2 rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-[10px] font-mono font-bold text-zinc-400">Ctrl+K</kbd>
      </div>

      <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
        <span className="hidden xl:inline-flex items-center text-xs font-semibold text-zinc-600 dark:text-zinc-400 bg-zinc-100/80 dark:bg-zinc-800/70 border border-zinc-200/80 dark:border-zinc-700/60 px-3 py-1.5 rounded-xl tabular-nums">
          {clock}
        </span>
        
        <ThemeToggle />
        
        <Link
          href="/restaurant/kitchen"
          className="inline-flex items-center gap-2 h-9 px-3.5 rounded-xl bg-zinc-950 hover:bg-black text-white dark:bg-white dark:text-zinc-950 text-xs font-bold shadow-xs transition-all active:scale-95"
        >
          <ChefHat className="w-4 h-4" />
          <span className="hidden sm:inline">Kitchen KDS</span>
        </Link>
      </div>
    </header>
  );
}
export default PanelShell;
