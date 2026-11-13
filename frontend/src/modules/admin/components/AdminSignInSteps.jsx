import * as React from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, Eye, EyeOff, KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { PRODUCT_NAME } from '@/shared/brand';
import { errorMessage } from '@/modules/restaurant/api/client';
import { signInSteps } from '../services/adminSecurity';
import { AuthenticatorSetup, CodeInput, PasswordRules, RecoveryCodes, passwordLooksOk } from './TwoFactorParts';

const STEP_META = {
  change_password: { icon: LockKeyhole, title: 'Choose a new password', label: 'Step 1 · New password' },
  setup_2fa: { icon: ShieldCheck, title: 'Turn on two-factor sign-in', label: 'Step 2 · Authenticator app' },
  verify_2fa: { icon: ShieldCheck, title: 'Enter your sign-in code', label: 'Two-factor sign-in' },
};

function PrimaryButton({ loading, children, disabled, ...props }) {
  return (
    <button
      type="submit"
      disabled={loading || disabled}
      className="group flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-black text-base font-semibold text-white shadow-[0_10px_24px_-12px_rgba(0,0,0,0.6)] transition-all hover:bg-zinc-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
      {...props}
    >
      {loading ? <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" /> : null}
      {children}
      {!loading && <ArrowRight className="size-[18px] transition-transform group-hover:translate-x-0.5" />}
    </button>
  );
}

function ErrorNote({ message }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
      <AlertCircle className="mt-0.5 size-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

/**
 * What comes after the admin's email and password: a new password (default or reset accounts), setting up
 * an authenticator app, and entering its code. Calls `onDone(session)` with the real login at the end.
 */
export function AdminSignInSteps({ initial, onDone, onRestart }) {
  const [state, setState] = React.useState(initial);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [recoveryCodes, setRecoveryCodes] = React.useState(null);
  const [finalSession, setFinalSession] = React.useState(null);

  const step = recoveryCodes ? 'recovery_codes' : state.next_step;
  const meta = STEP_META[step] ?? { icon: KeyRound, title: 'Save your recovery codes', label: 'Last step' };
  const Icon = meta.icon;

  const run = async (fn) => {
    setError('');
    setLoading(true);
    try {
      const res = await fn();
      if (res.next_step) {
        setState(res);
      } else if (res.recovery_codes?.length) {
        setFinalSession(res);
        setRecoveryCodes(res.recovery_codes);
      } else {
        onDone(res);
      }
    } catch (err) {
      const message = errorMessage(err);
      // An expired step cannot be resumed: back to email and password.
      if (/expired/i.test(message)) onRestart(message);
      else setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5 motion-safe:animate-fade-up">
      <div>
        <p className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-zinc-700">
          <Icon className="size-3.5 text-emerald-700" />
          {meta.label}
        </p>
        <h2 className="mt-4 text-2xl font-bold tracking-tight text-black">{meta.title}</h2>
        <p className="mt-1 text-sm text-zinc-600">
          {state.name ? `${state.name} · ` : ''}
          {state.email}
        </p>
      </div>

      <ErrorNote message={error} />

      {step === 'change_password' && <ChangePasswordStep state={state} loading={loading} run={run} />}
      {step === 'setup_2fa' && <SetupStep state={state} loading={loading} run={run} setError={setError} />}
      {step === 'verify_2fa' && <VerifyStep state={state} loading={loading} run={run} />}
      {step === 'recovery_codes' && (
        <RecoveryStep codes={recoveryCodes} email={state.email} onContinue={() => onDone({ ...finalSession, recovery_codes: undefined })} />
      )}

      {step !== 'recovery_codes' && (
        <button
          type="button"
          onClick={() => onRestart('')}
          className="inline-flex items-center gap-1.5 text-sm text-zinc-600 underline-offset-4 hover:text-black hover:underline"
        >
          <ArrowLeft className="size-4" />
          Use a different account
        </button>
      )}
    </div>
  );
}

function ChangePasswordStep({ state, loading, run }) {
  const [password, setPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [show, setShow] = React.useState(false);
  const ok = passwordLooksOk(password, state.email) && password === confirm;
  const input =
    'h-14 w-full rounded-2xl border border-zinc-200 bg-white px-5 pr-14 text-[15px] text-black outline-none transition-[border-color,box-shadow] placeholder:text-zinc-500 focus:border-black focus:ring-4 focus:ring-black/5';
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) run(() => signInSteps.changePassword(state.challenge_token, password));
      }}
    >
      <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        This account still uses a default or temporary password. Replace it before going on. Anyone who knows the old one
        could otherwise sign in.
      </p>
      <div className="relative">
        <input
          type={show ? 'text' : 'password'}
          autoComplete="new-password"
          placeholder="New password"
          aria-label="New password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={input}
          autoFocus
          required
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-black"
          aria-label={show ? 'Hide password' : 'Show password'}
        >
          {show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
        </button>
      </div>
      <input
        type={show ? 'text' : 'password'}
        autoComplete="new-password"
        placeholder="Type it again"
        aria-label="Confirm new password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        className={input}
        required
      />
      <PasswordRules password={password} email={state.email} />
      {confirm && password !== confirm && <p className="text-xs text-red-600">The two passwords are different.</p>}
      <PrimaryButton loading={loading} disabled={!ok}>
        Save new password
      </PrimaryButton>
    </form>
  );
}

function SetupStep({ state, loading, run, setError }) {
  const [setup, setSetup] = React.useState(null);
  const [code, setCode] = React.useState('');
  React.useEffect(() => {
    let alive = true;
    signInSteps
      .startSetup(state.challenge_token)
      .then((s) => alive && setSetup(s))
      .catch((err) => alive && setError(errorMessage(err)));
    return () => {
      alive = false;
    };
  }, [state.challenge_token, setError]);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length === 6) run(() => signInSteps.activate(state.challenge_token, code));
      }}
    >
      <p className="text-sm text-zinc-600">
        Admin accounts control every restaurant on {PRODUCT_NAME}, so signing in needs your password and a code from your phone.
      </p>
      {setup ? <AuthenticatorSetup setup={setup} /> : <div className="h-64 animate-pulse rounded-2xl bg-zinc-100" />}
      <CodeInput value={code} onChange={setCode} label="Code shown in the app" autoFocus={false} />
      <PrimaryButton loading={loading} disabled={code.length !== 6 || !setup}>
        Turn on 2FA
      </PrimaryButton>
    </form>
  );
}

