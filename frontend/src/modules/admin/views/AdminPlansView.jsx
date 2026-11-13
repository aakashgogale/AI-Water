import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Check,
  Sparkles,
  CreditCard,
  Building,
  Store,
  DollarSign,
  Layers,
  ArrowUpRight,
  RefreshCw,
  Edit2,
  X,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { errorMessage, panelFetch } from '@/modules/restaurant/api/client';

export function AdminPlansView() {
  const [plans, setPlans] = useState(() => adminService.getPlansSync());
  const [restaurants, setRestaurants] = useState(() => adminService.getRestaurantsSync());
  const [loading, setLoading] = useState(false);
  const [actionNotice, setActionNotice] = useState('');
  const [editingPlan, setEditingPlan] = useState(null);
  const [features, setFeatures] = useState([]);

  // What a plan can include (from the server), for the cards and the editor.
  useEffect(() => {
    panelFetch('/v1/admin/plans/features', { noMock: true, admin: true }).then(setFeatures).catch(() => {});
  }, []);

  const loadData = async (manual = false) => {
    if (manual) setLoading(true);
    const [pData, rData] = await Promise.all([
      adminService.getPlans(),
      adminService.getRestaurants(),
    ]);
    setPlans(pData);
    setRestaurants(rData);
    if (manual) setLoading(false);
  };

  useEffect(() => {
    loadData(false);
  }, []);

  const handleUpdatePlan = async (e) => {
    e.preventDefault();
    if (!editingPlan) return;
    try {
      const updated = await adminService.updatePlan(editingPlan.id, {
        price_monthly: parseFloat(editingPlan.price_monthly) || 0,
        commission_rate: parseFloat(editingPlan.commission_rate),
        max_tables: parseInt(editingPlan.max_tables, 10),
        entitlements: Object.fromEntries(
          features.filter((f) => f.key !== 'max_tables').map((f) => [
            f.key,
            f.type === 'bool' ? Boolean(editingPlan.entitlements?.[f.key]) : parseInt(editingPlan.entitlements?.[f.key], 10) || 0,
          ])
        ),
      });
      setPlans((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setEditingPlan(null);
      showNotice(`Updated ${updated.name} pricing & limits!`);
    } catch (err) {
      showNotice(errorMessage(err));
    }
  };

  const feeFor = (planKey) => plans.find((p) => p.key === planKey)?.price_monthly ?? 0;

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
            SaaS Monetization & Subscriptions
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            SaaS Plans & Tenant Subscriptions
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Manage multi-tier recurring SaaS billing, table capacity limits, AI Waiter access, and platform commission rates.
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

      {/* Pricing Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {plans.map((plan) => (
          <div
            key={plan.id}
            className={`bg-white dark:bg-zinc-900 border rounded-3xl p-6 shadow-xs flex flex-col justify-between space-y-5 transition-all ${
              plan.id === 'plan_pro'
                ? 'border-emerald-500/80 ring-1 ring-emerald-500/30'
                : 'border-zinc-200/90 dark:border-zinc-800'
            }`}
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                  {plan.badge}
                </span>
                <button
                  onClick={() => setEditingPlan(plan)}
                  className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  title="Edit Plan"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <h3 className="text-lg font-bold text-zinc-800 dark:text-zinc-100 mt-3">
                {plan.name}
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">{plan.tagline}</p>

              <div className="mt-4 pt-4 border-t border-zinc-100 dark:border-zinc-800 flex items-baseline gap-1">
                <span className="text-2xl font-bold text-zinc-800 dark:text-zinc-100">
                  ₹{(plan.price_monthly || 0).toLocaleString('en-IN')}
                </span>
                <span className="text-xs text-zinc-400 font-medium">/ month</span>
              </div>

              {/* Core Limits */}
              <div className="mt-4 p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-100 dark:border-zinc-800 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-[10px] text-zinc-400 font-bold uppercase block">Max Tables</span>
                  <span className="font-bold text-zinc-800 dark:text-zinc-200">{plan.max_tables} Tables</span>
                </div>
                <div>
                  <span className="text-[10px] text-zinc-400 font-bold uppercase block">Take-Rate Cut</span>
                  <span className="font-bold text-emerald-600">{plan.commission_rate}% Commission</span>
                </div>
              </div>

              {/* What the plan unlocks (enforced by the server) */}
              {features.length > 0 && plan.entitlements && (
                <div className="mt-3 space-y-1 text-xs">
                  {features.filter((f) => f.key !== 'max_tables').map((f) => {
                    const v = plan.entitlements[f.key];
                    const on = f.type === 'bool' ? Boolean(v) : true;
                    return (
                      <div key={f.key} className={`flex items-center gap-2 ${on ? 'text-zinc-700 dark:text-zinc-200' : 'text-zinc-400 line-through'}`}>
                        {on ? <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : <X className="w-3.5 h-3.5 shrink-0" />}
                        <span>{f.type === 'int' ? `${f.label}: ${v ? Number(v).toLocaleString('en-IN') : 'no limit'}` : f.label}</span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Features List */}
              <div className="space-y-2 mt-4 text-xs">
                {(plan.features || []).map((feat, idx) => (
                  <div key={idx} className="flex items-center gap-2 text-zinc-600 dark:text-zinc-300">
                    <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span>{feat}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-xs">
              <span className="text-zinc-400 font-medium">
                Active Tenants: <strong className="text-zinc-800 dark:text-zinc-200">{plan.cafes_count} Cafes</strong>
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Tenancy Subscription Distribution Table */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-4">
        <div>
          <h3 className="text-sm font-bold text-zinc-800 dark:text-zinc-100">
            Tenant Billing & Renewal Status
          </h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            Active SaaS tier and monthly subscription fee for each partner cafe.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200/90 dark:border-zinc-800 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-3">Restaurant</th>
                <th className="px-4 py-3">Owner Contact</th>
                <th className="px-4 py-3">Assigned Plan</th>
                <th className="px-4 py-3">Monthly Fee</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
              {restaurants.map((r) => (
                <tr key={r.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40">
                  <td className="px-4 py-3.5 font-bold text-zinc-800 dark:text-zinc-100">{r.name}</td>
                  <td className="px-4 py-3.5 text-zinc-500">{r.owner_name} ({r.phone})</td>
                  <td className="px-4 py-3.5">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200">
                      {r.plan}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 font-bold text-zinc-800 dark:text-zinc-100">
                    {feeFor(r.plan) ? `₹${feeFor(r.plan).toLocaleString('en-IN')}/mo` : '₹0 (Free)'}
                  </td>
                  <td className="px-4 py-3.5">
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                        r.status === 'approved'
                          ? 'text-emerald-600 bg-emerald-50'
                          : r.status === 'pending_approval' || r.status === 'pending'
                          ? 'text-amber-600 bg-amber-50'
                          : 'text-rose-600 bg-rose-50'
                      }`}
                    >
                      {(r.status || 'unknown').replace('_', ' ')}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Plan Modal */}
      {editingPlan && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl animate-in zoom-in-95 duration-150 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <h3 className="text-base font-bold text-zinc-800 dark:text-zinc-100">
                Edit {editingPlan.name}
              </h3>
              <button onClick={() => setEditingPlan(null)} className="p-1 rounded-lg text-zinc-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdatePlan} className="space-y-4">
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                  Monthly Subscription Fee (₹)
                </label>
                <input
                  type="number"
                  value={editingPlan.price_monthly}
                  onChange={(e) => setEditingPlan({ ...editingPlan, price_monthly: e.target.value })}
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                  Platform Commission Rate (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={editingPlan.commission_rate}
                  onChange={(e) => setEditingPlan({ ...editingPlan, commission_rate: e.target.value })}
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                  Max QR Tables Limit
                </label>
                <input
                  type="number"
                  value={editingPlan.max_tables}
                  onChange={(e) => setEditingPlan({ ...editingPlan, max_tables: e.target.value })}
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100"
                />
              </div>

              {features.length > 0 && (
                <div className="space-y-2 rounded-2xl border border-zinc-200 p-3 dark:border-zinc-700">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">What this plan includes</p>
                  <p className="text-[11px] text-zinc-400">Applies to every restaurant on this plan at once. Numbers: 0 means no limit.</p>
                  {features.filter((f) => f.key !== 'max_tables').map((f) => (
                    <label key={f.key} className="flex items-center justify-between gap-3 text-xs text-zinc-700 dark:text-zinc-200">
                      <span>{f.label}</span>
                      {f.type === 'bool' ? (
                        <input type="checkbox" checked={Boolean(editingPlan.entitlements?.[f.key])}
                          onChange={(e) => setEditingPlan({ ...editingPlan, entitlements: { ...editingPlan.entitlements, [f.key]: e.target.checked } })} />
                      ) : (
                        <input type="number" min="0" value={editingPlan.entitlements?.[f.key] ?? 0}
                          onChange={(e) => setEditingPlan({ ...editingPlan, entitlements: { ...editingPlan.entitlements, [f.key]: e.target.value } })}
                          className="w-24 px-2 py-1 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-right" />
                      )}
                    </label>
                  ))}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setEditingPlan(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-500 hover:bg-zinc-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900"
                >
                  Save Tier Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminPlansView;

