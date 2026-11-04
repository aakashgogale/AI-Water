import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Phone, Bell, Droplets, Utensils, Receipt, Check, AlertCircle } from 'lucide-react';
import { useUserSession } from '../context/UserSessionContext';
import { BottomNav } from '../components/BottomNav';
import { DietaryPreferences } from '../components/DietaryPreferences';
import { userApiService } from '../services/userApiService';
import { formatCurrency } from '@/shared/utils/formatters';

// A request can be sent again after this, so one worried tap doesn't ring the staff five times.
const RESEND_AFTER_MS = 60_000;

const REQUESTS = [
  { reason: 'help', title: 'Call waiter', hint: 'Someone comes to your table', Icon: Bell },
  { reason: 'water', title: 'Water', hint: 'Regular or chilled', Icon: Droplets },
  { reason: 'cutlery', title: 'Cutlery', hint: 'Plates, spoons, napkins', Icon: Utensils },
  { reason: 'bill', title: 'Ask for the bill', hint: 'Ready to settle up', Icon: Receipt },
];

function Section({ title, hint, children }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-sm font-bold text-zinc-900">{title}</h2>
        {hint && <p className="text-xs text-zinc-500 mt-0.5">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

export function ProfilePage() {
  const navigate = useNavigate();
  const { session } = useUserSession();
  const [orders, setOrders] = useState(() => userApiService.peekOrderHistory());
  const [sentAt, setSentAt] = useState({}); // reason -> time the staff were notified
  const [sending, setSending] = useState('');
  const [requestError, setRequestError] = useState('');
  const [, setNow] = useState(0);

  useEffect(() => {
    userApiService.getOrderHistory().then((data) => setOrders(data || []));
  }, []);

  // Re-render once a sent request may be sent again.
  useEffect(() => {
    const pending = Object.values(sentAt).filter((t) => Date.now() - t < RESEND_AFTER_MS);
    if (pending.length === 0) return undefined;
    const t = setTimeout(() => setNow(Date.now()), RESEND_AFTER_MS - (Date.now() - Math.min(...pending)) + 50);
    return () => clearTimeout(t);
  }, [sentAt]);

  const billable = orders.filter((o) => !['cancelled', 'expired'].includes(o.orderStatus));
  const totalSpent = billable.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
  const itemCount = billable.reduce((sum, o) => sum + (o.items || []).reduce((n, i) => n + i.quantity, 0), 0);

  const request = async (reason) => {
    setSending(reason);
    setRequestError('');
    try {
      await userApiService.callStaff({ cafeSlug: session.cafeId, tableNumber: session.tableNumber, reason });
      setSentAt((m) => ({ ...m, [reason]: Date.now() }));
    } catch (err) {
      setRequestError(err.message || 'The staff could not be notified. Please try again.');
    } finally {
      setSending('');
    }
  };

  const initial = (session.guestName || 'Guest').trim().charAt(0).toUpperCase();

  return (
    <div className="min-h-dvh bg-zinc-100 sm:bg-zinc-200/60 flex justify-center items-start">
      <div className="w-full max-w-md bg-white min-h-dvh sm:border-x sm:border-zinc-200/80 sm:shadow-xl flex flex-col p-5 sm:p-7 pb-28 relative overflow-hidden">
        <header className="flex items-center gap-2 pb-4 border-b border-zinc-100">
          <button
            onClick={() => navigate('/user/home')}
            className="p-1 -ml-1 text-zinc-700 hover:text-zinc-950 transition cursor-pointer"
            aria-label="Back to Home"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
          <div className="min-w-0">
            <h1 className="text-base font-bold text-zinc-900 tracking-tight">Profile</h1>
            <p className="text-xs text-zinc-500 truncate">
              {[session.tableNumber && `Table ${session.tableNumber}`, session.cafeName].filter(Boolean).join(' · ') || 'Dine-in'}
            </p>
          </div>
        </header>

        <div className="space-y-7 pt-5 flex-1">
          {/* Guest */}
          <div className="rounded-2xl border border-zinc-200 overflow-hidden">
            <div className="flex items-center gap-3.5 p-4">
              <span className="w-12 h-12 shrink-0 rounded-full bg-diner/20 text-zinc-900 flex items-center justify-center text-lg font-bold">
                {initial}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-bold text-zinc-900 truncate">{session.guestName || 'Guest'}</p>
                <p className="text-xs text-zinc-500 flex items-center gap-1.5 mt-0.5">
                  <Phone className="w-3 h-3" />
                  {session.phone ? `+91 ${String(session.phone).replace(/\D/g, '').slice(-10)}` : 'No phone added'}
                </p>
              </div>
              <button
                onClick={() => navigate('/user/welcome')}
                className="shrink-0 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 transition cursor-pointer"
              >
                Edit
              </button>
            </div>
            <button
              type="button"
              onClick={() => navigate('/user/orders')}
              className="w-full flex items-center justify-between gap-3 border-t border-zinc-100 bg-zinc-50/60 px-4 py-3 text-left hover:bg-zinc-50 transition cursor-pointer"
            >
              <span className="text-xs text-zinc-500">Your orders</span>
              <span className="flex items-center gap-1.5 text-xs">
                <span className="font-bold text-zinc-900">{formatCurrency(totalSpent)}</span>
                <span className="text-zinc-400">· {itemCount === 1 ? '1 item' : `${itemCount} items`}</span>
                <ChevronRight className="w-4 h-4 text-zinc-400" />
              </span>
            </button>
          </div>

          {/* Staff requests */}
          <Section title="Need something?" hint={`The staff get an alert for Table ${session.tableNumber || '-'} right away.`}>
            <div className="grid grid-cols-2 gap-2.5">
              {REQUESTS.map(({ reason, title, hint, Icon }) => {
                const sent = sentAt[reason] && Date.now() - sentAt[reason] < RESEND_AFTER_MS;
                return (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => request(reason)}
                    disabled={Boolean(sent) || sending === reason}
                    className={`flex items-center gap-3 rounded-xl border p-3 text-left transition active:scale-[0.98] cursor-pointer disabled:cursor-default disabled:active:scale-100 ${
                      sent ? 'border-emerald-200 bg-emerald-50/60' : 'border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50'
                    }`}
                  >
                    <span
                      className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center ${
                        sent ? 'bg-emerald-600 text-white' : 'bg-zinc-100 text-zinc-700'
                      }`}
                    >
                      {sent ? <Check className="w-4 h-4 stroke-[2.5]" /> : <Icon className="w-4 h-4" />}
                    </span>
                    <span className="min-w-0 leading-tight">
                      <span className="block text-[13px] font-semibold text-zinc-900">{title}</span>
                      <span className={`block text-[11px] mt-0.5 ${sent ? 'text-emerald-700 font-medium' : 'text-zinc-500'}`}>
                        {sending === reason ? 'Sending...' : sent ? 'Staff notified' : hint}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <p role="status" aria-live="polite" className="sr-only">
              {Object.keys(sentAt).length ? 'Staff notified' : ''}
            </p>
            {requestError && (
              <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {requestError}
              </p>
            )}
          </Section>

          {/* Food preferences */}
          <Section
            title="Food preferences"
            hint="Veg only filters the menu. The others go to the kitchen as a note with each order."
          >
            <DietaryPreferences showHeading={false} />
          </Section>
        </div>

        <BottomNav />
      </div>
    </div>
  );
}

export default ProfilePage;
