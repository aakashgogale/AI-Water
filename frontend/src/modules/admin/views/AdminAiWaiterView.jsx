import React, { useState, useEffect } from 'react';
import {
  Bot,
  Sparkles,
  TrendingUp,
  MessageSquare,
  CheckCircle2,
  Clock,
  RefreshCw,
  Zap,
  Sliders,
  DollarSign,
  Store,
  Layers,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { adminService } from '../services/adminService';

export function AdminAiWaiterView() {
  const [logs, setLogs] = useState(() => adminService.getAiLogsSync());
  const [summary, setSummary] = useState(null);
  const [aiSettings, setAiSettings] = useState(() => adminService.getSettingsSync());
  const [loading, setLoading] = useState(false);

  const loadData = async (manual = false) => {
    if (manual) setLoading(true);
    const [data, stats, platform] = await Promise.all([
      adminService.getAiLogs(),
      adminService.getAiSummary(),
      adminService.getSettings(),
    ]);
    setLogs(data);
    setSummary(stats);
    setAiSettings(platform);
    if (manual) setLoading(false);
  };

  useEffect(() => {
    loadData(false);
  }, []);

  const stats = summary || { chats: 0, converted: 0, conversion_pct: 0, upsell_revenue: 0, avg_latency_ms: 0 };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
            Conversational AI & Recommendation Telemetry
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            AI Waiter Analytics & Conversation Intelligence
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Audit diner conversations with the digital AI Waiter, the items it added to carts, and the orders it converted.
          </p>
        </div>

        <button
          onClick={() => loadData(true)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer w-fit"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Stream
        </button>
      </div>

      {/* KPI Stats Strip (Eatiefy Pastel Palette) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-[#F0F7FF] dark:bg-sky-950/25 border border-[#DCEAFC] dark:border-sky-800/40 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-[#1F5396] dark:text-sky-400">AI Chats</span>
          <p className="text-xl sm:text-2xl font-extrabold text-zinc-900 dark:text-zinc-100 mt-0.5">{stats.chats.toLocaleString('en-IN')}</p>
          <span className="text-[10px] text-zinc-500 font-medium">Conversations with the AI waiter</span>
        </div>
        <div className="p-4 rounded-2xl bg-[#EEFBF4] dark:bg-emerald-950/25 border border-[#D2F4E3] dark:border-emerald-800/40 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-[#22563F] dark:text-emerald-400">AI Order Value</span>
          <p className="text-xl sm:text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">₹{stats.upsell_revenue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</p>
          <span className="text-[10px] text-emerald-700/80 dark:text-emerald-300 font-semibold">Value of orders converted by the AI waiter</span>
        </div>
        <div className="p-4 rounded-2xl bg-[#F7F4FE] dark:bg-purple-950/25 border border-[#E9DFFD] dark:border-purple-800/40 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-[#553894] dark:text-purple-400">Cart Conversion</span>
          <p className="text-xl sm:text-2xl font-extrabold text-purple-600 dark:text-purple-400 mt-0.5">{stats.conversion_pct}%</p>
          <span className="text-[10px] text-purple-700/80 dark:text-purple-300 font-semibold">{stats.converted} of {stats.chats} chats ended in an order</span>
        </div>
        <div className="p-4 rounded-2xl bg-[#FEF9EE] dark:bg-amber-950/25 border border-[#FDE8C7] dark:border-amber-800/40 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-[#7C5317] dark:text-amber-400">Avg AI Latency</span>
          <p className="text-xl sm:text-2xl font-extrabold text-zinc-900 dark:text-zinc-100 mt-0.5 flex items-center gap-1">
            {stats.avg_latency_ms}ms <Zap className="w-4 h-4 text-amber-500 fill-amber-500" />
          </p>
          <span className="text-[10px] text-zinc-500 font-medium">Average full-reply time</span>
        </div>
      </div>

      {/* Main Grid: AI Logs & Engine Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Live Conversations Stream */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100 flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-emerald-500" />
              Live Diner AI Conversation Feed
            </h3>
            <span className="text-xs text-zinc-400 font-medium">Most recent first</span>
          </div>

          <div className="space-y-3">
            {logs.length === 0 && (
              <div className="p-8 text-center text-zinc-400 text-xs bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl">
                No AI waiter conversations recorded yet.
              </div>
            )}
            {logs.map((log) => (
              <div
                key={log.id}
                className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-5 shadow-xs space-y-3 hover:border-zinc-300 dark:hover:border-zinc-700 transition-all"
              >
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg bg-zinc-800 text-white font-bold text-xs flex items-center justify-center">
                      T{log.table_number}
                    </span>
                    <div>
                      <span className="font-bold text-zinc-800 dark:text-zinc-100">
                        {log.cafe_name} • Table {log.table_number}
                      </span>
                      <span className="text-[10px] text-zinc-400 block">{log.timestamp}</span>
                    </div>
                  </div>

                  {log.converted_to_order ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <CheckCircle2 className="w-3 h-3" />
                      ORDERED (₹{log.upsell_amount})
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-500">
                      INQUIRY ONLY
                    </span>
                  )}
                </div>

                {/* Diner Query */}
                <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 text-xs">
                  <p className="text-[10px] uppercase font-bold text-zinc-400 mb-0.5">Diner Asked:</p>
                  <p className="font-semibold text-zinc-800 dark:text-zinc-200 italic">"{log.customer_query}"</p>
                </div>

                {/* AI Waiter Response */}
                <div className="p-3.5 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/60 dark:border-emerald-800/40 text-xs space-y-2">
                  <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-bold text-[11px]">
                    <Bot className="w-3.5 h-3.5" />
                    <span>AI Waiter Response:</span>
                  </div>
                  <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">{log.ai_response}</p>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {(log.items_recommended || []).map((item, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-emerald-300 dark:border-emerald-700 font-bold text-[10px] text-emerald-700 dark:text-emerald-300"
                      >
                        Added to cart: {item}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right Col: current AI controls (edited in Platform Settings) */}
        <div className="space-y-4">
          <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-purple-500" />
            AI Waiter Controls
          </h3>

          <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-5 shadow-xs space-y-3 text-xs">
            {[
              ['AI waiter on customer menus', aiSettings.ai_waiter_enabled],
              ['Upsell suggestions', aiSettings.ai_upsell_enabled],
            ].map(([label, on]) => (
              <div key={label} className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800">
                <span className="font-semibold text-zinc-700 dark:text-zinc-200">{label}</span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    on ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-zinc-100 text-zinc-500 border border-zinc-200'
                  }`}
                >
                  {on ? 'Enabled' : 'Disabled'}
                </span>
              </div>
            ))}
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Cafe owners also choose their own upsell level in their settings. Platform-wide switches are changed in
              Platform Settings.
            </p>
            <Link
              to="/admin/settings"
              className="block w-full text-center py-2.5 rounded-xl font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 transition-colors shadow-xs"
            >
              Open Platform Settings
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminAiWaiterView;

