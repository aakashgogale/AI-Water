'use client';

import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BellRing, Share, Smartphone, Trash2, TriangleAlert } from 'lucide-react';
import { useToast } from '@/shared/ui/toast';
import { errorMessage, usePanelAuth } from '../api/client';
import { panelKeys, removePushSubscription, savePushSubscription, sendTestPush, usePushConfig, usePushDevices } from '../api/hooks';
import { currentSubscription, deviceLabel, isIOS, isStandalone, pushSupported, subscribeThisDevice, unsubscribeThisDevice } from '../lib/push';
import { Badge, Button, Callout, Drawer, Toggle } from './ui';

const KINDS_KEY = 'panel_push_kinds';

function savedKinds(fallback) {
  try {
    const raw = JSON.parse(localStorage.getItem(KINDS_KEY) || 'null');
    return Array.isArray(raw) ? raw : fallback;
  } catch {
    return fallback;
  }
}

function rememberKinds(kinds) {
  try {
    localStorage.setItem(KINDS_KEY, JSON.stringify(kinds));
  } catch {
    // storage unavailable
  }
}

/** Is this device subscribed? Re-checked whenever the drawer opens. */
function useThisDevice() {
  const [endpoint, setEndpoint] = React.useState(null);
  const [checked, setChecked] = React.useState(false);
  const refresh = React.useCallback(async () => {
    const sub = await currentSubscription().catch(() => null);
    setEndpoint(sub?.endpoint ?? null);
    setChecked(true);
  }, []);
  React.useEffect(() => {
    refresh();
  }, [refresh]);
  return { endpoint, checked, refresh };
}

/**
 * Keeps the server's copy of this phone's subscription current every time the panel opens (the browser can
 * renew it, or it may have been removed after a failed delivery). Silent when alerts are off.
 */
export function usePushResync() {
  const { data: config } = usePushConfig();
  const watching = usePanelAuth((s) => Boolean(s.session?.view_as));
  React.useEffect(() => {
    if (watching || !config || !pushSupported() || Notification.permission !== 'granted') return;
    (async () => {
      const sub = await currentSubscription().catch(() => null);
      if (!sub) return;
      try {
        const json = await subscribeThisDevice(config.public_key); // also swaps a subscription made with an old key
        await savePushSubscription({ ...json, kinds: savedKinds(config.default_kinds), device_label: deviceLabel() });
      } catch {
        // offline or refused: try again next time the panel opens
      }
    })();
  }, [config]);
}

const PROMPT_KEY = 'panel_alerts_prompt_hidden_until';
const PROMPT_SNOOZE_DAYS = 14;

function promptSnoozed() {
  try {
    return Number(localStorage.getItem(PROMPT_KEY) || 0) > Date.now();
  } catch {
    return false;
  }
}

/**
 * Until this device gets alerts, a note on Live Orders offers to turn them on: otherwise orders and table
 * requests only ring while the panel is open on screen. "Not now" hides it for two weeks on this device.
 */
export function PhoneAlertsPrompt({ className }) {
  const watching = usePanelAuth((s) => Boolean(s.session?.view_as));
  const { data: devices } = usePushDevices();
  const here = useThisDevice();
  const [hidden, setHidden] = React.useState(promptSnoozed);
  const [open, setOpen] = React.useState(false);

  const iosNeedsInstall = isIOS() && !isStandalone();
  const usable = pushSupported() || iosNeedsInstall;
  const blocked = pushSupported() && Notification.permission === 'denied';
  const on = Boolean(here.endpoint) && (devices ?? []).some((d) => d.endpoint === here.endpoint);
  if (watching || hidden || !usable || !here.checked || !devices || on) {
    return open ? <PhoneAlertsDrawer open onClose={() => setOpen(false)} /> : null;
  }

  const snooze = () => {
    try {
      localStorage.setItem(PROMPT_KEY, String(Date.now() + PROMPT_SNOOZE_DAYS * 24 * 60 * 60 * 1000));
    } catch {
      // storage unavailable: hide for this visit only
    }
    setHidden(true);
  };

  return (
    <>
      <Callout
        tone={blocked ? 'amber' : 'blue'}
        icon={blocked ? <TriangleAlert /> : <BellRing />}
        title={blocked ? 'Notifications are blocked on this device' : 'Never miss an order: get alerts on this device'}
        className={className}
        actions={
          <>
            <Button size="sm" variant="primary" onClick={() => setOpen(true)}>
              {iosNeedsInstall ? 'How to turn on' : 'Turn on alerts'}
            </Button>
            <Button size="sm" variant="ghost" onClick={snooze}>
              Not now
            </Button>
          </>
        }
      >
        {blocked
          ? 'Allow notifications for this site in the browser settings to hear new orders and table requests with the panel closed.'
          : iosNeedsInstall
            ? 'On iPhone, add the panel to your Home Screen first, then turn alerts on from there.'
            : 'New orders, UPI payments and table requests ring on this phone or computer even when the panel is closed.'}
      </Callout>
      {open && <PhoneAlertsDrawer open onClose={() => { setOpen(false); here.refresh(); }} />}
    </>
  );
}

