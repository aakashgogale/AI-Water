import React, { useState, useEffect } from 'react';
import {
  TrendingUp,
  Download,
  Calendar,
  DollarSign,
  Store,
  CreditCard,
  Percent,
  Sparkles,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { AdminStatCard } from '../components/AdminStatCard';

export function AdminReportsView() {
  const [overview, setOverview] = useState(null);
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionNotice, setActionNotice] = useState('');

  useEffect(() => {
    async function init() {
      const [ovData, restData] = await Promise.all([
        adminService.getOverview(),
        adminService.getRestaurants(),
      ]);
      setOverview(ovData);
      setRestaurants(restData);
      setLoading(false);
    }
    init();
  }, []);

  const handleExportCSV = () => {
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      'Month,Revenue,Orders\n' +
      (overview?.revenue_trajectory || [])
        .map((r) => `${r.month},${r.revenue},${r.orders}`)
        .join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `cafe_ai_financial_report_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    setActionNotice('Financial report CSV downloaded successfully!');
    setTimeout(() => setActionNotice(''), 3000);
  };

  return (
    <div className="space-y-6">
      {/* Toast Notice */}
      {actionNotice && (
        <div className="fixed bottom-6 right-6 z-50 bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2 text-xs font-semibold animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Sparkles className="w-4 h-4 text-emerald-400" />
          <span>{actionNotice}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
            Platform Financial Intelligence
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            Revenue & Commission Reports
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Audit partner cafe food GMV, 5% platform take-rates, SaaS subscription plans, and net cafe disbursements.
          </p>
        </div>

        <button
          onClick={handleExportCSV}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs transition-colors cursor-pointer w-fit"
        >
          <Download className="w-4 h-4" />
          Export CSV Report
        </button>
      </div>

      {/* KPI Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <AdminStatCard
          title="GROSS PLATFORM GMV"
          value={`₹${(overview?.gross_revenue ?? 148500).toLocaleString('en-IN')}`}
          subtitle="Delivered diner orders across cafes"
          variant="emerald"
          icon={DollarSign}
        />
        <AdminStatCard
          title="COMMISSION EARNED"
          value={`₹${(overview?.commission_earned ?? 7425).toLocaleString('en-IN')}`}
          subtitle="5% take-rate from restaurants"
          variant="sky"
          icon={Percent}
        />
        <AdminStatCard
          title="SAAS SUBSCRIPTION"
          value={`₹${(overview?.saas_subscription_revenue ?? 28900).toLocaleString('en-IN')}`}
          subtitle="Monthly Pro/Enterprise cafe fees"
          variant="purple"
          icon={Store}
        />
        <AdminStatCard
          title="RESTAURANTS NET SHARE"
          value={`₹${(overview?.restaurants_earning ?? 141075).toLocaleString('en-IN')}`}
          subtitle="Food subtotal minus platform commission"
          variant="amber"
          icon={CreditCard}
        />
      </div>

      {/* Trajectory Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Monthly Breakdown Chart & Table */}
        <div className="lg:col-span-2 bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100">
              Monthly Settlement Trajectory
            </h3>
            <span className="text-xs font-semibold text-zinc-400">Past 6 Months</span>
          </div>

          <div className="space-y-3 pt-2">
            {(overview?.revenue_trajectory || []).map((t) => {
              const maxRev = 6000;
              const pct = Math.min(100, Math.round((t.revenue / maxRev) * 100));
              return (
                <div key={t.month} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-zinc-700 dark:text-zinc-300">{t.month} 2026</span>
                    <span className="text-zinc-800 dark:text-zinc-100 font-bold">
                      ₹{t.revenue.toLocaleString('en-IN')}{' '}
                      <span className="text-[11px] text-zinc-400 font-normal">
                        ({t.orders} orders)
                      </span>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Top Performing Restaurants */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-4">
          <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100">
            Top Generating Cafes
          </h3>
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
            {restaurants.slice(0, 4).map((r) => (
              <div key={r.id} className="py-3 flex items-center justify-between first:pt-0 last:pb-0">
                <div>
                  <p className="font-bold text-xs text-zinc-800 dark:text-zinc-200 leading-tight">
                    {r.name}
                  </p>
                  <p className="text-[10px] text-zinc-400">{r.total_orders} total orders</p>
                </div>
                <div className="text-right">
                  <p className="font-bold text-xs text-emerald-600 dark:text-emerald-400">
                    ₹{r.total_gmv.toLocaleString('en-IN')}
                  </p>
                  <span className="text-[10px] text-zinc-400">{r.commission_rate}% cut</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminReportsView;

