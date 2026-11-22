import * as React from 'react';
import { CheckCircle2, Copy, ExternalLink, KeyRound, ShieldCheck, TriangleAlert } from 'lucide-react';
import { env } from '@/shared/config/env';
import { useToast } from '@/shared/ui/toast';
import {
  useCheckGateway,
  useConnectGateway,
  useDisconnectGateway,
  usePaymentGateway,
  useSwitchGateway,
  useGatewaySettings,
} from '../api/hooks';
import { Badge, Button, Callout, FormSection, Skeleton, TextField, Toggle } from './ui';

const KEY_ID_RE = /^rzp_(test|live)_[A-Za-z0-9]{8,32}$/;

/** Full address of an API path, for pasting into Razorpay (the API may live on another host than the panel). */
function apiAddress(path) {
  const base = env.NEXT_PUBLIC_API_BASE_URL || '';
  if (/^https?:\/\//.test(base)) return `${base.replace(/\/$/, '')}${path}`;
  return `${window.location.origin}${base}${path}`;
}

function rupees(paise) {
  return `₹${Math.round((paise || 0) / 100).toLocaleString('en-IN')}`;
}

function CopyField({ label, value, secret }) {
  const { toast } = useToast();
  const [shown, setShown] = React.useState(!secret);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast(`${label} copied`, 'success', 1800);
    } catch {
      toast('Copy did not work here. Select the text and copy it.', 'danger', 3000);
    }
  };
  return (
    <div>
      <p className="mb-1 text-[12px] font-medium text-text-muted">{label}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-lg border border-border bg-surface-alt px-3 py-2 font-mono text-[12px] text-text">
          {shown ? value : '•'.repeat(24)}
        </code>
        {secret && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setShown((s) => !s)}>
            {shown ? 'Hide' : 'Show'}
          </Button>
        )}
        <Button type="button" variant="secondary" size="sm" onClick={copy} aria-label={`Copy ${label}`}>
          <Copy className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}

