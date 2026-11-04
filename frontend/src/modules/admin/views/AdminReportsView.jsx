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
  CheckCircle2,
  Clock,
  ArrowUpRight,
  ShieldCheck,
  Send,
  X,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { AdminStatCard } from '../components/AdminStatCard';
import { errorMessage } from '@/modules/restaurant/api/client';

export function AdminReportsView() {
  const [overview, setOverview] = useState(() => adminService.getOverviewSync());
  const [restaurants, setRestaurants] = useState(() => adminService.getRestaurantsSync());
  const [settlements, setSettlements] = useState(() => adminService.getSettlementsSync());
  const [loading, setLoading] = useState(false);
  const [actionNotice, setActionNotice] = useState('');

  // Settle modal state
  const [selectedSettlement, setSelectedSettlement] = useState(null);
  const [settleUtr, setSettleUtr] = useState('');
  const [settleError, setSettleError] = useState('');

  useEffect(() => {
    let mounted = true;
    async function init() {
      const [ovData, restData, stlData] = await Promise.all([
        adminService.getOverview(),
        adminService.getRestaurants(),
        adminService.getSettlements(),
      ]);
      if (!mounted) return;
      setOverview(ovData);
      setRestaurants(restData);
      setSettlements(stlData);
    }
    init();
    return () => {
      mounted = false;
    };
  }, []);

  const handleProcessSettlement = async (e) => {
    e.preventDefault();
    if (!selectedSettlement) return;
    setSettleError('');
    const utr = settleUtr.trim();
    if (!/^[A-Za-z0-9]{6,30}$/.test(utr)) {
      setSettleError('Enter the bank transfer reference (6-30 letters or digits).');
      return;
    }
    try {
      const updated = await adminService.settlePayout(selectedSettlement.id, utr);
      setSettlements((prev) => prev.map((s) => (s.id === selectedSettlement.id ? updated : s)));
      setSelectedSettlement(null);
      setSettleUtr('');
      showNotice(`Transferred ₹${updated.net_payable.toLocaleString('en-IN')} to ${updated.cafe_name} (${updated.utr})`);
    } catch (err) {
      setSettleError(errorMessage(err));
    }
  };

  const handleExportCSV = () => {
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      'Cafe,Period,Gross GMV,Commission,Net Payable,Status,UTR\n' +
      settlements
        .map(
          (s) =>
            `"${s.cafe_name}","${s.period}",${s.gross_gmv},${s.commission_paise},${s.net_payable},"${s.status}","${s.utr || 'N/A'}"`
        )
        .join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `cafe_ai_settlement_ledger_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    showNotice('Settlement ledger CSV exported successfully!');
  };

  const showNotice = (msg) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(''), 3500);
  };

  const trajectory = overview?.revenue_trajectory || [];
  const trajectoryMax = Math.max(1, ...trajectory.map((t) => t.revenue || 0));
  const topCafes = [...restaurants]
    .sort((x, y) => (y.total_gmv || 0) - (x.total_gmv || 0))
    .slice(0, 4);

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
            Platform Financial Intelligence & Payouts
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            Revenue & Cafe Settlement Ledger
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Audit partner cafe food GMV, platform commission, SaaS subscription revenues, and net bank payouts.
          </p>
        </div>

        <button
          onClick={handleExportCSV}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs transition-colors cursor-pointer w-fit"
        >
          <Download className="w-4 h-4" />
          Export Ledger CSV
        </button>
      </div>

      {/* KPI Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <AdminStatCard
          title="GROSS PLATFORM GMV"
          value={`₹${(overview?.gross_revenue ?? 0).toLocaleString('en-IN')}`}
          subtitle="Delivered diner orders across cafes"
          variant="emerald"
          icon={DollarSign}
        />
        <AdminStatCard
          title="COMMISSION EARNED"
          value={`₹${(overview?.commission_earned ?? 0).toLocaleString('en-IN')}`}
          subtitle="Commission on collected orders"
          variant="sky"
          icon={Percent}
        />
        <AdminStatCard
          title="SAAS SUBSCRIPTION"
          value={`₹${(overview?.saas_subscription_revenue ?? 0).toLocaleString('en-IN')}`}
          subtitle="Monthly Pro/Enterprise cafe fees"
          variant="purple"
          icon={Store}
        />
        <AdminStatCard
          title="RESTAURANTS NET SHARE"
          value={`₹${(overview?.restaurants_earning ?? 0).toLocaleString('en-IN')}`}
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
            {trajectory.map((t) => {
              const pct = Math.min(100, Math.round(((t.revenue || 0) / trajectoryMax) * 100));
              return (
                <div key={t.month} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-zinc-700 dark:text-zinc-300">{t.month}</span>
                    <span className="text-zinc-800 dark:text-zinc-100 font-bold">
                      ₹{(t.revenue || 0).toLocaleString('en-IN')}{' '}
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
            {topCafes.map((r) => (
              <div key={r.id} className="py-3 flex items-center justify-between first:pt-0 last:pb-0">
                <div>
                  <p className="font-bold text-xs text-zinc-800 dark:text-zinc-200 leading-tight">
                    {r.name}
                  </p>
                  <p className="text-[10px] text-zinc-400">{r.total_orders} total orders</p>
                </div>
                <div className="text-right">
                  <p className="font-bold text-xs text-emerald-600 dark:text-emerald-400">
                    ₹{((r.total_gmv ?? (r.total_revenue_paise ? r.total_revenue_paise / 100 : 0)) || 0).toLocaleString('en-IN')}
                  </p>
                  <span className="text-[10px] text-zinc-400">{r.commission_rate}% cut</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Cafe Settlements & Payouts Ledger Table */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl shadow-xs overflow-hidden space-y-3 p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100">
              Cafe Payouts & Settlement Cycles
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Monthly reconciliations of gross cafe GMV, platform commission, and net bank payouts.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200/90 dark:border-zinc-800 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-3">Cafe Branch</th>
                <th className="px-4 py-3">Billing Cycle</th>
                <th className="px-4 py-3">Gross Sales</th>
                <th className="px-4 py-3">Commission</th>
                <th className="px-4 py-3">Gateway Fee</th>
                <th className="px-4 py-3">Net Payable</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
              {settlements.map((stl) => {
                const isSettled = stl.status === 'settled';
                return (
                  <tr key={stl.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40">
                    <td className="px-4 py-3.5">
                      <span className="font-bold text-zinc-800 dark:text-zinc-100">{stl.cafe_name}</span>
                    </td>
                    <td className="px-4 py-3.5 text-zinc-500 font-medium">{stl.period}</td>
                    <td className="px-4 py-3.5 font-bold text-zinc-800 dark:text-zinc-200">
                      ₹{((stl.gross_gmv) || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3.5 text-zinc-500">-₹{((stl.commission_paise) || 0).toFixed(2)}</td>
                    <td className="px-4 py-3.5 text-zinc-500">-₹{((stl.gateway_fee) || 0).toFixed(2)}</td>
                    <td className="px-4 py-3.5 font-bold text-emerald-600 dark:text-emerald-400">
                      ₹{((stl.net_payable) || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3.5">
                      {isSettled ? (
                        <div>
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" />
                            SETTLED
                          </span>
                          {stl.utr && <p className="font-mono text-[9px] text-zinc-400 mt-0.5">{stl.utr}</p>}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                          <Clock className="w-3 h-3" />
                          PENDING
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      {!isSettled ? (
                        <button
                          onClick={() => {
                            setSelectedSettlement(stl);
                            setSettleUtr('');
                            setSettleError('');
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors cursor-pointer"
                        >
                          Transfer Payout
                        </button>
                      ) : (
                        <span className="text-[11px] text-zinc-400">{stl.payout_date}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Settle Payout Modal */}
      {selectedSettlement && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-150 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <div>
                <h3 className="text-base font-bold text-zinc-800 dark:text-zinc-100">
                  Process Cafe Payout
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Confirm net disbursement to {selectedSettlement.cafe_name}
                </p>
              </div>
              <button
                onClick={() => setSelectedSettlement(null)}
                className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-500">Gross Food GMV:</span>
                <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                  ₹{((selectedSettlement.gross_gmv) || 0).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Platform Commission ({selectedSettlement.commission_rate}%):</span>
                <span className="text-rose-500">-₹{((selectedSettlement.commission_paise) || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Payment Gateway Fee:</span>
                <span className="text-rose-500">-₹{((selectedSettlement.gateway_fee) || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-zinc-200/80 dark:border-zinc-700/80 font-bold text-sm text-emerald-600">
                <span>Net Transfer Amount:</span>
                <span>₹{((selectedSettlement.net_payable) || 0).toLocaleString('en-IN')}</span>
              </div>
            </div>

            <form onSubmit={handleProcessSettlement} className="space-y-4">
              {settleError && (
                <div className="p-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold">
                  {settleError}
                </div>
              )}
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                  Bank / IMPS / UPI Reference UTR
                </label>
                <input
                  type="text"
                  value={settleUtr}
                  required
                  onChange={(e) => setSettleUtr(e.target.value)}
                  placeholder="e.g. UTR291820491820"
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 font-mono"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedSettlement(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer"
                >
                  Confirm & Mark Paid
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminReportsView;
