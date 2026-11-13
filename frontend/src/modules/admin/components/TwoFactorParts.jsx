import * as React from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, KeyRound, Smartphone } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

/**
 * Pieces shared by the sign-in steps (always on a light page) and the Security screen (follows the admin
 * theme). `tone="auth"` keeps them light; `tone="app"` adds dark-mode colours.
 */
const tones = {
  auth: {
    box: 'border-zinc-200 bg-white text-zinc-800',
    muted: 'text-zinc-600',
    strong: 'text-black',
    input: 'border-zinc-200 bg-white text-black focus:border-black focus:ring-black/5',
    chip: 'bg-zinc-100 text-zinc-800',
    button: 'border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50',
  },
  app: {
    box: 'border-zinc-200 bg-white text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200',
    muted: 'text-zinc-500 dark:text-zinc-400',
    strong: 'text-zinc-900 dark:text-white',
    input:
      'border-zinc-200 bg-white text-zinc-900 focus:border-zinc-500 focus:ring-zinc-500/10 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white',
    chip: 'bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-100',
    button:
      'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700',
  },
};

export function CodeInput({ value, onChange, tone = 'auth', autoFocus = true, label = '6-digit code', recovery = false }) {
  const t = tones[tone];
  return (
    <label className="block">
      <span className={cn('mb-1.5 block text-xs font-semibold', t.muted)}>{label}</span>
      <input
        value={value}
        onChange={(e) => {
          const raw = e.target.value;
          onChange(recovery ? raw.slice(0, 11) : raw.replace(/\D/g, '').slice(0, 6));
        }}
        inputMode={recovery ? 'text' : 'numeric'}
        autoComplete={recovery ? 'off' : 'one-time-code'}
        autoCapitalize="none"
        spellCheck={false}
        autoFocus={autoFocus}
        placeholder={recovery ? 'xxxxx-xxxxx' : '123456'}
        className={cn(
          'h-14 w-full rounded-2xl border px-4 text-center font-mono text-2xl tracking-[0.35em] outline-none transition-[border-color,box-shadow] placeholder:tracking-[0.2em] placeholder:text-zinc-300 focus:ring-4',
          recovery && 'text-xl tracking-[0.15em]',
          t.input
        )}
      />
    </label>
  );
}

function useCopy() {
  const [copied, setCopied] = React.useState(false);
  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked: the text is still on screen to copy by hand
    }
  };
  return [copied, copy];
}

/** The QR code and typed key for an authenticator app. */
export function AuthenticatorSetup({ setup, tone = 'auth' }) {
  const t = tones[tone];
  const [qr, setQr] = React.useState('');
  const [copied, copy] = useCopy();
  React.useEffect(() => {
    if (!setup?.otpauth_uri) return;
    QRCode.toDataURL(setup.otpauth_uri, { width: 360, margin: 1, errorCorrectionLevel: 'M' })
      .then(setQr)
      .catch(() => setQr(''));
  }, [setup?.otpauth_uri]);

  const grouped = (setup?.secret || '').replace(/(.{4})/g, '$1 ').trim();
  return (
    <div className={cn('rounded-2xl border p-4 sm:p-5', t.box)}>
      <ol className={cn('space-y-1.5 text-sm', t.muted)}>
        <li className="flex gap-2">
          <Smartphone className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            Open an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, Authy or 1Password).
          </span>
        </li>
        <li className="flex gap-2">
          <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>Add an account and scan this QR code, or type the key below.</span>
        </li>
      </ol>
      <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <div className="size-44 shrink-0 overflow-hidden rounded-xl bg-white p-2 ring-1 ring-zinc-200">
          {qr ? <img src={qr} alt="QR code for your authenticator app" className="size-full" /> : <div className="size-full animate-pulse rounded-lg bg-zinc-100" />}
        </div>
        <div className="min-w-0 flex-1 text-center sm:text-left">
          <p className={cn('text-xs font-semibold', t.muted)}>Account</p>
          <p className={cn('truncate text-sm font-medium', t.strong)}>{setup?.issuer} · {setup?.account}</p>
          <p className={cn('mt-3 text-xs font-semibold', t.muted)}>Key (if you can't scan)</p>
          <p className={cn('mt-1 break-all rounded-lg px-2.5 py-2 font-mono text-[13px] tracking-wider', t.chip)}>{grouped}</p>
          <button
            type="button"
            onClick={() => copy(setup?.secret || '')}
            className={cn('mt-2 inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold', t.button)}
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? 'Copied' : 'Copy key'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** One-time recovery codes: shown once, with copy and download. */
export function RecoveryCodes({ codes, tone = 'auth', product = 'HelloTable', email = '' }) {
  const t = tones[tone];
  const [copied, copy] = useCopy();
  const text = [
    `${product} admin recovery codes${email ? ` for ${email}` : ''}`,
    'Each code works once, in place of the 6-digit code from your authenticator app.',
    '',
    ...codes,
  ].join('\n');
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${product.toLowerCase()}-admin-recovery-codes.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className={cn('rounded-2xl border p-4 sm:p-5', t.box)}>
      <p className={cn('text-sm', t.muted)}>
        If you lose your phone, sign in with one of these instead of the app code. Each works once. Keep them somewhere safe, like a
        password manager. They will not be shown again.
      </p>
      <ul className="mt-4 grid grid-cols-2 gap-2">
        {codes.map((c) => (
          <li key={c} className={cn('rounded-lg px-3 py-2 text-center font-mono text-sm tracking-wider', t.chip)}>
            {c}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={() => copy(codes.join('\n'))} className={cn('inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold', t.button)}>
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? 'Copied' : 'Copy codes'}
        </button>
        <button type="button" onClick={download} className={cn('inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold', t.button)}>
          <Download className="size-3.5" />
          Download .txt
        </button>
      </div>
    </div>
  );
}

/** Live checklist for a new admin password (the server enforces the same rules). */
export function PasswordRules({ password, email = '', tone = 'auth' }) {
  const t = tones[tone];
  const local = email.split('@')[0]?.toLowerCase() || '';
  const rules = [
    { ok: password.length >= 10, label: 'At least 10 characters' },
    { ok: /[a-z]/i.test(password) && /\d/.test(password), label: 'Letters and numbers' },
    { ok: !(local.length >= 3 && password.toLowerCase().includes(local)), label: 'Not based on your email' },
  ];
  return (
    <ul className="space-y-1">
      {rules.map((r) => (
        <li key={r.label} className={cn('flex items-center gap-2 text-xs', r.ok ? 'text-emerald-600' : t.muted)}>
          <Check className={cn('size-3.5', !r.ok && 'opacity-30')} aria-hidden="true" />
          {r.label}
        </li>
      ))}
    </ul>
  );
}

export const passwordLooksOk = (password, email = '') => {
  const local = email.split('@')[0]?.toLowerCase() || '';
  return password.length >= 10 && /[a-z]/i.test(password) && /\d/.test(password) && !(local.length >= 3 && password.toLowerCase().includes(local));
};
