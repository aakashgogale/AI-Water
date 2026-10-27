import React, { useState, useEffect } from 'react';
import {
  ClipboardList,
  Search,
  CheckCircle2,
  Clock,
  AlertCircle,
  CreditCard,
  Banknote,
  RefreshCw,
  Sparkles,
  ArrowRight,
  Filter,
  Eye,
  Store,
  Printer,
  Copy,
  Check,
  X,
  Phone,
  User,
  IndianRupee,
  Utensils,
  LayoutGrid,
  ListFilter,
  ChefHat,
  Bell,
  HandPlatter,
  CheckCheck,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { cn } from '@/shared/lib/cn';

export function AdminOrdersView() {
  const [orders, setOrders] = useState([]);
  const [restaurants, setRestaurants] = useState([]);
  const [tableCalls, setTableCalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState('board'); // 'board' (Kanban) or 'table' (List)

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [cafeFilter, setCafeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [actionNotice, setActionNotice] = useState('');

  // Selected Order for Receipt Inspection Modal
  const [inspectOrder, setInspectOrder] = useState(null);
  const [copiedUtr, setCopiedUtr] = useState(false);

  const loadData = async () => {
    setLoading(true);
    const [ords, rests, calls] = await Promise.all([
      adminService.getOrders(),
      adminService.getRestaurants(),
      adminService.getTableCalls(),
    ]);
    setOrders(ords);
    setRestaurants(rests);
    setTableCalls(calls);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleMarkPaid = async (orderId, utr) => {
    const updated = await adminService.markOrderPaid(orderId, utr);
    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, payment_status: 'paid', utr_number: updated.utr_number } : o))
    );
    if (inspectOrder && inspectOrder.id === orderId) {
      setInspectOrder((prev) => ({ ...prev, payment_status: 'paid', utr_number: updated.utr_number }));
    }
    showNotice(`Order ${updated.order_no} marked as PAID & verified`);
  };

  const handleUpdateStatus = async (orderId, newStatus) => {
    const updated = await adminService.updateOrderStatus(orderId, newStatus);
    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, order_status: newStatus } : o))
    );
    if (inspectOrder && inspectOrder.id === orderId) {
      setInspectOrder((prev) => ({ ...prev, order_status: newStatus }));
    }
    showNotice(`Order ${updated.order_no} updated to ${newStatus.toUpperCase()}`);
  };

  const handleResolveCall = async (callId) => {
    await adminService.resolveTableCall(callId);
    setTableCalls((prev) => prev.filter((c) => c.id !== callId));
    showNotice('Table assistance request resolved');
  };

  const handleCopyUtr = (utr) => {
    if (!utr) return;
    navigator.clipboard.writeText(utr);
    setCopiedUtr(true);
    setTimeout(() => setCopiedUtr(false), 2000);
  };

  const showNotice = (msg) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(''), 3000);
  };

  const filtered = orders.filter((o) => {
    const matchesSearch =
      o.order_no.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (o.cafe_name && o.cafe_name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (o.customer_name && o.customer_name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (o.customer_phone && o.customer_phone.includes(searchQuery)) ||
      (o.utr_number && o.utr_number.includes(searchQuery)) ||
      (o.items_summary && o.items_summary.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesCafe = cafeFilter === 'all' || o.cafe_id === cafeFilter;
    const matchesStatus = statusFilter === 'all' || o.order_status === statusFilter;
    const matchesPayment = paymentFilter === 'all' || o.payment_status === paymentFilter;

    return matchesSearch && matchesCafe && matchesStatus && matchesPayment;
  });

  const totalGMV = orders.reduce((sum, o) => sum + (o.total_amount || 0), 0);
  const activeOrdersCount = orders.filter((o) => o.order_status !== 'served' && o.order_status !== 'cancelled').length;
  const newOrdersCount = orders.filter((o) => o.order_status === 'new').length;
  const inKitchenCount = orders.filter((o) => o.order_status === 'preparing').length;
  const readyCount = orders.filter((o) => o.order_status === 'ready').length;
  const openCallsCount = tableCalls.filter((c) => c.status === 'open').length;

  // Kanban groupings
  const awaitingPaymentOrders = filtered.filter(
    (o) => o.payment_status === 'unpaid' && o.order_status === 'served'
  );
  const kanbanNewOrders = filtered.filter((o) => o.order_status === 'new');
  const kanbanKitchenOrders = filtered.filter((o) => o.order_status === 'preparing');
  const kanbanReadyOrders = filtered.filter((o) => o.order_status === 'ready');

  const getElapsedMins = (created_at) => {
    if (!created_at) return '3m';
    const diff = Math.max(1, Math.floor((Date.now() - new Date(created_at).getTime()) / 60000));
    return `${diff}m`;
  };

  return (
    <div className="space-y-5 max-w-[1700px] mx-auto">
      {/* Toast Notice */}
      {actionNotice && (
        <div className="fixed bottom-6 right-6 z-50 bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2 text-xs font-semibold animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Sparkles className="w-4 h-4 text-emerald-400" />
          <span>{actionNotice}</span>
        </div>
      )}

      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            LIVE FLOOR OVERVIEW
          </span>
          <h1 className="text-xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight mt-0.5 flex items-center gap-2.5">
            <span>Operations Command</span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-zinc-800 text-white dark:bg-zinc-700 dark:text-zinc-100 tabular-nums">
              {activeOrdersCount} Active
            </span>
          </h1>
        </div>

        {/* View Switcher & Actions */}
        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Cafe Filter */}
          <div className="flex items-center gap-1.5 bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-xl px-3 py-1.5 text-xs shadow-2xs">
            <Store className="w-3.5 h-3.5 text-zinc-400" />
            <select
              value={cafeFilter}
              onChange={(e) => setCafeFilter(e.target.value)}
              className="bg-transparent font-semibold text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer"
            >
              <option value="all">All Cafes</option>
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div className="inline-flex p-1 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 shadow-2xs">
            <button
              type="button"
              onClick={() => setViewMode('board')}
              className={cn(
                'flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer',
                viewMode === 'board'
                  ? 'bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'
              )}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Kanban Board</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={cn(
                'flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer',
                viewMode === 'table'
                  ? 'bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'
              )}
            >
              <ListFilter className="w-3.5 h-3.5" />
              <span>Table-by-Table List</span>
            </button>
          </div>

          <button
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* 4 Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Card 1: Gross Sales */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:shadow-md transition-shadow flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              GROSS SALES TODAY
            </p>
            <p className="text-2xl font-bold tracking-tight text-zinc-800 dark:text-zinc-100 mt-1 tabular-nums">
              ₹{totalGMV.toLocaleString('en-IN')}
            </p>
            <p className="text-[11px] text-zinc-500 font-medium mt-0.5">
              {orders.length} orders processed
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
        </div>

        {/* Card 2: New Orders */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:shadow-md transition-shadow flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              NEW ORDERS
            </p>
            <p className="text-2xl font-bold tracking-tight text-zinc-800 dark:text-zinc-100 mt-1 tabular-nums">
              {newOrdersCount}
            </p>
            <p className="text-[11px] text-zinc-500 font-medium mt-0.5">
              Needs kitchen prep
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <ClipboardList className="w-5 h-5" />
          </div>
        </div>

        {/* Card 3: In Kitchen */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:shadow-md transition-shadow flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              IN KITCHEN
            </p>
            <p className="text-2xl font-bold tracking-tight text-zinc-800 dark:text-zinc-100 mt-1 tabular-nums">
              {inKitchenCount}
            </p>
            <p className="text-[11px] text-zinc-500 font-medium mt-0.5">
              Avg prep: 12.4m
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <ChefHat className="w-5 h-5" />
          </div>
        </div>

        {/* Card 4: Table Requests */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:shadow-md transition-shadow flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              TABLE REQUESTS
            </p>
            <p className="text-2xl font-bold tracking-tight text-zinc-800 dark:text-zinc-100 mt-1 tabular-nums">
              {openCallsCount}
            </p>
            <p className="text-[11px] text-zinc-500 font-medium mt-0.5">
              Water & bill assistance
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-900/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Amber Alert Banner: Table Assistance Needed */}
      {openCallsCount > 0 && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-900/80 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
            <span>TABLE ASSISTANCE NEEDED ({openCallsCount})</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {tableCalls
              .filter((c) => c.status === 'open')
              .map((call) => (
                <div
                  key={call.id}
                  className="flex items-center justify-between gap-3 bg-white dark:bg-zinc-900 border border-amber-200/80 dark:border-zinc-800 rounded-xl p-2.5 text-xs shadow-2xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-zinc-800 text-white font-bold text-xs flex items-center justify-center shrink-0">
                      T{call.table_number}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-zinc-800 dark:text-zinc-200 truncate">
                        {call.reason === 'water' && 'Water bottle requested'}
                        {call.reason === 'bill' && 'Wants the bill'}
                        {call.reason === 'waiter' && 'Waiter assistance'}
                        {call.note && <span className="text-zinc-400 italic"> “{call.note}”</span>}
                      </p>
                      <p className="text-[10px] text-zinc-400">
                        {call.cafe_name} • 2m ago
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => showNotice(`Staff notified for Table ${call.table_number}`)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                    >
                      On My Way
                    </button>
                    <button
                      onClick={() => handleResolveCall(call.id)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 transition-colors cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* VIEW MODE 1: KANBAN BOARD */}
      {viewMode === 'board' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
          {/* Column 1: Awaiting Payment */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                <h3 className="font-bold text-xs uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                  Awaiting Payment
                </h3>
              </div>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
                {awaitingPaymentOrders.length}
              </span>
            </div>

            {awaitingPaymentOrders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 p-8 text-center text-zinc-400 text-xs">
                No tickets
              </div>
            ) : (
              <div className="space-y-3">
                {awaitingPaymentOrders.map((order) => (
                  <OrderKanbanCard
                    key={order.id}
                    order={order}
                    onInspect={() => setInspectOrder(order)}
                    onUpdateStatus={handleUpdateStatus}
                    onMarkPaid={handleMarkPaid}
                    onCopyUtr={handleCopyUtr}
                    copiedUtr={copiedUtr}
                    getElapsedMins={getElapsedMins}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Column 2: New Orders */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-blue-500" />
                <h3 className="font-bold text-xs uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                  New Orders
                </h3>
              </div>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
                {kanbanNewOrders.length}
              </span>
            </div>

            {kanbanNewOrders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 p-8 text-center text-zinc-400 text-xs">
                No new orders
              </div>
            ) : (
              <div className="space-y-3">
                {kanbanNewOrders.map((order) => (
                  <OrderKanbanCard
                    key={order.id}
                    order={order}
                    onInspect={() => setInspectOrder(order)}
                    onUpdateStatus={handleUpdateStatus}
                    onMarkPaid={handleMarkPaid}
                    onCopyUtr={handleCopyUtr}
                    copiedUtr={copiedUtr}
                    getElapsedMins={getElapsedMins}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Column 3: In Kitchen */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                <h3 className="font-bold text-xs uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                  In Kitchen
                </h3>
              </div>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
                {kanbanKitchenOrders.length}
              </span>
            </div>

            {kanbanKitchenOrders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 p-8 text-center text-zinc-400 text-xs">
                No tickets in kitchen
              </div>
            ) : (
              <div className="space-y-3">
                {kanbanKitchenOrders.map((order) => (
                  <OrderKanbanCard
                    key={order.id}
                    order={order}
                    onInspect={() => setInspectOrder(order)}
                    onUpdateStatus={handleUpdateStatus}
                    onMarkPaid={handleMarkPaid}
                    onCopyUtr={handleCopyUtr}
                    copiedUtr={copiedUtr}
                    getElapsedMins={getElapsedMins}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Column 4: Ready to Serve */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <h3 className="font-bold text-xs uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                  Ready to Serve
                </h3>
              </div>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
                {kanbanReadyOrders.length}
              </span>
            </div>

            {kanbanReadyOrders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 p-8 text-center text-zinc-400 text-xs">
                No tickets ready
              </div>
            ) : (
              <div className="space-y-3">
                {kanbanReadyOrders.map((order) => (
                  <OrderKanbanCard
                    key={order.id}
                    order={order}
                    onInspect={() => setInspectOrder(order)}
                    onUpdateStatus={handleUpdateStatus}
                    onMarkPaid={handleMarkPaid}
                    onCopyUtr={handleCopyUtr}
                    copiedUtr={copiedUtr}
                    getElapsedMins={getElapsedMins}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* VIEW MODE 2: TABLE-BY-TABLE LIST */}
      {viewMode === 'table' && (
        <div className="space-y-4">
          {/* Filters Toolbar */}
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 p-4 rounded-2xl shadow-xs space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by ticket # (e.g. #D_101), customer, phone, UTR reference, or cafe..."
                className="w-full pl-9 pr-4 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {/* Stage Filter */}
              <div className="flex items-center gap-1 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 rounded-xl px-2.5 py-1.5 text-xs">
                <Filter className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="bg-transparent text-xs font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer w-full"
                >
                  <option value="all">All Order Stages</option>
                  <option value="new">New Tickets</option>
                  <option value="preparing">In Kitchen (Cooking)</option>
                  <option value="ready">Ready to Serve</option>
                  <option value="served">Delivered / Served</option>
                </select>
              </div>

              {/* Payment Filter */}
              <div className="flex items-center gap-1 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 rounded-xl px-2.5 py-1.5 text-xs">
                <CreditCard className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <select
                  value={paymentFilter}
                  onChange={(e) => setPaymentFilter(e.target.value)}
                  className="bg-transparent text-xs font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer w-full"
                >
                  <option value="all">All Settlements</option>
                  <option value="paid">Paid & Verified</option>
                  <option value="submitted">UTR Awaiting Verification</option>
                  <option value="unpaid">Unpaid Tables</option>
                </select>
              </div>
            </div>
          </div>

          {/* Orders Table */}
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200/90 dark:border-zinc-800 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                  <tr>
                    <th className="px-5 py-3.5">Ticket # & Table</th>
                    <th className="px-5 py-3.5">Cafe Branch</th>
                    <th className="px-5 py-3.5">Customer & Items Summary</th>
                    <th className="px-5 py-3.5">Bill Amount</th>
                    <th className="px-5 py-3.5">Stage</th>
                    <th className="px-5 py-3.5">Payment</th>
                    <th className="px-5 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
                  {filtered.map((order) => {
                    const isPaid = order.payment_status === 'paid';
                    const isSubmitted = order.payment_status === 'submitted';

                    return (
                      <tr
                        key={order.id}
                        className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40 transition-colors"
                      >
                        {/* Order ID */}
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-2.5">
                            <span className="w-8 h-8 rounded-xl bg-zinc-800 text-white font-bold text-xs flex items-center justify-center shrink-0">
                              T{order.table_number}
                            </span>
                            <div>
                              <span className="font-bold text-zinc-800 dark:text-zinc-100 font-mono">
                                {order.order_no}
                              </span>
                              <p className="text-[10px] text-zinc-400">
                                Table {order.table_number} • Dine-in
                              </p>
                            </div>
                          </div>
                        </td>

                        {/* Cafe Branch */}
                        <td className="px-5 py-4">
                          <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                            {order.cafe_name}
                          </span>
                        </td>

                        {/* Customer & Items */}
                        <td className="px-5 py-4">
                          <div className="max-w-[260px]">
                            <p className="font-semibold text-zinc-700 dark:text-zinc-300">
                              {order.customer_name} <span className="text-[10px] text-zinc-400">({order.customer_phone})</span>
                            </p>
                            <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                              {order.items_summary}
                            </p>
                          </div>
                        </td>

                        {/* Amount */}
                        <td className="px-5 py-4">
                          <div>
                            <span className="font-bold text-zinc-800 dark:text-zinc-100">
                              ₹{order.total_amount.toFixed(2)}
                            </span>
                            <p className="text-[10px] text-zinc-400">Incl. 5% GST</p>
                          </div>
                        </td>

                        {/* Stage Dropdown */}
                        <td className="px-5 py-4">
                          <select
                            value={order.order_status}
                            onChange={(e) => handleUpdateStatus(order.id, e.target.value)}
                            className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border cursor-pointer focus:outline-none ${
                              order.order_status === 'new'
                                ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                                : order.order_status === 'preparing'
                                ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                                : order.order_status === 'ready'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                                : 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
                            }`}
                          >
                            <option value="new">NEW TICKET</option>
                            <option value="preparing">IN KITCHEN</option>
                            <option value="ready">READY TO SERVE</option>
                            <option value="served">DELIVERED</option>
                          </select>
                        </td>

                        {/* Payment Status */}
                        <td className="px-5 py-4">
                          {isPaid ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800">
                              <CheckCircle2 className="w-3 h-3" />
                              PAID ({order.payment_method})
                            </span>
                          ) : isSubmitted ? (
                            <div className="flex flex-col gap-1 items-start">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/30 dark:text-sky-300 dark:border-sky-800">
                                <Clock className="w-3 h-3" />
                                VERIFY UTR
                              </span>
                              <span className="text-[10px] text-zinc-500 font-mono">
                                {order.utr_number || 'Receipt Uploaded'}
                              </span>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-800">
                              <AlertCircle className="w-3 h-3" />
                              UNPAID TABLE
                            </span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="px-5 py-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {/* Inspect Receipt Modal Trigger */}
                            <button
                              onClick={() => setInspectOrder(order)}
                              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                              title="Inspect itemized receipt"
                            >
                              <Eye className="w-4 h-4" />
                            </button>

                            {/* Quick Mark Paid */}
                            {!isPaid && (
                              <button
                                onClick={() => handleMarkPaid(order.id, order.utr_number)}
                                className="px-2.5 py-1 rounded-lg text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs transition-colors cursor-pointer"
                              >
                                Mark Paid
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
                  No orders found matching the filter criteria.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Full Itemized Order & Thermal Receipt Inspection */}
      {inspectOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 w-full max-w-lg shadow-2xl animate-in zoom-in-95 duration-150 my-8 space-y-5">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-4 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-zinc-800 text-white flex items-center justify-center font-bold text-sm">
                  T{inspectOrder.table_number}
                </div>
                <div>
                  <h3 className="font-bold text-base text-zinc-800 dark:text-zinc-100 flex items-center gap-2">
                    <span>Ticket {inspectOrder.order_no}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
                      Table {inspectOrder.table_number}
                    </span>
                  </h3>
                  <p className="text-xs text-zinc-400 font-medium">
                    {inspectOrder.cafe_name} • Dine-In
                  </p>
                </div>
              </div>
              <button
                onClick={() => setInspectOrder(null)}
                className="p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Customer Details Box */}
            <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/60 dark:border-zinc-700/60 flex items-center justify-between text-xs">
              <div>
                <span className="text-[10px] font-bold uppercase text-zinc-400">Diner Profile</span>
                <p className="font-bold text-zinc-800 dark:text-zinc-100 mt-0.5">
                  {inspectOrder.customer_name}
                </p>
                <p className="text-[11px] text-zinc-500">{inspectOrder.customer_phone}</p>
              </div>
              <div className="text-right">
                <span className="text-[10px] font-bold uppercase text-zinc-400">Order Placed</span>
                <p className="font-semibold text-zinc-700 dark:text-zinc-300 mt-0.5">
                  {new Date(inspectOrder.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
            </div>

            {/* Special Instructions Note */}
            {inspectOrder.notes && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 text-xs">
                <span className="font-bold text-amber-800 dark:text-amber-400">Diner Cooking Instructions:</span>
                <p className="text-amber-900 dark:text-amber-200 mt-0.5 italic">“{inspectOrder.notes}”</p>
              </div>
            )}

            {/* Itemized Bill Table */}
            <div className="border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
              <div className="bg-zinc-50 dark:bg-zinc-800/60 px-4 py-2 border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                Itemized Dishes & Add-ons
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
                {(inspectOrder.items || [{ name: inspectOrder.items_summary, quantity: 1, price: inspectOrder.subtotal }]).map((item, idx) => (
                  <div key={idx} className="p-3.5 flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-zinc-800 dark:text-zinc-100">{item.quantity}×</span>
                        <span className="font-semibold text-zinc-800 dark:text-zinc-200">{item.name}</span>
                      </div>
                      {item.options && (
                        <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium ml-5 mt-0.5">
                          + {item.options}
                        </p>
                      )}
                    </div>
                    <span className="font-bold text-zinc-800 dark:text-zinc-100">
                      ₹{((item.price || 150) * item.quantity).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 border-t border-zinc-200 dark:border-zinc-800 space-y-1 text-xs">
                <div className="flex justify-between text-zinc-500">
                  <span>Subtotal</span>
                  <span>₹{inspectOrder.subtotal?.toFixed(2) || (inspectOrder.total_amount * 0.95).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-zinc-500">
                  <span>GST (5% Dine-In)</span>
                  <span>₹{inspectOrder.tax?.toFixed(2) || (inspectOrder.total_amount * 0.05).toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-bold text-zinc-900 dark:text-zinc-100 text-sm pt-1 border-t border-zinc-200/70 dark:border-zinc-700/70">
                  <span>Grand Total</span>
                  <span>₹{inspectOrder.total_amount.toFixed(2)}</span>
                </div>
              </div>
            </div>

            {/* Payment & UTR Section */}
            <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-zinc-700 dark:text-zinc-300">Payment Status:</span>
                {inspectOrder.payment_status === 'paid' ? (
                  <span className="inline-flex items-center gap-1 font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800">
                    <CheckCircle2 className="w-3.5 h-3.5" /> PAID & SETTLED
                  </span>
                ) : inspectOrder.payment_status === 'submitted' ? (
                  <span className="inline-flex items-center gap-1 font-bold text-sky-600 bg-sky-50 dark:bg-sky-950/50 px-2 py-0.5 rounded-full border border-sky-200 dark:border-sky-800">
                    <Clock className="w-3.5 h-3.5" /> UTR SUBMITTED (VERIFY)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-bold text-amber-600 bg-amber-50 dark:bg-amber-950/50 px-2 py-0.5 rounded-full border border-amber-200 dark:border-amber-800">
                    <AlertCircle className="w-3.5 h-3.5" /> UNPAID CASH / QR
                  </span>
                )}
              </div>

              {inspectOrder.utr_number && (
                <div className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 text-xs">
                  <div>
                    <span className="text-[10px] text-zinc-400 font-bold uppercase">Bank UTR Transaction Ref</span>
                    <p className="font-mono font-bold text-zinc-800 dark:text-zinc-200 mt-0.5">
                      {inspectOrder.utr_number}
                    </p>
                  </div>
                  <button
                    onClick={() => handleCopyUtr(inspectOrder.utr_number)}
                    className="p-2 rounded-lg bg-white dark:bg-zinc-700 border border-zinc-200 dark:border-zinc-600 hover:bg-zinc-100 text-zinc-600 dark:text-zinc-200 text-xs flex items-center gap-1 font-semibold cursor-pointer"
                  >
                    {copiedUtr ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedUtr ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Modal Bottom Actions */}
            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                onClick={() => {
                  window.print();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Thermal Print Receipt</span>
              </button>

              {inspectOrder.payment_status !== 'paid' && (
                <button
                  onClick={() => handleMarkPaid(inspectOrder.id, inspectOrder.utr_number)}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 transition-all shadow-md cursor-pointer"
                >
                  Verify & Mark Paid ✓
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Subcomponent: Individual Kanban Card matching Screenshot 2
function OrderKanbanCard({
  order,
  onInspect,
  onUpdateStatus,
  onMarkPaid,
  onCopyUtr,
  copiedUtr,
  getElapsedMins,
}) {
  const isPaid = order.payment_status === 'paid';
  const isSubmitted = order.payment_status === 'submitted';

  return (
    <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-4 shadow-xs space-y-3 hover:shadow-md transition-shadow">
      {/* Top Header Row */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="font-extrabold text-sm text-zinc-800 dark:text-zinc-100">
            Table {order.table_number}
          </span>
          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
            DINE-IN
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-mono text-zinc-400">
            {order.order_no}
          </span>
          <span className="text-[11px] font-semibold text-rose-500 bg-rose-50 dark:bg-rose-950/40 px-2 py-0.5 rounded-full border border-rose-200/60 dark:border-rose-900/40 flex items-center gap-1">
            <Clock className="w-3 h-3" />
            {getElapsedMins(order.created_at)}
          </span>
        </div>
      </div>

      {/* Guest Name & Cafe */}
      <div className="flex items-center justify-between text-xs">
        <p className="font-medium text-zinc-500 dark:text-zinc-400">
          Guest: <span className="font-semibold text-zinc-800 dark:text-zinc-200">{order.customer_name}</span>
        </p>
        <span className="text-[10px] text-zinc-400 font-medium truncate max-w-[120px]">
          {order.cafe_name}
        </span>
      </div>

      {/* Items List */}
      <div className="space-y-2 py-1 text-xs border-y border-zinc-100 dark:border-zinc-800/80">
        {(order.items || [{ name: order.items_summary, quantity: 1 }]).map((item, idx) => (
          <div key={idx} className="space-y-1">
            <div className="flex items-center justify-between font-semibold text-zinc-800 dark:text-zinc-200">
              <span>{item.quantity}× {item.name}</span>
            </div>
            {item.options && (
              <p className="text-[10px] text-zinc-400 font-medium">
                + {item.options}
              </p>
            )}
          </div>
        ))}

        {/* Cooking instructions note in bubble */}
        {order.notes && (
          <div className="p-2 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 text-[11px] text-zinc-600 dark:text-zinc-300 italic border border-zinc-200/50 dark:border-zinc-700/50">
            “{order.notes}”
          </div>
        )}
      </div>

      {/* Payment Status & Amount */}
      <div className="flex items-center justify-between text-xs pt-1">
        {isPaid ? (
          <span className="inline-flex items-center gap-1.5 font-bold text-[11px] text-emerald-600">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Paid
          </span>
        ) : isSubmitted ? (
          <div className="flex items-center gap-1">
            <span className="inline-flex items-center gap-1 font-bold text-[10px] text-sky-600 bg-sky-50 dark:bg-sky-950/40 px-2 py-0.5 rounded-full border border-sky-200 dark:border-sky-800">
              VERIFY UTR
            </span>
            <span className="font-mono text-[10px] text-zinc-500 truncate max-w-[80px]">
              {order.utr_number}
            </span>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1.5 font-bold text-[11px] text-amber-600">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" /> Unpaid
          </span>
        )}

        <span className="font-extrabold text-sm text-zinc-800 dark:text-zinc-100 tabular-nums">
          ₹{order.total_amount?.toFixed(0) || 497}
        </span>
      </div>

      {/* Primary Action Button */}
      {order.order_status === 'new' && (
        <button
          onClick={() => onUpdateStatus(order.id, 'preparing')}
          className="w-full py-2.5 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 transition-colors shadow-xs cursor-pointer flex items-center justify-center gap-1"
        >
          <span>Accept & Start Cooking</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      )}

      {order.order_status === 'preparing' && (
        <button
          onClick={() => onUpdateStatus(order.id, 'ready')}
          className="w-full py-2.5 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 transition-colors shadow-xs cursor-pointer flex items-center justify-center gap-1"
        >
          <span>Mark Food as Ready</span>
          <Check className="w-3.5 h-3.5" />
        </button>
      )}

      {order.order_status === 'ready' && (
        <button
          onClick={() => onUpdateStatus(order.id, 'served')}
          className="w-full py-2.5 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 transition-colors shadow-xs cursor-pointer flex items-center justify-center gap-1"
        >
          <span>Delivered to Table</span>
          <CheckCheck className="w-3.5 h-3.5" />
        </button>
      )}

      {order.order_status === 'served' && (
        <button
          onClick={onInspect}
          className="w-full py-2 rounded-xl text-xs font-semibold bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
        >
          Inspect POS Receipt
        </button>
      )}
    </div>
  );
}
