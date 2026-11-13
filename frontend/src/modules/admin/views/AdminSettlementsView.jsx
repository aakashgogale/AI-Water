import { Link } from 'react-router-dom';
import React, { useState, useEffect } from 'react';
import {
  CreditCard,
  CheckCircle2,
  Clock,
  Download,
  Sparkles,
  RefreshCw,
  Store,
  DollarSign,
  X,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { errorMessage } from '@/modules/restaurant/api/client';

export function AdminSettlementsView() {
  const [settlements, setSettlements] = useState(() => adminService.getSettlementsSync());
  const [loading, setLoading] = useState(false);
  const [actionNotice, setActionNotice] = useState('');
  const [selectedSettlement, setSelectedSettlement] = useState(null);
  const [settleUtr, setSettleUtr] = useState('');
  const [settleError, setSettleError] = useState('');

  const loadData = async (manual = false) => {
    if (manual) setLoading(true);
    const data = await adminService.getSettlements();
    setSettlements(data);
    if (manual) setLoading(false);
  };

  useEffect(() => {
    loadData(false);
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
    link.setAttribute('download', `cafe_ai_payouts_ledger_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showNotice('Payouts ledger CSV exported successfully!');
  };

  const showNotice = (msg) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(''), 3500);
  };

  const pendingAmount = settlements
    .filter((s) => s.status === 'pending')
    .reduce((sum, s) => sum + s.net_payable, 0);

  const settledAmount = settlements
    .filter((s) => s.status === 'settled')
    .reduce((sum, s) => sum + s.net_payable, 0);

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
            Bank Transfers & Settlements
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            Cafe Payouts & Settlement Cycles
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Online diner payments that went through the platform (commission model): what was collected, the commission kept, and the
            share Razorpay Route moved to each restaurant. Payments made straight to a restaurant never appear here.{' '}
            <Link to="/admin/money-model" className="font-semibold text-zinc-700 underline-offset-2 hover:underline dark:text-zinc-300">
              Change the money model
            </Link>
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs transition-colors cursor-pointer w-fit"
          >
            <Download className="w-4 h-4" />
            Export Payouts CSV
          </button>
          <button
            onClick={() => loadData(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Stats Summary Strip (Eatiefy Pastel Palette) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="p-4 rounded-2xl bg-[#FEF9EE] dark:bg-amber-950/25 border border-[#FDE8C7] dark:border-amber-800/40 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-[#7C5317] dark:text-amber-400">Pending Cafe Payouts</span>
          <p className="text-xl sm:text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-0.5">₹{(pendingAmount || 0).toLocaleString('en-IN')}</p>
          <span className="text-[10px] text-amber-700/80 dark:text-amber-300 font-medium">Transfers Razorpay is still processing</span>
        </div>
        <div className="p-4 rounded-2xl bg-[#EEFBF4] dark:bg-emerald-950/25 border border-[#D2F4E3] dark:border-emerald-800/40 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-[#22563F] dark:text-emerald-400">Total Disbursed</span>
          <p className="text-xl sm:text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">₹{(settledAmount || 0).toLocaleString('en-IN')}</p>
          <span className="text-[10px] text-emerald-700/80 dark:text-emerald-300 font-semibold">Transferred to cafe accounts</span>
        </div>
        <div className="p-4 rounded-2xl bg-[#F0F7FF] dark:bg-sky-950/25 border border-[#DCEAFC] dark:border-sky-800/40 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-[#1F5396] dark:text-sky-400">Settlement Cycle</span>
          <p className="text-xl sm:text-2xl font-extrabold text-zinc-900 dark:text-zinc-100 mt-0.5">Monthly</p>
          <span className="text-[10px] text-zinc-500 font-medium">Split per payment by Razorpay Route</span>
        </div>
      </div>

      {/* Settlements Table */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-4">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200/90 dark:border-zinc-800 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-3">Restaurant</th>
                <th className="px-4 py-3">Billing Cycle</th>
                <th className="px-4 py-3">Gross Food Sales</th>
                <th className="px-4 py-3">Commission</th>
                <th className="px-4 py-3">Net Bank Payout</th>
                <th className="px-4 py-3">Disbursement Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
              {settlements.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-zinc-500">
                    No online payments through the platform yet. Payouts appear here once restaurants on the commission model take online
                    payments.
                  </td>
                </tr>
              )}
              {settlements.map((stl) => {
                const isSettled = stl.status === 'settled';
                const isRoute = stl.payout_method === 'razorpay_route';
                const canPayByHand = !isSettled && (!isRoute || stl.transfers_failed > 0);
                return (
                  <tr key={stl.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40">
                    <td className="px-4 py-3.5 font-bold text-zinc-800 dark:text-zinc-100">{stl.cafe_name}</td>
                    <td className="px-4 py-3.5 text-zinc-500 font-medium">
                      {stl.period}
                      <span className="block text-[10px] text-zinc-400">{stl.orders_count} online payments</span>
                    </td>
                    <td className="px-4 py-3.5 font-bold text-zinc-800 dark:text-zinc-200">
                      ₹{((stl.gross_gmv) || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3.5 text-zinc-500">
                      -₹{((stl.commission_paise) || 0).toFixed(2)}
                      <span className="block text-[10px] text-zinc-400">
                        {stl.commission_rate}%{stl.gateway_fee ? ` · Razorpay fee ₹${stl.gateway_fee.toFixed(2)}` : ''}
                      </span>
                    </td>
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
                          {stl.utr ? (
                            <p className="font-mono text-[9px] text-zinc-400 mt-0.5">{stl.utr}</p>
                          ) : (
                            isRoute && <p className="text-[9px] text-zinc-400 mt-0.5">Paid by Razorpay Route</p>
                          )}
                        </div>
                      ) : (
                        <div>
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            <Clock className="w-3 h-3" />
                            {isRoute ? 'TRANSFERRING' : 'PENDING PAYOUT'}
                          </span>
                          {isRoute && (
                            <p className={`text-[9px] mt-0.5 ${stl.transfers_failed ? 'text-rose-600 font-bold' : 'text-zinc-400'}`}>
                              {stl.transfers_processed}/{stl.orders_count} transferred{stl.transfers_failed ? ` · ${stl.transfers_failed} failed` : ''}
                            </p>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      {canPayByHand ? (
                        <button
                          onClick={() => {
                            setSelectedSettlement(stl);
                            setSettleUtr('');
                            setSettleError('');
                          }}
                          className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors cursor-pointer"
                        >
                          {isRoute ? 'Record manual payout' : 'Transfer Payout'}
                        </button>
                      ) : !isSettled ? (
                        <span className="text-[11px] text-zinc-400">Automatic</span>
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

      {/* Settle Modal */}
      {selectedSettlement && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-150 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <h3 className="text-base font-bold text-zinc-800 dark:text-zinc-100">
                Confirm Bank Payout Transfer
              </h3>
              <button onClick={() => setSelectedSettlement(null)} className="p-1 rounded-lg text-zinc-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-500">Beneficiary Cafe:</span>
                <span className="font-bold text-zinc-800 dark:text-zinc-100">{selectedSettlement.cafe_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Gross Sales:</span>
                <span>₹{((selectedSettlement.gross_gmv) || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Platform Commission ({selectedSettlement.commission_rate}%):</span>
                <span className="text-rose-500">-₹{((selectedSettlement.commission_paise) || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-zinc-200 font-bold text-sm text-emerald-600">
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
                  placeholder="e.g. UTR881928301928"
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 font-mono"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setSelectedSettlement(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-500 hover:bg-zinc-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                >
                  Confirm & Settle Payout
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminSettlementsView;

