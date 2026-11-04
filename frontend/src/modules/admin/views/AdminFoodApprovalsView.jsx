import React, { useState, useEffect } from 'react';
import {
  UtensilsCrossed,
  CheckCircle2,
  XCircle,
  Clock,
  Sparkles,
  Store,
  RefreshCw,
  Flame,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { errorMessage } from '@/modules/restaurant/api/client';

export function AdminFoodApprovalsView() {
  const [foods, setFoods] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionNotice, setActionNotice] = useState('');

  const loadData = async () => {
    setLoading(true);
    const data = await adminService.getFoods();
    setFoods(data.filter((f) => f.status === 'pending_approval'));
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleApprove = async (foodId, name) => {
    try {
      await adminService.approveFood(foodId);
      setFoods((prev) => prev.filter((f) => f.id !== foodId));
      showNotice(`Approved "${name}"! It is now live on diner QR menus.`);
    } catch (err) {
      showNotice(errorMessage(err));
    }
  };

  const handleReject = async (foodId, name) => {
    try {
      await adminService.rejectFood(foodId);
      setFoods((prev) => prev.filter((f) => f.id !== foodId));
      showNotice(`Rejected "${name}". It is hidden from diner menus.`);
    } catch (err) {
      showNotice(errorMessage(err));
    }
  };

  const showNotice = (msg) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(''), 3500);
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
            Catalog Governance
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            Recipe & Food Approvals Queue
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Review new food recipes and pricing submitted by cafe managers before publishing to customer digital menus.
          </p>
        </div>

        <button
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer w-fit"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Queue
        </button>
      </div>

      {/* Pending Items Count Banner */}
      <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/60 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center font-bold">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
              {foods.length} Recipes Awaiting Approval
            </p>
            <p className="text-[11px] text-amber-700/80 dark:text-amber-400">
              Approving a dish instantly adds it to the cafe's table ordering menu and makes it available to the AI Waiter for recommendation.
            </p>
          </div>
        </div>
      </div>

      {/* Queue Grid */}
      {foods.length === 0 ? (
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-12 text-center space-y-2">
          <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
          <h3 className="text-sm font-bold text-zinc-800 dark:text-zinc-100">All Recipes Approved</h3>
          <p className="text-xs text-zinc-400">There are no pending menu items requiring review.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {foods.map((food) => (
            <div
              key={food.id}
              className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-5 shadow-xs flex flex-col justify-between space-y-4 hover:border-zinc-300 dark:hover:border-zinc-700 transition-all"
            >
              <div>
                <div className="flex items-start gap-3.5">
                  <img
                    src={food.image_url}
                    alt={food.name}
                    className="w-16 h-16 rounded-2xl object-cover border border-zinc-200 dark:border-zinc-700 shrink-0 shadow-2xs"
                  />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          food.is_veg ? 'bg-emerald-500' : 'bg-rose-500'
                        }`}
                      />
                      <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100 leading-tight">
                        {food.name}
                      </h3>
                    </div>
                    <span className="text-[11px] font-semibold text-emerald-600 block mt-0.5">
                      {food.cafe_name} • {food.category}
                    </span>
                    <p className="text-xs text-zinc-500 mt-1 line-clamp-2">{food.description}</p>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-800 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="text-[10px] text-zinc-400 font-bold uppercase block">Price</span>
                    <span className="font-bold text-zinc-800 dark:text-zinc-100">₹{food.price.toFixed(2)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 font-bold uppercase block">Prep Time</span>
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">{food.prep_time_mins || 15} mins</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 font-bold uppercase block">Spice Level</span>
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">{food.spice_level || 'Medium'}</span>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <button
                  onClick={() => handleReject(food.id, food.name)}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                >
                  Reject
                </button>
                <button
                  onClick={() => handleApprove(food.id, food.name)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer"
                >
                  Approve & Go Live ✓
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default AdminFoodApprovalsView;

