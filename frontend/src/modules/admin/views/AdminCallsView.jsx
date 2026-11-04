import React, { useState, useEffect } from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  Droplets,
  Receipt,
  Sparkles,
  RefreshCw,
  UserCheck,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { errorMessage } from '@/modules/restaurant/api/client';

export function AdminCallsView() {
  const [calls, setCalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionNotice, setActionNotice] = useState('');

  const loadData = async () => {
    setLoading(true);
    const data = await adminService.getTableCalls();
    setCalls(data);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleResolve = async (callId) => {
    try {
      const resolved = await adminService.resolveTableCall(callId);
      setCalls((prev) => prev.map((c) => (c.id === callId ? { ...c, ...resolved } : c)));
      showNotice('Table assistance marked as fulfilled!');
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
            Floor Operations
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            Table Service & Assistance Calls
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Real-time feed of diner calls from tables across partner cafes (Water, Bill settlement, Waiter assistance).
          </p>
        </div>

        <button
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer w-fit"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Calls
        </button>
      </div>

      {/* Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {calls.map((call) => {
          const isOpen = call.status === 'open';
          const isWater = call.reason === 'water';
          const isBill = call.reason === 'bill';

          return (
            <div
              key={call.id}
              className={`bg-white dark:bg-zinc-900 border rounded-2xl p-5 shadow-xs flex flex-col justify-between space-y-4 transition-all ${
                isOpen
                  ? 'border-amber-200 dark:border-amber-800/60 ring-1 ring-amber-500/20'
                  : 'border-zinc-200/90 dark:border-zinc-800'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-9 h-9 rounded-xl bg-zinc-800 text-white font-bold text-sm flex items-center justify-center shrink-0">
                      T{call.table_number}
                    </span>
                    <div>
                      <h3 className="font-bold text-xs text-zinc-800 dark:text-zinc-100">
                        {call.cafe_name}
                      </h3>
                      <p className="text-[11px] text-zinc-400 capitalize">
                        Table {call.table_number} • {call.reason}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      isOpen
                        ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300'
                    }`}
                  >
                    {isOpen ? 'Waiting' : 'Resolved'}
                  </span>
                </div>

                <div className="mt-3 p-3 bg-zinc-50 dark:bg-zinc-800/40 rounded-xl flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                  {isWater ? (
                    <Droplets className="w-4 h-4 text-sky-500 shrink-0" />
                  ) : isBill ? (
                    <Receipt className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : (
                    <BellRing className="w-4 h-4 text-amber-500 shrink-0" />
                  )}
                  <span className="font-medium">"{call.note}"</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-zinc-100 dark:border-zinc-800 text-xs">
                <span className="text-[10px] text-zinc-400">
                  {call.handled_by ? `Handled by ${call.handled_by}` : 'Awaiting staff'}
                </span>
                {isOpen && (
                  <button
                    onClick={() => handleResolve(call.id)}
                    className="px-3 py-1 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors cursor-pointer"
                  >
                    Mark Done
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default AdminCallsView;

