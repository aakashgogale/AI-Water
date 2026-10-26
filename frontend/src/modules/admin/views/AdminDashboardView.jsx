import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowUpRight,
  BadgePercent,
  Bike,
  CheckCircle2,
  Clock,
  CreditCard,
  DollarSign,
  FileText,
  IndianRupee,
  Layers,
  Package,
  Plus,
  Receipt,
  ShoppingBag,
  Store,
  TrendingUp,
  Truck,
  UserCheck,
  UserPlus,
  Users,
  UtensilsCrossed,
  XCircle,
  ExternalLink,
} from 'lucide-react';
import { AdminStatCard } from '../components/AdminStatCard';
import { adminService, initialAdminOverview } from '../services/adminService';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';

export function AdminDashboardView() {
  const [data, setData] = useState(initialAdminOverview);
  const [restaurants, setRestaurants] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      adminService.getOverview(),
      adminService.getRestaurants(),
      adminService.getOrders(),
    ]).then(([ov, rest, ords]) => {
      if (!mounted) return;
      setData(ov);
      setRestaurants(rest);
      setOrders(ords);
      setLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const pendingRestaurants = restaurants.filter(
    (r) => r.status === 'pending_approval' || !r.platform_is_active
  );

  const handleApprove = async (cafeId) => {
    const updated = await adminService.approveRestaurant(cafeId);
    setRestaurants((prev) => prev.map((r) => (r.id === cafeId ? updated : r)));
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
            ADMIN OVERVIEW
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-800 dark:text-zinc-100 mt-0.5">
            Operations Command
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/admin/orders"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold shadow-xs transition-colors"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Live POS Monitor</span>
          </Link>
          <Link
            to="/admin/restaurants"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs font-semibold shadow-2xs transition-colors"
          >
            <Store className="w-3.5 h-3.5" />
            <span>Manage Hubs</span>
          </Link>
        </div>
      </div>

      {/* Grid of Soft Pastel Metric Cards (Matching Eatiefy Screenshot) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Row 1 */}
        <AdminStatCard
          title="GROSS REVENUE"
          value={`₹${data.gross_revenue.toLocaleString('en-IN')}`}
          subtitle="Overall delivered order totals (GMV)"
          icon={ShoppingBag}
          variant="emerald"
        />
        <AdminStatCard
          title="COMMISSION EARNED"
          value={`₹${data.commission_earned}`}
          subtitle="Overall restaurant cut"
          icon={TrendingUp}
          variant="sky"
        />
        <AdminStatCard
          title="ORDERS PROCESSED"
          value={data.orders_processed}
          subtitle="Orders currently being processed"
          icon={Activity}
          variant="orange"
        />
        <AdminStatCard
          title="PLATFORM FEE"
          value={`₹${data.platform_fee}`}
          subtitle="Platform service fees: Overall"
          icon={CreditCard}
          variant="purple"
        />

        {/* Row 2 */}
        <AdminStatCard
          title="DELIVERY FEE"
          value={`₹${data.delivery_fee.toLocaleString('en-IN')}`}
          subtitle="Total delivery fees: Overall"
          icon={Truck}
          variant="blue"
        />
        <AdminStatCard
          title="GST"
          value={`₹${data.gst}`}
          subtitle="Total tax collected: Overall"
          icon={Receipt}
          variant="orange"
        />
        <AdminStatCard
          title="PLATFORM TOTAL"
          value={`₹${data.platform_total.toLocaleString('en-IN')}`}
          subtitle="Comm: 20 + Platform: 20 + Delivery Net: 80"
          icon={DollarSign}
          variant="emerald"
        />
        <AdminStatCard
          title="TOTAL RESTAURANTS"
          value={data.total_restaurants}
          subtitle="Approved live restaurants"
          icon={Store}
          variant="blue"
        />

        {/* Row 3 */}
        <AdminStatCard
          title="RESTAURANT REQUEST PENDING"
          value={data.restaurant_request_pending}
          subtitle="Awaiting admin approval"
          icon={UserPlus}
          variant="orange"
        />
        <AdminStatCard
          title="TOTAL DELIVERY BOY"
          value={data.total_delivery_boys}
          subtitle="Approved delivery partners"
          icon={Bike}
          variant="blue"
        />
        <AdminStatCard
          title="DELIVERY BOY REQUEST PENDING"
          value={data.delivery_boy_request_pending}
          subtitle="Awaiting verification"
          icon={Clock}
          variant="amber"
        />
        <AdminStatCard
          title="TOTAL FOODS"
          value={data.total_foods.toLocaleString('en-IN')}
          subtitle="Approved menu catalog items"
          icon={Package}
          variant="purple"
        />

        {/* Row 4 */}
        <AdminStatCard
          title="TOTAL ADDONS"
          value={data.total_addons}
          subtitle="Approved custom addon items"
          icon={Plus}
          variant="pink"
        />
        <AdminStatCard
          title="TOTAL CUSTOMERS"
          value={data.total_customers.toLocaleString('en-IN')}
          subtitle="Registered customer profiles"
          icon={Users}
          variant="sky"
        />
        <AdminStatCard
          title="TOTAL ORDERS"
          value={data.total_orders.toLocaleString('en-IN')}
          subtitle="Overall lifetime orders"
          icon={ShoppingBag}
          variant="blue"
        />
        <AdminStatCard
          title="PENDING ORDERS"
          value={data.pending_orders}
          subtitle="Orders awaiting processing"
          icon={Clock}
          variant="rose"
        />

        {/* Row 5 */}
        <AdminStatCard
          title="COMPLETED ORDERS"
          value={data.completed_orders}
          subtitle="Successfully served / delivered"
          icon={CheckCircle2}
          variant="emerald"
        />
        <AdminStatCard
          title="TOTAL CASH ORDERS"
          value={data.total_cash_orders}
          subtitle="Overall cash / counter orders"
          icon={IndianRupee}
          variant="teal"
        />
        <AdminStatCard
          title="TOTAL ONLINE ORDERS"
          value={data.total_online_orders}
          subtitle="Overall online UPI orders"
          icon={CreditCard}
          variant="blue"
        />
        <AdminStatCard
          title="TOTAL CANCELLED ORDERS"
          value={data.total_cancelled_orders}
          subtitle="Overall cancelled / expired orders"
          icon={XCircle}
          variant="rose"
        />

        {/* Row 6 */}
        <AdminStatCard
          title="DELIVERY BOY EARNING"
          value={`₹${data.delivery_boy_earning.toLocaleString('en-IN')}`}
          subtitle="Overall rider payout on orders"
          icon={Bike}
          variant="purple"
        />
        <AdminStatCard
          title="RESTAURANTS EARNING"
          value={`₹${data.restaurants_earning.toLocaleString('en-IN')}`}
          subtitle="Overall restaurant share subtotal"
          icon={Store}
          variant="emerald"
        />
        <AdminStatCard
          title="RESTAURANTS ONBOARDED"
          value={data.restaurants_onboarded}
          subtitle="Signups: 18 live · 2 pending"
          icon={UserCheck}
          variant="teal"
        />
        <AdminStatCard
          title="ONBOARDING EARNING"
          value={`₹${data.onboarding_earning.toLocaleString('en-IN')}`}
          subtitle="Onboarding fees collected"
          icon={IndianRupee}
          variant="blue"
        />
      </div>

      {/* Analytics Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Revenue Trajectory Chart */}
        <div className="lg:col-span-2 bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
          <div className="flex items-center justify-between pb-4 border-b border-zinc-100 dark:border-zinc-800">
            <div>
              <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100">
                Revenue Trajectory
              </h3>
              <p className="text-xs text-zinc-400 font-medium mt-0.5">
                Commission and gross revenue with monthly order volume
              </p>
            </div>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
              6 Months
            </span>
          </div>

          {/* Bar / Trajectory Visualizer */}
          <div className="pt-6">
            <div className="flex items-end justify-between gap-3 h-48 px-2">
              {data.revenue_trajectory.map((item) => {
                const heightPct = Math.round((item.revenue / 6000) * 100);
                return (
                  <div key={item.month} className="flex-1 flex flex-col items-center gap-2 group">
                    <div className="w-full flex items-end justify-center h-40">
                      <div
                        style={{ height: `${heightPct}%` }}
                        className="w-full max-w-[48px] bg-gradient-to-t from-emerald-500/80 to-emerald-400 rounded-t-xl group-hover:from-emerald-600 group-hover:to-emerald-500 transition-all shadow-xs relative"
                      >
                        <span className="absolute -top-7 left-1/2 -translate-x-1/2 bg-zinc-900 text-white text-[10px] font-bold px-1.5 py-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap shadow-sm">
                          ₹{item.revenue}
                        </span>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                      {item.month}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Order Mix Distribution */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div className="pb-3 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
            <div>
              <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100">
                Order Mix
              </h3>
              <p className="text-xs text-zinc-400 font-medium mt-0.5">
                Distribution by state
              </p>
            </div>
            <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300 tabular-nums">
              {data.total_orders} orders
            </span>
          </div>

          <div className="py-6 flex flex-col items-center justify-center">
            {/* Donut representation */}
            <div className="relative w-36 h-36 rounded-full border-[14px] border-emerald-500 flex items-center justify-center">
              <div className="text-center">
                <span className="text-xl font-bold text-zinc-800 dark:text-zinc-100 block tabular-nums">
                  {data.total_orders}
                </span>
                <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">
                  Total
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
            {data.order_mix.map((m) => (
              <div key={m.label} className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: m.color }} />
                  <span className="text-zinc-600 dark:text-zinc-300 font-medium">{m.label}</span>
                </div>
                <span className="font-bold text-zinc-800 dark:text-zinc-200 tabular-nums">{m.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Actionable Tables: Live Floor POS Activity & New Joining Requests */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Live Orders POS Monitor */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
          <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 mb-3">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100">
                Live Orders Across Restaurants
              </h3>
            </div>
            <Link
              to="/admin/orders"
              className="text-xs font-semibold text-zinc-500 hover:text-zinc-900 dark:hover:text-white flex items-center gap-1"
            >
              <span>View All</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {orders.slice(0, 4).map((o) => (
              <div key={o.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-zinc-700 dark:text-zinc-300">{o.order_no}</span>
                    <span className="text-[11px] text-zinc-400 font-medium">Table {o.table_number}</span>
                    <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate max-w-[140px]">
                      {o.cafe_name}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate max-w-[280px] mt-0.5">
                    {o.items_summary}
                  </p>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="font-bold text-zinc-800 dark:text-zinc-200 tabular-nums">
                    ₹{o.total_amount}
                  </span>
                  <span
                    className={cn(
                      'text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border',
                      o.order_status === 'new'
                        ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-400 dark:border-blue-800'
                        : o.order_status === 'preparing'
                        ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800'
                    )}
                  >
                    {o.order_status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* New Restaurant Joining Requests */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
          <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 mb-3">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100">
                New Joining Requests ({pendingRestaurants.length})
              </h3>
            </div>
            <Link
              to="/admin/restaurants"
              className="text-xs font-semibold text-zinc-500 hover:text-zinc-900 dark:hover:text-white flex items-center gap-1"
            >
              <span>Directory</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {pendingRestaurants.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-400">
                No pending requests. All restaurants approved!
              </div>
            ) : (
              pendingRestaurants.map((r) => (
                <div key={r.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <h4 className="font-bold text-zinc-800 dark:text-zinc-100">{r.name}</h4>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                      {r.owner_name} · {r.city}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleApprove(r.id)}
                      className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer"
                    >
                      Approve & Go Live
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminDashboardView;
