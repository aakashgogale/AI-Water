import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Laptop,
  LogOut,
  Monitor,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { PRODUCT_NAME } from '@/shared/brand';
import { errorMessage, useAdminAuth } from '@/modules/restaurant/api/client';
import {
  adminSecurity,
  formatWhen,
  hasPermission,
  METHOD_LABELS,
  OUTCOME_LABELS,
  ROLE_LABELS,
} from '../services/adminSecurity';
import { AuthenticatorSetup, CodeInput, PasswordRules, RecoveryCodes, passwordLooksOk } from '../components/TwoFactorParts';

export const card = 'rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900';
export const inputClass =
  'h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white';
export const primaryBtn =
  'inline-flex items-center justify-center gap-1.5 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200';
export const secondaryBtn =
  'inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700';

export function Notice({ tone = 'error', children }) {
  if (!children) return null;
  const tones = {
    error: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300',
  };
  return <p role={tone === 'error' ? 'alert' : 'status'} className={cn('rounded-xl border px-3 py-2 text-xs font-semibold', tones[tone])}>{children}</p>;
}

const DEVICE_ICONS = { mobile: Smartphone, tablet: Tablet, desktop: Laptop };

const OUTCOME_STYLES = {
  success: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  password_changed: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  '2fa_enabled': 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
};
const FAILED_STYLE = 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300';

