import React, { useState, useEffect } from 'react';
import {
  Settings,
  Shield,
  Save,
  AlertTriangle,
  Percent,
  DollarSign,
  Clock,
  Sparkles,
  Bot,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { useAdminPermission } from '../services/adminSecurity';
import { errorMessage, panelFetch } from '@/modules/restaurant/api/client';

export function AdminSettingsView() {
  const [settings, setSettings] = useState(() => adminService.getSettingsSync());
  const [actionNotice, setActionNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const canManage = useAdminPermission('settings.manage');

  useEffect(() => {
    let active = true;
    adminService.getSettings().then((data) => {
      if (active) setSettings(data);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleChange = (field, value) => {
    setSettings((prev) => ({ ...prev, [field]: value }));
  };

  const showNotice = (msg) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(''), 3500);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await adminService.saveSettings({
        platform_name: settings.platform_name,
        platform_fee_paise: settings.platform_fee_paise,
        gst_percentage: settings.gst_percentage,
        auto_expire_unpaid_mins: settings.auto_expire_unpaid_mins,
        ai_waiter_enabled: settings.ai_waiter_enabled,
        ai_upsell_enabled: settings.ai_upsell_enabled,
        emergency_pause_orders: settings.emergency_pause_orders,
        require_admin_2fa: settings.require_admin_2fa === true,
        diner_online_payments: settings.diner_online_payments !== false,
      });
      setSettings(saved);
      showNotice('Platform settings saved.');
    } catch (err) {
      showNotice(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Toast Notice */}
      {actionNotice && (
        <div className="fixed bottom-6 right-6 z-50 bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2 text-xs font-semibold animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Sparkles className="w-4 h-4 text-emerald-400" />
          <span>{actionNotice}</span>
        </div>
      )}

      {/* Header */}
      <div>
        <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
          System Configuration
        </span>
        <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
          Platform Settings
        </h1>
        <p className="text-xs text-zinc-500 mt-0.5">
          Platform name, AI waiter, dine-in timers, emergency controls and WhatsApp campaigns. HelloTable earns from plan subscriptions only.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Core Configuration */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-4">
          <h2 className="text-sm font-bold text-zinc-800 dark:text-zinc-100 border-b border-zinc-100 dark:border-zinc-800 pb-3">
            Platform Identity
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                Platform Brand Name
              </label>
              <input
                type="text"
                value={settings.platform_name}
                onChange={(e) => handleChange('platform_name', e.target.value)}
                className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
              />
            </div>

          </div>
        </div>

        {/* AI Waiter & Dine-in Intelligence */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-4">
          <h2 className="text-sm font-bold text-zinc-800 dark:text-zinc-100 border-b border-zinc-100 dark:border-zinc-800 pb-3">
            AI Waiter & Smart Ordering
          </h2>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/70 dark:border-zinc-700/60">
              <div className="flex items-start gap-3">
                <Bot className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-xs text-zinc-800 dark:text-zinc-100">
                    Enable AI Waiter Assistant on Customer Menus
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    Allows diners to chat with AI for dish recommendations, spice customisation, and pairing suggestions.
                  </p>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={settings.ai_waiter_enabled}
                  onChange={(e) => handleChange('ai_waiter_enabled', e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-zinc-200 peer-focus:outline-none rounded-full peer dark:bg-zinc-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
              </label>
            </div>

            <div className="flex items-center justify-between gap-4 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/70 dark:border-zinc-700/60">
              <div className="flex items-start gap-3">
                <Sparkles className="w-4 h-4 text-purple-500 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-xs text-zinc-800 dark:text-zinc-100">
                    Smart Dynamic Upsell Prompts
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    Suggests beverage pairings, side fries, and desserts during diner checkout.
                  </p>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={settings.ai_upsell_enabled}
                  onChange={(e) => handleChange('ai_upsell_enabled', e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-zinc-200 peer-focus:outline-none rounded-full peer dark:bg-zinc-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
              </label>
            </div>
          </div>
        </div>

        {/* Safety & System Controls */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-4">
          <h2 className="text-sm font-bold text-zinc-800 dark:text-zinc-100 border-b border-zinc-100 dark:border-zinc-800 pb-3">
            Floor Operations & Safeguards
          </h2>

          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/70 dark:border-zinc-700/60">
              <div>
                <p className="font-bold text-xs text-zinc-800 dark:text-zinc-100">
                  Auto-expire Unpaid Table Orders
                </p>
                <p className="text-[11px] text-zinc-400">
                  Release table tickets if unpaid after {settings.auto_expire_unpaid_mins} minutes. Applied to newly onboarded cafes; existing cafes keep their own timer.
                </p>
              </div>
              <input
                type="number"
                min="1"
                max="1440"
                value={settings.auto_expire_unpaid_mins}
                onChange={(e) =>
                  handleChange('auto_expire_unpaid_mins', parseInt(e.target.value, 10) || 20)
                }
                className="w-20 px-2.5 py-1 text-xs rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 text-center font-bold"
              />
            </div>

            <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/70 dark:border-zinc-700/60">
              <div>
                <p className="font-bold text-xs text-zinc-800 dark:text-zinc-100">In-menu online payment</p>
                <p className="text-[11px] text-zinc-400">
                  Guests pay by UPI or card inside the menu at restaurants that connected their own Razorpay (Settings, Online
                  payment). Money goes straight to the restaurant. Switch off to make every restaurant fall back to UPI and the counter.
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={settings.diner_online_payments !== false}
                  onChange={(e) => handleChange('diner_online_payments', e.target.checked)}
                  className="sr-only peer"
                  aria-label="In-menu online payment"
                />
                <div className="w-11 h-6 bg-zinc-200 peer-focus:outline-none rounded-full peer dark:bg-zinc-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
              </label>
            </div>

            <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200/80 dark:border-rose-800/60">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-xs text-rose-900 dark:text-rose-200">
                    Emergency Platform Killswitch
                  </p>
                  <p className="text-[11px] text-rose-700/80 dark:text-rose-400">
                    Temporarily pause all new incoming QR orders across all cafes during server maintenance or kitchen emergency.
                  </p>
                </div>
              </div>

              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={settings.emergency_pause_orders}
                  onChange={(e) => handleChange('emergency_pause_orders', e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-zinc-200 peer-focus:outline-none rounded-full peer dark:bg-zinc-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-rose-600"></div>
              </label>
            </div>

            <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-800/60">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-xs text-emerald-900 dark:text-emerald-200">Require 2FA for every admin</p>
                  <p className="text-[11px] text-emerald-800/80 dark:text-emerald-400">
                    Admins must set up an authenticator app before they can use the console. Strongly recommended: one admin
                    login controls every restaurant.
                  </p>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={settings.require_admin_2fa === true}
                  onChange={(e) => handleChange('require_admin_2fa', e.target.checked)}
                  className="sr-only peer"
                  aria-label="Require 2FA for every admin"
                />
                <div className="w-11 h-6 bg-zinc-200 peer-focus:outline-none rounded-full peer dark:bg-zinc-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
              </label>
            </div>
          </div>
        </div>

        {/* Submit */}
        <div className="flex items-center justify-end gap-3">
          {!canManage && <p className="text-xs text-zinc-500">Your role can view these settings but not change them.</p>}
          <button
            type="submit"
            disabled={saving || !canManage}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs transition-colors cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving Changes...' : 'Save Platform Settings'}
          </button>
        </div>
      </form>

      <CampaignSettingsCard canManage={canManage} />
    </div>
  );
}

/**
 * WhatsApp campaigns across all restaurants: the switch, WhatsApp's estimated price per message (shown to
 * restaurants), the most offers a guest gets from one restaurant per week, and the hours offers may go out.
 * Which plans include campaigns, and how many messages a month, is set per plan on the Plans page.
 */
function CampaignSettingsCard({ canManage }) {
  const [form, setForm] = useState(null);
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    panelFetch('/v1/admin/campaign-settings', { noMock: true, admin: true }).then(setForm).catch((err) => setNotice(errorMessage(err)));
  }, []);

  if (!form) return notice ? <p className="text-xs text-rose-600">{notice}</p> : null;
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    setSaving(true);
    setNotice('');
    try {
      const saved = await panelFetch('/v1/admin/campaign-settings', {
        method: 'PUT',
        admin: true,
        noMock: true,
        body: {
          campaigns_enabled: Boolean(form.enabled),
          campaign_message_cost_paise: Math.max(0, Math.round(Number(form.cost_paise) || 0)),
          campaign_weekly_cap: Math.max(1, Number(form.weekly_cap) || 1),
          campaign_send_from_hour: Number(form.send_from_hour),
          campaign_send_until_hour: Number(form.send_until_hour),
        },
      });
      setForm(saved);
      setNotice('Campaign settings saved');
    } catch (err) {
      setNotice(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const input = 'w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs text-zinc-800 dark:text-zinc-100 outline-none focus:border-emerald-500';
  const label = 'text-[10px] uppercase text-zinc-400 font-semibold block mb-1';
  return (
    <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-4">
      <div className="flex items-start justify-between gap-3 border-b border-zinc-100 dark:border-zinc-800 pb-3">
        <div>
          <h2 className="text-sm font-bold text-zinc-800 dark:text-zinc-100">WhatsApp campaigns</h2>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Offers restaurants send to guests who opted in. Plans decide who gets campaigns and how many messages a month.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
          <input type="checkbox" checked={Boolean(form.enabled)} disabled={!canManage} onChange={(e) => set('enabled', e.target.checked)} />
          {form.enabled ? 'On' : 'Paused'}
        </label>
      </div>
      <div className="flex flex-wrap gap-2 text-[11px]">
        <span className={`rounded-full px-2 py-0.5 font-semibold ${form.whatsapp_ready ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
          {form.whatsapp_ready ? 'WhatsApp connected' : 'WhatsApp not configured (WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID)'}
        </span>
        <span className={`rounded-full px-2 py-0.5 font-semibold ${form.webhook_ready ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
          {form.webhook_ready ? 'Receipts & STOP webhook ready' : 'Webhook not set (WHATSAPP_APP_SECRET, WHATSAPP_WEBHOOK_VERIFY_TOKEN)'}
        </span>
        <span className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-zinc-600 dark:text-zinc-300">Template: {form.template}</span>
        <span className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-zinc-600 dark:text-zinc-300">
          {form.campaigns_total} campaigns · {form.messages_sent_total} messages sent
        </span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <label>
          <span className={label}>Cost per message (paise)</span>
          <input type="number" min={0} className={input} value={form.cost_paise} disabled={!canManage} onChange={(e) => set('cost_paise', e.target.value)} />
        </label>
        <label>
          <span className={label}>Offers per guest per week</span>
          <input type="number" min={1} max={14} className={input} value={form.weekly_cap} disabled={!canManage} onChange={(e) => set('weekly_cap', e.target.value)} />
        </label>
        <label>
          <span className={label}>Send from (hour, IST)</span>
          <input type="number" min={0} max={23} className={input} value={form.send_from_hour} disabled={!canManage} onChange={(e) => set('send_from_hour', e.target.value)} />
        </label>
        <label>
          <span className={label}>Send until (hour, IST)</span>
          <input type="number" min={1} max={24} className={input} value={form.send_until_hour} disabled={!canManage} onChange={(e) => set('send_until_hour', e.target.value)} />
        </label>
      </div>
      <div className="flex items-center justify-end gap-3">
        {notice && <p className="text-xs text-zinc-500">{notice}</p>}
        <button
          type="button"
          onClick={save}
          disabled={saving || !canManage}
          className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving…' : 'Save campaign settings'}
        </button>
      </div>
    </div>
  );
}

export default AdminSettingsView;
