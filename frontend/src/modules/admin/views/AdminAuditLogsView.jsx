import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  RefreshCw,
  ScrollText,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { useDebounce } from '@/shared/hooks/useDebounce';
import { downloadCsv } from '@/shared/ui/csv';

const PAGE_SIZE = 50;
const MAX_VALUE_LENGTH = 160;

const ACTION_PRESETS = [
  { label: 'All actions', value: '' },
  { label: 'Cafes', value: 'cafe.' },
  { label: 'Orders', value: 'order.' },
  { label: 'Staff', value: 'staff.' },
  { label: 'Payouts', value: 'settlement.' },
  { label: 'Plans', value: 'plan.' },
  { label: 'Platform settings', value: 'platform.' },
  { label: 'Food', value: 'food.' },
  { label: 'Admins & security', value: 'admin.' },
  { label: 'Subscriptions', value: 'billing.' },
];

const TARGET_TYPES = ['cafe', 'order', 'customer', 'table', 'staff', 'settlement', 'plan', 'settings', 'menu_item', 'admin'];

const ACTION_LABELS = {
  'cafe.approve': 'Approved cafe',
  'cafe.reject': 'Rejected cafe',
  'cafe.suspend': 'Suspended cafe',
  'cafe.create': 'Created cafe',
  'cafe.update': 'Updated cafe',
  'order.mark_paid': 'Marked order paid',
  'customer.status': 'Changed diner status',
  'table.regenerate_qr': 'Regenerated table QR',
  'staff.update': 'Updated staff member',
  'staff.reset_password': 'Reset staff password',
  'settlement.settle': 'Settled payout',
  'plan.update': 'Updated plan',
  'platform.settings': 'Changed platform settings',
  'food.approved': 'Approved food item',
  'food.rejected': 'Rejected food item',
  'billing.trial': 'Started or extended a trial',
  'billing.manual_plan': 'Set a plan without billing',
  'billing.cancel': 'Cancelled a subscription',
  'billing.pause': 'Paused billing',
  'billing.resume': 'Resumed billing',
  'billing.restore': 'Gave more days to pay',
  'billing.unpaid': 'Marked a restaurant unpaid',
  'money.platform_model': 'Changed the platform money model',
  'money.cafe': 'Changed a restaurant money model or payout account',
  'health.settings': 'Changed alert rules',
  'health.alert_ack': 'Acknowledged an alert',
  'ops.job_replayed': 'Replayed a failed background job',
  'ops.job_discarded': 'Discarded a failed background job',
  'restaurant.followup': 'Logged a support follow-up',
  'support.view_as': 'Viewed a restaurant panel (read-only)',
  'support.note_deleted': 'Deleted an internal note',
  'announcement.sent': 'Sent an announcement',
  'announcement.scheduled': 'Scheduled an announcement',
  'announcement.withdrawn': 'Withdrew an announcement',
  "privacy.export": "Exported a diner's data",
  "privacy.erase": "Erased a diner's data",
  "privacy.correct": "Corrected a diner's data",
  'privacy.settings': 'Changed privacy and retention rules',
  'privacy.retention_run': 'Ran data retention',
  'admin.created': 'Added admin',
  'admin.updated': 'Changed admin role or status',
  'admin.password_reset': "Reset an admin's password",
  'admin.2fa_reset': "Reset an admin's 2FA",
  'admin.signed_out': 'Signed an admin out everywhere',
  'admin.password_changed': 'Changed own password',
  'admin.2fa_enabled': 'Turned on 2FA',
  'admin.2fa_disabled': 'Turned off 2FA',
  'admin.recovery_codes_regenerated': 'Made new recovery codes',
  'admin.signed_out_everywhere': 'Signed out other devices',
};

const ROLE_STYLES = {
  platform_admin: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800/50',
  owner: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50',
  staff: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/50',
};

const actionLabel = (action) => ACTION_LABELS[action] || action || '—';

