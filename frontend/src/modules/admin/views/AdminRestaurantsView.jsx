import React, { useState, useEffect } from 'react';
import QRCode from 'qrcode';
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
  Plus,
  QrCode,
  Users,
  Building,
  CreditCard,
  Clock,
  Eye,
  FileText,
  X,
  ExternalLink,
  ChevronRight,
  Utensils,
  Copy,
  Download,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { ManageCafeButton, RestaurantNotes, ViewAsButton } from '../components/SupportTools';
import { useAdminPermission } from '../services/adminSecurity';
import { Link } from 'react-router-dom';
import { UniversalQrStandeeModal } from '@/shared/components/UniversalQrStandeeModal';
import { errorMessage } from '@/modules/restaurant/api/client';
import { assetUrl } from '@/modules/restaurant/views/menu/menuShared';

export function AdminRestaurantsView() {
  const canSeeSupport = useAdminPermission('support.view');
  const canManage = useAdminPermission('restaurants.manage');
  const [restaurants, setRestaurants] = useState(() => adminService.getRestaurantsSync());
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState('all');
  const [actionNotice, setActionNotice] = useState('');

  // Modals state
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [selectedCafe, setSelectedCafe] = useState(null);
  const [activeTab, setActiveTab] = useState('tables'); // 'tables' | 'kyc' | 'staff'
  const [qrModalCafe, setQrModalCafe] = useState(null);
  const [plans, setPlans] = useState(() => adminService.getPlansSync());
  const [registerError, setRegisterError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState(null);
  const [copiedPassword, setCopiedPassword] = useState(false);

  // New Restaurant Registration Form State
  const [newCafe, setNewCafe] = useState({
    name: '',
    tagline: '',
    cuisine: '',
    owner_name: '',
    phone: '',
    email: '',
    password: '',
    city: 'Bengaluru',
    address: '',
    fssai_no: '',
    gstin: '',
    upi_id: '',
    bank_name: '',
    opening_time: '10:00 AM',
    closing_time: '11:00 PM',
    tables_count: '',
    plan: 'free',
  });

  const loadData = async (manual = false) => {
    if (manual) setLoading(true);
    const data = await adminService.getRestaurants();
    setRestaurants(data);
    if (manual) setLoading(false);
  };

  useEffect(() => {
    loadData(false);
    adminService.getPlans().then(setPlans);
  }, []);

  const planOptions = plans.length
    ? plans
    : [
        { key: 'free', name: 'Free' },
        { key: 'pro', name: 'Pro' },
        { key: 'enterprise', name: 'Enterprise' },
      ];
  const planLabel = (plan) => `${plan.name}${plan.price_monthly ? ` - ₹${plan.price_monthly.toLocaleString('en-IN')}/mo` : ''}`;

  const openCafe = async (cafe) => {
    setSelectedCafe(cafe);
    setActiveTab('tables');
    const detail = await adminService.getRestaurantById(cafe.id);
    if (detail) setSelectedCafe((current) => (current && current.id === detail.id ? detail : current));
  };

  const handleToggleStatus = async (cafeId, currentStatus) => {
    try {
      const updated = await adminService.toggleRestaurantStatus(cafeId, !currentStatus);
      setRestaurants((prev) => prev.map((r) => (r.id === cafeId ? { ...r, ...updated } : r)));
      showNotice(`Restaurant ${updated.name} is now ${updated.platform_is_active ? 'Active' : 'Suspended'}`);
    } catch (err) {
      showNotice(errorMessage(err));
    }
  };

  // Payment mode / UPI ID: how this restaurant's diners pay (the same settings the owner has in the panel).
  const handlePaymentUpdate = async (cafeId, updates) => {
    try {
      const updated = await adminService.updateRestaurant(cafeId, updates);
      setRestaurants((prev) => prev.map((r) => (r.id === cafeId ? { ...r, ...updated } : r)));
      setSelectedCafe((current) => (current && current.id === cafeId ? { ...current, ...updated } : current));
      showNotice(`Payment settings saved for ${updated.name}`);
      return true;
    } catch (err) {
      showNotice(errorMessage(err));
      return false;
    }
  };

  const handlePlanChange = async (cafeId, newPlan) => {
    try {
      const updated = await adminService.updateRestaurantPlan(cafeId, newPlan);
      setRestaurants((prev) => prev.map((r) => (r.id === cafeId ? { ...r, ...updated } : r)));
      showNotice(`Updated plan to ${newPlan.toUpperCase()}`);
    } catch (err) {
      showNotice(errorMessage(err));
    }
  };

  const handleApprove = async (cafeId, name) => {
    try {
      const updated = await adminService.approveRestaurant(cafeId);
      setRestaurants((prev) => prev.map((r) => (r.id === cafeId ? { ...r, ...updated } : r)));
      showNotice(`Approved ${name} successfully!`);
    } catch (err) {
      showNotice(errorMessage(err));
    }
  };

  const emptyCafe = {
    name: '',
    tagline: '',
    cuisine: '',
    owner_name: '',
    phone: '',
    email: '',
    password: '',
    city: 'Bengaluru',
    address: '',
    fssai_no: '',
    gstin: '',
    upi_id: '',
    bank_name: '',
    opening_time: '10:00 AM',
    closing_time: '11:00 PM',
    tables_count: '',
    plan: 'free',
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setRegisterError('');
    if (!newCafe.name || !newCafe.owner_name || !newCafe.phone || !newCafe.email) {
      setRegisterError('Please fill restaurant name, owner name, login email and contact phone.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await adminService.createRestaurant({
        ...newCafe,
        password: newCafe.password || undefined,
        tables_count: parseInt(newCafe.tables_count, 10) || 0,
      });
      setRestaurants((prev) => [created, ...prev]);
      setShowRegisterModal(false);
      setNewCafe(emptyCafe);
      if (created.temporary_password) {
        setCreatedCredentials({ name: created.name, email: created.owner_email || newCafe.email, password: created.temporary_password });
      }
      showNotice(`Registered ${created.name} with ${(created.tables || []).length} table QR codes.`);
    } catch (err) {
      setRegisterError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const copyPassword = () => {
    if (!createdCredentials) return;
    navigator.clipboard.writeText(createdCredentials.password);
    setCopiedPassword(true);
    setTimeout(() => setCopiedPassword(false), 2000);
  };

  const showNotice = (msg) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(''), 3500);
  };

  const downloadTableQr = async (url, filename = 'table-qr.png') => {
    if (!url) return;
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        width: 1024,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#000000', light: '#ffffff' },
      });
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showNotice(`Downloaded ${filename}`);
    } catch (err) {
      console.error(err);
      showNotice('Failed to download QR code');
    }
  };

  const filtered = (restaurants || []).filter((r) => {
    if (!r) return false;
    const q = (searchQuery || '').toLowerCase().trim();
    const matchesSearch =
      !q ||
      (r.name && r.name.toLowerCase().includes(q)) ||
      (r.city && r.city.toLowerCase().includes(q)) ||
      (r.owner_name && r.owner_name.toLowerCase().includes(q)) ||
      (r.cuisine && r.cuisine.toLowerCase().includes(q));

    const matchesStatus =
      statusFilter === 'all'
        ? true
        : statusFilter === 'active'
        ? r.platform_is_active
        : statusFilter === 'suspended'
        ? !r.platform_is_active
        : statusFilter === 'pending'
        ? (r.status === 'pending_approval' || r.status === 'pending')
        : true;

    const matchesPlan = planFilter === 'all' ? true : r.plan === planFilter;

    return matchesSearch && matchesStatus && matchesPlan;
  });

  const totalTablesAcrossCafes = restaurants.reduce((sum, r) => sum + (r.tables_count || 0), 0);
  const activeCafesCount = restaurants.filter((r) => r.platform_is_active).length;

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
            Tenant & Branch Management
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            Partner Restaurants & Cafes
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Register new dining establishments, manage table QR codes, subscription tiers, and operational status.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setShowRegisterModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Register Restaurant
          </button>
          <button
            onClick={() => loadData(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Summary Stat Strip (Eatiefy Pastel Palette) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-[#EEFBF4] dark:bg-emerald-950/25 border border-[#D2F4E3] dark:border-emerald-800/40 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-[#22563F] dark:text-emerald-400">Total Cafes</span>
          <p className="text-xl sm:text-2xl font-extrabold text-zinc-900 dark:text-zinc-100 mt-0.5">{restaurants.length}</p>
          <span className="text-[10px] text-emerald-700/80 dark:text-emerald-300 font-semibold">{activeCafesCount} Active on Platform</span>
        </div>
        <div className="p-4 rounded-2xl bg-[#F0F7FF] dark:bg-sky-950/25 border border-[#DCEAFC] dark:border-sky-800/40 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-[#1F5396] dark:text-sky-400">Total QR Tables</span>
          <p className="text-xl sm:text-2xl font-extrabold text-zinc-900 dark:text-zinc-100 mt-0.5">{totalTablesAcrossCafes}</p>
          <span className="text-[10px] text-zinc-500 font-medium">Network Capacity</span>
        </div>
        <div className="p-4 rounded-2xl bg-[#F7F4FE] dark:bg-purple-950/25 border border-[#E9DFFD] dark:border-purple-800/40 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-[#553894] dark:text-purple-400">Pro & Enterprise</span>
          <p className="text-xl sm:text-2xl font-extrabold text-zinc-900 dark:text-zinc-100 mt-0.5">
            {restaurants.filter((r) => r.plan === 'pro' || r.plan === 'enterprise').length}
          </p>
          <span className="text-[10px] text-purple-700/80 dark:text-purple-300 font-semibold">SaaS Subscriptions</span>
        </div>
        <div className="p-4 rounded-2xl bg-[#FEF9EE] dark:bg-amber-950/25 border border-[#FDE8C7] dark:border-amber-800/40 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-[#7C5317] dark:text-amber-400">Pending Review</span>
          <p className="text-xl sm:text-2xl font-extrabold text-zinc-900 dark:text-zinc-100 mt-0.5">
            {restaurants.filter((r) => r.status === 'pending_approval' || r.status === 'pending').length}
          </p>
          <span className="text-[10px] text-zinc-500 font-medium">Awaiting approval</span>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 p-4 rounded-2xl shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by cafe name, owner, city, or cuisine..."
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
              <option value="free">Free Plan</option>
              <option value="pro">Pro Plan</option>
              <option value="enterprise">Enterprise</option>
            </select>
          </div>
        </div>
      </div>

      {/* Restaurants Table */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200/90 dark:border-zinc-800 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-5 py-3.5">Restaurant & Location</th>
                <th className="px-5 py-3.5">Owner / Contact</th>
                <th className="px-5 py-3.5">Tables & QR</th>
                <th className="px-5 py-3.5">SaaS Plan</th>
                <th className="px-5 py-3.5">Sales (GMV)</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
              {filtered.map((cafe) => {
                const isPending = cafe.status === 'pending_approval' || cafe.status === 'pending';
                const isRejected = cafe.status === 'rejected';
                return (
                  <tr
                    key={cafe.id}
                    className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40 transition-colors"
                  >
                    {/* Restaurant Info */}
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <CafeAvatar cafe={cafe} className="w-10 h-10 rounded-xl text-xs" />
                        <div>
                          <div className="flex items-center gap-1.5">
                            <p className="font-bold text-zinc-800 dark:text-zinc-100 leading-tight">
                              {cafe.name || 'Unnamed Cafe'}
                            </p>
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
                              {cafe.business_type || 'Restaurant'}
                            </span>
                            {cafe.rating && (
                              <span className="text-[10px] font-semibold text-amber-500 flex items-center">
                                ★{cafe.rating}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 text-[11px] text-zinc-400 mt-0.5">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span className="truncate max-w-[180px]">{cafe.address || cafe.city || 'Location not specified'}</span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Owner */}
                    <td className="px-5 py-4">
                      <div>
                        <p className="font-semibold text-zinc-700 dark:text-zinc-300">
                          {cafe.owner_name}
                        </p>
                        <p className="text-[11px] text-zinc-400">{cafe.phone}</p>
                      </div>
                    </td>

                    {/* Tables */}
                    <td className="px-5 py-4">
                      <button
                        onClick={() => openCafe(cafe)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs font-semibold hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                        title="View table layout & QR codes"
                      >
                        <QrCode className="w-3.5 h-3.5 text-zinc-500" />
                        <span>{cafe.tables_count || 0} Tables</span>
                      </button>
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
                        {planOptions.map((plan) => (
                          <option key={plan.key} value={plan.key}>
                            {plan.name.toUpperCase()}
                          </option>
                        ))}
                      </select>
                    </td>

                    {/* GMV */}
                    <td className="px-5 py-4">
                      <div>
                        <p className="font-bold text-zinc-800 dark:text-zinc-200">
                          ₹{((cafe.total_gmv ?? (cafe.total_revenue_paise ? cafe.total_revenue_paise / 100 : 0)) || 0).toLocaleString('en-IN')}
                        </p>
                        <p className="text-[11px] text-zinc-400">{cafe.total_orders || 0} orders</p>
                      </div>
                    </td>

                    {/* Status Badge */}
                    <td className="px-5 py-4">
                      {isPending ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/30 dark:text-amber-400 dark:border-amber-800">
                          <AlertCircle className="w-3 h-3" />
                          Pending Review
                        </span>
                      ) : isRejected ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/30 dark:text-rose-400 dark:border-rose-800">
                          <XCircle className="w-3 h-3" />
                          Rejected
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
                        {/* Manage Cafe Full Edit Access */}
                        <ManageCafeButton cafeId={cafe.id} cafeName={cafe.name} compact />

                        {/* Generate QR Standee Modal */}
                        <button
                          onClick={() => setQrModalCafe(cafe)}
                          className="p-1.5 rounded-lg text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors cursor-pointer"
                          title="Generate & Dispatch QR Standee"
                        >
                          <QrCode className="w-4 h-4" />
                        </button>

                        {/* View Details Drawer */}
                        <button
                          onClick={() => openCafe(cafe)}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                          title="View Cafe Details"
                        >
                          <Eye className="w-4 h-4" />
                        </button>

                        {isPending || isRejected ? (
                          <button
                            onClick={() => handleApprove(cafe.id, cafe.name)}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors cursor-pointer"
                          >
                            {isRejected ? 'Re-approve' : 'Approve'}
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

      {/* MODAL 1: Register New Restaurant (Complete Real Form) */}
      {showRegisterModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-4 sm:p-6 w-full max-w-2xl shadow-2xl animate-in zoom-in-95 duration-150 my-auto max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-zinc-100 dark:border-zinc-800">
              <div>
                <h3 className="text-base font-bold text-zinc-800 dark:text-zinc-100">
                  Register New Restaurant
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Onboard a new cafe tenant to the HelloTable Dine-in & AI Waiter platform.
                </p>
              </div>
              <button
                onClick={() => setShowRegisterModal(false)}
                className="p-1.5 rounded-xl text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRegisterSubmit} className="space-y-4 pt-4">
              {registerError && (
                <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold">
                  {registerError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Cafe Name */}
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Restaurant Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={newCafe.name}
                    onChange={(e) => setNewCafe({ ...newCafe, name: e.target.value })}
                    placeholder="e.g. Urban Spoon Bistro"
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                  />
                </div>

                {/* Tagline */}
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Tagline / Sub-heading
                  </label>
                  <input
                    type="text"
                    value={newCafe.tagline}
                    onChange={(e) => setNewCafe({ ...newCafe, tagline: e.target.value })}
                    placeholder="e.g. Pure Veg Family Dining"
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                  />
                </div>

                {/* Owner Name */}
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Owner Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={newCafe.owner_name}
                    onChange={(e) => setNewCafe({ ...newCafe, owner_name: e.target.value })}
                    placeholder="e.g. Rajesh Kumar"
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                  />
                </div>

                {/* Contact Phone */}
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Phone Number *
                  </label>
                  <input
                    type="tel"
                    required
                    value={newCafe.phone}
                    onChange={(e) => setNewCafe({ ...newCafe, phone: e.target.value })}
                    placeholder="+91 98765 00000"
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                  />
                </div>

                {/* Email */}
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Owner Login Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={newCafe.email}
                    onChange={(e) => setNewCafe({ ...newCafe, email: e.target.value })}
                    placeholder="contact@urbanspoon.com"
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                  />
                </div>

                {/* Password */}
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Owner Password
                  </label>
                  <input
                    type="password"
                    minLength={6}
                    autoComplete="new-password"
                    value={newCafe.password}
                    onChange={(e) => setNewCafe({ ...newCafe, password: e.target.value })}
                    placeholder="Leave blank to generate one"
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                  />
                </div>

                {/* City */}
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    City
                  </label>
                  <select
                    value={newCafe.city}
                    onChange={(e) => setNewCafe({ ...newCafe, city: e.target.value })}
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 cursor-pointer"
                  >
                    <option value="Bengaluru">Bengaluru</option>
                    <option value="Mumbai">Mumbai</option>
                    <option value="Delhi">Delhi</option>
                    <option value="Hyderabad">Hyderabad</option>
                    <option value="Pune">Pune</option>
                    <option value="Chennai">Chennai</option>
                  </select>
                </div>
              </div>

              {/* Address */}
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                  Full Postal Address
                </label>
                <input
                  type="text"
                  value={newCafe.address}
                  onChange={(e) => setNewCafe({ ...newCafe, address: e.target.value })}
                  placeholder="e.g. 14, 80 Feet Rd, 4th Block, Koramangala, Bengaluru - 560034"
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                />
              </div>

              {/* Cuisine & Timings */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Cuisine Speciality
                  </label>
                  <input
                    type="text"
                    value={newCafe.cuisine}
                    onChange={(e) => setNewCafe({ ...newCafe, cuisine: e.target.value })}
                    placeholder="North Indian, Chinese"
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Tables (optional)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="200"
                    placeholder="Restaurant sets this in its panel"
                    value={newCafe.tables_count}
                    onChange={(e) => setNewCafe({ ...newCafe, tables_count: e.target.value })}
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    SaaS Plan
                  </label>
                  <select
                    value={newCafe.plan}
                    onChange={(e) => setNewCafe({ ...newCafe, plan: e.target.value })}
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 cursor-pointer"
                  >
                    {planOptions.map((plan) => (
                      <option key={plan.key} value={plan.key}>
                        {planLabel(plan)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Compliance & Banking */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    FSSAI License No.
                  </label>
                  <input
                    type="text"
                    value={newCafe.fssai_no}
                    onChange={(e) => setNewCafe({ ...newCafe, fssai_no: e.target.value })}
                    placeholder="14-digit FSSAI Number"
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Settlement UPI ID
                  </label>
                  <input
                    type="text"
                    value={newCafe.upi_id}
                    onChange={(e) => setNewCafe({ ...newCafe, upi_id: e.target.value })}
                    placeholder="e.g. restaurant@icici"
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                  />
                </div>
              </div>

              {/* Submit / Cancel Buttons */}
              <div className="flex justify-end gap-2.5 pt-4 border-t border-zinc-100 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setShowRegisterModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs cursor-pointer disabled:opacity-60"
                >
                  {submitting ? 'Registering…' : 'Register & Create QR Codes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Cafe Details & Tables Drawer */}
      {selectedCafe && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedCafe(null);
          }}
        >
          <div className="bg-white dark:bg-zinc-900 border-l border-zinc-200 dark:border-zinc-800 w-full max-w-xl h-full shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
            {/* Drawer Header */}
            <div className="p-4 sm:p-6 border-b border-zinc-100 dark:border-zinc-800 flex items-start justify-between">
              <div className="flex items-center gap-3">
                <CafeAvatar cafe={selectedCafe} className="w-12 h-12 rounded-2xl text-base" />
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-zinc-800 dark:text-zinc-100">
                      {selectedCafe.name}
                    </h3>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 uppercase">
                      {selectedCafe.plan}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-0.5">{selectedCafe.tagline || selectedCafe.city}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <ManageCafeButton cafeId={selectedCafe.id} cafeName={selectedCafe.name} />
                <button
                  onClick={() => setSelectedCafe(null)}
                  className="p-2 rounded-xl text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Tabs */}
            <div className="flex overflow-x-auto no-scrollbar border-b border-zinc-100 dark:border-zinc-800 px-4 sm:px-6 text-xs font-semibold gap-6">
              <button
                onClick={() => setActiveTab('tables')}
                className={`py-3 border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'tables'
                    ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 font-bold'
                    : 'border-transparent text-zinc-400 hover:text-zinc-700'
                }`}
              >
                QR Tables ({selectedCafe.tables ? selectedCafe.tables.length : selectedCafe.tables_count || 0})
              </button>
              <button
                onClick={() => setActiveTab('kyc')}
                className={`py-3 border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'kyc'
                    ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 font-bold'
                    : 'border-transparent text-zinc-400 hover:text-zinc-700'
                }`}
              >
                Compliance & Banking
              </button>
              <button
                onClick={() => setActiveTab('staff')}
                className={`py-3 border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'staff'
                    ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 font-bold'
                    : 'border-transparent text-zinc-400 hover:text-zinc-700'
                }`}
              >
                Staff Directory
              </button>
              {canSeeSupport && (
                <button
                  onClick={() => setActiveTab('support')}
                  className={`py-3 border-b-2 transition-colors cursor-pointer ${
                    activeTab === 'support'
                      ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 font-bold'
                      : 'border-transparent text-zinc-400 hover:text-zinc-700'
                  }`}
                >
                  Support & notes
                </button>
              )}
            </div>

            {/* Tab Contents */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {activeTab === 'support' && canSeeSupport && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
                    <div>
                      <p className="text-xs font-bold text-zinc-800 dark:text-zinc-200">Super Admin &amp; Support Console</p>
                      <p className="text-xs text-zinc-500 mt-0.5">Manage this cafe with full edit access (edit dishes, prices, settings) or open read-only.</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <ManageCafeButton cafeId={selectedCafe.id} cafeName={selectedCafe.name} />
                      <ViewAsButton cafeId={selectedCafe.id} cafeName={selectedCafe.name} />
                    </div>
                  </div>
                  <Link to={`/admin/support?q=${encodeURIComponent(selectedCafe.name || '')}`} className="block text-xs font-semibold text-zinc-700 hover:underline dark:text-zinc-200">
                    Their support tickets →
                  </Link>
                  <RestaurantNotes cafeId={selectedCafe.id} />
                </div>
              )}
              {activeTab === 'tables' && (
                <div className="space-y-4">
                  {/* Universal Standee Callout */}
                  <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <QrCode className="w-5 h-5 text-emerald-600 shrink-0" />
                      <div>
                        <h4 className="text-xs font-bold text-emerald-950 dark:text-emerald-100">
                          Universal QR Standee Kit
                        </h4>
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                          1 QR code for all tables or custom table standees.
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setQrModalCafe(selectedCafe)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer shrink-0"
                    >
                      Generate Standee
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <p className="text-xs text-zinc-500">
                      Each dining table is assigned a unique dine-in ordering QR code.
                    </p>
                    <span className="text-[11px] font-bold text-emerald-600">
                      {selectedCafe.active_tables_now || 0} Occupied Now
                    </span>
                  </div>

                  {!selectedCafe.tables ? (
                    <p className="text-xs text-zinc-400">Loading tables…</p>
                  ) : selectedCafe.tables.length === 0 ? (
                    <p className="text-xs text-zinc-400">This cafe has no tables yet.</p>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      {selectedCafe.tables.map((table) => (
                        <div
                          key={table.id}
                          className="p-3.5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/40 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-xl bg-zinc-800 text-white font-bold text-xs flex items-center justify-center shrink-0">
                              T{table.number}
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-xs text-zinc-800 dark:text-zinc-100 truncate">{table.name}</p>
                              <span className="text-[10px] text-zinc-400">{table.capacity || 4} Guests</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {table.qr_url && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => downloadTableQr(table.qr_url, `${selectedCafe?.slug || 'cafe'}-table-${table.number}-qr.png`)}
                                  title="Download table QR code"
                                  className="p-1 rounded-lg text-zinc-400 hover:text-emerald-600 cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                                <a
                                  href={table.qr_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  title="Open this table's ordering link"
                                  className="p-1 rounded-lg text-zinc-400 hover:text-emerald-600"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              </>
                            )}
                            <span
                              className={`text-[9px] font-bold uppercase px-2 py-0.5 rounded-full ${
                                table.status === 'occupied'
                                  ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}
                            >
                              {table.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'kyc' && (
                <div className="space-y-4 text-xs">
                  <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800 space-y-3">
                    <h4 className="font-bold text-zinc-800 dark:text-zinc-100">Statutory Documents</h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <span className="text-[10px] uppercase text-zinc-400 font-semibold block">FSSAI License</span>
                        <p className="font-mono font-bold text-zinc-700 dark:text-zinc-200">{selectedCafe.fssai_no || 'Not provided'}</p>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase text-zinc-400 font-semibold block">GSTIN</span>
                        <p className="font-mono font-bold text-zinc-700 dark:text-zinc-200">{selectedCafe.gstin || 'Not provided'}</p>
                      </div>
                    </div>
                  </div>

                  <DinerPaymentsCard cafe={selectedCafe} canEdit={canManage} onSave={(updates) => handlePaymentUpdate(selectedCafe.id, updates)} />

                  <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800 space-y-3">
                    <h4 className="font-bold text-zinc-800 dark:text-zinc-100">Settlement & Bank Details</h4>
                    <div className="space-y-2">
                      <div>
                        <span className="text-[10px] uppercase text-zinc-400 font-semibold block">UPI ID for Payouts</span>
                        <p className="font-mono font-bold text-emerald-600">{selectedCafe.upi_id || 'Not provided'}</p>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase text-zinc-400 font-semibold block">Bank Account</span>
                        <p className="font-medium text-zinc-700 dark:text-zinc-200">{selectedCafe.bank_name || 'Not provided'}</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'staff' && (
                <div className="space-y-3 text-xs">
                  {!selectedCafe.staff && <p className="text-zinc-400">Loading staff…</p>}
                  {selectedCafe.staff && selectedCafe.staff.length === 0 && <p className="text-zinc-400">No staff accounts.</p>}
                  {(selectedCafe.staff || []).map((member) => (
                    <div
                      key={member.id}
                      className="p-3.5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/40 flex items-center justify-between"
                    >
                      <div>
                        <p className="font-bold text-xs text-zinc-800 dark:text-zinc-100">{member.name}</p>
                        <span className="text-[11px] text-zinc-400">{member.email || member.phone}</span>
                      </div>
                      <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                        {member.role}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Drawer Footer */}
            <div className="p-4 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3 flex-wrap">
              <button
                type="button"
                onClick={() => setQrModalCafe(selectedCafe)}
                className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <QrCode className="w-4 h-4" />
                Generate & Dispatch QR Standee
              </button>
            </div>
          </div>
        </div>
      )}

      {createdCredentials && (
        <div className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-4 sm:p-6 w-full max-w-md shadow-2xl my-auto max-h-[90vh] overflow-y-auto space-y-4">
            <div>
              <h3 className="text-base font-bold text-zinc-800 dark:text-zinc-100">Owner login created</h3>
              <p className="text-xs text-zinc-500 mt-1">
                Share these credentials with the owner of {createdCredentials.name}. The password is shown only once.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-xs space-y-2">
              <div>
                <span className="text-[10px] uppercase font-semibold text-zinc-400 block">Email</span>
                <p className="font-mono font-bold text-zinc-800 dark:text-zinc-100 break-all">{createdCredentials.email}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase font-semibold text-zinc-400 block">Temporary password</span>
                <p className="font-mono font-bold text-emerald-600 break-all select-all">{createdCredentials.password}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={copyPassword}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedPassword ? 'Copied' : 'Copy password'}
              </button>
              <button
                onClick={() => setCreatedCredentials(null)}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Universal QR Standee Modal for Admin */}
      <UniversalQrStandeeModal
        isOpen={!!qrModalCafe}
        onClose={() => setQrModalCafe(null)}
        cafe={qrModalCafe}
        isAdmin={true}
      />
    </div>
  );
}

/** The restaurant's own logo (from its profile), or its initials until it uploads one. */
function CafeAvatar({ cafe, className }) {
  const [broken, setBroken] = useState(false);
  const logo = cafe?.logo_url ? assetUrl(cafe.logo_url) : '';
  useEffect(() => setBroken(false), [logo]);
  if (logo && !broken) {
    return (
      <img
        src={logo}
        alt=""
        onError={() => setBroken(true)}
        className={`${className} shrink-0 border border-zinc-200 bg-white object-cover dark:border-zinc-700`}
      />
    );
  }
  return (
    <div className={`${className} flex shrink-0 items-center justify-center border border-emerald-500/20 bg-emerald-500/10 font-bold text-emerald-600`}>
      {(cafe?.name || 'CR').substring(0, 2).toUpperCase()}
    </div>
  );
}

const UPI_PATTERN = /^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9]{1,30}$/;

/**
 * How this restaurant's diners pay: "Pay first" (the kitchen waits for UPI or online payment) or "Pay after the
 * meal", and the UPI ID payments go to. Pay first only applies with a real UPI ID (or online payments set up).
 */
function DinerPaymentsCard({ cafe, canEdit, onSave }) {
  const [upi, setUpi] = useState(cafe.upi_id || '');
  const [saving, setSaving] = useState(false);
  useEffect(() => setUpi(cafe.upi_id || ''), [cafe.id, cafe.upi_id]);

  const mode = cafe.payment_mode || 'pay_now';
  const upiChanged = upi.trim() !== (cafe.upi_id || '');
  const upiValid = UPI_PATTERN.test(upi.trim());

  const save = async (updates) => {
    setSaving(true);
    await onSave(updates);
    setSaving(false);
  };

  const status =
    mode === 'pay_after'
      ? { tone: 'text-zinc-600 dark:text-zinc-300', text: 'Orders go straight to the kitchen; guests pay after the meal.' }
      : cafe.pay_first_active
        ? { tone: 'text-emerald-600', text: 'Pay first is on: the kitchen starts once the guest has paid.' }
        : { tone: 'text-amber-600', text: 'Pay first is chosen but there is no online payment or UPI ID, so orders go straight to the kitchen.' };
  const online = cafe.online_payment || {};
  const onlineText = !online.connected
    ? { tone: 'text-zinc-500', text: 'Not connected. The owner connects their own Razorpay in Settings.' }
    : online.status === 'failed'
      ? { tone: 'text-rose-600', text: 'Connected, but Razorpay is refusing the saved keys. The owner should update them in Settings.' }
      : online.active
        ? { tone: 'text-emerald-600', text: `On${online.mode === 'test' ? ' (test keys: no real money)' : ''}. Guests pay inside the menu; money goes to the restaurant.` }
        : { tone: 'text-amber-600', text: 'Connected but paused by the owner.' };

  return (
    <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800 space-y-3">
      <h4 className="font-bold text-zinc-800 dark:text-zinc-100">Diner payments</h4>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="When diners pay">
        {[
          { id: 'pay_now', label: 'Pay first', hint: 'Before the kitchen starts' },
          { id: 'pay_after', label: 'Pay after', hint: 'At the end of the meal' },
        ].map((opt) => (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={mode === opt.id}
            disabled={!canEdit || saving || mode === opt.id}
            onClick={() => save({ payment_mode: opt.id })}
            className={`rounded-xl border px-3 py-2 text-left transition-colors disabled:cursor-default ${
              mode === opt.id
                ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/10'
                : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-zinc-400 disabled:opacity-60'
            }`}
          >
            <span className="block text-xs font-bold text-zinc-800 dark:text-zinc-100">{opt.label}</span>
            <span className="block text-[10px] text-zinc-500">{opt.hint}</span>
          </button>
        ))}
      </div>
      <p className={`text-[11px] font-medium ${status.tone}`}>{status.text}</p>

      <div>
        <p className="text-[10px] uppercase text-zinc-400 font-semibold mb-1">Online payment (own Razorpay)</p>
        <p className={`text-[11px] font-medium ${onlineText.tone}`}>{onlineText.text}</p>
      </div>

      <div>
        <label htmlFor="admin-cafe-upi" className="text-[10px] uppercase text-zinc-400 font-semibold block mb-1">
          UPI ID diners pay to
        </label>
        <div className="flex gap-2">
          <input
            id="admin-cafe-upi"
            value={upi}
            onChange={(e) => setUpi(e.target.value)}
            placeholder="restaurant@okhdfcbank"
            disabled={!canEdit || saving}
            className="min-w-0 flex-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 font-mono text-xs text-zinc-800 dark:text-zinc-100 outline-none focus:border-emerald-500"
          />
          {canEdit && (
            <button
              type="button"
              disabled={!upiChanged || !upiValid || saving}
              onClick={() => save({ upi_id: upi.trim() })}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              Save
            </button>
          )}
        </div>
        {upiChanged && upi.trim() && !upiValid && <p className="mt-1 text-[10px] text-rose-600">Use the name@bank format, e.g. restaurant@okhdfcbank.</p>}
        {!cafe.upi_id && !upiChanged && <p className="mt-1 text-[10px] text-zinc-400">Not provided yet.</p>}
      </div>
    </div>
  );
}

export default AdminRestaurantsView;
