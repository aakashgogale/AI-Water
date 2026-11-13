import React, { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, Copy, KeyRound, LogOut, Plus, Power, ShieldCheck, ShieldOff, UserCog, X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { errorMessage } from '@/modules/restaurant/api/client';
import { adminSecurity, formatWhen, ROLE_LABELS } from '../services/adminSecurity';
import { LoginHistoryTable, Notice, card, inputClass, primaryBtn, secondaryBtn } from './AdminSecurityView';

const ROLE_STYLES = {
  super_admin: 'bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
  support: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  finance: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
};

export function Modal({ title, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-xs" onClick={onClose} />
      <div
        className={cn(
          'relative w-full rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900',
          wide ? 'max-w-3xl' : 'max-w-md'
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-bold text-zinc-900 dark:text-white">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800">
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

/** The one-time password for a new or reset admin, to pass on privately. */
function TemporaryPassword({ admin, onClose }) {
  const [copied, setCopied] = useState(false);
  return (
    <Modal title={`One-time password for ${admin.name}`} onClose={onClose}>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">
        Give this to {admin.name} privately (not in a group chat). At first sign-in they must choose their own password and set up
        an authenticator app. It is shown only now.
      </p>
      <div className="mt-4 flex items-center gap-2 rounded-xl bg-zinc-100 px-3 py-3 dark:bg-zinc-800">
        <code className="flex-1 break-all font-mono text-base font-bold tracking-wider text-zinc-900 dark:text-white">{admin.temporary_password}</code>
        <button
          type="button"
          className={secondaryBtn}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(admin.temporary_password);
              setCopied(true);
            } catch {
              // copy by hand
            }
          }}
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p className="mt-3 text-xs text-zinc-500">Sign-in page: {window.location.origin}/admin/login · Email: {admin.email}</p>
      <button type="button" className={cn(primaryBtn, 'mt-5 w-full')} onClick={onClose}>
        Done
      </button>
    </Modal>
  );
}

function Confirm({ title, body, action, danger, onConfirm, onClose }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  return (
    <Modal title={title} onClose={onClose}>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">{body}</p>
      <div className="mt-3">
        <Notice>{error}</Notice>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className={secondaryBtn} onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          disabled={loading}
          className={cn(primaryBtn, danger && 'bg-rose-600 text-white hover:bg-rose-700 dark:bg-rose-600 dark:text-white dark:hover:bg-rose-700')}
          onClick={async () => {
            setLoading(true);
            setError('');
            try {
              await onConfirm();
            } catch (err) {
              setError(errorMessage(err));
              setLoading(false);
            }
          }}
        >
          {loading ? 'Working…' : action}
        </button>
      </div>
    </Modal>
  );
}

function AddAdmin({ roles, onCreated, onClose }) {
  const [form, setForm] = useState({ name: '', email: '', admin_role: 'support' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  return (
    <Modal title="Add an admin" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setLoading(true);
          setError('');
          try {
            onCreated(await adminSecurity.createAdmin({ ...form, name: form.name.trim(), email: form.email.trim() }));
          } catch (err) {
            setError(errorMessage(err));
            setLoading(false);
          }
        }}
      >
        <input required minLength={2} placeholder="Full name" aria-label="Full name" className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input required type="email" placeholder="Work email" aria-label="Work email" className={inputClass} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <fieldset className="space-y-2">
          <legend className="mb-1 text-xs font-semibold text-zinc-500">Role</legend>
          {roles.map((r) => (
            <label
              key={r.key}
              className={cn(
                'flex cursor-pointer gap-3 rounded-xl border p-3 text-sm',
                form.admin_role === r.key ? 'border-zinc-900 dark:border-white' : 'border-zinc-200 dark:border-zinc-700'
              )}
            >
              <input type="radio" name="admin_role" value={r.key} checked={form.admin_role === r.key} onChange={() => setForm({ ...form, admin_role: r.key })} className="mt-1 accent-zinc-900" />
              <span>
                <span className="font-semibold text-zinc-900 dark:text-white">{r.label}</span>
                <span className="mt-0.5 block text-xs text-zinc-500">{r.description}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <Notice>{error}</Notice>
        <button type="submit" className={cn(primaryBtn, 'w-full')} disabled={loading}>
          {loading ? 'Adding…' : 'Add admin and make a one-time password'}
        </button>
      </form>
    </Modal>
  );
}

function RoleCards({ roles, permissions }) {
  const [open, setOpen] = useState(null);
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {roles.map((r) => (
        <div key={r.key} className={card}>
          <span className={cn('rounded-md px-2 py-0.5 text-xs font-bold', ROLE_STYLES[r.key])}>{r.label}</span>
          <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">{r.description}</p>
          <button
            type="button"
            onClick={() => setOpen(open === r.key ? null : r.key)}
            className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-zinc-700 dark:text-zinc-300"
            aria-expanded={open === r.key}
          >
            {r.permissions.length} permissions
            <ChevronDown className={cn('size-3.5 transition-transform', open === r.key && 'rotate-180')} />
          </button>
          {open === r.key && (
            <ul className="mt-2 space-y-1">
              {r.permissions.map((p) => (
                <li key={p} className="flex gap-1.5 text-xs text-zinc-600 dark:text-zinc-300">
                  <Check className="mt-0.5 size-3 shrink-0 text-emerald-500" />
                  {permissions[p] || p}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

export function AdminAdminsView() {
  const [admins, setAdmins] = useState([]);
  const [catalog, setCatalog] = useState({ roles: [], permissions: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [reveal, setReveal] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [history, setHistory] = useState(null);

  const load = useCallback(async () => {
    try {
      const [list, roles] = await Promise.all([adminSecurity.listAdmins(), adminSecurity.roles()]);
      setAdmins(list);
      setCatalog(roles);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const replace = (updated) => setAdmins((list) => list.map((a) => (a.id === updated.id ? updated : a)));

  const changeRole = async (admin, admin_role) => {
    try {
      replace(await adminSecurity.updateAdmin(admin.id, { admin_role }));
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const ask = (admin, kind) => {
    const kinds = {
      password: {
        title: `Reset ${admin.name}'s password?`,
        body: 'They are signed out everywhere and get a one-time password. At their next sign-in they choose a new one.',
        action: 'Reset password',
        run: async () => setReveal(await adminSecurity.resetPassword(admin.id)),
      },
      twofa: {
        title: `Reset ${admin.name}'s 2FA?`,
        body: 'For a lost phone. Their authenticator and recovery codes stop working, they are signed out, and they set up 2FA again at next sign-in. Check it is really them first.',
        action: 'Reset 2FA',
        danger: true,
        run: async () => replace(await adminSecurity.reset2fa(admin.id)),
      },
      signout: {
        title: `Sign ${admin.name} out everywhere?`,
        body: 'Every device they are signed in on is signed out at once. They can sign in again with their password and 2FA.',
        action: 'Sign out',
        run: async () => replace(await adminSecurity.signOutAdmin(admin.id)),
      },
      toggle: {
        title: admin.is_active ? `Switch off ${admin.name}?` : `Switch ${admin.name} back on?`,
        body: admin.is_active
          ? 'They are signed out at once and cannot sign in until a super admin switches the account back on. Their history is kept.'
          : 'They can sign in again with their password and 2FA.',
        action: admin.is_active ? 'Switch off' : 'Switch on',
        danger: admin.is_active,
        run: async () => replace(await adminSecurity.updateAdmin(admin.id, { is_active: !admin.is_active })),
      },
    };
    const k = kinds[kind];
    setConfirm({
      ...k,
      onConfirm: async () => {
        await k.run();
        setConfirm(null);
      },
    });
  };

  const showHistory = async (admin) => {
    setHistory({ admin, events: null, error: '' });
    try {
      const res = await adminSecurity.allLogins({ admin_id: admin.id });
      setHistory({ admin, events: res.events, error: '' });
    } catch (err) {
      setHistory({ admin, events: [], error: errorMessage(err) });
    }
  };

  const superCount = admins.filter((a) => a.admin_role === 'super_admin' && a.is_active).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
            <UserCog className="size-5 text-zinc-400" />
            Admins & roles
          </h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Each admin gets their own login and only the parts of the console their role needs.
          </p>
        </div>
        <button type="button" className={primaryBtn} onClick={() => setAdding(true)} disabled={!catalog.roles.length}>
          <Plus className="size-3.5" />
          Add admin
        </button>
      </div>

      <Notice>{error}</Notice>
      <RoleCards roles={catalog.roles} permissions={catalog.permissions} />

      <section className={cn(card, 'p-0')}>
        {loading ? (
          <div className="m-5 h-40 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="border-b border-zinc-100 text-[10px] font-bold uppercase tracking-wider text-zinc-400 dark:border-zinc-800">
                <tr>
                  <th className="px-5 py-3">Admin</th>
                  <th className="px-3 py-3">Role</th>
                  <th className="px-3 py-3">Sign-in security</th>
                  <th className="px-3 py-3">Last sign-in</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {admins.map((a) => {
                  const lastSuper = a.admin_role === 'super_admin' && a.is_active && superCount <= 1;
                  return (
                    <tr key={a.id} className={cn('align-top', !a.is_active && 'opacity-60')}>
                      <td className="px-5 py-3">
                        <p className="font-semibold text-zinc-900 dark:text-white">
                          {a.name}
                          {a.is_you && <span className="ml-1.5 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-bold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">You</span>}
                          {!a.is_active && <span className="ml-1.5 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">Switched off</span>}
                        </p>
                        <p className="text-xs text-zinc-500">{a.email}</p>
                      </td>
                      <td className="px-3 py-3">
                        <select
                          value={a.admin_role}
                          onChange={(e) => changeRole(a, e.target.value)}
                          disabled={a.is_you || lastSuper}
                          title={a.is_you ? 'You cannot change your own role' : lastSuper ? 'The last super admin keeps the role' : undefined}
                          aria-label={`Role for ${a.name}`}
                          className={cn('rounded-lg border-0 px-2 py-1 text-xs font-bold disabled:cursor-not-allowed', ROLE_STYLES[a.admin_role])}
                        >
                          {catalog.roles.map((r) => (
                            <option key={r.key} value={r.key}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {a.mfa_enabled ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-600"><ShieldCheck className="size-3.5" /> 2FA on</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-600"><ShieldOff className="size-3.5" /> 2FA not set up</span>
                        )}
                        {a.must_change_password && <p className="mt-1 text-zinc-500">Must set a new password</p>}
                      </td>
                      <td className="px-3 py-3 text-xs text-zinc-600 dark:text-zinc-300">
                        <p>{formatWhen(a.last_login_at)}</p>
                        {a.last_login_ip && <p className="font-mono text-zinc-500">{a.last_login_ip}</p>}
                        <button type="button" onClick={() => showHistory(a)} className="mt-1 font-semibold text-zinc-800 underline-offset-2 hover:underline dark:text-zinc-200">
                          Sign-in history
                        </button>
                      </td>
                      <td className="px-5 py-3">
                        {a.is_you ? (
                          <p className="text-right text-xs text-zinc-500">Manage yourself from My Security</p>
                        ) : (
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <button type="button" className={secondaryBtn} onClick={() => ask(a, 'password')}><KeyRound className="size-3.5" />Reset password</button>
                            {a.mfa_enabled && <button type="button" className={secondaryBtn} onClick={() => ask(a, 'twofa')}><ShieldOff className="size-3.5" />Reset 2FA</button>}
                            <button type="button" className={secondaryBtn} onClick={() => ask(a, 'signout')}><LogOut className="size-3.5" />Sign out</button>
                            <button type="button" className={secondaryBtn} disabled={lastSuper} onClick={() => ask(a, 'toggle')} title={lastSuper ? 'The last super admin stays on' : undefined}>
                              <Power className="size-3.5" />
                              {a.is_active ? 'Switch off' : 'Switch on'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {adding && (
        <AddAdmin
          roles={catalog.roles}
          onClose={() => setAdding(false)}
          onCreated={(created) => {
            setAdding(false);
            setAdmins((list) => [...list, created]);
            setReveal(created);
          }}
        />
      )}
      {reveal && <TemporaryPassword admin={reveal} onClose={() => setReveal(null)} />}
      {confirm && <Confirm {...confirm} onClose={() => setConfirm(null)} />}
      {history && (
        <Modal wide title={`${history.admin.name}: sign-in history`} onClose={() => setHistory(null)}>
          <div className="-mx-1 max-h-[60vh] overflow-y-auto">
            <Notice>{history.error}</Notice>
            {history.events ? <LoginHistoryTable events={history.events} /> : <div className="h-32 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />}
          </div>
        </Modal>
      )}
    </div>
  );
}

export default AdminAdminsView;
