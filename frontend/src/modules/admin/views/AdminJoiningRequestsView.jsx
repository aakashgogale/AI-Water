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
  ShieldAlert,
} from 'lucide-react';
import { adminService } from '../services/adminService';

export function AdminJoiningRequestsView() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionNotice, setActionNotice] = useState('');

  const loadRequests = async () => {
    setLoading(true);
    const data = await adminService.getRestaurants();
    setRequests(data.filter((r) => r.status === 'pending_approval'));
    setLoading(false);
  };

  useEffect(() => {
    loadRequests();
  }, []);

  const handleApprove = async (cafeId, name) => {
    await adminService.approveRestaurant(cafeId);
    setRequests((prev) => prev.filter((r) => r.id !== cafeId));
    showNotice(`Successfully approved ${name}! Onboarding email sent.`);
  };

  const handleReject = async (cafeId, name) => {
    await adminService.rejectRestaurant(cafeId);
    setRequests((prev) => prev.filter((r) => r.id !== cafeId));
    showNotice(`Rejected onboarding request for ${name}.`);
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
      <div>
        <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
          Onboarding & KYC
        </span>
        <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
          New Joining Requests
        </h1>
        <p className="text-xs text-zinc-500 mt-0.5">
          Review restaurant partnership applications, verify compliance documents, and approve access to the platform.
        </p>
      </div>

      {/* Counter card */}
      <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/60 rounded-2xl p-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center font-bold">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
              {requests.length} Applications Awaiting Review
            </p>
            <p className="text-[11px] text-amber-700/80 dark:text-amber-400">
              Avg verification time is under 12 hours. Approving a restaurant enables live menu ordering immediately.
            </p>
          </div>
        </div>
      </div>

      {/* Applications List */}
      {requests.length === 0 ? (
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-12 text-center">
          <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-zinc-800 dark:text-zinc-100">All caught up!</h3>
          <p className="text-xs text-zinc-400 mt-1">There are no pending restaurant joining requests right now.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {requests.map((cafe) => (
            <div
              key={cafe.id}
              className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between space-y-4 hover:border-zinc-300 dark:hover:border-zinc-700 transition-all"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-amber-500/10 text-amber-600 border border-amber-500/20 flex items-center justify-center font-bold text-sm">
                      {cafe.name.substring(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100 leading-tight">
                        {cafe.name}
                      </h3>
                      <div className="flex items-center gap-1 text-[11px] text-zinc-400 mt-0.5">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span>{cafe.city}</span>
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                    PENDING KYC
                  </span>
                </div>

                <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-800 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-[10px] text-zinc-400 font-semibold block uppercase">Owner Name</span>
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">{cafe.owner_name}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 font-semibold block uppercase">Phone Number</span>
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">{cafe.phone}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 font-semibold block uppercase">Email</span>
                    <span className="font-medium text-zinc-700 dark:text-zinc-300 truncate block">{cafe.email}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 font-semibold block uppercase">Requested Plan</span>
                    <span className="font-bold text-indigo-600 dark:text-indigo-400 uppercase">{cafe.plan}</span>
                  </div>
                </div>

                {/* Compliance checklist mockup */}
                <div className="mt-4 p-3 bg-zinc-50 dark:bg-zinc-800/40 rounded-xl space-y-1.5 text-[11px]">
                  <div className="flex items-center gap-2 text-zinc-600 dark:text-zinc-300">
                    <FileCheck2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>FSSAI License: <strong className="font-semibold text-zinc-800 dark:text-zinc-200">Verified</strong></span>
                  </div>
                  <div className="flex items-center gap-2 text-zinc-600 dark:text-zinc-300">
                    <FileCheck2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>GSTIN Registration: <strong className="font-semibold text-zinc-800 dark:text-zinc-200">Uploaded</strong></span>
                  </div>
                  <div className="flex items-center gap-2 text-zinc-600 dark:text-zinc-300">
                    <FileCheck2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Bank Account & UPI ID: <strong className="font-semibold text-zinc-800 dark:text-zinc-200">Valid</strong></span>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <button
                  onClick={() => handleReject(cafe.id, cafe.name)}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                >
                  Reject
                </button>
                <button
                  onClick={() => handleApprove(cafe.id, cafe.name)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors cursor-pointer"
                >
                  Approve & Onboard
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default AdminJoiningRequestsView;

