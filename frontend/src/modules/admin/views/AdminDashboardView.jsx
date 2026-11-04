import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Bot,
  BellRing,
  CheckCircle2,
  Clock,
  CreditCard,
  DollarSign,
  Flame,
  IndianRupee,
  Layers,
  QrCode,
  Receipt,
  ShoppingBag,
  Sparkles,
  Store,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  UtensilsCrossed,
  XCircle,
  ExternalLink,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import { AdminStatCard } from '../components/AdminStatCard';
import { adminService } from '../services/adminService';
import { cn } from '@/shared/lib/cn';
import { errorMessage } from '@/modules/restaurant/api/client';

export function AdminDashboardView() {
  const [data, setData] = useState(() => adminService.getOverviewSync());
  const [restaurants, setRestaurants] = useState(() => adminService.getRestaurantsSync());
  const [orders, setOrders] = useState(() => adminService.getOrdersSync());
  const [settlements, setSettlements] = useState(() => adminService.getSettlementsSync());
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    let mounted = true;
    Promise.all([
      adminService.getOverview(),
      adminService.getRestaurants(),
      adminService.getOrders(),
      adminService.getSettlements(),
    ]).then(([ov, rest, ords, stls]) => {
      if (!mounted) return;
      setData(ov);
      setRestaurants(rest);
      setOrders(ords);
      setSettlements(stls);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const pendingRestaurants = restaurants.filter(
    (r) => r.status === 'pending_approval' || r.status === 'pending'
  );
  const paidPlanCafes = restaurants.filter(
    (r) => r.status === 'approved' && r.plan && r.plan !== 'free'
  ).length;
  const pendingSettlements = settlements.filter((s) => s.status !== 'settled');
  const pendingPayoutTotal = pendingSettlements.reduce((sum, s) => sum + (s.net_payable || 0), 0);
  const trajectory = data?.revenue_trajectory || [];
  const orderMix = data?.order_mix || [];
  const totalOrders = data?.total_orders || 0;
  const trajectoryMax = Math.max(1, ...trajectory.map((p) => p.revenue || 0));
  const topMix = [...orderMix].sort((a, b) => b.value - a.value)[0];

  const handleApprove = async (cafeId) => {
    setActionError('');
    try {
      const updated = await adminService.approveRestaurant(cafeId);
      setRestaurants((prev) => prev.map((r) => (r.id === cafeId ? updated : r)));
    } catch (err) {
      setActionError(errorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header (Eatiefy / Operations Command Style) */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
            ADMIN OVERVIEW
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100 mt-0.5">
            Operations Command
          </h1>
          <p className="text-xs text-zinc-500 font-medium mt-0.5">
            Multi-Tenant Restaurant Dine-in QR, Kitchen KDS, and AI Waiter network intelligence.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Link
            to="/admin/orders"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 text-xs font-semibold shadow-xs transition-colors"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>All Orders & Invoices</span>
          </Link>
          <Link
            to="/admin/restaurants"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs font-semibold shadow-2xs transition-colors"
          >
            <Store className="w-3.5 h-3.5" />
            <span>Manage Cafes</span>
          </Link>
        </div>
      </div>

      {actionError && (
        <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold">
          {actionError}
        </div>
      )}

      {/* Grid of Soft Pastel Metric Cards (Matching Eatiefy Pastel Palette) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Row 1: Core Financials & Orders */}
        <AdminStatCard
          title="GROSS PLATFORM GMV"
          value={`₹${((data?.gross_revenue) || 0).toLocaleString('en-IN')}`}
          subtitle="Delivered diner orders across cafes"
          icon={ShoppingBag}
          variant="emerald"
        />
        <AdminStatCard
          title="COMMISSION EARNED"
          value={`₹${((data?.commission_earned) || 0).toLocaleString('en-IN')}`}
          subtitle="Platform commission on collected orders"
          icon={TrendingUp}
          variant="purple"
        />
        <AdminStatCard
          title="DINE-IN ORDERS"
          value={data?.orders_processed || 0}
          subtitle="Table orders processed overall"
          icon={Activity}
          variant="amber"
        />
        <AdminStatCard
          title="ACTIVE QR TABLES"
          value={data?.active_tables || 0}
          subtitle="Live occupied / active tables"
          icon={QrCode}
          variant="purple"
        />

        {/* Row 2: SaaS & Intelligence */}
        <AdminStatCard
          title="ACTIVE SAAS PLANS"
          value={`${paidPlanCafes} ${paidPlanCafes === 1 ? 'Cafe' : 'Cafes'}`}
          subtitle="Pro & Enterprise subscriptions"
          icon={ShieldCheck}
          variant="sky"
        />
        <AdminStatCard
          title="PENDING PAYOUTS"
          value={`₹${pendingPayoutTotal.toLocaleString('en-IN')}`}
          subtitle="Monthly cafe settlements due"
          icon={DollarSign}
          variant="orange"
        />
        <AdminStatCard
          title="AI WAITER SESSIONS"
          value={((data?.ai_waiter_conversations) || 0).toLocaleString('en-IN')}
          subtitle="AI recommendations generated"
          icon={Bot}
          variant="emerald"
        />
        <AdminStatCard
          title="AI UPSELL REVENUE"
          value={`₹${((data?.ai_upsell_revenue) || 0).toLocaleString('en-IN')}`}
          subtitle="Generated via AI suggestions"
          icon={Sparkles}
          variant="blue"
        />

        {/* Row 3: Tenant & Food Catalog */}
        <AdminStatCard
          title="PARTNER RESTAURANTS"
          value={data?.total_restaurants || 0}
          subtitle="Approved active cafes & bistros"
          icon={Store}
          variant="orange"
        />
        <AdminStatCard
          title="NEW JOINING REQUESTS"
          value={data?.restaurant_request_pending || 0}
          subtitle="Awaiting onboarding approval"
          icon={UserPlus}
          variant="blue"
        />
        <AdminStatCard
          title="DIGITAL FOOD MENU"
          value={((data?.total_foods) || 0).toLocaleString('en-IN')}
          subtitle="Active catalog items across cafes"
          icon={UtensilsCrossed}
          variant="amber"
        />
        <AdminStatCard
          title="MENU CATEGORIES"
          value={data?.total_categories || 0}
          subtitle="Global taxonomy categories"
          icon={Layers}
          variant="purple"
        />

        {/* Row 4: Customers & Settlements */}
        <AdminStatCard
          title="TOTAL GUESTS / DINERS"
          value={((data?.total_customers) || 0).toLocaleString('en-IN')}
          subtitle="Registered customer profiles"
          icon={Users}
          variant="pink"
        />
        <AdminStatCard
          title="COMPLETED ORDERS"
          value={data?.completed_orders || 0}
          subtitle="Successfully served to tables"
          icon={CheckCircle2}
          variant="teal"
        />
        <AdminStatCard
          title="ONLINE UPI (QR)"
          value={data?.total_online_orders || 0}
          subtitle="Direct UPI scanner payments"
          icon={CreditCard}
          variant="slate"
        />
        <AdminStatCard
          title="CASH AT COUNTER"
          value={data?.total_cash_orders || 0}
          subtitle="Settled at restaurant billing counter"
          icon={IndianRupee}
          variant="rose"
        />

        {/* Row 5: Operational Performance */}
        <AdminStatCard
          title="UTR PENDING VERIFICATION"
          value={data?.utr_verification_pending || 0}
          subtitle="UPI receipts awaiting approval"
          icon={Clock}
          variant="emerald"
        />
        <AdminStatCard
          title="AVG KITCHEN PREP"
          value={`${data?.avg_prep_time_mins || 0}m`}
          subtitle="Average food cooking speed"
          icon={Timer}
          variant="teal"
        />
        <AdminStatCard
          title="AVG TABLE TURNOVER"
          value={`${data?.avg_table_turn_mins || 0}m`}
          subtitle="Average dining session time"
          icon={Clock}
          variant="blue"
        />
        <AdminStatCard
          title="SAAS SUBSCRIPTION"
          value={`₹${((data?.saas_subscription_revenue) || 0).toLocaleString('en-IN')}`}
          subtitle="Monthly Pro/Enterprise cafe fees"
          icon={DollarSign}
          variant="rose"
        />

        {/* Row 6: Platform Totals */}
        <AdminStatCard
          title="CAFE NET EARNINGS"
          value={`₹${((data?.restaurants_earning) || 0).toLocaleString('en-IN')}`}
          subtitle="Net payout to restaurant partners"
          icon={Store}
          variant="purple"
        />
        <AdminStatCard
          title="QR SCANS TODAY"
          value={data?.qr_scans_today || 0}
          subtitle="Diner table menu QR page views"
          icon={QrCode}
          variant="emerald"
        />
        <AdminStatCard
          title="PLATFORM TOTAL NET"
          value={`₹${((data?.platform_total) || 0).toLocaleString('en-IN')}`}
          subtitle="Commission + SaaS subscriptions"
          icon={TrendingUp}
          variant="teal"
        />
        <AdminStatCard
          title="SYSTEM HEALTH"
          value={`${data?.platform_uptime_pct ?? 0}%`}
          subtitle={(data?.platform_uptime_pct ?? 0) > 0 ? 'Database reachable' : 'Database unreachable'}
          icon={ShieldCheck}
          variant="sky"
        />
      </div>

      {/* Analytics Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Revenue Trajectory Chart */}
        <div className="lg:col-span-2 bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
          <div className="flex items-center justify-between pb-4 border-b border-zinc-100 dark:border-zinc-800">
            <div>
              <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100">
                Platform GMV Trajectory
              </h3>
              <p className="text-xs text-zinc-400 font-medium mt-0.5">
                Food sales volume and monthly dine-in order count
              </p>
            </div>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
              Past 6 Months
            </span>
          </div>

          {/* Bar / Trajectory Visualizer */}
          <div className="pt-6">
            <div className="grid grid-cols-6 gap-3 sm:gap-6 items-end h-52 pb-4">
              {trajectory.map((point) => {
                const heightPct = Math.min(100, Math.round(((point.revenue || 0) / trajectoryMax) * 100));
                return (
                  <div key={point.month} className="flex flex-col items-center gap-2 group h-full justify-end">
                    <div className="text-[10px] font-bold text-zinc-400 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                      ₹{(point.revenue / 1000).toFixed(0)}k
                    </div>
                    <div className="w-full max-w-[42px] bg-zinc-100 dark:bg-zinc-800 rounded-t-xl overflow-hidden flex flex-col justify-end h-full">
                      <div
                        className="w-full bg-gradient-to-t from-emerald-600 to-emerald-400 rounded-t-xl transition-all duration-500 group-hover:brightness-110 shadow-xs"
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <div className="text-center">
                      <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block">
                        {point.month}
                      </span>
                      <span className="text-[10px] text-zinc-400 font-medium">
                        {point.orders} ord
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Order Mix Breakdown */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-4 border-b border-zinc-100 dark:border-zinc-800">
              <div>
                <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100">Order Mix</h3>
                <p className="text-xs text-zinc-400 font-medium mt-0.5">Dine-in settlement breakdown</p>
              </div>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                {totalOrders} Total
              </span>
            </div>

            {/* Progress Bars */}
            <div className="space-y-4 pt-5">
              {orderMix.map((item) => {
                const pct = totalOrders ? Math.round((item.value / totalOrders) * 100) : 0;
                return (
                  <div key={item.label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                          {item.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-zinc-800 dark:text-zinc-100">{item.value}</span>
                        <span className="text-zinc-400 font-medium text-[11px]">({pct}%)</span>
                      </div>
                    </div>
                    <div className="h-2 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{ width: `${pct}%`, backgroundColor: item.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-5 border-t border-zinc-100 dark:border-zinc-800 text-[11px] text-zinc-400 flex items-center justify-between">
            <span>
              {topMix && totalOrders
                ? `${topMix.label} is the most common order type (${Math.round((topMix.value / totalOrders) * 100)}%)`
                : 'No orders yet'}
            </span>
          </div>
        </div>
      </div>

      {/* Platform Activity Feeds: Pending Settlements & Recent Orders */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Pending Settlements Feed */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-emerald-600" />
              <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100">
                Pending Cafe Payouts & Settlements ({pendingSettlements.length})
              </h3>
            </div>
            <Link
              to="/admin/settlements"
              className="text-xs font-semibold text-emerald-600 hover:text-emerald-700 transition-colors"
            >
              View Payouts
            </Link>
          </div>

          <div className="space-y-2.5">
            {pendingSettlements.slice(0, 4).map((settlement) => (
              <div
                key={settlement.id}
                className="p-3 rounded-xl border border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-xs shrink-0">
                    <Store className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-xs text-zinc-800 dark:text-zinc-100 truncate">
                      {settlement.cafe_name}
                    </p>
                    <span className="text-[10px] text-zinc-400">
                      Cycle: {settlement.cycle_period} • {settlement.orders_count} orders
                    </span>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p className="font-bold text-xs text-zinc-800 dark:text-zinc-100">
                    ₹{((settlement.net_payable) || 0).toLocaleString('en-IN')}
                  </p>
                  <span
                    className={cn(
                      'inline-block px-1.5 py-0.2 rounded text-[9px] font-bold mt-0.5 uppercase',
                      settlement.status === 'settled'
                        ? 'bg-emerald-50 text-emerald-700'
                        : settlement.status === 'processing'
                        ? 'bg-sky-50 text-sky-700'
                        : 'bg-amber-50 text-amber-700'
                    )}
                  >
                    {settlement.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Platform Orders & Invoices Feed */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-sky-600" />
              <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100">
                Recent Platform Invoices & Orders
              </h3>
            </div>
            <Link
              to="/admin/orders"
              className="text-xs font-semibold text-sky-600 hover:text-sky-700 transition-colors"
            >
              All Invoices
            </Link>
          </div>

          <div className="space-y-2.5">
            {orders.slice(0, 4).map((order) => (
              <div
                key={order.id}
                className="p-3 rounded-xl border border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-zinc-800 text-white flex items-center justify-center font-bold text-xs shrink-0">
                    T{order.table_number || '?'}
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-xs text-zinc-800 dark:text-zinc-100 truncate">
                      {order.order_no || 'ORD'} • {order.customer_name || 'Guest'} ({order.cafe_name || 'Cafe'})
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate">{order.items_summary || ''}</p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p className="font-bold text-xs text-zinc-800 dark:text-zinc-100">
                    ₹{((order.total_amount) || 0).toFixed(2)}
                  </p>
                  <span
                    className={cn(
                      'inline-block px-1.5 py-0.2 rounded text-[9px] font-bold mt-0.5 uppercase',
                      order.payment_status === 'paid'
                        ? 'bg-emerald-50 text-emerald-700'
                        : order.payment_status === 'submitted'
                        ? 'bg-sky-50 text-sky-700'
                        : 'bg-amber-50 text-amber-700'
                    )}
                  >
                    {order.payment_status || 'pending'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* New Cafe Joining Requests Widget */}
      {pendingRestaurants.length > 0 && (
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Store className="w-4 h-4 text-orange-500" />
              <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100">
                New Cafe Joining Requests ({pendingRestaurants.length})
              </h3>
            </div>
            <Link
              to="/admin/joining-requests"
              className="text-xs font-semibold text-orange-600 hover:text-orange-700 transition-colors"
            >
              Review All Applications
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {pendingRestaurants.map((cafe) => (
              <div
                key={cafe.id}
                className="p-4 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/30 flex items-center justify-between gap-3"
              >
                <div>
                  <h4 className="font-bold text-xs text-zinc-800 dark:text-zinc-100">
                    {cafe.name || 'Unnamed Cafe'}
                  </h4>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    {cafe.owner_name || 'Owner'} • {cafe.city || 'India'}
                  </p>
                  <div className="flex items-center gap-2 mt-2">
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200/60 dark:bg-amber-950/40 dark:text-amber-300">
                      Plan: {(cafe.plan || 'Free').toUpperCase()}
                    </span>
                    <span className="text-[10px] text-zinc-400">{cafe.tables_count || 0} Tables</span>
                  </div>
                </div>

                <button
                  onClick={() => handleApprove(cafe.id)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                >
                  Approve Cafe
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminDashboardView;
