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
} from 'lucide-react';
import { adminService } from '../services/adminService';

export function AdminOrdersView() {
  const [orders, setOrders] = useState([]);
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);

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
    const [ords, rests] = await Promise.all([
      adminService.getOrders(),
      adminService.getRestaurants(),
    ]);
    setOrders(ords);
    setRestaurants(rests);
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
  const pendingUtrCount = orders.filter((o) => o.payment_status === 'submitted').length;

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
            Real-Time POS & Dining Feed
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            Point of Sale & Live Orders
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Platform-wide live dining tickets across partner cafes, table settlements, and UTR transaction sign-offs.
          </p>
        </div>

        <button
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer w-fit"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Feed
        </button>
      </div>

      {/* KPI Stats Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-zinc-400">Live Active Tickets</span>
          <p className="text-xl font-bold text-amber-600 mt-0.5">{activeOrdersCount}</p>
          <span className="text-[10px] text-zinc-400 font-medium">In kitchen / awaiting prep</span>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-zinc-400">Total Feed Value</span>
          <p className="text-xl font-bold text-zinc-800 dark:text-zinc-100 mt-0.5">₹{totalGMV.toFixed(2)}</p>
          <span className="text-[10px] text-emerald-600 font-semibold">{orders.length} tickets listed</span>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-zinc-400">UTR To Verify</span>
          <p className="text-xl font-bold text-sky-600 mt-0.5">{pendingUtrCount}</p>
          <span className="text-[10px] text-sky-600/80 font-semibold">Online scanner receipts</span>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-zinc-400">Settled (Paid)</span>
          <p className="text-xl font-bold text-emerald-600 mt-0.5">
            {orders.filter((o) => o.payment_status === 'paid').length}
          </p>
          <span className="text-[10px] text-zinc-400 font-medium">Reconciled orders</span>
        </div>
      </div>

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

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {/* Cafe Filter */}
          <div className="flex items-center gap-1 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 rounded-xl px-2.5 py-1.5 text-xs">
            <Store className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <select
              value={cafeFilter}
              onChange={(e) => setCafeFilter(e.target.value)}
              className="bg-transparent text-xs font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer w-full truncate"
            >
              <option value="all">All Cafe Branches</option>
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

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
                  <h3 className="text-base font-bold text-zinc-800 dark:text-zinc-100 font-mono">
                    {inspectOrder.order_no}
                  </h3>
                  <p className="text-xs text-zinc-400">
                    {inspectOrder.cafe_name} • Dine-in Table {inspectOrder.table_number}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setInspectOrder(null)}
                className="p-1.5 rounded-xl text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Customer & Guest Info */}
            <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800 grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-[10px] uppercase font-bold text-zinc-400 block">Diner Name</span>
                <p className="font-semibold text-zinc-800 dark:text-zinc-200 mt-0.5">{inspectOrder.customer_name}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-zinc-400 block">Phone</span>
                <p className="font-medium text-zinc-700 dark:text-zinc-300 mt-0.5">{inspectOrder.customer_phone}</p>
              </div>
              {inspectOrder.notes && (
                <div className="col-span-2 pt-2 border-t border-zinc-200/60 dark:border-zinc-700/60">
                  <span className="text-[10px] uppercase font-bold text-amber-600 block">Special Instructions</span>
                  <p className="font-medium text-zinc-700 dark:text-zinc-300 italic mt-0.5">"{inspectOrder.notes}"</p>
                </div>
              )}
            </div>

            {/* Itemized Bill Table */}
            <div className="space-y-2">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Itemized Dishes & Addons
              </h4>
              <div className="border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden divide-y divide-zinc-100 dark:divide-zinc-800">
                {(inspectOrder.items || [
                  { name: inspectOrder.items_summary, quantity: 1, price: inspectOrder.total_amount },
                ]).map((item, idx) => (
                  <div key={idx} className="p-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-bold text-zinc-800 dark:text-zinc-100">
                        {item.quantity}× {item.name}
                      </p>
                      {item.options && (
                        <p className="text-[10px] text-zinc-400 mt-0.5">{item.options}</p>
                      )}
                    </div>
                    <span className="font-bold text-zinc-800 dark:text-zinc-200">
                      ₹{(item.price * (item.quantity || 1)).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Subtotal & Taxes Breakdown */}
            <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800 space-y-1.5 text-xs">
              <div className="flex justify-between text-zinc-500">
                <span>Subtotal (Food items)</span>
                <span>₹{(inspectOrder.subtotal || inspectOrder.total_amount * 0.95).toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-zinc-500">
                <span>GST (5% SGST + CGST)</span>
                <span>₹{(inspectOrder.tax || inspectOrder.total_amount * 0.05).toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-zinc-500">
                <span>Discounts applied</span>
                <span className="text-emerald-600">-₹0.00</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-zinc-200/80 dark:border-zinc-700/80 font-bold text-sm text-zinc-800 dark:text-zinc-100">
                <span>Grand Total</span>
                <span>₹{inspectOrder.total_amount.toFixed(2)}</span>
              </div>
            </div>

            {/* Payment & UTR Signoff */}
            <div className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs">
              <div>
                <span className="text-[10px] uppercase font-bold text-zinc-400 block">Payment Method</span>
                <p className="font-bold text-zinc-800 dark:text-zinc-200 mt-0.5">{inspectOrder.payment_method}</p>
                {inspectOrder.utr_number && (
                  <div className="flex items-center gap-1.5 mt-1">
                    <span className="font-mono text-[11px] text-sky-600 dark:text-sky-400 font-bold">
                      UTR: {inspectOrder.utr_number}
                    </span>
                    <button
                      onClick={() => handleCopyUtr(inspectOrder.utr_number)}
                      className="p-1 rounded text-zinc-400 hover:text-zinc-700"
                      title="Copy UTR"
                    >
                      {copiedUtr ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                )}
              </div>

              {inspectOrder.payment_status === 'paid' ? (
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  PAID ✓
                </span>
              ) : (
                <button
                  onClick={() => handleMarkPaid(inspectOrder.id, inspectOrder.utr_number)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer"
                >
                  Verify & Mark Paid
                </button>
              )}
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-between pt-2 border-t border-zinc-100 dark:border-zinc-800">
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-zinc-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Print Thermal Bill
              </button>

              <button
                onClick={() => setInspectOrder(null)}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminOrdersView;
