import React, { useState, useEffect } from 'react';
import {
  Users,
  Search,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Phone,
  Mail,
  MapPin,
  Sparkles,
  ShoppingBag,
  Eye,
  X,
  Heart,
  Utensils,
  IndianRupee,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { errorMessage, panelFetch } from '@/modules/restaurant/api/client';
import { useAdminPermission } from '../services/adminSecurity';

export function AdminCustomersView() {
  const [revealed, setRevealed] = useState({}); // full numbers shown after a logged reveal
  const [customers, setCustomers] = useState(() => adminService.getCustomersSync());
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [selectedCust, setSelectedCust] = useState(null);

  const loadData = async (manual = false) => {
    if (manual) setLoading(true);
    const data = await adminService.getCustomers();
    setCustomers(data);
    if (manual) setLoading(false);
  };

  useEffect(() => {
    loadData(false);
  }, []);

  const handleToggleStatus = async (custId) => {
    try {
      const updated = await adminService.toggleCustomerStatus(custId);
      setCustomers((prev) =>
        prev.map((c) => (c.id === custId ? { ...c, status: updated.status } : c))
      );
      if (selectedCust && selectedCust.id === custId) {
        setSelectedCust((prev) => ({ ...prev, status: updated.status }));
      }
      showNotice(`Customer ${updated.name} is now ${updated.status.toUpperCase()}`);
    } catch (err) {
      showNotice(errorMessage(err));
    }
  };

  const showNotice = (msg) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(''), 3000);
  };

  const filtered = (customers || []).filter((c) => {
    if (!c) return false;
    const q = (searchQuery || '').toLowerCase().trim();
    if (!q) return true;
    return (
      (c.name && c.name.toLowerCase().includes(q)) ||
      (c.phone && c.phone.includes(q)) ||
      (c.email && c.email.toLowerCase().includes(q)) ||
      (c.city && c.city.toLowerCase().includes(q))
    );
  });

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
            Diner Directory & Profiles
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            Registered Customers
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            View diners who order from cafes on HelloTable, their order frequencies, total lifetime value, and dietary preferences.
          </p>
        </div>

        <button
          onClick={() => loadData(true)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer w-fit"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Search Toolbar */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 p-4 rounded-2xl shadow-xs">
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by customer name, phone, email, or city..."
            className="w-full pl-9 pr-4 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
          />
        </div>
      </div>

      {/* Customers Table */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200/90 dark:border-zinc-800 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-5 py-3.5">Customer</th>
                <th className="px-5 py-3.5">Contact Details</th>
                <th className="px-5 py-3.5">City</th>
                <th className="px-5 py-3.5">Tier</th>
                <th className="px-5 py-3.5">Orders</th>
                <th className="px-5 py-3.5">Lifetime Spend</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
              {filtered.map((cust) => {
                const isActive = cust.status === 'active';
                return (
                  <tr
                    key={cust.id}
                    className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40 transition-colors"
                  >
                    {/* Customer */}
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-sky-500/10 text-sky-600 border border-sky-500/20 flex items-center justify-center font-bold text-xs shrink-0">
                          {(cust.name || 'CU').substring(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <p className="font-bold text-zinc-800 dark:text-zinc-100 leading-tight">
                            {cust.name || 'Guest'}
                          </p>
                          <span className="text-[10px] text-zinc-400">
                            Last ordered {cust.last_order_at || 'Recently'}
                          </span>
                        </div>
                      </div>
                    </td>

                    {/* Contact */}
                    <td className="px-5 py-4">
                      <div>
                        <p className="font-medium text-zinc-700 dark:text-zinc-300">{cust.phone || 'N/A'}</p>
                        <p className="text-[11px] text-zinc-400">{cust.email || 'N/A'}</p>
                      </div>
                    </td>

                    {/* City */}
                    <td className="px-5 py-4">
                      <span className="text-zinc-600 dark:text-zinc-300 font-medium">{cust.city || 'N/A'}</span>
                    </td>

                    {/* Tier */}
                    <td className="px-5 py-4">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          (cust.tier || '').includes('VIP')
                            ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                            : 'bg-zinc-100 text-zinc-700 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
                        }`}
                      >
                        {cust.tier || 'Standard'}
                      </span>
                    </td>

                    {/* Orders */}
                    <td className="px-5 py-4">
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                        {cust.total_orders || 0} orders
                      </span>
                    </td>

                    {/* Spend */}
                    <td className="px-5 py-4">
                      <span className="font-bold text-zinc-800 dark:text-zinc-100">
                        ₹{((cust.total_spent) || 0).toLocaleString('en-IN')}
                      </span>
                    </td>

                    {/* Status */}
                    <td className="px-5 py-4">
                      {isActive ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800">
                          <CheckCircle2 className="w-3 h-3" />
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-zinc-100 text-zinc-500 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400">
                          <XCircle className="w-3 h-3" />
                          Inactive
                        </span>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="px-5 py-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => setSelectedCust(cust)}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                          title="View Diner Profile"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleToggleStatus(cust.id)}
                          className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
                        >
                          {isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {filtered.length === 0 && (
            <div className="p-8 text-center text-zinc-400 text-xs">
              No registered customers found matching your search.
            </div>
          )}
        </div>
      </div>

      {/* Customer Profile Inspection Modal */}
      {selectedCust && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-4 sm:p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-150 my-auto max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-sky-500/10 text-sky-600 border border-sky-500/20 flex items-center justify-center font-bold text-base">
                  {(selectedCust.name || 'CU').substring(0, 2).toUpperCase()}
                </div>
                <div>
                  <h3 className="text-base font-bold text-zinc-800 dark:text-zinc-100">
                    {selectedCust.name || 'Guest'}
                  </h3>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200">
                    {selectedCust.tier || 'Standard'}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setSelectedCust(null)}
                className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800 space-y-2">
                <div className="flex justify-between">
                  <span className="text-zinc-500">Phone Number:</span>
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200">{revealed[selectedCust.id]?.phone || selectedCust.phone || 'N/A'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">Email:</span>
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200">{revealed[selectedCust.id]?.email || selectedCust.email || 'N/A'}</span>
                </div>
                {selectedCust.masked && !revealed[selectedCust.id] && (
                  <RevealBox customerId={selectedCust.id} onRevealed={(v) => setRevealed((m) => ({ ...m, [selectedCust.id]: v }))} />
                )}
                <div className="flex justify-between">
                  <span className="text-zinc-500">City / Zone:</span>
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200">{selectedCust.city || 'N/A'}</span>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800 space-y-2">
                <div className="flex justify-between">
                  <span className="text-zinc-500">Dietary Tag:</span>
                  <span className="font-bold text-emerald-600">{selectedCust.dietary_preference || '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">Favorite Dish:</span>
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200">{selectedCust.favorite_dish || '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">Lifetime Orders:</span>
                  <span className="font-bold text-zinc-800 dark:text-zinc-100">{selectedCust.total_orders || 0} orders</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">Total Spend (LTV):</span>
                  <span className="font-bold text-emerald-600">₹{((selectedCust.total_spent) || 0).toLocaleString('en-IN')}</span>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => handleToggleStatus(selectedCust.id)}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-zinc-200 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
              >
                {selectedCust.status === 'active' ? 'Deactivate Account' : 'Activate Account'}
              </button>
              <button
                type="button"
                onClick={() => setSelectedCust(null)}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminCustomersView;


/** Shows one diner's full number after a reason is given; the reveal is written to the privacy access log. */
function RevealBox({ customerId, onRevealed }) {
  const allowed = useAdminPermission('privacy.reveal');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  if (!allowed) return <p className="text-[11px] text-zinc-500">Numbers are masked for privacy. Your role cannot reveal them.</p>;
  return (
    <form
      className="space-y-1.5 border-t border-zinc-200 pt-2 dark:border-zinc-700"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          onRevealed(await panelFetch(`/v1/admin/privacy/customers/${customerId}/reveal`, { noMock: true, admin: true, method: 'POST', body: { reason: reason.trim() } }));
        } catch (err) {
          setError(errorMessage(err));
        }
      }}
    >
      <p className="text-[11px] text-zinc-500">Masked for privacy. To see the full number, say why; it is logged and the restaurant can see it.</p>
      <div className="flex gap-2">
        <input value={reason} onChange={(e) => setReason(e.target.value)} minLength={5} maxLength={300} placeholder="e.g. Ticket T-00012: diner asked for a refund"
          className="flex-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-800" />
        <button type="submit" disabled={reason.trim().length < 5} className="rounded-lg bg-zinc-900 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900">Reveal</button>
      </div>
      {error && <p className="text-[11px] text-rose-600">{error}</p>}
    </form>
  );
}
