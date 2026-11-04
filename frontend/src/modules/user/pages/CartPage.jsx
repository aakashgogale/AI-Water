import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, ChevronRight, CheckCircle2, CreditCard, Banknote, Smartphone, ShieldCheck, AlertCircle, Tag, Receipt } from 'lucide-react';
import { UserHeader } from '../components/UserHeader';
import { CartItemRow } from '../components/CartItemRow';
import { MealSuggestions } from '../components/MealSuggestions';
import { EmptyState } from '@/shared/components/EmptyState';
import { Modal } from '@/shared/components/Modal';
import { Button } from '@/shared/components/Button';
import { useUserCart } from '../context/UserCartContext';
import { useUserSession } from '../context/UserSessionContext';
import { formatCurrency } from '@/shared/utils/formatters';
import { userApiService, buildDietNote, estimateDealDiscount, estimateBill } from '../services/userApiService';

// The bill shows paise, unlike the rounded prices elsewhere.
const money = (value) => `₹${Number(value || 0).toFixed(2)}`;
const percent = (value) => `${Number(value.toFixed(2))}%`;

function BillRow({ label, value, className = 'text-zinc-600' }) {
  return (
    <div className={`flex items-center justify-between gap-3 ${className}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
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
    syncWithMenu,
    appliedDealCode,
    applyDealCode,
    removeDealCode,
  } = useUserCart();
  const { session } = useUserSession();

  const [deals, setDeals] = useState(null); // null until the menu has loaded
  const [charges, setCharges] = useState(null); // GST / service charge rates, null until the menu has loaded
  const [promoInput, setPromoInput] = useState('');
  const [promoMessage, setPromoMessage] = useState('');

  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('upi'); // 'upi' | 'card' | 'counter'
  const [isProcessing, setIsProcessing] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState(null);
  const [orderError, setOrderError] = useState('');
  const [utr, setUtr] = useState('');
  const [orderingPaused, setOrderingPaused] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');

  const phoneDigits = String(session.phone || '').replace(/\D/g, '');
  const hasValidPhone = phoneDigits.length >= 10;

  useEffect(() => {
    userApiService.getPlatformStatus().then((s) => setOrderingPaused(Boolean(s.ordering_paused)));
  }, []);

  // Drop anything that is no longer on this restaurant's menu before the diner reaches checkout.
  useEffect(() => {
    if (items.length === 0) return;
    userApiService
      .getMenu('all', '')
      .then((menuItems) => {
        const removed = syncWithMenu(menuItems);
        if (removed.length > 0) {
          setSyncNotice(`Removed from your cart (no longer on the menu): ${removed.join(', ')}.`);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    userApiService
      .getMenuOverview()
      .then((menu) => {
        setDeals(menu.deals || []);
        setCharges(menu.charges || { gstPercent: 0, serviceChargePercent: 0 });
      })
      .catch(() => setDeals([]));
  }, []);

  const appliedDeal = appliedDealCode && deals ? deals.find((d) => d.code === appliedDealCode) || null : null;
  const estimatedDiscount = appliedDeal ? estimateDealDiscount(appliedDeal, cartTotal) : 0;
  const minShortfall = appliedDeal && estimatedDiscount === 0 ? Math.max(0, (appliedDeal.minOrder || 0) - cartTotal) : 0;
  const bill = estimateBill(cartTotal, estimatedDiscount, charges);
  const noCharges = charges && !charges.gstPercent && !charges.serviceChargePercent;
  // Only send a code the server will accept; below the minimum it would be rejected.
  const dealCodeToSend = appliedDeal && estimatedDiscount > 0 ? appliedDeal.code : undefined;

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
    setPaymentModalOpen(true);
  };

  const handleConfirmOrder = async () => {
    setIsProcessing(true);
    setOrderError('');
    try {
      const placed = await userApiService.placeOrder({
        tableNumber: session.tableNumber,
        guestName: session.guestName || 'Guest',
        phone: session.phone,
        items,
        paymentMethod,
        utr: paymentMethod === 'upi' ? utr.trim() : '',
        cafeSlug: session.cafeId,
        specialInstructions: buildDietNote(session.dietaryPreferences),
        marketingConsent: hasValidPhone ? marketingConsent : undefined,
        dealCode: dealCodeToSend,
      });
      clearCart();
      setUtr('');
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
      <div className="w-full max-w-md bg-white min-h-dvh sm:border-x sm:border-zinc-200/80 sm:shadow-xl flex flex-col justify-between p-5 sm:p-7 pb-28">
        <div>
          {/* Top Bar: Back, "Your Cart", Trash Icon */}
          <UserHeader
            variant="cart"
            onClearCart={items.length > 0 ? () => setClearConfirmOpen(true) : undefined}
          />

          {orderingPaused && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] font-semibold text-amber-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Ordering is temporarily paused. Please ask the staff for help.</span>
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
              {/* Cart Items List */}
              <div className="space-y-3">
                {items.map((item) => (
                  <CartItemRow
                    key={item.id}
                    item={item}
                    onUpdateQuantity={updateQuantity}
                    onRemove={removeFromCart}
                  />
                ))}
              </div>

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
                Serving to <strong className="text-zinc-700">Table {session.tableNumber}</strong>
                {session.guestName ? ` for ${session.guestName}` : ''}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Bottom Bar: Total Amount & Proceed to Payment */}
        {items.length > 0 && (
          <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-zinc-200/80 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] max-w-md mx-auto flex items-center gap-4 shadow-xl">
            <button
              type="button"
              onClick={() => document.getElementById('bill-details')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
              className="shrink-0 text-left pl-1 cursor-pointer"
            >
              <span className="block text-lg font-black text-zinc-950 tabular-nums leading-tight">{money(bill.total)}</span>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-700">View bill</span>
            </button>

            <Button
              variant="primary"
              size="full"
              onClick={handleProceedPayment}
              disabled={orderingPaused}
              className="flex-1 rounded-full shadow-md text-sm font-bold py-3.5"
            >
              Proceed to Payment
            </Button>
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

      {/* Payment Selection & Checkout Modal */}
      <Modal
        isOpen={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        title="Complete Payment"
      >
        <div className="space-y-4">
          <dl className="bg-zinc-50 p-3 rounded-xl space-y-1.5 text-xs">
            <BillRow label="Item total" value={money(bill.subtotal)} />
            {bill.discount > 0 && (
              <BillRow label={`Discount (${appliedDeal.code})`} value={`−${money(bill.discount)}`} className="text-emerald-700 font-semibold" />
            )}
            {bill.gst + bill.service > 0 && <BillRow label="Taxes & charges" value={money(bill.gst + bill.service)} />}
            <BillRow
              label="To pay"
              value={money(bill.total)}
              className="border-t border-zinc-200 pt-1.5 text-sm font-extrabold text-zinc-950"
            />
          </dl>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-zinc-700 block">
              Select Payment Method:
            </label>

            {/* UPI Option */}
            <div
              onClick={() => setPaymentMethod('upi')}
              className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition ${
                paymentMethod === 'upi'
                  ? 'border-zinc-900 bg-zinc-900/5'
                  : 'border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Smartphone className="w-4 h-4 text-zinc-700" />
                <div>
                  <span className="text-xs font-bold block text-zinc-900">UPI</span>
                  <span className="text-[10px] text-zinc-500">GPay, PhonePe, Paytm. Staff confirm your payment</span>
                </div>
              </div>
              <input type="radio" checked={paymentMethod === 'upi'} readOnly />
            </div>

            {/* Card Option */}
            <div
              onClick={() => setPaymentMethod('card')}
              className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition ${
                paymentMethod === 'card'
                  ? 'border-zinc-900 bg-zinc-900/5'
                  : 'border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <CreditCard className="w-4 h-4 text-zinc-700" />
                <div>
                  <span className="text-xs font-bold block text-zinc-900">Card</span>
                  <span className="text-[10px] text-zinc-500">Pay by card at the counter</span>
                </div>
              </div>
              <input type="radio" checked={paymentMethod === 'card'} readOnly />
            </div>

            {/* Pay at Counter Option */}
            <div
              onClick={() => setPaymentMethod('counter')}
              className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition ${
                paymentMethod === 'counter'
                  ? 'border-zinc-900 bg-zinc-900/5'
                  : 'border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Banknote className="w-4 h-4 text-zinc-700" />
                <div>
                  <span className="text-xs font-bold block text-zinc-900">Pay at Counter (Cash)</span>
                  <span className="text-[10px] text-zinc-500">Pay after meal at billing counter</span>
                </div>
              </div>
              <input type="radio" checked={paymentMethod === 'counter'} readOnly />
            </div>
          </div>

          {paymentMethod === 'upi' && (
            <div className="space-y-1">
              <label className="text-xs font-semibold text-zinc-700 block" htmlFor="utr">
                UPI reference (UTR), optional
              </label>
              <input
                id="utr"
                value={utr}
                onChange={(e) => setUtr(e.target.value)}
                placeholder="12-digit reference after you pay"
                maxLength={22}
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900"
              />
              <span className="text-[10px] text-zinc-400 block">You can also add it later from Your Orders.</span>
            </div>
          )}

          {hasValidPhone && (
            <label className="flex items-start gap-2.5 rounded-xl border border-zinc-200 p-3 text-[11px] leading-relaxed text-zinc-600 cursor-pointer">
              <input
                type="checkbox"
                checked={marketingConsent}
                onChange={(e) => setMarketingConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-zinc-900"
              />
              <span>
                I agree to receive offers and updates from <strong className="text-zinc-800">{session.cafeName || 'this restaurant'}</strong> on{' '}
                <strong className="text-zinc-800">{phoneDigits.slice(-10)}</strong>. You can withdraw any time. This is optional and does not affect your order.
              </span>
            </label>
          )}

          {orderError && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-[11px] font-semibold text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{orderError}</span>
            </div>
          )}

          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 justify-center pt-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Your order goes straight to the kitchen</span>
          </div>

          <Button
            variant="primary"
            size="full"
            isLoading={isProcessing}
            onClick={handleConfirmOrder}
            className="rounded-full font-bold"
          >
            {paymentMethod === 'counter' ? 'Place Order & Pay at Counter' : 'Place Order'}
          </Button>
        </div>
      </Modal>

      {/* Order Confirmed Success Modal */}
      <Modal
        isOpen={Boolean(orderSuccess)}
        onClose={() => {
          setOrderSuccess(null);
          navigate('/user/orders');
        }}
        title="Order Received!"
      >
        <div className="text-center space-y-4 py-2">
          <div className="w-14 h-14 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8 stroke-[2.5]" />
          </div>
          <div>
            <h3 className="text-base font-bold text-zinc-900">
              Your order has reached the kitchen
            </h3>
            <p className="text-xs text-zinc-500 mt-1">
              Order ID: <strong className="text-zinc-800">{orderSuccess?.orderId}</strong>
            </p>
            <p className="text-xs text-zinc-500 mt-0.5">
              Directly delivering to <strong className="text-zinc-800">Table {orderSuccess?.tableNumber}</strong>
            </p>
            {orderSuccess?.discount > 0 && (
              <p className="text-xs text-emerald-700 mt-0.5">
                Discount{orderSuccess.dealCode ? ` (${orderSuccess.dealCode})` : ''}:{' '}
                <strong>−{money(orderSuccess.discount)}</strong>
              </p>
            )}
            <p className="text-xs text-zinc-500 mt-0.5">
              Total to pay: <strong className="text-zinc-800">{money(orderSuccess?.totalAmount)}</strong>
            </p>
          </div>

          <div className="pt-2">
            <Button
              variant="primary"
              size="full"
              className="rounded-full"
              onClick={() => {
                setOrderSuccess(null);
                navigate('/user/orders');
              }}
            >
              Track Live Order Status
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default CartPage;
