import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  Phone,
  Globe,
  Moon,
  Sun,
  Bell,
  Droplets,
  Utensils,
  Receipt,
  Check,
  Sparkles,
  Clock,
  ArrowRight,
} from 'lucide-react';
import { useUserSession } from '../context/UserSessionContext';
import { BottomNav } from '../components/BottomNav';
import { DietaryPreferences } from '../components/DietaryPreferences';
import { userApiService } from '../services/userApiService';
import { formatCurrency } from '@/shared/utils/formatters';

export function ProfilePage() {
  const navigate = useNavigate();
  const { session, language, setLanguage, theme, toggleTheme } = useUserSession();
  
  const [orders, setOrders] = useState([]);
  const [serviceAlert, setServiceAlert] = useState(null);

  // Load orders for running session calculation
  useEffect(() => {
    userApiService.getOrderHistory().then((data) => setOrders(data || []));
  }, []);

  const billable = orders.filter((o) => !['cancelled', 'expired'].includes(o.orderStatus));
  const totalSessionSpent = billable.reduce((acc, curr) => acc + (curr.totalAmount || 0), 0);
  const totalItemsCount = billable.reduce(
    (acc, curr) => acc + (curr.items?.reduce((iAcc, item) => iAcc + item.quantity, 0) || 0),
    0
  );

  const handleServiceRequest = async (title, message, reason = 'help') => {
    let alertContent = { title, message };
    try {
      await userApiService.callStaff({
        cafeSlug: session.cafeId,
        tableNumber: session.tableNumber,
        reason,
      });
    } catch (err) {
      alertContent = { title: 'Staff could not be notified', message: err.message };
    }
    setServiceAlert(alertContent);
    setTimeout(() => {
      setServiceAlert(null);
    }, 4000);
  };

  return (
    <div className="min-h-dvh bg-zinc-100 sm:bg-zinc-200/60 flex justify-center items-start transition-colors">
      <div className="w-full max-w-md bg-white min-h-dvh sm:border-x sm:border-zinc-200/80 sm:shadow-xl flex flex-col p-5 sm:p-7 pb-24 relative overflow-hidden space-y-5">
        
        {/* Header */}
        <header className="flex items-center justify-between py-1 border-b border-zinc-100 pb-3">
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/user/home')}
              className="p-1 -ml-1 text-zinc-700 hover:text-zinc-950 transition cursor-pointer"
              aria-label="Back to Home"
            >
              <ChevronLeft className="w-6 h-6 stroke-[2]" />
            </button>
            <div>
              <h1 className="text-base font-black text-zinc-900 tracking-tight leading-none">
                {session.tableNumber ? `Table ${session.tableNumber}` : 'Dining Hub'}{session.cafeName ? ` • ${session.cafeName}` : ''}
              </h1>
              <p className="text-[11px] text-zinc-400 font-medium mt-0.5">
                Guest profile & in-restaurant controls
              </p>
            </div>
          </div>

        </header>

        {/* Live Service Request Confirmation Toast */}
        {serviceAlert && (
          <div className="p-3 bg-zinc-900 text-white rounded-2xl shadow-xl flex items-center justify-between animate-in fade-in slide-in-from-top-2 duration-200">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-full bg-amber-400 text-zinc-950 flex items-center justify-center font-bold">
                <Check className="w-4 h-4 stroke-[3]" />
              </div>
              <div>
                <p className="text-xs font-bold leading-tight">{serviceAlert.title}</p>
                <p className="text-[10px] text-zinc-300 leading-tight">{serviceAlert.message}</p>
              </div>
            </div>
            <button
              onClick={() => setServiceAlert(null)}
              className="text-xs text-zinc-400 hover:text-white px-2 py-1"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="space-y-4 flex-1">
          
          {/* Card 1: Guest & Table Overview */}
          <div className="bg-gradient-to-br from-zinc-50 to-zinc-100/60 border border-zinc-200/90 rounded-2xl p-4 relative overflow-hidden shadow-2xs">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-zinc-900 text-amber-400 flex items-center justify-center text-lg font-black shadow-sm border border-zinc-700">
                  {session.guestName ? session.guestName.charAt(0).toUpperCase() : 'G'}
                </div>
                <div>
                  <h2 className="text-sm font-black text-zinc-900 leading-tight">
                    {session.guestName || 'Valued Guest'}
                  </h2>
                  <p className="text-xs text-zinc-500 flex items-center gap-1 mt-0.5">
                    <Phone className="w-3 h-3 text-zinc-400" />
                    <span>{session.phone ? `+91 ${session.phone}` : 'No phone linked'}</span>
                  </p>
                  <div className="flex items-center gap-1.5 mt-1.5">
                    {session.tableNumber && (
                      <span className="text-[10px] font-extrabold bg-zinc-900 text-white px-2 py-0.5 rounded-md">
                        Table {session.tableNumber}
                      </span>
                    )}
                    <span className="text-[10px] text-zinc-500 font-medium">Dine-in</span>
                  </div>
                </div>
              </div>

              {/* Edit button */}
              <button
                onClick={() => navigate('/user/welcome')}
                className="text-[11px] font-bold text-zinc-600 hover:text-zinc-950 bg-white border border-zinc-200 px-2.5 py-1 rounded-xl shadow-2xs transition cursor-pointer"
              >
                Change
              </button>
            </div>

            {/* Running Bill Snapshot */}
            <div className="mt-3.5 pt-3 border-t border-zinc-200/70 flex items-center justify-between text-xs">
              <div className="flex items-center gap-1.5 text-zinc-600">
                <Clock className="w-3.5 h-3.5 text-zinc-400" />
                <span>Total ordered:</span>
                <span className="font-extrabold text-zinc-950 text-sm">
                  {formatCurrency(totalSessionSpent)}
                </span>
                <span className="text-[10px] text-zinc-400">
                  ({totalItemsCount} items)
                </span>
              </div>
              <button
                onClick={() => navigate('/user/orders')}
                className="text-[11px] font-bold text-amber-600 hover:text-amber-700 flex items-center gap-0.5"
              >
                <span>Orders</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Card 2: 🛎️ In-Dining Quick Service Controls */}
          <div className="bg-white border border-zinc-200/90 rounded-2xl p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-amber-500" />
                <span>Quick Table Assistance</span>
              </h3>
              <span className="text-[10px] text-emerald-600 font-bold bg-emerald-50 px-2 py-0.5 rounded-full">
                1-Tap Alert
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {/* Call Waiter */}
              <button
                type="button"
                onClick={() => handleServiceRequest('Call Waiter Sent', `Staff has been notified for Table ${session.tableNumber}.`, 'help')}
                className="flex items-center gap-2.5 p-3 rounded-xl border border-zinc-200/90 hover:border-zinc-900 bg-zinc-50 hover:bg-white text-zinc-900 text-xs font-bold transition-all shadow-2xs active:scale-[0.98] cursor-pointer"
              >
                <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                  <Bell className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div className="text-left leading-tight">
                  <span className="block font-bold">Call Waiter</span>
                  <span className="text-[9px] text-zinc-400 font-normal">Table assistance</span>
                </div>
              </button>

              {/* Request Water */}
              <button
                type="button"
                onClick={() => handleServiceRequest('Water Requested', 'Drinking water is being brought to your table.', 'water')}
                className="flex items-center gap-2.5 p-3 rounded-xl border border-zinc-200/90 hover:border-zinc-900 bg-zinc-50 hover:bg-white text-zinc-900 text-xs font-bold transition-all shadow-2xs active:scale-[0.98] cursor-pointer"
              >
                <div className="w-8 h-8 rounded-lg bg-sky-100 text-sky-800 flex items-center justify-center shrink-0">
                  <Droplets className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div className="text-left leading-tight">
                  <span className="block font-bold">Need Water</span>
                  <span className="text-[9px] text-zinc-400 font-normal">Regular / Chilled</span>
                </div>
              </button>

              {/* Extra Cutlery */}
              <button
                type="button"
                onClick={() => handleServiceRequest('Cutlery Requested', 'Plates, spoons & napkins are on the way.', 'cutlery')}
                className="flex items-center gap-2.5 p-3 rounded-xl border border-zinc-200/90 hover:border-zinc-900 bg-zinc-50 hover:bg-white text-zinc-900 text-xs font-bold transition-all shadow-2xs active:scale-[0.98] cursor-pointer"
              >
                <div className="w-8 h-8 rounded-lg bg-purple-100 text-purple-800 flex items-center justify-center shrink-0">
                  <Utensils className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div className="text-left leading-tight">
                  <span className="block font-bold">Extra Cutlery</span>
                  <span className="text-[9px] text-zinc-400 font-normal">Plates & Spoons</span>
                </div>
              </button>

              {/* Request Final Bill */}
              <button
                type="button"
                onClick={() => handleServiceRequest('Bill Requested', `Captain is bringing final invoice to Table ${session.tableNumber}.`, 'bill')}
                className="flex items-center gap-2.5 p-3 rounded-xl border border-zinc-200/90 hover:border-zinc-900 bg-zinc-50 hover:bg-white text-zinc-900 text-xs font-bold transition-all shadow-2xs active:scale-[0.98] cursor-pointer"
              >
                <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                  <Receipt className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div className="text-left leading-tight">
                  <span className="block font-bold">Request Bill</span>
                  <span className="text-[9px] text-zinc-400 font-normal">Settle & Receipt</span>
                </div>
              </button>
            </div>
          </div>

          {/* Card 3: Food & Kitchen Allergy Preferences */}
          <div className="bg-white border border-zinc-200/90 rounded-2xl p-4 shadow-2xs space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                <span>Kitchen Allergy & Diet Notes</span>
              </h3>
              <span className="text-[10px] text-zinc-400">Sent with your order</span>
            </div>
            <DietaryPreferences />
            <p className="text-[10px] text-zinc-400 italic pt-1">
              * Allergy and diet choices (everything except Veg only, which filters the menu) are added as a note to each order you place.
            </p>
          </div>

          {/* Card 6: Display & App Language */}
          <div className="bg-white border border-zinc-200/90 rounded-2xl p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-zinc-700 font-medium">
                <Globe className="w-4 h-4 text-zinc-400" />
                <span>Display Language</span>
              </div>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setLanguage('EN')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                    language === 'EN' ? 'bg-zinc-950 text-white' : 'bg-zinc-100 text-zinc-600'
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('HI')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                    language === 'HI' ? 'bg-zinc-950 text-white' : 'bg-zinc-100 text-zinc-600'
                  }`}
                >
                  हिन्दी
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-zinc-100 text-xs">
              <div className="flex items-center gap-2 text-zinc-700 font-medium">
                {theme === 'dark' ? <Moon className="w-4 h-4 text-zinc-400" /> : <Sun className="w-4 h-4 text-zinc-400" />}
                <span>Theme Mode</span>
              </div>
              <button
                type="button"
                onClick={toggleTheme}
                className="px-3 py-1 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-xs font-semibold text-zinc-800 capitalize cursor-pointer"
              >
                {theme} mode
              </button>
            </div>
          </div>

        </div>

        {/* Bottom Navigation */}
        <BottomNav />
      </div>
    </div>
  );
}

export default ProfilePage;