function VerifyStep({ state, loading, run }) {
  const [useRecovery, setUseRecovery] = React.useState(false);
  const [code, setCode] = React.useState('');
  const ready = useRecovery ? code.replace(/\W/g, '').length === 10 : code.length === 6;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) run(() => signInSteps.verify(state.challenge_token, useRecovery ? { recovery_code: code } : { code }));
      }}
    >
      <p className="text-sm text-zinc-600">
        {useRecovery
          ? 'Enter one of the recovery codes you saved when you turned on 2FA. Each one works once.'
          : `Open your authenticator app and enter the code for ${PRODUCT_NAME} Admin.`}
      </p>
      <CodeInput key={useRecovery ? 'r' : 'c'} value={code} onChange={setCode} recovery={useRecovery} label={useRecovery ? 'Recovery code' : '6-digit code'} />
      <PrimaryButton loading={loading} disabled={!ready}>
        Verify and sign in
      </PrimaryButton>
      <button
        type="button"
        onClick={() => {
          setUseRecovery((v) => !v);
          setCode('');
        }}
        className={cn('text-sm font-medium text-emerald-700 underline-offset-4 hover:underline')}
      >
        {useRecovery ? 'Use the authenticator app instead' : 'Lost your phone? Use a recovery code'}
      </button>
    </form>
  );
}

function RecoveryStep({ codes, email, onContinue }) {
  const [saved, setSaved] = React.useState(false);
  return (
    <div className="space-y-4">
      <p className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
        Two-factor sign-in is on. From now on you will enter a code from your phone after your password.
      </p>
      <RecoveryCodes codes={codes} email={email} product={PRODUCT_NAME} />
      <label className="flex cursor-pointer items-start gap-3 text-sm text-zinc-700">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-0.5 size-[18px] rounded border-zinc-300 accent-black" />
        I have saved these codes somewhere safe.
      </label>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (saved) onContinue();
        }}
      >
        <PrimaryButton disabled={!saved}>Go to the admin console</PrimaryButton>
      </form>
    </div>
  );
}

export default AdminSignInSteps;