export function LoginHistoryTable({ events, showWho = false, emptyText = 'No sign-ins yet.' }) {
  if (!events.length) return <p className="py-6 text-center text-sm text-zinc-500">{emptyText}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-xs">
        <thead className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
          <tr>
            <th className="py-2 pr-3">When (IST)</th>
            {showWho && <th className="py-2 pr-3">Admin</th>}
            <th className="py-2 pr-3">Result</th>
            <th className="py-2 pr-3">Device</th>
            <th className="py-2 pr-3">IP address</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {events.map((e) => {
            const Icon = DEVICE_ICONS[e.device?.type] || Monitor;
            return (
              <tr key={e.id} className="align-top">
                <td className="whitespace-nowrap py-2.5 pr-3 text-zinc-600 dark:text-zinc-300">{formatWhen(e.created_at)}</td>
                {showWho && (
                  <td className="py-2.5 pr-3">
                    <p className="font-semibold text-zinc-800 dark:text-zinc-100">{e.name || '—'}</p>
                    <p className="text-zinc-500">{e.email}</p>
                  </td>
                )}
                <td className="py-2.5 pr-3">
                  <span className={cn('inline-block rounded-md px-2 py-0.5 font-semibold', OUTCOME_STYLES[e.outcome] || FAILED_STYLE)}>
                    {OUTCOME_LABELS[e.outcome] || e.outcome}
                  </span>
                  {e.method && <p className="mt-1 text-zinc-500">{METHOD_LABELS[e.method] || e.method}</p>}
                  {e.detail && <p className="mt-1 text-zinc-500">{e.detail}</p>}
                </td>
                <td className="py-2.5 pr-3">
                  <span className="flex items-center gap-1.5 text-zinc-700 dark:text-zinc-200" title={e.user_agent}>
                    <Icon className="size-3.5 shrink-0 text-zinc-400" />
                    {e.device?.label || 'Unknown device'}
                  </span>
                  {e.new_device && (
                    <span className="mt-1 inline-block rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                      New device
                    </span>
                  )}
                </td>
                <td className="py-2.5 pr-3 font-mono text-zinc-600 dark:text-zinc-300">{e.ip}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function AdminSecurityView() {
  const session = useAdminAuth((s) => s.session);
  const [me, setMe] = useState(null);
  const [roles, setRoles] = useState([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [profile, catalog] = await Promise.all([adminSecurity.refreshMe(), adminSecurity.roles()]);
      setMe(profile);
      setRoles(catalog.roles);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const role = roles.find((r) => r.key === me?.admin_role);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-white">My security & sign-ins</h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Your password, two-factor sign-in, and every sign-in to your admin account with its device and IP address.
        </p>
      </div>
      <Notice>{error}</Notice>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className={card}>
          <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Your account</h3>
          {me ? (
            <dl className="mt-3 grid grid-cols-[110px_1fr] gap-y-2 text-sm">
              <dt className="text-zinc-500">Name</dt>
              <dd className="font-medium text-zinc-900 dark:text-white">{me.name}</dd>
              <dt className="text-zinc-500">Email</dt>
              <dd className="break-all text-zinc-900 dark:text-white">{me.email}</dd>
              <dt className="text-zinc-500">Role</dt>
              <dd>
                <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                  {ROLE_LABELS[me.admin_role]}
                </span>
                {role && <p className="mt-1 text-xs text-zinc-500">{role.description}</p>}
              </dd>
              <dt className="text-zinc-500">Password set</dt>
              <dd className="text-zinc-700 dark:text-zinc-300">{formatWhen(me.password_changed_at)}</dd>
              <dt className="text-zinc-500">Last sign-in</dt>
              <dd className="text-zinc-700 dark:text-zinc-300">
                {formatWhen(me.last_login_at)} {me.last_login_ip ? `· ${me.last_login_ip}` : ''}
              </dd>
            </dl>
          ) : (
            <div className="mt-3 h-32 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
          )}
          <SignOutOthers />
        </section>

        <ChangePasswordCard email={me?.email || session?.email || ''} />
      </div>

      {me && <TwoFactorCard me={me} onChanged={load} />}

      <HistoryCard canSeeAll={hasPermission(session, 'security.view')} />
    </div>
  );
}

function SignOutOthers() {
  const [state, setState] = useState({ loading: false, done: '', error: '' });
  return (
    <div className="mt-5 border-t border-zinc-100 pt-4 dark:border-zinc-800">
      <p className="text-xs text-zinc-500">
        Signed in somewhere you shouldn&apos;t be, like a shared computer? End every other login of your account. This device stays signed in.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={secondaryBtn}
          disabled={state.loading}
          onClick={async () => {
            setState({ loading: true, done: '', error: '' });
            try {
              await adminSecurity.signOutOthers();
              setState({ loading: false, done: 'All other devices are signed out.', error: '' });
            } catch (err) {
              setState({ loading: false, done: '', error: errorMessage(err) });
            }
          }}
        >
          <LogOut className="size-3.5" />
          Sign out all other devices
        </button>
        <Notice tone="success">{state.done}</Notice>
        <Notice>{state.error}</Notice>
      </div>
    </div>
  );
}

function ChangePasswordCard({ email }) {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [state, setState] = useState({ loading: false, done: '', error: '' });
  const ok = form.current && passwordLooksOk(form.next, email) && form.next === form.confirm;
  return (
    <section className={card}>
      <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white">
        <KeyRound className="size-4 text-zinc-400" />
        Change password
      </h3>
      <p className="mt-1 text-xs text-zinc-500">Changing it signs you out on every other device.</p>
      <form
        className="mt-4 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ok) return;
          setState({ loading: true, done: '', error: '' });
          try {
            await adminSecurity.changePassword(form.current, form.next);
            setForm({ current: '', next: '', confirm: '' });
            setState({ loading: false, done: 'Password changed. Other devices were signed out.', error: '' });
          } catch (err) {
            setState({ loading: false, done: '', error: errorMessage(err) });
          }
        }}
      >
        <input type="password" autoComplete="current-password" placeholder="Current password" aria-label="Current password" className={inputClass} value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} />
        <input type="password" autoComplete="new-password" placeholder="New password" aria-label="New password" className={inputClass} value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} />
        <input type="password" autoComplete="new-password" placeholder="New password again" aria-label="Confirm new password" className={inputClass} value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
        <PasswordRules password={form.next} email={email} tone="app" />
        {form.confirm && form.next !== form.confirm && <p className="text-xs text-rose-600">The two new passwords are different.</p>}
        <Notice tone="success">{state.done}</Notice>
        <Notice>{state.error}</Notice>
        <button type="submit" className={primaryBtn} disabled={!ok || state.loading}>
          {state.loading ? 'Saving…' : 'Change password'}
        </button>
      </form>
    </section>
  );
}

function TwoFactorCard({ me, onChanged }) {
  const [mode, setMode] = useState(null); // setup | codes | disable
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [codes, setCodes] = useState(null);
  const [state, setState] = useState({ loading: false, error: '' });

  const reset = () => {
    setMode(null);
    setSetup(null);
    setCode('');
    setPassword('');
    setState({ loading: false, error: '' });
  };

  const act = async (fn) => {
    setState({ loading: true, error: '' });
    try {
      await fn();
      setState({ loading: false, error: '' });
    } catch (err) {
      setState({ loading: false, error: errorMessage(err) });
    }
  };

  const startSetup = () =>
    act(async () => {
      setCodes(null);
      setSetup(await adminSecurity.startSetup());
      setMode('setup');
      setCode('');
    });

  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white">
            {me.mfa_enabled ? <ShieldCheck className="size-4 text-emerald-500" /> : <ShieldAlert className="size-4 text-amber-500" />}
            Two-factor sign-in (authenticator app)
          </h3>
          <p className="mt-1 text-xs text-zinc-500">
            {me.mfa_enabled
              ? `On. ${me.recovery_codes_left} of 10 recovery codes left.`
              : 'Off. Anyone with your password can sign in to an account that controls every restaurant.'}
            {me.require_2fa ? ' Required for every admin on this platform.' : ''}
          </p>
        </div>
        {!mode && (
          <div className="flex flex-wrap gap-2">
            {me.mfa_enabled ? (
              <>
                <button type="button" className={secondaryBtn} onClick={() => { setMode('codes'); setCode(''); setCodes(null); }}>
                  <RefreshCw className="size-3.5" />
                  New recovery codes
                </button>
                <button type="button" className={secondaryBtn} onClick={startSetup} disabled={state.loading}>
                  <Smartphone className="size-3.5" />
                  Move to a new phone
                </button>
                {!me.require_2fa && (
                  <button type="button" className={secondaryBtn} onClick={() => { setMode('disable'); setCode(''); }}>
                    Turn off
                  </button>
                )}
              </>
            ) : (
              <button type="button" className={primaryBtn} onClick={startSetup} disabled={state.loading}>
                <ShieldCheck className="size-3.5" />
                Turn on 2FA
              </button>
            )}
          </div>
        )}
      </div>

      {me.mfa_enabled && me.recovery_codes_left <= 2 && !mode && !codes && (
        <p className="mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
          <AlertTriangle className="size-4" />
          Only {me.recovery_codes_left} recovery code{me.recovery_codes_left === 1 ? '' : 's'} left. Make new ones.
        </p>
      )}

      <div className="mt-3">
        <Notice>{state.error}</Notice>
      </div>

      {mode === 'setup' && setup && (
        <form
          className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length !== 6) return;
            act(async () => {
              const res = await adminSecurity.activate(code);
              setCodes(res.recovery_codes);
              setMode(null);
              setSetup(null);
              await onChanged();
            });
          }}
        >
          <AuthenticatorSetup setup={setup} tone="app" />
          <div className="space-y-3">
            {me.mfa_enabled && (
              <p className="text-xs text-zinc-500">Your current app keeps working until you confirm a code from the new one.</p>
            )}
            <CodeInput value={code} onChange={setCode} tone="app" label="Code shown in the app" />
            <div className="flex gap-2">
              <button type="submit" className={primaryBtn} disabled={code.length !== 6 || state.loading}>
                {state.loading ? 'Checking…' : 'Confirm and turn on'}
              </button>
              <button type="button" className={secondaryBtn} onClick={reset}>
                Cancel
              </button>
            </div>
          </div>
        </form>
      )}

      {mode === 'codes' && (
        <form
          className="mt-4 max-w-sm space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length !== 6) return;
            act(async () => {
              const res = await adminSecurity.newRecoveryCodes(code);
              setCodes(res.recovery_codes);
              setMode(null);
              await onChanged();
            });
          }}
        >
          <p className="text-xs text-zinc-500">Your old recovery codes stop working. Confirm with a code from your app.</p>
          <CodeInput value={code} onChange={setCode} tone="app" />
          <div className="flex gap-2">
            <button type="submit" className={primaryBtn} disabled={code.length !== 6 || state.loading}>Make new codes</button>
            <button type="button" className={secondaryBtn} onClick={reset}>Cancel</button>
          </div>
        </form>
      )}

      {mode === 'disable' && (
        <form
          className="mt-4 max-w-sm space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              await adminSecurity.disable2fa(password, code);
              reset();
              await onChanged();
            });
          }}
        >
          <input type="password" placeholder="Your password" aria-label="Your password" autoComplete="current-password" className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} />
          <CodeInput value={code} onChange={setCode} tone="app" autoFocus={false} />
          <div className="flex gap-2">
            <button type="submit" className={primaryBtn} disabled={!password || code.length !== 6 || state.loading}>Turn off 2FA</button>
            <button type="button" className={secondaryBtn} onClick={reset}>Cancel</button>
          </div>
        </form>
      )}

      {codes && (
        <div className="mt-4 space-y-3">
          <Notice tone="success">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="size-3.5" /> Save these recovery codes now. They are not shown again.
            </span>
          </Notice>
          <RecoveryCodes codes={codes} tone="app" product={PRODUCT_NAME} email={me.email} />
          <button type="button" className={secondaryBtn} onClick={() => setCodes(null)}>I have saved them</button>
        </div>
      )}
    </section>
  );
}