function ConnectForm({ onDone, reconnect }) {
  const connect = useConnectGateway();
  const [keyId, setKeyId] = React.useState('');
  const [secret, setSecret] = React.useState('');
  const keyIdTrim = keyId.trim();
  const keyIdError = keyIdTrim && !KEY_ID_RE.test(keyIdTrim) ? 'Starts with rzp_live_ (or rzp_test_ for trying it out).' : undefined;
  const ready = KEY_ID_RE.test(keyIdTrim) && secret.trim().length >= 12;

  const submit = () => {
    if (!ready) return;
    connect.mutate(
      { key_id: keyIdTrim, key_secret: secret.trim() },
      { onSuccess: () => { setSecret(''); onDone?.(); } },
    );
  };
  // Inside the Settings form: Enter here connects instead of saving the whole page.
  const onKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="space-y-3 rounded-card border border-border p-4">
      <ol className="list-decimal space-y-1 pl-4 text-[13px] leading-5 text-text-muted">
        <li>
          Open{' '}
          <a className="font-medium text-accent hover:underline" href="https://dashboard.razorpay.com/app/website-app-settings/api-keys" target="_blank" rel="noreferrer">
            Razorpay Dashboard → API Keys <ExternalLink className="inline size-3" />
          </a>{' '}
          (make a free account first if you don&apos;t have one; Razorpay asks for your KYC).
        </li>
        <li>Generate a key and paste the Key ID and Key Secret here.</li>
      </ol>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Key ID"
          value={keyId}
          onChange={(e) => setKeyId(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="rzp_live_XXXXXXXXXXXXXX"
          autoComplete="off"
          spellCheck={false}
          error={keyIdError}
        />
        <TextField
          label="Key Secret"
          type="password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Shown once in Razorpay"
          autoComplete="new-password"
          spellCheck={false}
        />
      </div>
      <p className="flex items-start gap-1.5 text-[12px] leading-5 text-text-muted">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-tone-green-fg" />
        We check the keys with Razorpay before saving. The secret is stored encrypted and is never shown again, not even to you.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="primary" onClick={submit} loading={connect.isPending} disabled={!ready}>
          {reconnect ? 'Save new keys' : 'Connect Razorpay'}
        </Button>
        {reconnect && (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * Settings → Ordering and payments: the restaurant connects its own Razorpay account, so guests pay by UPI,
 * card or net banking inside the menu and orders confirm themselves. The money goes straight to the restaurant.
 */
export function OnlinePaymentsSection() {
  const { data: gw, isLoading, error } = usePaymentGateway();
  const switchGw = useSwitchGateway();
  const settings = useGatewaySettings();
  const check = useCheckGateway();
  const disconnect = useDisconnectGateway();
  const [replacing, setReplacing] = React.useState(false);

  const description =
    'Guests pay by UPI, card or net banking inside the menu. The payment confirms by itself: no UTR to type, nothing for staff to check. Money goes straight to your Razorpay account; HelloTable takes no cut.';

  if (isLoading) {
    return (
      <FormSection title="Online payment" description={description}>
        <Skeleton className="h-28 rounded-card" />
      </FormSection>
    );
  }
  if (error || !gw) {
    return (
      <FormSection title="Online payment" description={description}>
        <Callout tone="red" icon={<TriangleAlert />}>Could not load your payment settings. Refresh to try again.</Callout>
      </FormSection>
    );
  }

  const failed = gw.key_id && gw.status === 'failed';
  return (
    <FormSection title="Online payment" description={description}>
      {!gw.platform_allows && (
        <Callout tone="amber" icon={<TriangleAlert />} title="Paused by HelloTable">
          In-menu payment is switched off for all restaurants right now. Guests pay by UPI or at the counter until it is back.
        </Callout>
      )}

      {!gw.key_id || replacing ? (
        <ConnectForm reconnect={Boolean(gw.key_id)} onDone={() => setReplacing(false)} />
      ) : (
        <div className="space-y-4 rounded-card border border-border p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className={failed ? 'text-tone-red-fg' : 'text-tone-green-fg'}>
                {failed ? <TriangleAlert className="size-5" /> : <CheckCircle2 className="size-5" />}
              </span>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-text">
                  Razorpay {failed ? 'needs attention' : 'connected'}
                  <Badge tone={gw.mode === 'live' ? 'green' : 'amber'}>{gw.mode === 'live' ? 'Live' : 'Test mode'}</Badge>
                  {!gw.enabled && <Badge tone="gray">Paused</Badge>}
                </p>
                <p className="mt-0.5 flex items-center gap-1 font-mono text-[12px] text-text-muted">
                  <KeyRound className="size-3" /> {gw.key_id}
                </p>
                {failed && <p className="mt-1 text-[13px] text-tone-red-fg">{gw.error}</p>}
                {gw.mode === 'test' && !failed && (
                  <p className="mt-1 text-[12px] text-tone-amber-fg">Test keys take pretend payments only. Switch to live keys before real guests pay.</p>
                )}
              </div>
            </div>
            <Toggle
              checked={gw.enabled}
              onChange={(on) => switchGw.mutate(on)}
              disabled={switchGw.isPending}
              label="Guests can pay online"
            />
          </div>

          <div className="flex items-start justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-text">Refund late payments automatically</p>
              <p className="mt-0.5 text-[12px] leading-5 text-text-muted">
                {gw.auto_refund_late
                  ? 'If a guest pays after their order expired or was cancelled, the money goes straight back to them.'
                  : 'If a guest pays after their order expired or was cancelled, the payment waits in the order: refund it, or keep it if you serve them.'}
              </p>
            </div>
            <Toggle
              checked={gw.auto_refund_late}
              onChange={(on) => {
                if (!on && !window.confirm('Turn off automatic refunds? Late payments will then stay with you until someone refunds or keeps them from the order.')) return;
                settings.mutate({ auto_refund_late: on });
              }}
              disabled={settings.isPending}
              label="Refund late payments automatically"
            />
          </div>

          {gw.last_30_days?.payments > 0 && (
            <p className="text-[13px] text-text-muted">
              Last 30 days: <span className="font-semibold text-text">{rupees(gw.last_30_days.gross_paise)}</span> from{' '}
              {gw.last_30_days.payments} online payment{gw.last_30_days.payments === 1 ? '' : 's'}.
            </p>
          )}

          <details className="group rounded-lg border border-border px-3 py-2">
            <summary className="cursor-pointer text-[13px] font-medium text-text">
              Webhook (recommended){gw.last_webhook_at ? ' · working' : ''}
            </summary>
            <div className="mt-3 space-y-3 pb-1">
              <p className="text-[12px] leading-5 text-text-muted">
                Confirms payments even if a guest closes the page straight away. In Razorpay Dashboard → Webhooks → Add new
                webhook, paste this URL and secret and tick <b>{(gw.webhook_events || []).join(', ')}</b>.
              </p>
              <CopyField label="Webhook URL" value={apiAddress(gw.webhook_path)} />
              {gw.webhook_secret && <CopyField label="Secret" value={gw.webhook_secret} secret />}
            </div>
          </details>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => check.mutate()} loading={check.isPending}>
              Test connection
            </Button>
            <Button type="button" variant="secondary" size="sm" onClick={() => setReplacing(true)}>
              Change keys
            </Button>
            <Button
              type="button"
              variant="danger-ghost"
              size="sm"
              loading={disconnect.isPending}
              onClick={() => {
                if (window.confirm('Disconnect Razorpay? Guests will pay by UPI or at the counter until you connect again.')) disconnect.mutate();
              }}
            >
              Disconnect
            </Button>
          </div>
        </div>
      )}
    </FormSection>
  );
}