export function PhoneAlertsDrawer({ open, onClose }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: config } = usePushConfig();
  const { data: devices } = usePushDevices();
  const here = useThisDevice();
  const [busy, setBusy] = React.useState(null);
  const [kinds, setKinds] = React.useState(() => savedKinds(['orders', 'payments', 'calls', 'complaints']));

  const supported = pushSupported();
  const needsHomeScreen = supported === false && isIOS() && !isStandalone();
  const iosNotInstalled = isIOS() && !isStandalone();
  const blocked = supported && Notification.permission === 'denied';
  const on = Boolean(here.endpoint) && (devices ?? []).some((d) => d.endpoint === here.endpoint);

  React.useEffect(() => {
    if (open) here.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const sync = () => qc.invalidateQueries({ queryKey: panelKeys.pushDevices });

  const turnOn = async (nextKinds = kinds) => {
    setBusy('on');
    try {
      const json = await subscribeThisDevice(config.public_key);
      await savePushSubscription({ ...json, kinds: nextKinds, device_label: deviceLabel() });
      rememberKinds(nextKinds);
      await here.refresh();
      await sync();
      toast('Alerts are on for this device', 'success', 2500);
    } catch (err) {
      toast(errorMessage(err), 'danger', 8000);
    } finally {
      setBusy(null);
    }
  };

  const turnOff = async () => {
    setBusy('off');
    try {
      const endpoint = await unsubscribeThisDevice();
      if (endpoint) await removePushSubscription(endpoint);
      await here.refresh();
      await sync();
    } catch (err) {
      toast(errorMessage(err), 'danger', 6000);
    } finally {
      setBusy(null);
    }
  };

  const toggleKind = (key, value) => {
    const next = value ? [...new Set([...kinds, key])] : kinds.filter((k) => k !== key);
    setKinds(next);
    rememberKinds(next);
    if (on) turnOn(next);
  };

  const test = async () => {
    setBusy('test');
    try {
      const res = await sendTestPush(here.endpoint);
      toast(res.sent ? 'Test alert sent. It should appear in a few seconds.' : 'The alert could not be delivered. Turn alerts off and on again.', res.sent ? 'success' : 'warning', 5000);
      sync();
    } catch (err) {
      toast(errorMessage(err), 'danger', 6000);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (endpoint) => {
    await removePushSubscription(endpoint).catch((err) => toast(errorMessage(err), 'danger'));
    if (endpoint === here.endpoint) await unsubscribeThisDevice();
    await here.refresh();
    sync();
  };

  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()} title="Phone alerts" description="New orders and table requests on your phone, even with the panel closed.">
      <div className="space-y-5">
        {!supported ? (
          <Callout tone="amber" icon={needsHomeScreen ? <Share /> : <TriangleAlert />} title={needsHomeScreen ? 'Add the panel to your Home Screen first' : 'This browser cannot show alerts'}>
            {needsHomeScreen ? (
              <ol className="mt-1 list-decimal space-y-0.5 pl-4">
                <li>In Safari, tap the Share button.</li>
                <li>Choose “Add to Home Screen”, then Add.</li>
                <li>Open the panel from the new “Panel” icon and turn alerts on here.</li>
              </ol>
            ) : (
              'Use Chrome or Edge on Android or a computer, or Safari on iPhone (iOS 16.4 or later, from the Home Screen icon).'
            )}
          </Callout>
        ) : blocked ? (
          <Callout tone="red" icon={<TriangleAlert />} title="Notifications are blocked for this site">
            Open the browser’s site settings (the lock icon next to the address), allow Notifications, then come back and turn alerts on.
          </Callout>
        ) : null}

        {supported && (
          <section className="rounded-xl border border-border/80 p-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-accent/10 text-accent">
                  <Smartphone className="size-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-text">Alerts on this device</p>
                  <p className="truncate text-xs text-text-muted">{deviceLabel()}</p>
                </div>
              </div>
              <Toggle
                label="Alerts on this device"
                checked={on}
                disabled={!config || blocked || Boolean(busy) || !here.checked}
                onChange={(v) => (v ? turnOn() : turnOff())}
              />
            </div>
            {iosNotInstalled && !on && (
              <p className="mt-3 text-xs text-tone-amber-fg">On iPhone, alerts only work from the Home Screen icon (Share → Add to Home Screen).</p>
            )}
            {on && (
              <Button size="sm" className="mt-3" onClick={test} loading={busy === 'test'}>
                <BellRing /> Send a test alert
              </Button>
            )}
          </section>
        )}

        {config && (
          <section>
            <p className="mb-2 text-[13px] font-semibold text-text">Alert me about</p>
            <div className="space-y-1.5">
              {config.kinds.map((k) => (
                <label key={k.key} className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-border px-3 py-2.5">
                  <span className="text-[13px] text-text">{k.label}</span>
                  <Toggle label={k.label} size="sm" checked={kinds.includes(k.key)} disabled={Boolean(busy)} onChange={(v) => toggleKind(k.key, v)} />
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-text-subtle">Orders you type in yourself at the counter never alert anyone.</p>
          </section>
        )}

        {(devices ?? []).length > 0 && (
          <section>
            <p className="mb-2 text-[13px] font-semibold text-text">Devices getting alerts</p>
            <ul className="divide-y divide-border/70 rounded-xl border border-border/80">
              {devices.map((d) => (
                <li key={d.endpoint} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-[13px] font-medium text-text">
                      {d.device_label || 'Device'}
                      {d.endpoint === here.endpoint && <Badge tone="blue">This device</Badge>}
                    </p>
                    <p className="text-xs text-text-muted">
                      {d.user_name}
                      {d.last_ok_at ? ` · last alert ${new Date(d.last_ok_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : ' · no alert yet'}
                    </p>
                  </div>
                  <button type="button" onClick={() => remove(d.endpoint)} className="text-text-subtle hover:text-tone-red-fg" aria-label="Stop alerts on this device">
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="text-xs leading-5 text-text-muted">
          Keep the phone’s sound on and don’t restrict the browser’s battery use. An alert that can’t be delivered within 15 minutes is dropped, since it would be out of date.
        </p>
      </div>
    </Drawer>
  );
}

export default PhoneAlertsDrawer;
