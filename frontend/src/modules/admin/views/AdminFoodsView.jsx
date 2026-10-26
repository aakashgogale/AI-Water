import React, { useState, useEffect } from 'react';
import {
  UtensilsCrossed,
  Search,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Filter,
  RefreshCw,
  Sparkles,
  Plus,
  Trash2,
} from 'lucide-react';
import { adminService } from '../services/adminService';

export function AdminFoodsView() {
  const [foods, setFoods] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [actionNotice, setActionNotice] = useState('');

  const loadData = async () => {
    setLoading(true);
    const data = await adminService.getFoods();
    setFoods(data);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleToggleAvailability = async (foodId) => {
    const updated = await adminService.toggleFoodAvailability(foodId);
    setFoods((prev) =>
      prev.map((f) => (f.id === foodId ? { ...f, is_available: updated.is_available } : f))
    );
    showNotice(`${updated.name} is now ${updated.is_available ? 'Available' : 'Unavailable'}`);
  };

  const handleApproveFood = async (foodId) => {
    const updated = await adminService.approveFood(foodId);
    setFoods((prev) =>
      prev.map((f) => (f.id === foodId ? { ...f, status: 'approved' } : f))
    );
    showNotice(`Approved ${updated.name} for platform-wide ordering!`);
  };

  const handleDeleteFood = async (foodId, name) => {
    if (!window.confirm(`Delete ${name} from catalog?`)) return;
    await adminService.deleteFood(foodId);
    setFoods((prev) => prev.filter((f) => f.id !== foodId));
    showNotice(`Deleted ${name}`);
  };

  const showNotice = (msg) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(''), 3000);
  };

  const categories = ['all', ...Array.from(new Set(foods.map((f) => f.category)))];

  const filtered = foods.filter((f) => {
    const matchesSearch =
      f.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      f.cafe_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      f.category.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesCategory = categoryFilter === 'all' || f.category === categoryFilter;

    const matchesStatus =
      statusFilter === 'all'
        ? true
        : statusFilter === 'approved'
        ? f.status === 'approved'
        : f.status === 'pending_approval';

    return matchesSearch && matchesCategory && matchesStatus;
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
            Menu Operations
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            Food Catalog & Approvals
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Oversee all menu items submitted by cafes, approve new recipes, and manage item availability.
          </p>
        </div>

        <button
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer w-fit"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 p-4 rounded-2xl shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search items, restaurants, or categories..."
            className="w-full pl-9 pr-4 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
          />
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 rounded-xl px-2.5 py-1.5 text-xs">
            <Filter className="w-3.5 h-3.5 text-zinc-400" />
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="bg-transparent text-xs font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer"
            >
              <option value="all">All Categories</option>
              {categories
                .filter((c) => c !== 'all')
                .map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
            </select>
          </div>

          <div className="flex items-center gap-1 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 rounded-xl px-2.5 py-1.5 text-xs">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-transparent text-xs font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer"
            >
              <option value="all">All Items</option>
              <option value="approved">Approved</option>
              <option value="pending">Pending Approval</option>
            </select>
          </div>
        </div>
      </div>

      {/* Foods Grid / Table */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200/90 dark:border-zinc-800 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-5 py-3.5">Food Item</th>
                <th className="px-5 py-3.5">Restaurant</th>
                <th className="px-5 py-3.5">Category</th>
                <th className="px-5 py-3.5">Price</th>
                <th className="px-5 py-3.5">Orders</th>
                <th className="px-5 py-3.5">Approval</th>
                <th className="px-5 py-3.5">Stock</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
              {filtered.map((food) => {
                const isPending = food.status === 'pending_approval';
                return (
                  <tr
                    key={food.id}
                    className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40 transition-colors"
                  >
                    {/* Item */}
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <img
                          src={food.image_url}
                          alt={food.name}
                          className="w-10 h-10 rounded-xl object-cover border border-zinc-200 dark:border-zinc-700 shrink-0"
                          onError={(e) => {
                            e.target.style.display = 'none';
                          }}
                        />
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                food.is_veg ? 'bg-emerald-500' : 'bg-rose-500'
                              }`}
                            />
                            <p className="font-bold text-zinc-800 dark:text-zinc-100 leading-tight">
                              {food.name}
                            </p>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Restaurant */}
                    <td className="px-5 py-3.5">
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        {food.cafe_name}
                      </span>
                    </td>

                    {/* Category */}
                    <td className="px-5 py-3.5">
                      <span className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
                        {food.category}
                      </span>
                    </td>

                    {/* Price */}
                    <td className="px-5 py-3.5">
                      <span className="font-bold text-zinc-800 dark:text-zinc-200">
                        ₹{food.price.toFixed(2)}
                      </span>
                    </td>

                    {/* Orders count */}
                    <td className="px-5 py-3.5">
                      <span className="text-zinc-500 font-medium">{food.orders_count} sold</span>
                    </td>

                    {/* Approval */}
                    <td className="px-5 py-3.5">
                      {isPending ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                          <AlertCircle className="w-3 h-3" />
                          Pending Review
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
                          <CheckCircle2 className="w-3 h-3" />
                          Approved
                        </span>
                      )}
                    </td>

                    {/* Stock Toggle */}
                    <td className="px-5 py-3.5">
                      <button
                        onClick={() => handleToggleAvailability(food.id)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                          food.is_available
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400'
                            : 'bg-zinc-100 text-zinc-500 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400'
                        }`}
                      >
                        {food.is_available ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        {food.is_available ? 'Available' : 'Sold Out'}
                      </button>
                    </td>

                    {/* Actions */}
                    <td className="px-5 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {isPending && (
                          <button
                            onClick={() => handleApproveFood(food.id)}
                            className="px-3 py-1 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors cursor-pointer"
                          >
                            Approve
                          </button>
                        )}
                        <button
                          onClick={() => handleDeleteFood(food.id, food.name)}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                          title="Delete item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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
              No menu items found matching the selected filters.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default AdminFoodsView;

