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
import { errorMessage } from '@/modules/restaurant/api/client';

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
        default_commission_rate: settings.default_commission_rate,
        platform_fee_paise: settings.platform_fee_paise,
        gst_percentage: settings.gst_percentage,
        auto_expire_unpaid_mins: settings.auto_expire_unpaid_mins,
        ai_waiter_enabled: settings.ai_waiter_enabled,
        ai_upsell_enabled: settings.ai_upsell_enabled,
        emergency_pause_orders: settings.emergency_pause_orders,
        require_admin_2fa: settings.require_admin_2fa === true,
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
          Configure multi-tenant cafe commission rates, AI Waiter features, dine-in timers, and emergency controls.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Core Configuration */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-4">
          <h2 className="text-sm font-bold text-zinc-800 dark:text-zinc-100 border-b border-zinc-100 dark:border-zinc-800 pb-3">
            Platform Identity & Commission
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

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                Default Cafe Commission Take-Rate (%)
              </label>
              <div className="relative">
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="50"
                  value={settings.default_commission_rate}
                  onChange={(e) =>
                    handleChange('default_commission_rate', parseFloat(e.target.value) || 0)
                  }
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 pr-8"
                />
                <Percent className="w-3.5 h-3.5 text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2" />
              </div>
              <p className="text-[10px] text-zinc-400 mt-1">Fallback cut when a cafe's plan does not define one.</p>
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
    </div>
  );
}

export default AdminSettingsView;
