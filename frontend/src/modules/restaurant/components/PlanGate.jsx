'use client';

import * as React from 'react';
import { Lock, Sparkles } from 'lucide-react';
import { usePanelAuth } from '../api/client';
import { useCafe } from '../api/hooks';
import { Button, ButtonLink, Callout, Card, CardBody } from './ui';

export const FEATURE_TEXT = {
  ai_waiter: { title: 'AI waiter for your guests', body: 'Guests ask the AI waiter what to eat; it suggests dishes and adds them to the cart.' },
  ai_menu_tools: { title: 'AI menu tools', body: 'Read a menu from photos, create dish photos and descriptions, and get an AI review of your menu.' },
  storefront_design: { title: 'Your own storefront', body: 'Your colours, logo, banner and welcome message on the pages guests see.' },
  deals: { title: 'Deals and promo codes', body: 'Offers and codes that bring guests back and lift the bill.' },
  combos: { title: 'Combo meals', body: 'Sell dishes together at one price, with choices like “Choose your drink”, and get combo ideas from your orders.' },
  guest_crm: { title: 'Guest list', body: 'Every guest with their visits, spend and marketing consent.' },
  advanced_analytics: { title: 'Growth and dish insights', body: 'How sales grow since you started, and which dishes guests look at but do not order.' },
  whatsapp_daily_report: { title: 'Daily report on WhatsApp', body: 'The day’s numbers sent to your WhatsApp every evening.' },
  whatsapp_campaigns: { title: 'WhatsApp campaigns', body: 'Send offers on WhatsApp to guests who opted in, written by AI, with the orders they bring in.' },
  campaign_messages_per_month: { title: 'More campaign messages', body: 'Your plan’s monthly campaign messages are used up.' },
  max_tables: { title: 'More tables', body: 'Your plan’s table limit is reached.' },
  max_staff: { title: 'More staff logins', body: 'Your plan’s staff limit is reached.' },
};

/** The restaurant's plan: entitlements, usage and the cheapest plan to unlock each locked feature. */
export function usePlan() {
  const { data: cafe } = useCafe();
  const info = cafe?.plan_info;
  return {
    loaded: Boolean(info),
    plan: info?.plan,
    entitlements: info?.entitlements ?? {},
    usage: info?.usage ?? {},
    upgrades: info?.upgrades ?? {},
    has: (feature) => !info || Boolean(info.entitlements?.[feature]),
  };
}

export function UpgradeAction({ planName }) {
  const role = usePanelAuth((s) => s.session?.role);
  if (role !== 'owner') return <span className="text-xs text-text-muted">Ask the owner to upgrade.</span>;
  return (
    <ButtonLink to="/restaurant/billing" variant="primary" size="sm">
      <Sparkles /> {planName ? `Upgrade to ${planName}` : 'See plans'}
    </ButtonLink>
  );
}

/**
 * Shows the page only when the plan includes the feature. mode="page" replaces the page with an upgrade card;
 * mode="banner" keeps the page (e.g. to see or switch off old deals) with the prompt on top.
 */
export function PlanGate({ feature, mode = 'page', children }) {
  const plan = usePlan();
  if (!plan.loaded || plan.has(feature)) return children;
  const text = FEATURE_TEXT[feature] ?? { title: 'This feature', body: '' };
  const target = plan.upgrades[feature];
  if (mode === 'banner') {
    return (
      <>
        <Callout tone="violet" icon={<Lock />} title={`${text.title} is not in your plan`} className="mb-5" actions={<UpgradeAction planName={target?.name} />}>
          {text.body}
        </Callout>
        {children}
      </>
    );
  }
  return (
    <Card className="mx-auto mt-6 max-w-lg">
      <CardBody className="text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-tone-violet-soft text-tone-violet-fg">
          <Lock className="size-5" />
        </span>
        <h2 className="mt-4 text-lg font-semibold text-text">{text.title}</h2>
        <p className="mt-1 text-sm text-text-muted">{text.body}</p>
        <p className="mt-3 text-sm text-text-muted">
          Not included in your current plan{target ? `; ${target.name} has it` : ''}.
        </p>
        <div className="mt-5 flex justify-center"><UpgradeAction planName={target?.name} /></div>
      </CardBody>
    </Card>
  );
}

/** Opens whenever the server says an action needs a bigger plan (any 402 from the panel API). */
export function UpgradeDialog() {
  const [hit, setHit] = React.useState(null);
  const role = usePanelAuth((s) => s.session?.role);
  React.useEffect(() => {
    const onLimit = (e) => setHit(e.detail);
    window.addEventListener('plan-limit', onLimit);
    return () => window.removeEventListener('plan-limit', onLimit);
  }, []);
  if (!hit) return null;
  const text = FEATURE_TEXT[hit.feature] ?? { title: 'Upgrade needed' };
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={text.title}>
      <div className="absolute inset-0 bg-black/40" onClick={() => setHit(null)} />
      <div className="relative w-full max-w-sm rounded-2xl border border-border bg-surface p-6 text-center shadow-pop">
        <span className="mx-auto flex size-11 items-center justify-center rounded-full bg-tone-violet-soft text-tone-violet-fg"><Lock className="size-5" /></span>
        <h2 className="mt-3 text-base font-semibold text-text">{text.title}</h2>
        <p className="mt-1.5 text-sm text-text-muted">{hit.message}</p>
        <div className="mt-5 flex justify-center gap-2">
          <Button onClick={() => setHit(null)}>Not now</Button>
          {role === 'owner' ? (
            <ButtonLink to="/restaurant/billing" variant="primary" onClick={() => setHit(null)}><Sparkles /> See plans</ButtonLink>
          ) : (
            <span className="self-center text-xs text-text-muted">Ask the owner to upgrade.</span>
          )}
        </div>
      </div>
    </div>
  );
}
