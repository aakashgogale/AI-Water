import React, { useState, useEffect } from 'react';
import {
  Store,
  Search,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ArrowUpRight,
  Shield,
  Filter,
  RefreshCw,
  Phone,
  Mail,
  MapPin,
  Sparkles,
} from 'lucide-react';
import { adminService } from '../services/adminService';

export function AdminRestaurantsView() {
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState('all');
  const [actionNotice, setActionNotice] = useState('');

  const loadData = async () => {
    setLoading(true);
    const data = await adminService.getRestaurants();
    setRestaurants(data);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleToggleStatus = async (cafeId, currentStatus) => {
    const updated = await adminService.toggleRestaurantStatus(cafeId, !currentStatus);
    setRestaurants((prev) =>
      prev.map((r) => (r.id === cafeId ? { ...r, platform_is_active: updated.platform_is_active } : r))
    );
    showNotice(`Restaurant ${updated.name} is now ${updated.platform_is_active ? 'Active' : 'Suspended'}`);
  };

  const handlePlanChange = async (cafeId, newPlan) => {
    const updated = await adminService.updateRestaurantPlan(cafeId, newPlan);
    setRestaurants((prev) =>
      prev.map((r) => (r.id === cafeId ? { ...r, plan: updated.plan } : r))
    );
    showNotice(`Updated plan to ${newPlan.toUpperCase()}`);
  };

  const handleApprove = async (cafeId, name) => {
    await adminService.approveRestaurant(cafeId);
    setRestaurants((prev) =>
      prev.map((r) => (r.id === cafeId ? { ...r, status: 'approved', platform_is_active: true } : r))
    );
    showNotice(`Approved ${name} successfully!`);
  };

  const showNotice = (msg) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(''), 3000);
  };

  const filtered = restaurants.filter((r) => {
    const matchesSearch =
      r.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.city.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.owner_name.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesStatus =
      statusFilter === 'all'
        ? true
        : statusFilter === 'active'
        ? r.platform_is_active
        : statusFilter === 'suspended'
        ? !r.platform_is_active
        : statusFilter === 'pending'
        ? r.status === 'pending_approval'
        : true;

    const matchesPlan = planFilter === 'all' ? true : r.plan === planFilter;

    return matchesSearch && matchesStatus && matchesPlan;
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
            Restaurant Operations
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            Partner Restaurants
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Manage partner cafes, subscription plans, platform commissions, and operational status.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Filters & Search Toolbar */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 p-4 rounded-2xl shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by cafe name, owner, or city..."
            className="w-full pl-9 pr-4 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
          />
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 rounded-xl px-2.5 py-1.5 text-xs">
            <Filter className="w-3.5 h-3.5 text-zinc-400" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-transparent text-xs font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer"
            >
              <option value="all">All Status</option>
              <option value="active">Active Only</option>
              <option value="suspended">Suspended</option>
              <option value="pending">Pending Approval</option>
            </select>
          </div>

          <div className="flex items-center gap-1 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 rounded-xl px-2.5 py-1.5 text-xs">
            <Shield className="w-3.5 h-3.5 text-zinc-400" />
            <select
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="bg-transparent text-xs font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer"
            >
              <option value="all">All Plans</option>
              <option value="free">Free</option>
              <option value="pro">Pro</option>
              <option value="enterprise">Enterprise</option>
            </select>
          </div>
        </div>
      </div>

      {/* Restaurant List / Table */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200/90 dark:border-zinc-800 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-5 py-3.5">Restaurant</th>
                <th className="px-5 py-3.5">Owner & Contact</th>
                <th className="px-5 py-3.5">Plan</th>
                <th className="px-5 py-3.5">Orders / GMV</th>
                <th className="px-5 py-3.5">Commission</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
              {filtered.map((cafe) => {
                const isPending = cafe.status === 'pending_approval';
                return (
                  <tr
                    key={cafe.id}
                    className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40 transition-colors"
                  >
                    {/* Restaurant Info */}
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-600 border border-amber-500/20 flex items-center justify-center font-bold text-xs shrink-0">
                          {cafe.name.substring(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <p className="font-bold text-zinc-800 dark:text-zinc-100 leading-tight">
                            {cafe.name}
                          </p>
                          <div className="flex items-center gap-1 text-[11px] text-zinc-400 mt-0.5">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span className="truncate max-w-[140px]">{cafe.city}</span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Owner */}
                    <td className="px-5 py-4">
                      <div>
                        <p className="font-medium text-zinc-700 dark:text-zinc-300">
                          {cafe.owner_name}
                        </p>
                        <p className="text-[11px] text-zinc-400">{cafe.phone}</p>
                      </div>
                    </td>

                    {/* Plan */}
                    <td className="px-5 py-4">
                      <select
                        value={cafe.plan}
                        onChange={(e) => handlePlanChange(cafe.id, e.target.value)}
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border cursor-pointer focus:outline-none ${
                          cafe.plan === 'enterprise'
                            ? 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800'
                            : cafe.plan === 'pro'
                            ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800'
                            : 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
                        }`}
                      >
                        <option value="free">FREE</option>
                        <option value="pro">PRO</option>
                        <option value="enterprise">ENTERPRISE</option>
                      </select>
                    </td>

                    {/* Orders & GMV */}
                    <td className="px-5 py-4">
                      <div>
                        <p className="font-bold text-zinc-800 dark:text-zinc-200">
                          ₹{cafe.total_gmv.toLocaleString('en-IN')}
                        </p>
                        <p className="text-[11px] text-zinc-400">{cafe.total_orders} orders</p>
                      </div>
                    </td>

                    {/* Commission */}
                    <td className="px-5 py-4">
                      <span className="inline-block px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 font-mono text-[11px] font-bold text-zinc-600 dark:text-zinc-300">
                        {cafe.commission_rate}%
                      </span>
                    </td>

                    {/* Status Badge */}
                    <td className="px-5 py-4">
                      {isPending ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/30 dark:text-amber-400 dark:border-amber-800">
                          <AlertCircle className="w-3 h-3" />
                          Pending Review
                        </span>
                      ) : cafe.platform_is_active ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-800">
                          <CheckCircle2 className="w-3 h-3" />
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/30 dark:text-rose-400 dark:border-rose-800">
                          <XCircle className="w-3 h-3" />
                          Suspended
                        </span>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="px-5 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {isPending ? (
                          <button
                            onClick={() => handleApprove(cafe.id, cafe.name)}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors cursor-pointer"
                          >
                            Approve
                          </button>
                        ) : (
                          <button
                            onClick={() => handleToggleStatus(cafe.id, cafe.platform_is_active)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                              cafe.platform_is_active
                                ? 'bg-white hover:bg-rose-50 text-rose-600 border-rose-200 dark:bg-zinc-900 dark:hover:bg-rose-950/30 dark:border-rose-800'
                                : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400'
                            }`}
                          >
                            {cafe.platform_is_active ? 'Suspend' : 'Activate'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {filtered.length === 0 && (
            <div className="p-8 text-center text-zinc-400 text-xs">
              No restaurants matching your search or filter.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default AdminRestaurantsView;

