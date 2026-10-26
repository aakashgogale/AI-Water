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
} from 'lucide-react';
import { adminService } from '../services/adminService';

export function AdminSettingsView() {
  const [settings, setSettings] = useState({
    platform_name: 'Eatiefy Operations Platform',
    default_commission_rate: 5.0,
    platform_fee_paise: 2000,
    delivery_charge_base_paise: 3000,
    gst_percentage: 5.0,
    auto_expire_unpaid_mins: 20,
    emergency_pause_orders: false,
  });
  const [actionNotice, setActionNotice] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const data = adminService.getSettings();
    setSettings(data);
  }, []);

  const handleChange = (field, value) => {
    setSettings((prev) => ({ ...prev, [field]: value }));
  };

  const handleSave = (e) => {
    e.preventDefault();
    setSaving(true);
    adminService.saveSettings(settings);
    setTimeout(() => {
      setSaving(false);
      setActionNotice('Platform settings successfully saved!');
      setTimeout(() => setActionNotice(''), 3000);
    }, 400);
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
          Configure baseline platform fees, restaurant commission rates, taxes, and system-level operations.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Core Configuration */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-4">
          <h2 className="text-sm font-bold text-zinc-800 dark:text-zinc-100 border-b border-zinc-100 dark:border-zinc-800 pb-3">
            Platform Brand & Commission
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
                Default Cafe Commission Rate (%)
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
              <p className="text-[10px] text-zinc-400 mt-1">Applies to all newly onboarded restaurants.</p>
            </div>
          </div>
        </div>

        {/* Fees & Taxes */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-4">
          <h2 className="text-sm font-bold text-zinc-800 dark:text-zinc-100 border-b border-zinc-100 dark:border-zinc-800 pb-3">
            Fees & Taxation
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                Platform Service Fee (₹)
              </label>
              <input
                type="number"
                step="1"
                min="0"
                value={settings.platform_fee_paise / 100}
                onChange={(e) =>
                  handleChange('platform_fee_paise', (parseFloat(e.target.value) || 0) * 100)
                }
                className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
              />
              <p className="text-[10px] text-zinc-400 mt-1">Charged per diner checkout.</p>
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                Base Delivery Fee (₹)
              </label>
              <input
                type="number"
                step="1"
                min="0"
                value={settings.delivery_charge_base_paise / 100}
                onChange={(e) =>
                  handleChange('delivery_charge_base_paise', (parseFloat(e.target.value) || 0) * 100)
                }
                className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
              />
              <p className="text-[10px] text-zinc-400 mt-1">Starting fee for first 3 kms.</p>
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                GST / VAT Rate (%)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="28"
                value={settings.gst_percentage}
                onChange={(e) =>
                  handleChange('gst_percentage', parseFloat(e.target.value) || 0)
                }
                className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
              />
              <p className="text-[10px] text-zinc-400 mt-1">Standard food & beverage tax.</p>
            </div>
          </div>
        </div>

        {/* Safety & System Controls */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-4">
          <h2 className="text-sm font-bold text-zinc-800 dark:text-zinc-100 border-b border-zinc-100 dark:border-zinc-800 pb-3">
            Safety & System Safeguards
          </h2>

          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/70 dark:border-zinc-700/60">
              <div>
                <p className="font-bold text-xs text-zinc-800 dark:text-zinc-100">
                  Auto-expire Unpaid Orders
                </p>
                <p className="text-[11px] text-zinc-400">
                  Release table tickets if unpaid after {settings.auto_expire_unpaid_mins} minutes.
                </p>
              </div>
              <input
                type="number"
                min="5"
                max="120"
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
                    Temporarily pause all new incoming dine-in and takeout orders across all restaurants during platform maintenance or network degradation.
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
          </div>
        </div>

        {/* Submit */}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs transition-colors cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving Changes...' : 'Save Settings'}
          </button>
        </div>
      </form>
    </div>
  );
}

export default AdminSettingsView;