function formatIst(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function stringify(value) {
  const text = value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value);
  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH)}…` : text;
}

function shortId(id) {
  if (!id) return '—';
  return id.length > 10 ? `${id.slice(0, 4)}…${id.slice(-4)}` : id;
}

const selectClass =
  'text-xs font-semibold bg-white dark:bg-zinc-800 border border-zinc-200/90 dark:border-zinc-700 rounded-xl px-3 py-2 text-zinc-700 dark:text-zinc-200 cursor-pointer focus:outline-none shadow-2xs';

export function AdminAuditLogsView() {
  const [entries, setEntries] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set());
  const [copiedId, setCopiedId] = useState('');
  const [action, setAction] = useState('');
  const [targetType, setTargetType] = useState('');
  const [actorInput, setActorInput] = useState('');
  const actor = useDebounce(actorInput.trim(), 350);
  const requestSeq = useRef(0);

  const filters = { action: action || undefined, target_type: targetType || undefined, actor: actor || undefined };

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    const data = await adminService.getAuditLogs({ action, target_type: targetType, actor, limit: PAGE_SIZE });
    if (seq !== requestSeq.current) return; // a newer filter change superseded this request
    setEntries(data.entries);
    setHasMore(data.has_more);
    setExpanded(new Set());
    setLoading(false);
  }, [action, targetType, actor]);

  useEffect(() => {
    load();
  }, [load]);

  const loadMore = async () => {
    if (!entries.length || loadingMore) return;
    const seq = requestSeq.current;
    setLoadingMore(true);
    const data = await adminService.getAuditLogs({
      ...filters,
      before: entries[entries.length - 1].created_at,
      limit: PAGE_SIZE,
    });
    if (seq === requestSeq.current) {
      setEntries((prev) => [...prev, ...data.entries]);
      setHasMore(data.has_more);
    }
    setLoadingMore(false);
  };

  const toggleRow = (id) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const copyId = async (id) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 1500);
    } catch {
      setCopiedId('');
    }
  };

  const exportCsv = () => {
    downloadCsv(`audit_trail_${Date.now()}.csv`, [
      ['Time (IST)', 'Actor', 'Role', 'Action', 'Target type', 'Target id', 'Details'],
      ...entries.map((e) => [
        formatIst(e.created_at),
        e.actor_email,
        e.actor_role,
        actionLabel(e.action),
        e.target_type,
        e.target_id,
        JSON.stringify(e.meta || {}),
      ]),
    ]);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
            Security & Compliance
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            Audit Trail
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Who approved cafes, settled payouts, changed plans and settings, and overrode payments. Newest first.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={exportCsv}
            disabled={!entries.length}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs transition-colors cursor-pointer w-fit disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col lg:flex-row gap-3">
        <div className="flex items-center gap-2 bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 px-4 py-2 rounded-xl text-xs flex-1 focus-within:border-zinc-400 shadow-2xs">
          <Search className="w-4 h-4 text-zinc-400 shrink-0" />
          <input
            type="search"
            value={actorInput}
            onChange={(e) => setActorInput(e.target.value)}
            placeholder="Filter by actor email…"
            className="flex-1 bg-transparent outline-none text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-400"
          />
        </div>
        <select value={action} onChange={(e) => setAction(e.target.value)} className={selectClass} aria-label="Action">
          {ACTION_PRESETS.map((p) => (
            <option key={p.value || 'all'} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        <select
          value={targetType}
          onChange={(e) => setTargetType(e.target.value)}
          className={selectClass}
          aria-label="Target type"
        >
          <option value="">All targets</option>
          {TARGET_TYPES.map((t) => (
            <option key={t} value={t}>
              {t.replace('_', ' ')}
            </option>
          ))}
        </select>
      </div>

      {/* Log table */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-4">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200/90 dark:border-zinc-800 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-3 w-8" />
                <th className="px-4 py-3">Time (IST)</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Target</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
              {entries.map((e) => {
                const open = expanded.has(e.id);
                const metaEntries = Object.entries(e.meta || {});
                return (
                  <React.Fragment key={e.id}>
                    <tr
                      className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30 transition-colors cursor-pointer"
                      onClick={() => toggleRow(e.id)}
                    >
                      <td className="px-4 py-3 text-zinc-400">
                        {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-zinc-600 dark:text-zinc-300 font-medium">
                        {formatIst(e.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-zinc-800 dark:text-zinc-100">{e.actor_email || 'system'}</span>
                          {e.actor_role && (
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wide ${
                                ROLE_STYLES[e.actor_role] || 'bg-zinc-50 text-zinc-600 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
                              }`}
                            >
                              {e.actor_role.replace('_', ' ')}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-bold text-zinc-800 dark:text-zinc-100">{actionLabel(e.action)}</span>
                        {ACTION_LABELS[e.action] && (
                          <span className="block text-[10px] font-mono text-zinc-400">{e.action}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="capitalize text-zinc-600 dark:text-zinc-300">
                            {(e.target_type || '').replace('_', ' ') || '—'}
                          </span>
                          {e.target_id && (
                            <button
                              type="button"
                              title="Copy full id"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                copyId(e.target_id);
                              }}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-[10px] font-mono text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-100 cursor-pointer"
                            >
                              {copiedId === e.target_id ? 'Copied' : shortId(e.target_id)}
                              <Copy className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {open && (
                      <tr className="bg-zinc-50/60 dark:bg-zinc-800/20">
                        <td />
                        <td colSpan={4} className="px-4 py-3">
                          {metaEntries.length === 0 ? (
                            <span className="text-zinc-400">No additional details recorded.</span>
                          ) : (
                            <dl className="grid grid-cols-1 sm:grid-cols-[max-content_1fr] gap-x-6 gap-y-1">
                              {metaEntries.map(([key, value]) => (
                                <React.Fragment key={key}>
                                  <dt className="font-bold text-zinc-500">{key.replace(/_/g, ' ')}</dt>
                                  <dd className="font-mono text-zinc-800 dark:text-zinc-200 break-all">{stringify(value)}</dd>
                                </React.Fragment>
                              ))}
                            </dl>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {loading && entries.length === 0 && (
          <div className="py-12 text-center text-zinc-400 text-xs flex flex-col items-center gap-2">
            <RefreshCw className="w-5 h-5 animate-spin" />
            Loading audit trail…
          </div>
        )}

        {!loading && entries.length === 0 && (
          <div className="py-12 text-center text-zinc-400 text-xs flex flex-col items-center gap-2">
            <ScrollText className="w-8 h-8 text-zinc-300 dark:text-zinc-600" />
            <p className="font-semibold text-zinc-600 dark:text-zinc-300">No audit entries match these filters</p>
            <p>Actions such as approving a cafe or settling a payout will appear here.</p>
          </div>
        )}

        {hasMore && (
          <div className="flex justify-center pt-2">
            <button
              onClick={loadMore}
              disabled={loadingMore}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingMore ? 'animate-spin' : 'hidden'}`} />
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          </div>
        )}

        <p className="flex items-center gap-1.5 text-[10px] text-zinc-400">
          <ShieldCheck className="w-3.5 h-3.5" />
          Entries are append-only and kept for 400 days. Showing {entries.length} loaded.
        </p>
      </div>
    </div>
  );
}

export default AdminAuditLogsView;
