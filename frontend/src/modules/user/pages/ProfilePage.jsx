import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { LoyaltyCard } from '../components/LoyaltyCard';
import { ArrowLeft, ChevronRight, Bell, Droplets, Utensils, Receipt, ReceiptText, ShoppingCart, Leaf, Check, AlertCircle } from 'lucide-react';
import { useUserSession } from '../context/UserSessionContext';
import { useUserCart } from '../context/UserCartContext';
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
  // Opens the table's running bill (every order from the table, paid once) instead of only pinging the staff.
  { reason: 'bill', title: 'Ask for the bill', hint: 'See the table total and pay once', Icon: Receipt, page: '/user/bill' },
];

const card = 'rounded-2xl bg-white shadow-[0_1px_3px_rgba(0,0,0,0.06)]';

/** One settings-style row: round icon, label (and hint), value on the right, chevron when it opens something. */
function Row({ Icon, label, hint, value, onClick, disabled, chevron = true, iconClass = 'bg-zinc-100 text-zinc-700', ...rest }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      {...(onClick ? { type: 'button', onClick, disabled } : {})}
      {...rest}
      className={`${card} w-full min-h-[68px] flex items-center gap-3.5 px-4 py-3 text-left transition ${
        onClick ? 'active:scale-[0.99] cursor-pointer disabled:cursor-default disabled:active:scale-100' : ''
      }`}
    >
      <span className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center ${iconClass}`}>
        <Icon className="w-[18px] h-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-medium text-zinc-900">{label}</span>
        {hint && <span className="block text-xs text-zinc-500 mt-0.5 truncate">{hint}</span>}
      </span>
      {value}
      {chevron && <ChevronRight className="w-5 h-5 shrink-0 text-zinc-400" />}
    </Tag>
  );
}

function SectionTitle({ children }) {
  return (
    <h2 className="flex items-center gap-2 px-1 pt-4 pb-0.5 text-[15px] font-bold text-zinc-900">
      <span className="w-1 h-4 rounded-full bg-diner" aria-hidden="true" />
      {children}
    </h2>
  );
}

export function ProfilePage() {
  const navigate = useNavigate();
  const { session, toggleDietaryPreference } = useUserSession();
  const { cartCount } = useUserCart();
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
  const vegOnly = session.dietaryPreferences?.includes('veg_only') ?? false;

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

  const name = (session.guestName || '').trim() || 'Guest';
  const phone = String(session.phone || '').replace(/\D/g, '').slice(-10);
  const place = [session.tableNumber && `Table ${session.tableNumber}`, session.cafeName].filter(Boolean).join(' · ');

  return (
    <div className="min-h-dvh bg-zinc-100 sm:bg-zinc-200/60 flex justify-center items-start">
      <div className="w-full max-w-md bg-[#f4f4f5] min-h-dvh sm:border-x sm:border-zinc-200/80 sm:shadow-xl flex flex-col px-4 pt-5 pb-28 relative overflow-hidden">
        <button
          onClick={() => navigate('/user/home')}
          className="w-11 h-11 rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.1)] flex items-center justify-center text-zinc-900 active:scale-95 transition cursor-pointer"
          aria-label="Back to Home"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="space-y-2.5 pt-4 flex-1">
          {/* Guest */}
          <div className={`${card} flex items-center gap-4 p-4`}>
            <span className="w-16 h-16 shrink-0 rounded-full bg-diner/20 ring-4 ring-zinc-50 text-zinc-900 flex items-center justify-center text-2xl font-bold">
              {name.charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-zinc-900 truncate">{name}</h1>
              <p className="text-sm text-zinc-500 truncate">{phone || 'No phone added'}</p>
              {place && <p className="text-xs text-zinc-400 truncate mt-0.5">{place}</p>}
              <button
                type="button"
                onClick={() => navigate('/user/welcome')}
                className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-zinc-700 hover:text-zinc-950 cursor-pointer"
              >
                Edit profile <span className="text-[10px]" aria-hidden="true">▶</span>
              </button>
            </div>
          </div>

          <Row
            Icon={ReceiptText}
            label="Your orders"
            onClick={() => navigate('/user/orders')}
            value={<span className="text-sm font-semibold text-zinc-900">{formatCurrency(totalSpent)}</span>}
          />
          <Row
            Icon={ShoppingCart}
            label="Your cart"
            onClick={() => navigate('/user/cart')}
            value={
              cartCount > 0 ? (
                <span className="min-w-6 h-6 px-2 rounded-full bg-zinc-100 text-xs font-semibold text-zinc-700 flex items-center justify-center">
                  {cartCount}
                </span>
              ) : null
            }
          />
          {session.cafeFoodType === 'both' && (
          <Row
            Icon={Leaf}
            label="Veg Mode"
            hint="Show only vegetarian dishes"
            onClick={() => toggleDietaryPreference('veg_only')}
            role="switch"
            aria-checked={vegOnly}
            chevron={false}
            value={
              <span className={`relative w-[51px] h-[31px] shrink-0 rounded-full transition-colors ${vegOnly ? 'bg-emerald-500' : 'bg-zinc-200'}`}>
                <span
                  className={`absolute top-[2px] left-[2px] w-[27px] h-[27px] rounded-full bg-white shadow-[0_2px_4px_rgba(0,0,0,0.2)] transition-transform ${
                    vegOnly ? 'translate-x-5' : ''
                  }`}
                />
              </span>
            }
          />
          )}

          <SectionTitle>Need something?</SectionTitle>
          {REQUESTS.map(({ reason, title, hint, Icon, page }) => {
            if (page) return <Row key={reason} Icon={Icon} label={title} hint={hint} onClick={() => navigate(page)} />;
            const sent = sentAt[reason] && Date.now() - sentAt[reason] < RESEND_AFTER_MS;
            return (
              <Row
                key={reason}
                Icon={sent ? Check : Icon}
                iconClass={sent ? 'bg-emerald-500 text-white' : undefined}
                label={title}
                hint={sending === reason ? 'Sending...' : sent ? `Staff notified for Table ${session.tableNumber}` : hint}
                onClick={() => request(reason)}
                disabled={Boolean(sent) || sending === reason}
                chevron={!sent}
                value={sent ? <span className="text-sm font-semibold text-emerald-600">Sent</span> : null}
              />
            );
          })}
          {requestError && (
            <p role="alert" className="flex items-start gap-2 rounded-2xl bg-rose-50 p-3.5 text-sm text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              {requestError}
            </p>
          )}

          <SectionTitle>Food preferences</SectionTitle>
          <div className={`${card} p-4 space-y-3`}>
            <p className="text-xs text-zinc-500">Sent to the kitchen as a note with each order.</p>
            <DietaryPreferences showHeading={false} exclude={['veg_only']} />
          </div>
        </div>

        <div className="mt-4">
          <LoyaltyCard phone={session.phone} />
        </div>

        <BottomNav />
      </div>
    </div>
  );
}

export default ProfilePage;
