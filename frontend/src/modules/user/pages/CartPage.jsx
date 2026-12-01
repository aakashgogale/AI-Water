import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, ChevronRight, CheckCircle2, CreditCard, Banknote, ShieldCheck, AlertCircle, Tag, Receipt, User as UserIcon, Phone, MessageSquareText, Crown, Lock, Users } from 'lucide-react';
import { UserHeader } from '../components/UserHeader';
import { CartItemRow } from '../components/CartItemRow';
import { MealSuggestions } from '../components/MealSuggestions';
import { GroupOrderBanner } from '../components/GroupOrderBanner';
import { BrandLogo, UpiBadge } from '../components/PaymentLogos';
import { UpiPay } from '../components/UpiPay';
import { OnlinePay } from '../components/OnlinePay';
import { NotifyMeButton } from '../components/OrderAlerts';
import { LoyaltyCard } from '../components/LoyaltyCard';
import { EmptyState } from '@/shared/components/EmptyState';
import { Modal } from '@/shared/components/Modal';
import { Button } from '@/shared/components/Button';
import { Input } from '@/shared/components/Input';
import { validators } from '@/shared/utils/validators';
import { useUserCart } from '../context/UserCartContext';
import { useUserSession } from '../context/UserSessionContext';
import { useGroupOrder, colorFor, initialsFor } from '../context/GroupOrderContext';
import { formatCurrency } from '@/shared/utils/formatters';
import { userApiService, buildDietNote, estimateDealDiscount, estimateBill, trackVisit, getTableSession } from '../services/userApiService';

// The bill shows paise, unlike the rounded prices elsewhere.
const money = (value) => `₹${Number(value || 0).toFixed(2)}`;
const percent = (value) => `${Number(value.toFixed(2))}%`;

// The guest's note for the restaurant: kept while they browse, sent with the order (the server allows 300
// characters, and the diet note from their preferences rides along with it).
const NOTE_KEY = 'ht.orderNote';
const NOTE_MAX = 200;
const NOTE_CHIPS = ['Less spicy', 'Extra spicy', 'No onion', 'No garlic', 'Less oil', 'Jain', 'Serve all together'];

function readNoteDraft() {
  try {
    return sessionStorage.getItem(NOTE_KEY) || '';
  } catch {
    return '';
  }
}

function saveNoteDraft(value) {
  try {
    if (value) sessionStorage.setItem(NOTE_KEY, value);
    else sessionStorage.removeItem(NOTE_KEY);
  } catch {
    // private mode: the note just isn't kept across pages
  }
}

/** "Less spicy" + "No onion" -> "Less spicy, No onion"; tapping a chip twice doesn't repeat it. */
function addChip(note, chip) {
  const current = note.trim();
  if (current.toLowerCase().includes(chip.toLowerCase())) return note;
  const next = current ? `${current.replace(/[,.\s]+$/, '')}, ${chip}` : chip;
  return next.slice(0, NOTE_MAX);
}

function OrderNoteBox({ value, onChange }) {
  return (
    <section aria-labelledby="order-note-title" className="rounded-2xl border border-zinc-200 p-3.5 space-y-2.5">
      <label htmlFor="order-note" id="order-note-title" className="flex items-center gap-2 text-xs font-bold text-zinc-800">
        <MessageSquareText className="w-3.5 h-3.5" />
        <span>Note for the restaurant</span>
        <span className="font-medium text-zinc-400">Optional</span>
      </label>
      <textarea
        id="order-note"
        value={value}
        maxLength={NOTE_MAX}
        rows={2}
        onChange={(e) => onChange(e.target.value)}
        placeholder="e.g. Less spicy, no onion in the burger, bring the dessert later"
        className="w-full resize-none rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-900"
      />
      <div className="flex flex-wrap items-center gap-1.5">
        {NOTE_CHIPS.map((chip) => {
          const added = value.toLowerCase().includes(chip.toLowerCase());
          return (
            <button
              key={chip}
              type="button"
              aria-pressed={added}
              onClick={() => onChange(addChip(value, chip))}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                added ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              {chip}
            </button>
          );
        })}
        <span className="ml-auto text-[10px] tabular-nums text-zinc-400">
          {value.length}/{NOTE_MAX}
        </span>
      </div>
    </section>
  );
}

