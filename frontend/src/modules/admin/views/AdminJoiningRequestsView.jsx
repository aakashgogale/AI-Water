import React, { useState, useEffect } from 'react';
import {
  Store,
  CheckCircle2,
  XCircle,
  Clock,
  Phone,
  Mail,
  MapPin,
  FileCheck2,
  Sparkles,
  Search,
  Filter,
  Eye,
  Building,
  CreditCard,
  ShieldCheck,
  Download,
  Copy,
  Check,
  X,
  ExternalLink,
  ChevronRight,
  FileText,
  AlertCircle,
  RefreshCw,
  QrCode,
  Calendar,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { cn } from '@/shared/lib/cn';
import { errorMessage } from '@/modules/restaurant/api/client';

/*
 * The dossier shows only what the restaurant actually gave. Nothing here is checked against a government register,
 * so licence numbers get a format check and a link to look them up, never a "Verified" badge.
 */
const PLACEHOLDER_UPI = new Set(['cafe@upi']); // stored by older sign-ups that gave no UPI ID: nobody's account
const realUpi = (cafe) => {
  const v = String(cafe?.upi_id || '').trim();
  return v && !PLACEHOLDER_UPI.has(v.toLowerCase()) ? v : '';
};
const FSSAI_RE = /^\d{14}$/;
// 2-digit state code, 10-character PAN, entity number, "Z", check character.
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const formatOf = (value, re) => (!value ? 'missing' : re.test(String(value).trim().toUpperCase()) ? 'ok' : 'bad');
const FSSAI_LOOKUP = 'https://foscos.fssai.gov.in/';
const GSTIN_LOOKUP = 'https://services.gst.gov.in/services/searchtp';

function NotProvided({ children = 'Not provided' }) {
  return <span className="font-medium text-zinc-400">{children}</span>;
}

/** Format only: "Format OK · not verified", "Doesn't look right" or "Not provided". */
function FormatBadge({ state, rule }) {
  if (state === 'ok') {
    return (
      <span className="text-[9px] font-bold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded dark:bg-sky-950/40 dark:text-sky-300">
        Format OK · not verified
      </span>
    );
  }
  if (state === 'bad') {
    return (
      <span className="text-[9px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded dark:bg-amber-950/40 dark:text-amber-300" title={rule}>
        Doesn&apos;t look right
      </span>
    );
  }
  return <span className="text-[9px] font-bold text-zinc-500 bg-zinc-100 px-1.5 py-0.5 rounded dark:bg-zinc-800">Not provided</span>;
}

/** How this restaurant's guests pay, from its real setup (HelloTable never holds or settles the money). */
function howGuestsPay(cafe) {
  const ways = [];
  const online = cafe?.online_payment;
  if (online?.active) ways.push(`Online through its own Razorpay${online.mode === 'test' ? ' (test mode)' : ''}`);
  const upi = realUpi(cafe);
  if (upi) ways.push(`UPI to ${upi}`);
  return ways.length ? ways.join(' · ') : 'At the counter only (no UPI ID or online payment set up yet)';
}

export function AdminJoiningRequestsView() {
  const [restaurants, setRestaurants] = useState(() => adminService.getRestaurantsSync());
  const [loading, setLoading] = useState(false);
  const [actionNotice, setActionNotice] = useState('');

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [statusTab, setStatusTab] = useState('all'); // 'all' | 'pending' | 'approved' | 'rejected'
  const [cityFilter, setCityFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState('all');

  // Selected Restaurant for Deep Inspection Modal
  const [inspectCafe, setInspectCafe] = useState(null);
  const [copiedGstin, setCopiedGstin] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);

  const loadData = async (manual = false) => {
    if (manual) setLoading(true);
    const data = await adminService.getRestaurants();
    setRestaurants(data);
    if (manual) setLoading(false);
  };

  useEffect(() => {
    loadData(false);
  }, []);

  const handleApprove = async (cafeId, name) => {
    if (!cafeId || cafeId === 'undefined') return;
    try {
      await adminService.approveRestaurant(cafeId);
    } catch (err) {
      showNotice(errorMessage(err));
      return;
    }
    setRestaurants((prev) =>
      (prev || []).map((r) =>
        r && r.id === cafeId ? { ...r, status: 'approved', platform_is_active: true } : r
      )
    );
    setInspectCafe((prev) => (prev && prev.id === cafeId ? { ...prev, status: 'approved', platform_is_active: true } : prev));
    showNotice(`Approved ${name || 'Restaurant'}. The owner can now sign in.`);
  };

  const handleReject = async (cafeId, name) => {
    if (!cafeId || cafeId === 'undefined') return;
    try {
      await adminService.rejectRestaurant(cafeId);
    } catch (err) {
      showNotice(errorMessage(err));
      return;
    }
    setRestaurants((prev) =>
      (prev || []).map((r) =>
        r && r.id === cafeId ? { ...r, status: 'rejected', platform_is_active: false } : r
      )
    );
    setInspectCafe((prev) => (prev && prev.id === cafeId ? { ...prev, status: 'rejected', platform_is_active: false } : prev));
    showNotice(`Application for ${name || 'Restaurant'} marked as Rejected.`);
  };

  const handleCopy = (text, type) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    if (type === 'gstin') {
      setCopiedGstin(true);
      setTimeout(() => setCopiedGstin(false), 2000);
    } else {
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 2000);
    }
  };

  const showNotice = (msg) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(''), 3500);
  };

  // Filter logic (100% null-safe)
  const filtered = (restaurants || []).filter((r) => {
    if (!r) return false;
    const q = (searchQuery || '').toLowerCase().trim();
    const name = (r.name || '').toLowerCase();
    const owner = (r.owner_name || '').toLowerCase();
    const city = (r.city || '').toLowerCase();
    const phone = r.phone || '';
    const email = (r.email || '').toLowerCase();
    const fssai = r.fssai_no || '';
    const gstin = (r.gstin || '').toLowerCase();

    const matchesSearch =
      !q ||
      name.includes(q) ||
      owner.includes(q) ||
      city.includes(q) ||
      phone.includes(q) ||
      email.includes(q) ||
      fssai.includes(q) ||
      gstin.includes(q);

    const matchesStatus =
      statusTab === 'all'
        ? true
        : statusTab === 'pending'
        ? (r.status === 'pending_approval' || r.status === 'pending')
        : statusTab === 'approved'
        ? (r.status === 'approved' || (r.platform_is_active && r.status !== 'rejected'))
        : statusTab === 'rejected'
        ? r.status === 'rejected'
        : true;

    const matchesCity = cityFilter === 'all' || r.city === cityFilter;
    const matchesPlan = planFilter === 'all' || r.plan === planFilter;

    return matchesSearch && matchesStatus && matchesCity && matchesPlan;
  });

  const pendingCount = (restaurants || []).filter((r) => r && (r.status === 'pending_approval' || r.status === 'pending')).length;
  const approvedCount = (restaurants || []).filter((r) => r && (r.status === 'approved' || (r.platform_is_active && r.status !== 'rejected'))).length;
  const rejectedCount = (restaurants || []).filter((r) => r && r.status === 'rejected').length;

  const citiesList = Array.from(new Set((restaurants || []).map((r) => r?.city).filter(Boolean)));

  return (
    <div className="space-y-6 max-w-[1750px] mx-auto">
      {/* Toast Notice */}
      {actionNotice && (
        <div className="fixed bottom-6 right-6 z-50 bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 px-4 py-2.5 rounded-xl shadow-xl flex items-center gap-2 text-xs font-semibold animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Sparkles className="w-4 h-4 text-emerald-400" />
          <span>{actionNotice}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
            PARTNERSHIP ONBOARDING & LEGAL COMPLIANCE
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight mt-0.5">
            Restaurant Joining Requests & KYC Dossiers
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Comprehensive tabular ledger of incoming restaurant partnership applications, FSSAI compliance, GST verification, and 1-click approvals.
          </p>
        </div>

        <button
          onClick={() => loadData(true)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer w-fit"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Applications</span>
        </button>
      </div>

      {/* KPI Stat Cards Strip (Eatiefy Pastel Palette) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-[#F0F7FF] dark:bg-sky-950/25 border border-[#DCEAFC] dark:border-sky-800/40 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-[#1F5396] dark:text-sky-400">Total Applications</span>
          <p className="text-xl sm:text-2xl font-extrabold text-zinc-900 dark:text-zinc-100 mt-0.5">{restaurants.length}</p>
          <span className="text-[10px] text-zinc-500 font-medium">All registered cafes</span>
        </div>

        <div className="p-4 rounded-2xl bg-[#FEF9EE] dark:bg-amber-950/25 border border-[#FDE8C7] dark:border-amber-800/40 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase text-[#7C5317] dark:text-amber-400">
              Pending KYC Review
            </span>
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
          </div>
          <p className="text-xl sm:text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-0.5">{pendingCount}</p>
          <span className="text-[10px] text-amber-700/80 dark:text-amber-300 font-semibold">
            Action required under 12 hrs
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-[#EEFBF4] dark:bg-emerald-950/25 border border-[#D2F4E3] dark:border-emerald-800/40 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-[#22563F] dark:text-emerald-400">
            Verified & Live Cafes
          </span>
          <p className="text-xl sm:text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">{approvedCount}</p>
          <span className="text-[10px] text-emerald-700/80 dark:text-emerald-300 font-semibold">Live ordering enabled</span>
        </div>

        <div className="p-4 rounded-2xl bg-[#FFF4F4] dark:bg-rose-950/25 border border-[#FEDADA] dark:border-rose-800/40 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-[#872D2D] dark:text-rose-400">Rejected / On Hold</span>
          <p className="text-xl sm:text-2xl font-extrabold text-rose-600 dark:text-rose-400 mt-0.5">{rejectedCount}</p>
          <span className="text-[10px] text-zinc-500 font-medium">Incomplete KYC documents</span>
        </div>
      </div>

      {/* Filter Tabs & Toolbar */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 p-4 rounded-2xl shadow-xs space-y-3.5">
        {/* Status Pills */}
        <div className="flex items-center gap-2 flex-wrap border-b border-zinc-100 dark:border-zinc-800 pb-3">
          <button
            type="button"
            onClick={() => setStatusTab('all')}
            className={cn(
              'px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer',
              statusTab === 'all'
                ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs'
                : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white bg-zinc-50 dark:bg-zinc-800/60'
            )}
          >
            All Applications ({restaurants.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusTab('pending')}
            className={cn(
              'flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border',
              statusTab === 'pending'
                ? 'bg-amber-500 text-zinc-950 border-amber-500 shadow-xs'
                : 'bg-amber-50/60 border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-900/60 dark:text-amber-300'
            )}
          >
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            <span>Pending Review ({pendingCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusTab('approved')}
            className={cn(
              'flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border',
              statusTab === 'approved'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                : 'bg-emerald-50/60 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-900/60 dark:text-emerald-300'
            )}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>Verified & Live ({approvedCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusTab('rejected')}
            className={cn(
              'px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer',
              statusTab === 'rejected'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white bg-zinc-50 dark:bg-zinc-800/60'
            )}
          >
            Rejected ({rejectedCount})
          </button>
        </div>

        {/* Search & Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-6 relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by restaurant name, owner, city, phone, FSSAI, or GSTIN..."
              className="w-full pl-9 pr-4 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
            />
          </div>

          <div className="sm:col-span-3 flex items-center gap-1.5 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 rounded-xl px-2.5 py-1.5 text-xs">
            <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              className="bg-transparent text-xs font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer w-full"
            >
              <option value="all">All Cities</option>
              {citiesList.map((city) => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3 flex items-center gap-1.5 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 rounded-xl px-2.5 py-1.5 text-xs">
            <Filter className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <select
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="bg-transparent text-xs font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer w-full"
            >
              <option value="all">All SaaS Plans</option>
              <option value="free">Starter Free</option>
              <option value="pro">Growth Pro (₹1,499/mo)</option>
              <option value="enterprise">Omni Enterprise</option>
            </select>
          </div>
        </div>
      </div>

      {/* FULL HORIZONTAL & VERTICAL TABLE VIEW */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200/90 dark:border-zinc-800 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-5 py-3.5 whitespace-nowrap">Restaurant & Brand</th>
                <th className="px-5 py-3.5 whitespace-nowrap">Owner & Contact</th>
                <th className="px-5 py-3.5 whitespace-nowrap">Legal KYC & Compliance</th>
                <th className="px-5 py-3.5 whitespace-nowrap">Location & Floor</th>
                <th className="px-5 py-3.5 whitespace-nowrap">SaaS Plan</th>
                <th className="px-5 py-3.5 whitespace-nowrap">Submitted</th>
                <th className="px-5 py-3.5 whitespace-nowrap">Status</th>
                <th className="px-5 py-3.5 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
              {filtered.map((cafe) => {
                const isPending = cafe.status === 'pending_approval';
                const isApproved = cafe.status === 'approved' || cafe.platform_is_active;
                const isRejected = cafe.status === 'rejected';

                return (
                  <tr
                    key={cafe.id}
                    onClick={() => setInspectCafe(cafe)}
                    className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer group"
                  >
                    {/* Column 1: Restaurant & Brand */}
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3 min-w-[200px]">
                        <div className="w-10 h-10 rounded-xl bg-zinc-800 text-white font-extrabold text-xs flex items-center justify-center shrink-0 shadow-2xs">
                          {(cafe.name || 'CR').substring(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <p className="font-bold text-zinc-900 dark:text-zinc-100 text-sm group-hover:text-indigo-600 transition-colors">
                            {cafe.name || 'Unnamed Establishment'}
                          </p>
                          <p className="text-[11px] text-zinc-400 line-clamp-1 mt-0.5 capitalize">
                            {cafe.business_type ? `${cafe.business_type} • ` : ''}{cafe.cuisine || cafe.tagline || 'Cafe & Bistro'}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Column 2: Owner & Contact */}
                    <td className="px-5 py-4">
                      <div className="min-w-[170px] space-y-0.5">
                        <p className="font-semibold text-zinc-800 dark:text-zinc-200">
                          {cafe.owner_name || 'Owner'}
                        </p>
                        <p className="text-[11px] text-zinc-500 font-mono flex items-center gap-1">
                          <Phone className="w-3 h-3 text-zinc-400" />
                          <span>{cafe.phone || 'N/A'}</span>
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate max-w-[160px]">
                          {cafe.email || 'N/A'}
                        </p>
                      </div>
                    </td>

                    {/* Column 3: Legal KYC & Compliance */}
                    <td className="px-5 py-4">
                      <div className="space-y-1 min-w-[190px]">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-bold text-zinc-500">FSSAI</span>
                          <span className="text-[10px] text-zinc-400 font-mono">
                            {cafe.fssai_no ? `••••${String(cafe.fssai_no).slice(-4)}` : '—'}
                          </span>
                          <FormatBadge state={formatOf(cafe.fssai_no, FSSAI_RE)} rule="An FSSAI licence number is 14 digits." />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-bold text-zinc-500">GSTIN</span>
                          <span className="text-[10px] text-zinc-400 font-mono">
                            {cafe.gstin ? `••••${String(cafe.gstin).slice(-4)}` : '—'}
                          </span>
                          <FormatBadge state={formatOf(cafe.gstin, GSTIN_RE)} rule="A GSTIN is 15 characters, e.g. 29ABCDE1234F1Z5." />
                        </div>
                        <p className="text-[10px] text-zinc-400 truncate max-w-[180px]">
                          Bank: {cafe.bank_name ? String(cafe.bank_name).split('(')[0] : 'not provided'}
                        </p>
                      </div>
                    </td>

                    {/* Column 4: Location & Floor */}
                    <td className="px-5 py-4">
                      <div className="min-w-[160px] space-y-0.5">
                        <p className="font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-zinc-400" />
                          <span>{cafe.city || <NotProvided>City not given</NotProvided>}</span>
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate max-w-[160px]" title={cafe.address}>
                          {cafe.address || <NotProvided>No address given</NotProvided>}
                        </p>
                        <p className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                          {cafe.tables_count ? `${cafe.tables_count} tables set up` : 'Tables: restaurant sets them up'}
                        </p>
                      </div>
                    </td>

                    {/* Column 5: SaaS Plan */}
                    <td className="px-5 py-4">
                      <div className="min-w-[110px] space-y-1">
                        <span
                          className={cn(
                            'inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider',
                            cafe.plan === 'enterprise'
                              ? 'bg-purple-50 text-purple-700 border border-purple-200 dark:bg-purple-950/40 dark:text-purple-300'
                              : cafe.plan === 'pro'
                              ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300'
                              : 'bg-zinc-100 text-zinc-700 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
                          )}
                        >
                          {cafe.plan || 'free'} Plan
                        </span>
                        <p className="text-[10px] text-zinc-400 font-medium">5.0% take-rate</p>
                      </div>
                    </td>

                    {/* Column 6: Submitted Date */}
                    <td className="px-5 py-4">
                      <div className="min-w-[110px]">
                        <p className="font-medium text-zinc-700 dark:text-zinc-300">
                          {cafe.created_at ? new Date(cafe.created_at).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          }) : 'Recently'}
                        </p>
                        <span className="text-[10px] text-zinc-400">Under 12h review</span>
                      </div>
                    </td>

                    {/* Column 7: Status */}
                    <td className="px-5 py-4">
                      {isPending ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                          PENDING KYC
                        </span>
                      ) : isApproved ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
                          <CheckCircle2 className="w-3 h-3" />
                          VERIFIED LIVE
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800">
                          <XCircle className="w-3 h-3" />
                          REJECTED
                        </span>
                      )}
                    </td>

                    {/* Column 8: Actions */}
                    <td className="px-5 py-4 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => setInspectCafe(cafe)}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                          title="Inspect Full Application Details"
                        >
                          <Eye className="w-4 h-4" />
                        </button>

                        {isPending && (
                          <>
                            <button
                              onClick={() => handleReject(cafe.id, cafe.name)}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                            >
                              Reject
                            </button>
                            <button
                              onClick={() => handleApprove(cafe.id, cafe.name)}
                              className="px-3 py-1 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors cursor-pointer"
                            >
                              Approve
                            </button>
                          </>
                        )}

                        {isApproved && (
                          <span className="text-[10px] font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md">
                            Active
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {filtered.length === 0 && (
            <div className="p-12 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-zinc-300 mx-auto" />
              <h4 className="text-xs font-bold text-zinc-700 dark:text-zinc-300">No applications found</h4>
              <p className="text-[11px] text-zinc-400">Try adjusting your search criteria or status filter.</p>
            </div>
          )}
        </div>
      </div>

      {/* COMPREHENSIVE DOSSIER MODAL ("VIEW FULL RESTAURANT DETAILS") */}
      {inspectCafe && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 sm:p-7 w-full max-w-2xl shadow-2xl animate-in zoom-in-95 duration-150 my-8 space-y-5">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-4 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-zinc-800 text-white font-extrabold text-base flex items-center justify-center shadow-xs">
                  {(inspectCafe.name || 'CR').substring(0, 2).toUpperCase()}
                </div>
                <div>
                  <h3 className="font-extrabold text-lg text-zinc-800 dark:text-zinc-100 flex items-center gap-2">
                    <span>{inspectCafe.name || 'Unnamed Cafe'}</span>
                    <span
                      className={cn(
                        'text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border',
                        inspectCafe.status === 'pending_approval'
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      )}
                    >
                      {inspectCafe.status === 'pending_approval' ? 'Pending Review' : 'Verified & Live'}
                    </span>
                  </h3>
                  <p className="text-xs text-zinc-400 font-medium">
                    {inspectCafe.city || 'City not given'} • Applied on {inspectCafe.created_at ? new Date(inspectCafe.created_at).toLocaleDateString('en-IN') : 'Recently'}
                  </p>
                </div>
              </div>

              <button
                onClick={() => setInspectCafe(null)}
                className="p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Structured 2-Column Vertical & Horizontal Dossier */}
            <div className="space-y-4 text-xs">
              {/* Panel 1: Business Identity & Contact */}
              <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/70 dark:border-zinc-700/70 space-y-3">
                <div className="flex items-center justify-between border-b border-zinc-200/60 dark:border-zinc-700/60 pb-2">
                  <span className="font-bold text-[11px] uppercase tracking-wider text-zinc-500">
                    Business Profile & Location
                  </span>
                  <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                    Plan: {(inspectCafe.plan || 'free').toUpperCase()}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <span className="text-[10px] text-zinc-400 uppercase font-semibold">Store Brand & Type</span>
                    <p className="font-bold text-zinc-800 dark:text-zinc-100 flex items-center gap-1.5">
                      <span>{inspectCafe.name || 'Unnamed Cafe'}</span>
                      {inspectCafe.business_type && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300">
                          {inspectCafe.business_type}
                        </span>
                      )}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 uppercase font-semibold">Cuisine & Category</span>
                    <p className="font-medium text-zinc-700 dark:text-zinc-200">{inspectCafe.cuisine || <NotProvided />}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 uppercase font-semibold">Owner / Operator Name</span>
                    <p className="font-bold text-zinc-800 dark:text-zinc-100">{inspectCafe.owner_name || <NotProvided />}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 uppercase font-semibold">Contact Mobile</span>
                    <p className="font-mono font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-zinc-400" />
                      {inspectCafe.phone || inspectCafe.owner_phone ? (
                        <a href={`tel:${inspectCafe.phone || inspectCafe.owner_phone}`} className="hover:underline">
                          {inspectCafe.phone || inspectCafe.owner_phone}
                        </a>
                      ) : (
                        <span className="text-zinc-400">Not specified</span>
                      )}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 uppercase font-semibold">Registered Email</span>
                    <p className="font-medium text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-zinc-400" />
                      {inspectCafe.email || inspectCafe.owner_email ? (
                        <a href={`mailto:${inspectCafe.email || inspectCafe.owner_email}`} className="hover:underline">
                          {inspectCafe.email || inspectCafe.owner_email}
                        </a>
                      ) : (
                        <span className="text-zinc-400">Not specified</span>
                      )}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 uppercase font-semibold">Operating Hours</span>
                    <p className="font-medium text-zinc-700 dark:text-zinc-200">
                      {inspectCafe.opening_time && inspectCafe.closing_time ? (
                        `${inspectCafe.opening_time} - ${inspectCafe.closing_time}`
                      ) : (
                        <NotProvided />
                      )}
                    </p>
                  </div>
                </div>

                <div className="pt-2 border-t border-zinc-200/60 dark:border-zinc-700/60">
                  <span className="text-[10px] text-zinc-400 uppercase font-semibold">Full Physical Address</span>
                  <p className="font-medium text-zinc-700 dark:text-zinc-200 mt-0.5">
                    {inspectCafe.address ? (
                      [inspectCafe.address, inspectCafe.city].filter(Boolean).join(', ')
                    ) : inspectCafe.city ? (
                      <>
                        {inspectCafe.city} <NotProvided>(no street address given)</NotProvided>
                      </>
                    ) : (
                      <NotProvided />
                    )}
                  </p>
                </div>
              </div>

              {/* Panel 2: Legal Compliance & FSSAI / GST */}
              <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/70 dark:border-zinc-700/70 space-y-3">
                <span className="font-bold text-[11px] uppercase tracking-wider text-zinc-500 block border-b border-zinc-200/60 dark:border-zinc-700/60 pb-2">
                  Licences & tax (as entered by the restaurant)
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* FSSAI License */}
                  <div className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase text-zinc-400">FSSAI License</span>
                      <FormatBadge state={formatOf(inspectCafe.fssai_no, FSSAI_RE)} rule="An FSSAI licence number is 14 digits." />
                    </div>
                    <p className="font-mono font-bold text-zinc-800 dark:text-zinc-100 text-xs">
                      {inspectCafe.fssai_no || <NotProvided />}
                    </p>
                    <a href={FSSAI_LOOKUP} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[10px] font-medium text-indigo-600 hover:underline">
                      Check it on FoSCoS (FSSAI) <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  {/* GSTIN Number */}
                  <div className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase text-zinc-400">GSTIN Registration</span>
                      <span className="flex items-center gap-2">
                        <FormatBadge state={formatOf(inspectCafe.gstin, GSTIN_RE)} rule="A GSTIN is 15 characters, e.g. 29ABCDE1234F1Z5." />
                        {inspectCafe.gstin && (
                          <button
                            onClick={() => handleCopy(inspectCafe.gstin, 'gstin')}
                            className="text-[10px] text-zinc-400 hover:text-zinc-600 flex items-center gap-1 cursor-pointer"
                          >
                            {copiedGstin ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            <span>{copiedGstin ? 'Copied' : 'Copy'}</span>
                          </button>
                        )}
                      </span>
                    </div>
                    <p className="font-mono font-bold text-zinc-800 dark:text-zinc-100 text-xs">
                      {inspectCafe.gstin || <NotProvided>Not provided (optional for small businesses)</NotProvided>}
                    </p>
                    <a href={GSTIN_LOOKUP} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[10px] font-medium text-indigo-600 hover:underline">
                      Check it on the GST portal <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              </div>

              {/* Panel 3: Banking & Payout Settlement Setup */}
              <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/70 dark:border-zinc-700/70 space-y-3">
                <span className="font-bold text-[11px] uppercase tracking-wider text-zinc-500 block border-b border-zinc-200/60 dark:border-zinc-700/60 pb-2">
                  Payments & bank details
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <span className="text-[10px] text-zinc-400 uppercase font-semibold">Bank Name & Branch</span>
                    <p className="font-medium text-zinc-800 dark:text-zinc-100">{inspectCafe.bank_name || <NotProvided />}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 uppercase font-semibold">Business UPI ID</span>
                    <p className="font-mono font-bold text-zinc-800 dark:text-zinc-200 flex items-center justify-between">
                      {realUpi(inspectCafe) ? (
                        <>
                          <span>{realUpi(inspectCafe)}</span>
                          <button
                            onClick={() => handleCopy(realUpi(inspectCafe), 'upi')}
                            className="text-[10px] text-zinc-400 hover:text-zinc-600 p-1 cursor-pointer"
                          >
                            {copiedUpi ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                          </button>
                        </>
                      ) : (
                        <NotProvided />
                      )}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 uppercase font-semibold">How guests pay</span>
                    <p className="font-medium text-zinc-700 dark:text-zinc-300">{howGuestsPay(inspectCafe)}</p>
                    <p className="text-[10px] text-zinc-400">Straight to the restaurant. HelloTable doesn&apos;t hold or settle guest payments.</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 uppercase font-semibold">Floor Capacity</span>
                    <p className="font-bold text-emerald-600">{inspectCafe.tables_count ? `${inspectCafe.tables_count} Active QR Tables` : 'Set by the restaurant in its panel'}</p>
                  </div>
                </div>
              </div>
            </div>

            {inspectCafe.status === 'pending_approval' && formatOf(inspectCafe.fssai_no, FSSAI_RE) !== 'ok' && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] font-medium text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  {inspectCafe.fssai_no
                    ? "The FSSAI licence number doesn't look right (it should be 14 digits). Check it with the restaurant before approving."
                    : 'No FSSAI licence number was given. Ask the restaurant for it before approving.'}
                </span>
              </div>
            )}

            {/* Modal Bottom Actions */}
            <div className="flex items-center justify-between gap-3 pt-3 border-t border-zinc-100 dark:border-zinc-800">
              <button
                onClick={() => setInspectCafe(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
              >
                Close Dossier
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!inspectCafe?.id}
                  onClick={() => {
                    const id = inspectCafe?.id;
                    const name = inspectCafe?.name;
                    setInspectCafe(null);
                    if (id) {
                      handleReject(id, name);
                    }
                  }}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Reject Application
                </button>

                <button
                  type="button"
                  disabled={!inspectCafe?.id}
                  onClick={() => {
                    const id = inspectCafe?.id;
                    const name = inspectCafe?.name;
                    setInspectCafe(null);
                    if (id) {
                      handleApprove(id, name);
                    }
                  }}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                >
                  Approve & Onboard Cafe ✓
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminJoiningRequestsView;
