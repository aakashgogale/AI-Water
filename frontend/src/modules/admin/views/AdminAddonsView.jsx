import React, { useState, useEffect } from 'react';
import {
  Layers,
  Plus,
  Trash2,
  Sparkles,
  CheckCircle2,
  Tag,
  IndianRupee,
  X,
  RefreshCw,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { errorMessage } from '@/modules/restaurant/api/client';

export function AdminAddonsView() {
  const [addons, setAddons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionNotice, setActionNotice] = useState('');

  // Add modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [newAddon, setNewAddon] = useState({
    name: '',
    category: 'Burgers & Pizzas',
    price: '',
    is_veg: true,
  });

  const loadData = async () => {
    setLoading(true);
    const data = await adminService.getAddons();
    setAddons(data);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newAddon.name || !newAddon.price) return;
    try {
      const created = await adminService.addAddon({
        ...newAddon,
        price: parseFloat(newAddon.price) || 0,
      });
      setAddons((prev) => [created, ...prev]);
      setShowAddModal(false);
      setNewAddon({
        name: '',
        category: 'Burgers & Pizzas',
        price: '',
        is_veg: true,
      });
      showNotice(`Created add-on "${created.name}"!`);
    } catch (err) {
      showNotice(errorMessage(err));
    }
  };

  const handleDelete = async (addonId, name) => {
    if (!window.confirm(`Delete add-on "${name}"?`)) return;
    try {
      await adminService.deleteAddon(addonId);
      setAddons((prev) => prev.filter((a) => a.id !== addonId));
      showNotice(`Deleted "${name}"`);
    } catch (err) {
      showNotice(errorMessage(err));
    }
  };

  const showNotice = (msg) => {
    setActionNotice(msg);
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
            Customization Engine
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            Add-ons & Modifiers Matrix
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Configure extra toppings, cheese layers, dipping sauces, and upsell choices available across restaurant menus.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create Add-on
          </button>
          <button
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Add-ons Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {addons.map((addon) => (
          <div
            key={addon.id}
            className="p-4 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xs flex items-center justify-between group hover:border-zinc-300 dark:hover:border-zinc-700 transition-all"
          >
            <div className="flex items-center gap-3">
              <span
                className={`w-3 h-3 rounded-full shrink-0 ${
                  addon.is_veg ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
              />
              <div>
                <h3 className="font-bold text-xs text-zinc-800 dark:text-zinc-100">
                  {addon.name}
                </h3>
                <span className="text-[10px] text-zinc-400 block mt-0.5">
                  Category: {addon.category}
                </span>
                <span className="font-bold text-xs text-emerald-600 block mt-1">
                  +₹{addon.price.toFixed(2)}
                </span>
              </div>
            </div>

            <button
              onClick={() => handleDelete(addon.id, addon.name)}
              className="p-2 rounded-xl text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 opacity-0 group-hover:opacity-100 transition-all cursor-pointer"
              title="Delete add-on"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>

      {/* Create Add-on Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-150 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <h3 className="text-base font-bold text-zinc-800 dark:text-zinc-100">
                Create Menu Add-on / Modifier
              </h3>
              <button onClick={() => setShowAddModal(false)} className="p-1 rounded-lg text-zinc-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                  Add-on Title *
                </label>
                <input
                  type="text"
                  required
                  value={newAddon.name}
                  onChange={(e) => setNewAddon({ ...newAddon, name: e.target.value })}
                  placeholder="e.g. Extra Cheddar Cheese Slice"
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                  Applicable Food Category
                </label>
                <select
                  value={newAddon.category}
                  onChange={(e) => setNewAddon({ ...newAddon, category: e.target.value })}
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100"
                >
                  <option value="Burgers & Pizzas">Burgers & Pizzas</option>
                  <option value="Appetizers & Fries">Appetizers & Fries</option>
                  <option value="Beverages & Shakes">Beverages & Shakes</option>
                  <option value="Rolls & Wraps">Rolls & Wraps</option>
                  <option value="Pizzas">Pizzas (Crusts & Toppings)</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                  Add-on Price (₹) *
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  step="1"
                  value={newAddon.price}
                  onChange={(e) => setNewAddon({ ...newAddon, price: e.target.value })}
                  placeholder="e.g. 40"
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-500 hover:bg-zinc-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900"
                >
                  Save Add-on
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminAddonsView;