function BillRow({ label, value, className = 'text-zinc-600' }) {
  return (
    <div className={`flex items-center justify-between gap-3 ${className}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function PayGroup({ title, children }) {
  return (
    // min-w-0: a fieldset otherwise refuses to shrink below its content and pushes the radio off screen
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-xs font-medium text-zinc-500">{title}</legend>
      <div className="rounded-2xl border border-zinc-200 divide-y divide-zinc-100 overflow-hidden">{children}</div>
    </fieldset>
  );
}

/** One way to pay: icon, name, hint, the brands it covers, and a radio. */
function PayOption({ id, selected, onSelect, icon, title, hint, logos = [] }) {
  const checked = selected === id;
  return (
    <label className={`flex items-center gap-3 px-3.5 py-3 cursor-pointer transition-colors ${checked ? 'bg-zinc-50' : 'bg-white hover:bg-zinc-50/60'}`}>
      <input type="radio" name="payment-method" value={id} checked={checked} onChange={() => onSelect(id)} className="sr-only" />
      <span className="w-9 h-9 shrink-0 rounded-lg border border-zinc-100 bg-white flex items-center justify-center">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-zinc-900">{title}</span>
        <span className="block text-xs text-zinc-500 truncate">{hint}</span>
      </span>
      {logos.length > 0 && (
        <span className="flex items-center gap-1.5" aria-hidden="true">
          {logos.map((brand) => (
            <BrandLogo key={brand} brand={brand} className="w-4 h-4" />
          ))}
        </span>
      )}
      <span
        aria-hidden="true"
        className={`w-5 h-5 shrink-0 rounded-full border-2 flex items-center justify-center ${checked ? 'border-zinc-900' : 'border-zinc-300'}`}
      >
        {checked && <span className="w-2.5 h-2.5 rounded-full bg-zinc-900" />}
      </span>
    </label>
  );
}

export function CartPage() {
  const navigate = useNavigate();
  const {
    items,
    updateQuantity,
    removeFromCart,
    clearCart,
    cartTotal,
    cartCount,
    refreshCart,
    resetAfterOrder,
    appliedDealCode,
    applyDealCode,
    removeDealCode,
    cartError,
  } = useUserCart();
  const { session, updateSession } = useUserSession();
  const {
    activeGroup,
    isInGroup,
    isHost,
    isLocked,
    participants,
    myParticipant,
    mySessionId,
    participantMap,
    canEditLine,
    updateMe,
    actionBusy: groupActionBusy,
    refreshGroupState,
  } = useGroupOrder();
  const [groupViewMode, setGroupViewMode] = useState('by_person'); // 'by_person' | 'all'

  const [deals, setDeals] = useState(null); // null until the menu has loaded
  const [charges, setCharges] = useState(null); // GST / service charge rates, null until the menu has loaded
  const [promoInput, setPromoInput] = useState('');
  const [promoMessage, setPromoMessage] = useState('');

  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('upi'); // 'upi' | 'card' | 'counter'
  const [payFirst, setPayFirst] = useState(false); // restaurant takes payment before the kitchen starts
  const [orderNote, setOrderNote] = useState(readNoteDraft);
  const changeOrderNote = (value) => {
    setOrderNote(value);
    saveNoteDraft(value);
  };
  const [isProcessing, setIsProcessing] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState(null);
  const [orderError, setOrderError] = useState('');
  const [upiAvailable, setUpiAvailable] = useState(true); // false when the restaurant has no UPI ID
  const [onlineAvailable, setOnlineAvailable] = useState(false); // the restaurant connected its own Razorpay
  const [paidOnline, setPaidOnline] = useState(false);
  const [upiSent, setUpiSent] = useState(false);
  const [orderingPaused, setOrderingPaused] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');

  // Asked here, just before ordering, not when the diner arrives. Remembered on this phone for next time.
  const [guestName, setGuestName] = useState(session.guestName || myParticipant?.name || '');
  const [guestPhone, setGuestPhone] = useState(String(session.phone || '').replace(/\D/g, '').slice(-10));
  const [detailsError, setDetailsError] = useState({});
  const phoneDigits = guestPhone.replace(/\D/g, '');
  const hasValidPhone = phoneDigits.length === 10 && validators.isValidIndianPhone(phoneDigits);

  // Sync guestName if user started/joined a group with a display name
  useEffect(() => {
    if (!guestName && myParticipant?.name) setGuestName(myParticipant.name);
  }, [myParticipant?.name]);

  // Group cart items by person for the "By person" view
  const groupedSections = useMemo(() => {
    if (!isInGroup) return [];
    const buckets = new Map();
    items.forEach((item) => {
      const ownerId = item.addedBySessionId || activeGroup?.host_session_id || 'unknown';
      if (!buckets.has(ownerId)) {
        const p = participantMap.get(ownerId);
        buckets.set(ownerId, {
          ownerId,
          name: p?.name || item.addedByName || 'Member',
          colorIndex: p?.color_index ?? 0,
          isHost: ownerId === activeGroup?.host_session_id,
          isMe: ownerId === mySessionId,
          isReady: Boolean(p?.is_ready),
          lines: [],
          itemCount: 0,
          subtotal: 0,
        });
      }
      const b = buckets.get(ownerId);
      b.lines.push(item);
      b.itemCount += item.quantity;
      b.subtotal += item.price * item.quantity;
    });
    // Put current user first, then host, then everyone else
    return [...buckets.values()].sort((a, b) => {
      if (a.isMe !== b.isMe) return a.isMe ? -1 : 1;
      if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
      return 0;
    });
  }, [isInGroup, items, participantMap, activeGroup?.host_session_id, mySessionId]);

  const nonHostParticipants = participants.filter((p) => !p.is_host);
  const readyNonHosts = nonHostParticipants.filter((p) => p.is_ready).length;
  const lockedForMe = isInGroup && isLocked && !isHost;

  useEffect(() => {
    userApiService.getPlatformStatus().then((s) => setOrderingPaused(Boolean(s.ordering_paused)));
  }, []);

  // The server re-prices the cart and drops anything no longer on the menu before the diner reaches checkout.
  // This also picks up dishes the AI waiter added.
  useEffect(() => {
    refreshCart().then((removed) => {
      if (removed.length > 0) setSyncNotice(`Removed from your cart (no longer available): ${removed.join(', ')}.`);
    });
  }, []);

  useEffect(() => {
    userApiService
      .getMenuOverview()
      .then((menu) => {
        setDeals(menu.deals || []);
        setCharges(menu.charges || { gstPercent: 0, serviceChargePercent: 0 });
        setUpiAvailable(menu.payments?.upi !== false);
        setOnlineAvailable(menu.payments?.online === true);
        setPayFirst(menu.payments?.payFirst === true);
        if (menu.payments?.online === true) setPaymentMethod((m) => (m === 'upi' ? 'online' : m));
      })
      .catch(() => setDeals([]));
  }, []);

  const appliedDeal = appliedDealCode && deals ? deals.find((d) => d.code === appliedDealCode) || null : null;
  const estimatedDiscount = appliedDeal ? estimateDealDiscount(appliedDeal, cartTotal) : 0;
  const minShortfall = appliedDeal && estimatedDiscount === 0 ? Math.max(0, (appliedDeal.minOrder || 0) - cartTotal) : 0;
  // A pickup session (kiosk, website) has no table; website delivery adds its flat fee (no GST on it, as on the server).
  const pickupSession = getTableSession();
  const pickupFrom = pickupSession?.pickup || null;
  const deliveryFee = (pickupSession?.delivery?.fee_paise || 0) / 100;
  const baseBill = estimateBill(cartTotal, estimatedDiscount, charges);
  const bill = deliveryFee ? { ...baseBill, delivery: deliveryFee, total: Math.round((baseBill.total + deliveryFee) * 100) / 100 } : baseBill;
  // Pay first: only the pay-now options are offered (the server refuses cash and card for these restaurants).
  const payNowMethod = onlineAvailable ? 'online' : 'upi';
  const method = payFirst
    ? paymentMethod === 'online' || paymentMethod === 'upi'
      ? (paymentMethod === 'online' && onlineAvailable) || (paymentMethod === 'upi' && upiAvailable) ? paymentMethod : payNowMethod
      : payNowMethod
    : (paymentMethod === 'upi' && !upiAvailable) || (paymentMethod === 'online' && !onlineAvailable)
      ? 'counter'
      : paymentMethod;
  const awaitingPayment = (orderSuccess?.upi && !upiSent) || (orderSuccess?.payOnline && !paidOnline);
  const noCharges = charges && !charges.gstPercent && !charges.serviceChargePercent;
  // Only send a code the server will accept; below the minimum it would be rejected.
  const dealCodeToSend = appliedDeal && estimatedDiscount > 0 ? appliedDeal.code : undefined;
  const [redeemPoints, setRedeemPoints] = useState(0); // loyalty points the guest chose to use (checked again by the server)

  // A saved code whose deal has since expired or been removed is dropped instead of failing at checkout.
  useEffect(() => {
    if (appliedDealCode && deals && !deals.some((d) => d.code === appliedDealCode)) {
      removeDealCode();
      setPromoMessage(`${appliedDealCode} is no longer available.`);
    }
  }, [appliedDealCode, deals]);

  const handleApplyPromo = (rawCode) => {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) return;
    const deal = (deals || []).find((d) => d.code === code);
    if (!deal) {
      setPromoMessage('That code is not available at this restaurant.');
      return;
    }
    if (estimateDealDiscount(deal, cartTotal) === 0) {
      const short = Math.max(0, (deal.minOrder || 0) - cartTotal);
      setPromoMessage(short > 0 ? `Add ${formatCurrency(short)} more to use ${code}.` : `${code} does not apply to this cart.`);
      return;
    }
    applyDealCode(code);
    setPromoInput('');
    setPromoMessage('');
  };

  const handleClear = () => {
    clearCart();
    setClearConfirmOpen(false);
  };

  const handleProceedPayment = () => {
    setOrderError('');
    if (!session.isPreview) trackVisit('checkout_open');
    setPaymentModalOpen(true);
  };

  const handleConfirmOrder = async () => {
    const name = guestName.trim();
    const errors = {};
    if (!name) errors.name = 'Please tell us your name';
    if (!hasValidPhone) errors.phone = 'Please enter a valid 10-digit mobile number';
    setDetailsError(errors);
    if (Object.keys(errors).length > 0) return;
    updateSession({ guestName: name, phone: phoneDigits });

    setIsProcessing(true);
    setOrderError('');
    try {
      const placed = await userApiService.placeOrder({
        tableNumber: session.tableNumber,
        guestName: name,
        phone: phoneDigits,
        items,
        paymentMethod: method,
        cafeSlug: session.cafeId,
        // The guest's own note first (it is what the kitchen must act on), then their diet preferences.
        specialInstructions:
          [orderNote.trim().replace(/\s+/g, ' '), buildDietNote(session.dietaryPreferences)].filter(Boolean).join(' · ').slice(0, 300) ||
          undefined,
        marketingConsent: hasValidPhone ? marketingConsent : undefined,
        dealCode: dealCodeToSend,
        redeemPoints: redeemPoints || undefined,
      });
      resetAfterOrder();
      if (isInGroup) refreshGroupState();
      changeOrderNote(''); // sent with this order; the next one starts blank
      setUpiSent(false);
      setPaidOnline(false);
      setPaymentModalOpen(false);
      setOrderSuccess(placed);
    } catch (e) {
      const message = e.message || 'Order could not be placed. Please try again.';
      setOrderError(message);
      // The cart is kept; an unusable code is dropped so the diner can simply retry without it.
      if (/promo code/i.test(message)) removeDealCode();
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="min-h-dvh bg-zinc-100 sm:bg-zinc-200/60 flex justify-center items-start transition-colors">
      <div className="w-full max-w-md bg-white min-h-dvh sm:border-x sm:border-zinc-200/80 sm:shadow-xl flex flex-col justify-between p-3.5 xs:p-4 sm:p-7 pb-28">
        <div>
          {/* Top Bar: Back, "Your Cart", Trash Icon (host-only in group mode) */}
          <UserHeader
            variant="cart"
            onClearCart={items.length > 0 && (!isInGroup || isHost) ? () => setClearConfirmOpen(true) : undefined}
          />

          <div className="mt-2">
            <GroupOrderBanner />
          </div>

          {lockedForMe && (
            <div role="status" className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] font-semibold text-amber-800">
              <Lock className="w-4 h-4 shrink-0" />
              <span>{activeGroup?.host_name || 'The host'} has locked the group cart while reviewing and placing the order.</span>
            </div>
          )}

          {orderingPaused && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] font-semibold text-amber-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Ordering is temporarily paused. Please ask the staff for help.</span>
            </div>
          )}

          {cartError && (
            <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-[11px] font-semibold text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{cartError}</span>
            </div>
          )}

          {syncNotice && (
            <div role="status" className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] font-semibold text-amber-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{syncNotice}</span>
            </div>
          )}

          {items.length === 0 ? (
            <div className="py-16">
              <EmptyState
                title="Your cart is empty"
                description="Explore our menu and add items to your dining table."
                actionLabel="Explore Menu"
                onAction={() => navigate('/user/menu')}
              />
            </div>
          ) : (
            <div className="space-y-4 pt-3">
              {/* Group View Switcher when multiple people added items */}
              {isInGroup && groupedSections.length > 1 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                    Shared items ({cartCount})
                  </span>
                  <div className="inline-flex rounded-lg bg-zinc-100 p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setGroupViewMode('by_person')}
                      className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
                        groupViewMode === 'by_person' ? 'bg-white text-zinc-900 shadow-2xs' : 'text-zinc-500'
                      }`}
                    >
                      By person
                    </button>
                    <button
                      type="button"
                      onClick={() => setGroupViewMode('all')}
                      className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
                        groupViewMode === 'all' ? 'bg-white text-zinc-900 shadow-2xs' : 'text-zinc-500'
                      }`}
                    >
                      All items
                    </button>
                  </div>
                </div>
              )}

              {/* Cart Items List (grouped by person in Group Mode, or flat list) */}
              {isInGroup && groupViewMode === 'by_person' && groupedSections.length > 0 ? (
                <div className="space-y-4">
                  {groupedSections.map((sec) => {
                    const c = colorFor(sec.colorIndex);
                    return (
                      <section key={sec.ownerId} className="space-y-2">
                        <div className="flex items-center justify-between px-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-6 h-6 rounded-full shrink-0 flex items-center justify-center text-[10px] font-extrabold ${c.bg} ${c.text}`}
                            >
                              {initialsFor(sec.name)}
                            </span>
                            <span className="text-xs font-extrabold text-zinc-900 truncate">
                              {sec.name}
                              {sec.isMe && <span className="text-zinc-400 font-semibold"> (You)</span>}
                            </span>
                            {sec.isHost && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-800">
                                <Crown className="w-2.5 h-2.5" />
                                Host
                              </span>
                            )}
                            {!sec.isHost && sec.isReady && (
                              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-700">
                                Ready ✓
                              </span>
                            )}
                          </div>
                          <span className="text-xs font-bold text-zinc-500 tabular-nums shrink-0">
                            {sec.itemCount} · {formatCurrency(sec.subtotal)}
                          </span>
                        </div>

                        <div className="space-y-2.5">
                          {sec.lines.map((item) => (
                            <CartItemRow
                              key={item.id}
                              item={item}
                              onUpdateQuantity={updateQuantity}
                              onRemove={removeFromCart}
                              canEdit={canEditLine(item)}
                            />
                          ))}
                        </div>
                      </section>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-3">
                  {items.map((item) => {
                    const owner = item.addedBySessionId ? participantMap.get(item.addedBySessionId) : null;
                    const isMe = item.addedBySessionId && item.addedBySessionId === mySessionId;
                    const c = colorFor(owner?.color_index ?? 0);
                    return (
                      <CartItemRow
                        key={item.id}
                        item={item}
                        onUpdateQuantity={updateQuantity}
                        onRemove={removeFromCart}
                        canEdit={canEditLine(item)}
                        addedByLabel={isInGroup ? (isMe ? 'You' : owner?.name || item.addedByName || 'Member') : null}
                        badgeClass={c.soft}
                      />
                    );
                  })}
                </div>
              )}

              <MealSuggestions />

              {/* Add More Items Row */}
              <button
                type="button"
                onClick={() => navigate('/user/menu')}
                className="w-full bg-white border border-dashed border-zinc-300 rounded-2xl p-3.5 flex items-center justify-between text-zinc-800 hover:bg-zinc-50 transition cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-6 h-6 rounded-full bg-zinc-100 flex items-center justify-center text-zinc-700">
                    <Plus className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-xs font-bold">Add more items</span>
                </div>
                <ChevronRight className="w-4 h-4 text-zinc-400" />
              </button>

              <OrderNoteBox value={orderNote} onChange={changeOrderNote} />

              {/* Promo code: only shown when the restaurant has live deals */}
              {deals && deals.length > 0 && (
                <div className="rounded-2xl border border-zinc-200 p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-zinc-800">
                    <Tag className="w-3.5 h-3.5" />
                    <span>Promo code</span>
                  </div>

                  {appliedDeal ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2">
                      <div className="min-w-0">
                        <span className="text-xs font-extrabold text-emerald-800 block">{appliedDeal.code} applied</span>
                        <span className="text-[10px] text-emerald-700 block truncate">{appliedDeal.title}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          removeDealCode();
                          setPromoMessage('');
                        }}
                        className="text-[11px] font-bold text-emerald-800 underline cursor-pointer shrink-0"
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleApplyPromo(promoInput);
                        }}
                        className="flex gap-2"
                      >
                        <input
                          value={promoInput}
                          onChange={(e) => {
                            setPromoInput(e.target.value.toUpperCase());
                            setPromoMessage('');
                          }}
                          placeholder="Enter code"
                          aria-label="Promo code"
                          maxLength={32}
                          className="flex-1 min-w-0 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-semibold tracking-wide text-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900"
                        />
                        <Button type="submit" variant="secondary" size="sm" disabled={!promoInput.trim()}>
                          Apply
                        </Button>
                      </form>
                      <div className="flex flex-wrap gap-1.5">
                        {deals.map((d) => (
                          <button
                            key={d.id || d.code}
                            type="button"
                            onClick={() => handleApplyPromo(d.code)}
                            className="rounded-full border border-dashed border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-bold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                          >
                            {d.code} · {d.discountText}
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  {(promoMessage || minShortfall > 0) && (
                    <p role="status" className="text-[11px] font-semibold text-amber-700">
                      {promoMessage || `Add ${formatCurrency(minShortfall)} more to use ${appliedDeal.code}.`}
                    </p>
                  )}
                </div>
              )}

              {/* Bill details: the same rule the server charges by (estimateBill) */}
              <section id="bill-details" aria-labelledby="bill-title" className="rounded-2xl border border-zinc-200 bg-white overflow-hidden scroll-mt-4">
                <div className="flex items-center gap-2 px-4 pt-3.5 pb-3">
                  <Receipt className="w-4 h-4 text-zinc-700" />
                  <h3 id="bill-title" className="text-sm font-bold text-zinc-900">Bill details</h3>
                </div>
                <dl className="px-4 pb-3.5 space-y-2.5 text-xs">
                  <BillRow label={`Item total (${cartCount === 1 ? '1 item' : `${cartCount} items`})`} value={money(bill.subtotal)} />
                  {bill.discount > 0 && (
                    <BillRow label={`Discount (${appliedDeal.code})`} value={`−${money(bill.discount)}`} className="text-emerald-700 font-semibold" />
                  )}
                  {charges?.serviceChargePercent > 0 && (
                    <BillRow label={`Service charge (${percent(charges.serviceChargePercent)})`} value={money(bill.service)} />
                  )}
                  {charges?.gstPercent > 0 && <BillRow label={`GST (${percent(charges.gstPercent)})`} value={money(bill.gst)} />}
                  {noCharges && <BillRow label="Taxes & charges" value={money(0)} />}
                  {bill.delivery > 0 && <BillRow label="Delivery charge" value={money(bill.delivery)} />}
                </dl>
                <div className="mx-4 border-t border-dashed border-zinc-300" />
                <div className="flex items-center justify-between px-4 py-3.5">
                  <span className="text-sm font-extrabold text-zinc-900">To pay</span>
                  <span className="text-base font-black text-zinc-950 tabular-nums">{money(bill.total)}</span>
                </div>
                {bill.discount > 0 && (
                  <p className="bg-emerald-50 border-t border-emerald-100 py-2 text-center text-[11px] font-bold text-emerald-700">
                    You save {money(bill.discount)} on this order
                  </p>
                )}
              </section>
              <p className="-mt-2 px-1 text-[10px] text-zinc-400">
                The restaurant confirms the final amount when your order is placed.
              </p>

              {/* Table Reference Note */}
              <div className="text-[11px] text-zinc-400 text-center pt-2">
                {pickupFrom ? (
                  <strong className="text-zinc-700">{bill.delivery ? 'Delivery to your address' : 'Pickup: collect with your token'}</strong>
                ) : (
                  <>Serving to <strong className="text-zinc-700">Table {session.tableNumber}</strong></>
                )}
                {session.guestName ? ` for ${session.guestName}` : ''}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Bottom Bar: Host places the order; non-host friends mark Ready */}
        {items.length > 0 && (
          <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-zinc-200/80 px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] max-w-md mx-auto shadow-xl space-y-2">
            {isInGroup && !isHost && (
              <p className="text-[11px] font-semibold text-zinc-600 text-center flex items-center justify-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-zinc-500" />
                <span>
                  {isLocked
                    ? `${activeGroup?.host_name || 'Host'} is placing the order now...`
                    : `Only ${activeGroup?.host_name || 'the host'} can place the group order`}
                </span>
              </p>
            )}
            {isInGroup && isHost && nonHostParticipants.length > 0 && (
              <p className="text-[11px] font-semibold text-zinc-500 text-center">
                {readyNonHosts === nonHostParticipants.length
                  ? 'Everyone at the table is ready ✓'
                  : `${readyNonHosts} of ${nonHostParticipants.length} ${nonHostParticipants.length === 1 ? 'friend' : 'friends'} marked ready (you can still place anytime)`}
              </p>
            )}
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => document.getElementById('bill-details')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                className="shrink-0 text-left pl-1 cursor-pointer"
              >
                <span className="block text-lg font-black text-zinc-950 tabular-nums leading-tight">{money(bill.total)}</span>
                <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-700">View bill</span>
              </button>

              {isInGroup && !isHost ? (
                <Button
                  variant={myParticipant?.is_ready ? 'secondary' : 'primary'}
                  size="full"
                  isLoading={groupActionBusy}
                  disabled={lockedForMe}
                  onClick={() => updateMe({ isReady: !myParticipant?.is_ready })}
                  className="flex-1 rounded-full shadow-md text-sm font-bold py-3.5"
                >
                  {lockedForMe
                    ? 'Cart Locked by Host'
                    : myParticipant?.is_ready
                      ? 'Marked Ready ✓'
                      : "I'm Ready ✓"}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="full"
                  onClick={handleProceedPayment}
                  disabled={orderingPaused}
                  className="flex-1 rounded-full shadow-md text-sm font-bold py-3.5"
                >
                  {isInGroup ? 'Place Group Order' : 'Proceed to Payment'}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Clear Cart Confirmation Modal */}
      <Modal
        isOpen={clearConfirmOpen}
        onClose={() => setClearConfirmOpen(false)}
        title="Clear Cart?"
      >
        <div className="space-y-4">
          <p className="text-xs text-zinc-500">
            Are you sure you want to remove all items from your cart?
          </p>
          <div className="flex gap-2 justify-end">
            <Button variant="secondary" size="sm" onClick={() => setClearConfirmOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={handleClear}>
              Clear All
            </Button>
          </div>
        </div>
      </Modal>

      {/* Payment: choose how to pay, then place the order. UPI is paid in the next step, once the order exists. */}
      <Modal isOpen={paymentModalOpen} onClose={() => setPaymentModalOpen(false)} title="Payment">
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-xl bg-zinc-50 px-3.5 py-3">
            <span className="text-sm text-zinc-600">To pay</span>
            <span className="text-lg font-bold text-zinc-950 tabular-nums">{money(bill.total)}</span>
          </div>

          {/* Who the order is for: the kitchen calls out the name, order updates go to the number */}
          <div className="space-y-3">
            <Input
              label="Your name"
              leftIcon={UserIcon}
              placeholder="So we know whose order it is"
              autoComplete="name"
              value={guestName}
              maxLength={80}
              error={detailsError.name}
              onChange={(e) => {
                setGuestName(e.target.value);
                if (detailsError.name) setDetailsError((d) => ({ ...d, name: undefined }));
              }}
            />
            <Input
              label="Mobile number"
              leftIcon={Phone}
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="10-digit mobile number"
              value={guestPhone}
              maxLength={10}
              error={detailsError.phone}
              helperText="For updates on your order. No signup needed."
              onChange={(e) => {
                setGuestPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                if (detailsError.phone) setDetailsError((d) => ({ ...d, phone: undefined }));
              }}
            />
          </div>

          {hasValidPhone && (
            <LoyaltyCard compact phone={phoneDigits} payablePaise={Math.round((cartTotal - estimatedDiscount) * 100)} onChange={setRedeemPoints} />
          )}

          {onlineAvailable && (
            <PayGroup title="Pay now">
              <PayOption
                id="online"
                selected={method}
                onSelect={setPaymentMethod}
                icon={<UpiBadge className="h-5" />}
                title="Pay online"
                hint="UPI, cards or net banking"
                logos={['gpay', 'phonepe', 'visa']}
              />
            </PayGroup>
          )}
          {upiAvailable && (
            <PayGroup title="Pay now">
              <PayOption
                id="upi"
                selected={method}
                onSelect={setPaymentMethod}
                icon={<UpiBadge className="h-5" />}
                title="UPI"
                hint="Any UPI app"
                logos={['gpay', 'phonepe', 'paytm']}
              />
            </PayGroup>
          )}
          {payFirst ? (
            <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-amber-800">
              This restaurant takes payment first. Your order goes to the kitchen as soon as it is paid.
            </p>
          ) : (
          <PayGroup title="Pay at the counter">
            <PayOption
              id="card"
              selected={method}
              onSelect={setPaymentMethod}
              icon={<CreditCard className="w-[18px] h-[18px] text-zinc-700" />}
              title="Card"
              hint="Debit or credit card"
              logos={['visa', 'mastercard']}
            />
            <PayOption
              id="counter"
              selected={method}
              onSelect={setPaymentMethod}
              icon={<Banknote className="w-[18px] h-[18px] text-zinc-700" />}
              title="Cash"
              hint="Pay at the billing counter"
            />
          </PayGroup>
          )}

          {hasValidPhone && (
            <label className="flex items-start gap-2.5 text-xs leading-relaxed text-zinc-500 cursor-pointer">
              <input
                type="checkbox"
                checked={marketingConsent}
                onChange={(e) => setMarketingConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-zinc-900"
              />
              <span>
                Send me offers from <strong className="font-semibold text-zinc-700">{session.cafeName || 'this restaurant'}</strong> on{' '}
                {phoneDigits.slice(-10)}. Optional, and you can stop any time.{' '}
                <a href="/user/privacy" className="underline underline-offset-2">Your data &amp; privacy</a>
              </span>
            </label>
          )}

          {orderError && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{orderError}</span>
            </div>
          )}

          <Button variant="primary" size="full" isLoading={isProcessing} onClick={handleConfirmOrder} className="rounded-full font-bold">
            {method === 'upi' || method === 'online' ? `Place order & pay ${money(bill.total)}` : 'Place order'}
          </Button>
          <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            Your order goes straight to the kitchen
          </p>
        </div>
      </Modal>

      {/* Order placed; a UPI order is paid right here */}
      <Modal
        isOpen={Boolean(orderSuccess)}
        onClose={() => {
          setOrderSuccess(null);
          navigate('/user/orders');
        }}
        title="Order placed"
      >
        <div className="space-y-4 pt-1">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 shrink-0 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6 stroke-[2.5]" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-zinc-900">
                {orderSuccess?.orderStatus === 'awaiting_payment' && awaitingPayment ? 'Order placed · pay to send it to the kitchen' : 'Sent to the kitchen'}
              </p>
              <p className="text-xs text-zinc-500">
                {orderSuccess?.orderId} · Table {orderSuccess?.tableNumber}
                {orderSuccess?.discount > 0 && ` · saved ${money(orderSuccess.discount)}`}
              </p>
            </div>
          </div>

          {orderSuccess?.prepEstimateMinutes > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-zinc-50 px-3.5 py-2.5">
              <p className="text-xs text-zinc-600">
                Ready in about <strong className="text-zinc-900">{orderSuccess.prepEstimateMinutes} min</strong> once the kitchen starts
                {orderSuccess.ordersAhead > 0 && ` · ${orderSuccess.ordersAhead} ahead of you`}
              </p>
              <NotifyMeButton orders={[orderSuccess]} />
            </div>
          )}

          {orderSuccess?.payOnline && !paidOnline ? (
            <div className="space-y-3 border-t border-zinc-100 pt-4">
              <p className="text-sm text-zinc-700">
                Pay <strong className="text-zinc-950">{money(orderSuccess.totalAmount)}</strong> to {orderSuccess.cafeName || 'the restaurant'}
              </p>
              <OnlinePay order={orderSuccess} guest={{ name: guestName, phone: phoneDigits }} onPaid={() => setPaidOnline(true)} autoStart />
            </div>
          ) : paidOnline ? (
            <p className="rounded-xl bg-emerald-50 px-3.5 py-3 text-sm font-medium text-emerald-700">
              Paid {money(orderSuccess?.totalAmount)}. Thank you! No need to pay at the counter.
            </p>
          ) : orderSuccess?.upi && !upiSent ? (
            <div className="space-y-3 border-t border-zinc-100 pt-4">
              <p className="text-sm text-zinc-700">
                Pay <strong className="text-zinc-950">{money(orderSuccess.totalAmount)}</strong> to {orderSuccess.upi.name}
              </p>
              <UpiPay order={orderSuccess} onSubmitted={() => setUpiSent(true)} />
            </div>
          ) : (
            <p className="rounded-xl bg-zinc-50 px-3.5 py-3 text-sm text-zinc-600">
              {upiSent
                ? 'Payment proof sent. The staff will confirm it shortly.'
                : `To pay: ${money(orderSuccess?.totalAmount)}${orderSuccess?.paymentMethod === 'card' ? ' by card' : ''} at the counter.`}
            </p>
          )}

          {awaitingPayment && orderSuccess?.orderStatus === 'awaiting_payment' && (
            <p className="text-center text-xs text-zinc-500">The kitchen starts on your order once the payment is confirmed.</p>
          )}
          <Button
            variant={awaitingPayment ? 'secondary' : 'primary'}
            size="full"
            className="rounded-full"
            onClick={() => {
              setOrderSuccess(null);
              navigate('/user/orders');
            }}
          >
            {awaitingPayment ? (orderSuccess?.orderStatus === 'awaiting_payment' ? 'Pay from Your Orders' : 'Pay later from Your Orders') : 'Track your order'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}

export default CartPage;