function HistoryCard({ canSeeAll }) {
  const [scope, setScope] = useState('mine');
  const [failedOnly, setFailedOnly] = useState(false);
  const [data, setData] = useState({ events: [], next_before: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchPage = useCallback(
    (before) =>
      scope === 'all'
        ? adminSecurity.allLogins({ outcome: failedOnly ? 'failed' : undefined, before })
        : adminSecurity.myLogins(before),
    [scope, failedOnly]
  );

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchPage()
      .then((res) => alive && (setData(res), setError('')))
      .catch((err) => alive && setError(errorMessage(err)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [fetchPage]);

  const more = async () => {
    try {
      const res = await fetchPage(data.next_before);
      setData((d) => ({ events: [...d.events, ...res.events], next_before: res.next_before }));
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Sign-in history</h3>
          <p className="mt-0.5 text-xs text-zinc-500">Kept for a year. A sign-in you don&apos;t recognise? Change your password and sign out other devices.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canSeeAll && (
            <div className="inline-flex rounded-xl bg-zinc-100 p-0.5 dark:bg-zinc-800" role="tablist" aria-label="Whose sign-ins">
              {[
                ['mine', 'Mine'],
                ['all', 'All admins'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={scope === key}
                  onClick={() => setScope(key)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-xs font-semibold',
                    scope === key ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-700 dark:text-white' : 'text-zinc-500'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {scope === 'all' && (
            <label className="flex items-center gap-2 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
              <input type="checkbox" checked={failedOnly} onChange={(e) => setFailedOnly(e.target.checked)} className="accent-zinc-900" />
              Failed only
            </label>
          )}
        </div>
      </div>
      <div className="mt-3">
        <Notice>{error}</Notice>
        {loading ? (
          <div className="h-40 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
        ) : (
          <LoginHistoryTable events={data.events} showWho={scope === 'all'} />
        )}
        {data.next_before && !loading && (
          <button type="button" className={cn(secondaryBtn, 'mt-3')} onClick={more}>
            Show older
          </button>
        )}
      </div>
    </section>
  );
}

export default AdminSecurityView;
