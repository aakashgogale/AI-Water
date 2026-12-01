import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Clock, ListChecks, RefreshCw, RotateCcw, ShieldAlert, Trash2 } from 'lucide-react';
import { adminService } from '../services/adminService';
import { useAdminPermission } from '../services/adminSecurity';

/**
 * Background jobs: phone alerts and other work that calls outside services. Shows the queue, the jobs that failed for
 * good ("dead"), which server runs each background loop, and provider circuit breakers. Dead jobs can be replayed
 * (sent again with fresh retries) or discarded with a reason; both are recorded in the audit trail.
 */

const card = 'bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-6 shadow-xs';
const button =
  'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

const JOB_LABELS = {
  'push.staff': 'Phone alert to staff',
  'push.guest': 'Phone alert to a guest',
};

function formatIst(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

function minutes(seconds) {
  if (!seconds) return 'none waiting';
  return seconds < 120 ? `${seconds}s` : `${Math.round(seconds / 60)} min`;
}

export function AdminJobsView() {
  const canManage = useAdminPermission('ops.manage');
  const [stats, setStats] = useState(null);
  const [dead, setDead] = useState({ items: [], next_cursor: null });
  const [state, setState] = useState('open');
  const [leases, setLeases] = useState([]);
  const [expanded, setExpanded] = useState(new Set());
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [s, d, l] = await Promise.all([adminService.getJobStats(), adminService.getDeadJobs({ state }), adminService.getLeases()]);
    setStats(s);
    setDead(d);
    setLeases(l);
    setLoading(false);
  }, [state]);

  useEffect(() => {
    load();
  }, [load]);

  const more = async () => {
    const next = await adminService.getDeadJobs({ state, cursor: dead.next_cursor });
    setDead({ items: [...dead.items, ...next.items], next_cursor: next.next_cursor });
  };

  const toggle = (id) => {
    const next = new Set(expanded);
    next.has(id) ? next.delete(id) : next.add(id);
    setExpanded(next);
  };

  const replay = async (job) => {
    setBusy(job.id);
    setMessage('');
    try {
      await adminService.replayDeadJob(job.id);
      setMessage(`Queued again: ${JOB_LABELS[job.type] || job.type}.`);
      await load();
    } catch (err) {
      setMessage(err?.message || 'Could not replay the job.');
    } finally {
      setBusy('');
    }
  };

  const discard = async (job) => {
    const reason = window.prompt('Why discard this job? (kept in the audit trail)');
    if (!reason || reason.trim().length < 3) return;
    setBusy(job.id);
    setMessage('');
    try {
      await adminService.discardDeadJob(job.id, reason.trim());
      setMessage('Discarded. The job stays on record.');
      await load();
    } catch (err) {
      setMessage(err?.message || 'Could not discard the job.');
    } finally {
      setBusy('');
    }
  };

  const types = Object.entries(stats?.by_type || {});
  const openBreakers = (stats?.breakers || []).filter((b) => b.state !== 'closed');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Platform operations</span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">Background jobs</h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Phone alerts and other work that calls outside services. Failed work is retried on its own; what still fails
            lands here to replay or discard.
          </p>
        </div>
        <button onClick={load} className={button}>
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {message && <p className="rounded-xl bg-zinc-50 dark:bg-zinc-800 px-4 py-2 text-xs text-zinc-700 dark:text-zinc-200">{message}</p>}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className={card}>
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-400"><Clock className="w-3.5 h-3.5" /> Oldest waiting</p>
          <p className="mt-1 text-2xl font-bold text-zinc-800 dark:text-zinc-100">{minutes(stats?.oldest_waiting_seconds)}</p>
        </div>
        <div className={card}>
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-400"><ShieldAlert className="w-3.5 h-3.5" /> Failed for good</p>
          <p className="mt-1 text-2xl font-bold text-zinc-800 dark:text-zinc-100">{stats?.dead ?? '—'}</p>
          <p className="text-xs text-zinc-500">{stats?.dead_last_15_min || 0} in the last 15 minutes</p>
        </div>
        <div className={card}>
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-400"><ListChecks className="w-3.5 h-3.5" /> Providers</p>
          <p className="mt-1 text-sm font-semibold text-zinc-800 dark:text-zinc-100">
            {openBreakers.length ? openBreakers.map((b) => `${b.provider}: ${b.state.replace('_', '-')}`).join(', ') : 'All reachable'}
          </p>
          <p className="text-xs text-zinc-500">As seen by the server that answered.</p>
        </div>
      </div>

      <div className={card}>
        <h2 className="text-sm font-bold text-zinc-800 dark:text-zinc-100">Queue by type</h2>
        {types.length === 0 ? (
          <p className="mt-2 text-xs text-zinc-500">No jobs yet.</p>
        ) : (
          <table className="mt-3 w-full text-left text-xs">
            <thead className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              <tr><th className="py-2">Job</th><th>Waiting</th><th>Running</th><th>Done (7 days)</th></tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
              {types.map(([type, counts]) => (
                <tr key={type}>
                  <td className="py-2 font-semibold text-zinc-800 dark:text-zinc-100">{JOB_LABELS[type] || type}</td>
                  <td>{counts.queued || 0}</td>
                  <td>{counts.running || 0}</td>
                  <td>{counts.succeeded || 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-zinc-800 dark:text-zinc-100">Failed jobs</h2>
          <select
            value={state}
            onChange={(e) => setState(e.target.value)}
            aria-label="Which failed jobs"
            className="rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2 text-xs"
          >
            <option value="open">Needs attention</option>
            <option value="replayed">Replayed</option>
            <option value="discarded">Discarded</option>
            <option value="all">All</option>
          </select>
        </div>
        {dead.items.length === 0 ? (
          <p className="text-xs text-zinc-500">Nothing here.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                <tr><th className="w-8" /><th className="py-2">Failed at (IST)</th><th>Job</th><th>Attempts</th><th>Last error</th><th /></tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
                {dead.items.map((job) => {
                  const open = expanded.has(job.id);
                  const done = job.replayed_at || job.discarded_at;
                  return (
                    <React.Fragment key={job.id}>
                      <tr className="cursor-pointer hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30" onClick={() => toggle(job.id)}>
                        <td className="text-zinc-400">{open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</td>
                        <td className="py-2 whitespace-nowrap">{formatIst(job.died_at)}</td>
                        <td className="font-semibold text-zinc-800 dark:text-zinc-100">{JOB_LABELS[job.type] || job.type}</td>
                        <td>{job.attempts}</td>
                        <td className="max-w-xs truncate text-zinc-600 dark:text-zinc-300" title={job.last_error}>{job.last_error}</td>
                        <td className="whitespace-nowrap text-right" onClick={(e) => e.stopPropagation()}>
                          {done ? (
                            <span className="text-zinc-500">{job.replayed_at ? 'Replayed' : 'Discarded'}</span>
                          ) : canManage ? (
                            <div className="inline-flex gap-2">
                              <button className={button} disabled={busy === job.id} onClick={() => replay(job)}>
                                <RotateCcw className="w-3.5 h-3.5" /> Replay
                              </button>
                              <button className={button} disabled={busy === job.id} onClick={() => discard(job)}>
                                <Trash2 className="w-3.5 h-3.5" /> Discard
                              </button>
                            </div>
                          ) : null}
                        </td>
                      </tr>
                      {open && (
                        <tr>
                          <td />
                          <td colSpan={5} className="pb-3">
                            <pre className="whitespace-pre-wrap break-all rounded-xl bg-zinc-50 dark:bg-zinc-800 p-3 text-[11px] text-zinc-700 dark:text-zinc-200">
                              {JSON.stringify({ restaurant: job.cafe_id, payload: job.payload, error: job.last_error, discard_reason: job.discard_reason }, null, 2)}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {dead.next_cursor && (
          <button className={button} onClick={more}>Load more</button>
        )}
      </div>

      <div className={card}>
        <h2 className="text-sm font-bold text-zinc-800 dark:text-zinc-100">Background loops</h2>
        <p className="text-xs text-zinc-500">Each runs on one server at a time; another takes over if that server stops.</p>
        <table className="mt-3 w-full text-left text-xs">
          <thead className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
            <tr><th className="py-2">Loop</th><th>Running on</th><th>Lease until (IST)</th></tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
            {leases.map((l) => {
              const stale = l.expires_at && new Date(l.expires_at) < new Date();
              return (
                <tr key={l.name}>
                  <td className="py-2 font-semibold text-zinc-800 dark:text-zinc-100">{l.name}</td>
                  <td className="font-mono text-[11px]">{stale ? <span className="text-rose-600">nobody (expired)</span> : l.holder}</td>
                  <td>{formatIst(l.expires_at)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
