import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Eye, Pin, PinOff, ShieldCheck, SlidersHorizontal, StickyNote, Trash2 } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { errorMessage, useAdminAuth } from '@/modules/restaurant/api/client';
import { adminSupport, openPanelAs } from '../services/adminSupport';
import { useAdminPermission } from '../services/adminSecurity';
import { Modal } from '../views/AdminAdminsView';
import { Notice, inputClass, primaryBtn, secondaryBtn } from '../views/AdminSecurityView';

const when = (ts) => (ts ? new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

/** "Manage cafe": for Super Admin to open any restaurant with full edit access (edit menus, prices, dishes, settings). */
export function ManageCafeButton({ cafeId, cafeName, ticketId, defaultReason = '', className, compact = false }) {
  const isSuperAdmin = useAdminAuth((s) => s.session?.admin_role === 'super_admin');
  const allowed = useAdminPermission('support.impersonate') || isSuperAdmin;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(defaultReason || 'Super Admin Cafe Management & Menu Edit');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!allowed) return null;

  const handleLaunch = async (customReason) => {
    setBusy(true);
    setError('');
    try {
      const res = await adminSupport.startViewAs(cafeId, (customReason || reason).trim(), ticketId, 'manage');
      openPanelAs(res.panel_session);
      setOpen(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        title="Open cafe with full edit access (Edit Menu, Items, Sizes, Settings)"
        className={cn(
          'inline-flex items-center gap-1.5 rounded-xl font-bold transition-all cursor-pointer shadow-xs',
          compact
            ? 'px-2.5 py-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white'
            : 'px-3.5 py-2 text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20',
          className
        )}
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal className="size-3.5 shrink-0" />
        {compact ? 'Manage' : 'Manage Cafe (Edit Menu)'}
      </button>

      {open && (
        <Modal title={`Manage ${cafeName || 'this restaurant'} (Full Edit Mode)`} onClose={() => setOpen(false)}>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              handleLaunch();
            }}
          >
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3 text-xs text-emerald-800 dark:text-emerald-200">
              <p className="font-semibold flex items-center gap-1.5">
                <ShieldCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                Root Super Admin Mode
              </p>
              <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                You will enter as the Owner with <strong>Full Edit Access</strong>. You can add or edit dishes, update prices &amp; sizes, change categories, configure tables, and update restaurant settings.
              </p>
            </div>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-500">Reason / Reference (for audit trail)</span>
              <input
                className={inputClass}
                required
                minLength={5}
                maxLength={300}
                autoFocus
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Menu updates requested by owner"
              />
            </label>
            <Notice>{error}</Notice>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className={secondaryBtn} onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
                disabled={busy || reason.trim().length < 5}
              >
                <ExternalLink className="size-3.5" />
                {busy ? 'Opening…' : 'Open in Manage Mode'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

/** "View as restaurant": asks why, then opens the restaurant's own panel read-only in a new tab for 30 minutes. */
export function ViewAsButton({ cafeId, cafeName, ticketId, defaultReason = '', className }) {
  const allowed = useAdminPermission('support.impersonate');
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(defaultReason);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!allowed) return null;
  return (
    <>
      <button type="button" className={cn(secondaryBtn, className)} onClick={() => setOpen(true)}>
        <Eye className="size-3.5" /> View as restaurant
      </button>
      {open && (
        <Modal title={`View ${cafeName || 'this restaurant'} as they see it`} onClose={() => setOpen(false)}>
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError('');
              try {
                const res = await adminSupport.startViewAs(cafeId, reason.trim(), ticketId);
                openPanelAs(res.panel_session);
                setOpen(false);
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <p className="text-sm text-zinc-600 dark:text-zinc-300">
              Their panel opens in a new tab for 30 minutes, <strong>read-only</strong>: you can look at every page but cannot change anything.
              The visit and your reason are recorded in the audit trail, and the owner can see it under Help &amp; support.
            </p>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-500">Why are you looking?</span>
              <input className={inputClass} required minLength={5} maxLength={300} autoFocus value={reason} onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Ticket T-00012: payments not showing" />
            </label>
            <Notice>{error}</Notice>
            <div className="flex justify-end gap-2">
              <button type="button" className={secondaryBtn} onClick={() => setOpen(false)}>Cancel</button>
              <button type="submit" className={primaryBtn} disabled={busy || reason.trim().length < 5}>{busy ? 'Opening…' : 'Open read-only view'}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

/** Internal notes on a restaurant, for admins only. */
export function RestaurantNotes({ cafeId, compact = false }) {
  const canWrite = useAdminPermission('support.manage');
  const [notes, setNotes] = useState(null);
  const [body, setBody] = useState('');
  const [pinned, setPinned] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => adminSupport.notes(cafeId).then(setNotes).catch((err) => setError(errorMessage(err))), [cafeId]);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn) => {
    setError('');
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <section>
      <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-400">
        <StickyNote className="size-3.5" /> Internal notes <span className="font-normal normal-case">(admins only, never shown to the restaurant)</span>
      </h4>
      <Notice>{error}</Notice>
      {canWrite && (
        <form
          className="mb-3 space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!body.trim()) return;
            setBusy(true);
            await act(() => adminSupport.addNote(cafeId, body.trim(), pinned));
            setBody('');
            setPinned(false);
            setBusy(false);
          }}
        >
          <textarea className={cn(inputClass, 'h-auto py-2')} rows={compact ? 2 : 3} maxLength={4000} placeholder="e.g. Owner prefers WhatsApp after 4 pm; menu import pending"
            value={body} onChange={(e) => setBody(e.target.value)} aria-label="New internal note" />
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300">
              <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} /> Pin to the top
            </label>
            <button type="submit" className={primaryBtn} disabled={busy || !body.trim()}>Add note</button>
          </div>
        </form>
      )}
      {!notes ? (
        <div className="h-16 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
      ) : notes.length === 0 ? (
        <p className="text-xs text-zinc-500">No notes yet.</p>
      ) : (
        <ul className="space-y-2">
          {notes.map((n) => (
            <li key={n.id} className={cn('rounded-xl border p-3 text-sm', n.pinned ? 'border-amber-200 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20' : 'border-zinc-200 dark:border-zinc-700')}>
              <p className="whitespace-pre-wrap text-zinc-800 dark:text-zinc-100">{n.body}</p>
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-zinc-500">
                <span>{n.pinned && '📌 '}{n.author} · {when(n.created_at)}</span>
                {canWrite && (
                  <span className="flex gap-1">
                    <button type="button" title={n.pinned ? 'Unpin' : 'Pin'} onClick={() => act(() => adminSupport.editNote(n.id, { pinned: !n.pinned }))} className="rounded p-1 hover:bg-zinc-100 dark:hover:bg-zinc-800">
                      {n.pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
                    </button>
                    <button type="button" title="Delete" onClick={() => window.confirm('Delete this note?') && act(() => adminSupport.deleteNote(n.id))} className="rounded p-1 hover:bg-zinc-100 dark:hover:bg-zinc-800">
                      <Trash2 className="size-3.5" />
                    </button>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
