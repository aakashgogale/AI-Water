import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChefHat, Clock, CheckCircle2, XCircle, ChevronLeft, ArrowRight, Receipt, Printer, RotateCcw } from 'lucide-react';
import { TERMINAL_ORDER_STATUSES, userApiService } from '../services/userApiService';
import { useUserCart } from '../context/UserCartContext';
import { formatCurrency, formatDate } from '@/shared/utils/formatters';
import { BottomNav } from '../components/BottomNav';
import { Button } from '@/shared/components/Button';
import { WhatsAppIcon } from '@/shared/components/WhatsAppIcon';
import { Badge } from '@/shared/components/Badge';
import { Modal } from '@/shared/components/Modal';
import { UpiPay } from '../components/UpiPay';
import { OnlinePay } from '../components/OnlinePay';
import { FeedbackCard } from '../components/FeedbackCard';
import { OrderProgress } from '../components/OrderProgress';
import { useTick } from '../hooks/useLiveOrders';

const ACTIVE_POLL_MS = 4_000;
const IDLE_POLL_MS = 15_000;

const STATUS_VIEW = {
  awaiting_payment: { label: 'Awaiting payment', tone: 'amber', Icon: Clock },
  new: { label: 'Order received', tone: 'amber', Icon: Clock },
  preparing: { label: 'Being prepared', tone: 'amber', Icon: ChefHat },
  ready: { label: 'Ready to serve', tone: 'emerald', Icon: CheckCircle2 },
  served: { label: 'Served', tone: 'emerald', Icon: CheckCircle2 },
  completed: { label: 'Completed', tone: 'emerald', Icon: CheckCircle2 },
  cancelled: { label: 'Cancelled', tone: 'rose', Icon: XCircle },
  expired: { label: 'Expired, not paid in time', tone: 'rose', Icon: XCircle },
};

const TONE_CLASS = {
  amber: 'bg-amber-50 text-amber-700',
  emerald: 'bg-emerald-50 text-emerald-700',
  rose: 'bg-rose-50 text-rose-700',
};

const PAYMENT_LABEL = {
  paid: 'Paid',
  verified: 'Paid',
  submitted: 'Payment being verified',
  rejected: 'Payment rejected, please retry',
};

const money = (value) => `₹${Number(value || 0).toFixed(2)}`;

const REFUND_STATE = {
  processing: 'is being refunded',
  on_its_way: 'is on its way back to your account (usually 5-7 working days)',
  due: 'will be returned to you by the staff',
  held: 'arrived after your order closed. The restaurant will refund it or serve your order; ask the staff',
  refunded: 'has been refunded',
};

/** Paid online after the order had expired or was cancelled: where that money stands. */
function LatePaymentNotice({ order }) {
  const refund = order.refund;
  if (!refund) return null;
  return (
    <p className="rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-900">
      Your payment of {money(refund.amount)} {REFUND_STATE[refund.state] || REFUND_STATE.processing}.
    </p>
  );
}

/** The kitchen couldn't make some dishes: what came off, and where the money for them stands. */
function UnavailableNotice({ order }) {
  const refund = order.refund;
  return (
    <div className="rounded-xl bg-rose-50 p-3 text-xs text-rose-900">
      <p className="font-bold">Not available, taken off your order</p>
      <ul className="mt-1 space-y-0.5">
        {order.unavailableItems.map((u, i) => (
          <li key={i} className="text-rose-800">
            <span className="line-through">
              {u.quantity}x {u.name}
            </span>
            {u.reason && u.reason !== 'Not available right now' ? <span className="text-rose-700/80"> · {u.reason}</span> : null}
          </li>
        ))}
      </ul>
      {refund ? (
        <p className="mt-1.5 font-semibold">
          {money(refund.amount)} {REFUND_STATE[refund.state] || REFUND_STATE.processing}.
        </p>
      ) : (
        order.orderStatus !== 'cancelled' && <p className="mt-1.5 font-semibold">You pay only for what is left: {money(order.totalAmount)}.</p>
      )}
    </div>
  );
}

const canShowBill = (ord) => Boolean(ord.id && ord.trackingToken) && !['cancelled', 'expired'].includes(ord.orderStatus);

const needsPayment = (ord) =>
  ord.paymentMethod === 'manual_upi' &&
  ['unpaid', 'rejected'].includes(ord.paymentStatus) &&
  !['cancelled', 'expired'].includes(ord.orderStatus);

export function OrdersPage() {
  const navigate = useNavigate();
  // From the "How was your meal?" prompt: ?rate=<order id>&stars=<1-5> opens that order's rating with the stars set.
  const [params] = useSearchParams();
  const rateId = params.get('rate');
  const rateStars = Number(params.get('stars')) || 0;
  // Orders saved on this phone show at once; live status is pulled right after.
  const [orders, setOrders] = useState(() => userApiService.peekOrderHistory());
  const [loading, setLoading] = useState(false);
  const [utrByOrder, setUtrByOrder] = useState({});
  const [payError, setPayError] = useState({});
  const [billOrder, setBillOrder] = useState(null);
  const [bill, setBill] = useState(null);
  const [billError, setBillError] = useState('');
  const [billLoading, setBillLoading] = useState(false);
  // Orders rated on this visit keep their card open to show the thank-you (and the Google link).
  const [ratedHere, setRatedHere] = useState(() => new Set());
  const { addToCart } = useUserCart();
  const [reorderNote, setReorderNote] = useState({}); // order id -> what could not be added again
  const [reordering, setReordering] = useState('');

  // Coming from the rating prompt: bring that order's rating card into view.
  useEffect(() => {
    if (!rateId) return undefined;
    const t = setTimeout(() => document.getElementById(`rate-${rateId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
    return () => clearTimeout(t);
  }, [rateId, orders.length]);

  /**
   * "Order again": the same dishes, sizes, extras and notes go back in the cart, priced from today's menu.
   * Anything no longer on the menu (or a size it no longer has) is left out and named.
   */
  const orderAgain = async (ord) => {
    setReordering(ord.id);
    try {
      const menu = await userApiService.getMenuOverview().catch(() => null);
      const byId = new Map((menu?.items || []).map((i) => [i.id, i]));
      const missing = [];
      let added = 0;
      (ord.items || []).forEach((line) => {
        const dish = byId.get(line.itemId);
        const sizeOk = dish && (!line.variantId || (dish.variants || []).some((v) => v.id === line.variantId));
        if (!sizeOk) {
          missing.push(line.name);
          return;
        }
        addToCart(
          {
            ...dish,
            name: line.name,
            price: line.price,
            variantId: line.variantId || null,
            addOnIds: line.addOnIds || [],
            comboPicks: line.comboPicks || [],
            comboPartNames: line.comboParts || [],
            note: line.note || '',
          },
          line.quantity || 1,
        );
        added += 1;
      });
      if (added && !missing.length) {
        navigate('/user/cart');
      } else {
        setReorderNote((n) => ({
          ...n,
          [ord.id]: added
            ? { text: `Added to your cart. Not available now: ${missing.join(', ')}.`, cart: true }
            : { text: 'None of these dishes can be ordered right now.', cart: false },
        }));
      }
    } finally {
      setReordering('');
    }
  };
  const now = useTick(15_000);

  const refresh = useCallback(async () => {
    setOrders(await userApiService.refreshOrders());
  }, []);

  useEffect(() => {
    let active = true;
    userApiService.getOrderHistory().then((data) => {
      if (!active) return;
      setOrders(data);
      setLoading(false);
    });
    refresh();

    const onVisible = () => !document.hidden && refresh();
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  // Faster while the kitchen is still working on something, so status changes show within ~5 s.
  const hasActiveOrder = orders.some((o) => !TERMINAL_ORDER_STATUSES.includes(o.orderStatus));
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, hasActiveOrder ? ACTIVE_POLL_MS : IDLE_POLL_MS);
    return () => clearInterval(timer);
  }, [hasActiveOrder, refresh]);

  const submitUtr = async (ord) => {
    setPayError((e) => ({ ...e, [ord.id]: '' }));
    try {
      setOrders(await userApiService.submitPayment(ord, (utrByOrder[ord.id] || '').trim()));
    } catch (err) {
      setPayError((e) => ({ ...e, [ord.id]: err.message }));
    }
  };

  const openBill = async (ord) => {
    setBillOrder(ord);
    setBill(null);
    setBillError('');
    setBillLoading(true);
    try {
      setBill(await userApiService.getBill(ord));
    } catch (err) {
      setBillError(
        err.status === 404 ? 'We could not find the bill for this order.' : err.message || 'The bill could not be loaded. Please try again.',
      );
    } finally {
      setBillLoading(false);
    }
  };

  const closeBill = () => {
    setBillOrder(null);
    setBill(null);
    setBillError('');
  };

  return (
    <div className="min-h-dvh bg-zinc-100 sm:bg-zinc-200/60 flex justify-center items-start transition-colors">
      <div className="w-full max-w-md bg-white min-h-dvh sm:border-x sm:border-zinc-200/80 sm:shadow-xl flex flex-col p-3.5 xs:p-4 sm:p-7 pb-24 relative overflow-hidden">
        {/* Header */}
        <header className="flex items-center justify-between py-2 border-b border-zinc-100 mb-4">
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/user/home')}
              className="p-1 -ml-1 text-zinc-700 hover:text-zinc-950 cursor-pointer"
            >
              <ChevronLeft className="w-6 h-6 stroke-[2]" />
            </button>
            <h1 className="text-base font-bold text-zinc-900 tracking-tight">Your Orders</h1>
          </div>
          <Badge variant="verified">Live Tracking</Badge>
        </header>

        <div className="flex-1 pb-6">
          {loading ? (
            <div className="py-12 text-center text-xs text-zinc-400">Loading orders...</div>
          ) : orders.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center p-6 space-y-3 py-16">
              <div className="w-14 h-14 rounded-full bg-zinc-100 flex items-center justify-center text-zinc-400">
                <ChefHat className="w-7 h-7 stroke-[1.8]" />
              </div>
              <h3 className="text-sm font-bold text-zinc-800">No active orders yet</h3>
              <p className="text-xs text-zinc-500 max-w-xs">
                Orders placed from your table will show up here with real-time status.
              </p>
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate('/user/menu')}
                rightIcon={ArrowRight}
              >
                Explore Menu
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              {orders.some((o) => !['cancelled', 'expired'].includes(o.orderStatus)) && (
                <button
                  type="button"
                  onClick={() => navigate('/user/bill')}
                  className="w-full flex items-center gap-3 rounded-2xl bg-zinc-900 p-4 text-left text-white active:scale-[0.99] transition cursor-pointer"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10">
                    <Receipt className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold">Table bill</span>
                    <span className="block text-xs text-white/70">All orders from your table in one bill. Pay once at the end.</span>
                  </span>
                  <ArrowRight className="h-5 w-5 shrink-0 text-white/70" />
                </button>
              )}
              {orders.map((ord) => {
                const view = STATUS_VIEW[ord.orderStatus] || { label: ord.status || 'Received', tone: 'amber', Icon: Clock };
                const StatusIcon = view.Icon;
                return (
                  <div
                    key={ord.id || ord.orderId}
                    className="bg-white border border-zinc-200/80 rounded-2xl p-4 shadow-2xs space-y-3"
                  >
                    <div className="flex items-center justify-between border-b border-zinc-100 pb-2.5">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-extrabold text-zinc-900">{ord.orderId}</span>
                          {ord.groupOrder && (
                            <span className="rounded-full bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 text-[9px] font-bold text-zinc-700">
                              Group · {ord.groupOrder.participant_count || ord.groupOrder.participants?.length || 2}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-zinc-400 block">{formatDate(ord.createdAt)}</span>
                      </div>
                      <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${TONE_CLASS[view.tone]}`}>
                        <StatusIcon className="w-3.5 h-3.5" />
                        <span>{view.label}</span>
                      </div>
                    </div>

                    {ord.trackingToken && !['completed', 'cancelled', 'expired'].includes(ord.orderStatus) && (
                      <OrderProgress order={ord} now={now} />
                    )}

                    <div className="space-y-1 text-xs">
                      {(ord.items || []).map((item) => (
                        <div key={item.id} className="flex justify-between gap-2 text-zinc-700">
                          <span className="min-w-0 truncate">
                            {item.quantity}x {item.name}
                            {item.addedByName && (
                              <span className="ml-1.5 text-[10px] font-semibold text-zinc-400">· {item.addedByName}</span>
                            )}
                          </span>
                          <span className="font-semibold shrink-0">{formatCurrency(item.price * item.quantity)}</span>
                        </div>
                      ))}
                    </div>

                    {(ord.unavailableItems || []).length > 0 ? (
                      <UnavailableNotice order={ord} />
                    ) : (
                      ['expired', 'cancelled'].includes(ord.orderStatus) && <LatePaymentNotice order={ord} />
                    )}

                    <div className="border-t border-zinc-100 pt-2 flex items-center justify-between text-xs">
                      <span className="font-bold text-zinc-900">Total</span>
                      <span className="font-black text-zinc-950 text-sm">{formatCurrency(ord.totalAmount)}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      {canShowBill(ord) && (
                        <button
                          type="button"
                          onClick={() => openBill(ord)}
                          className="inline-flex items-center gap-1.5 text-[11px] font-bold text-zinc-700 hover:text-zinc-950 cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" /> View bill
                        </button>
                      )}
                      {(ord.items || []).some((i) => i.itemId) && (
                        <button
                          type="button"
                          onClick={() => orderAgain(ord)}
                          disabled={reordering === ord.id}
                          className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 hover:text-emerald-900 disabled:opacity-50 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> {reordering === ord.id ? 'Adding...' : 'Order again'}
                        </button>
                      )}
                    </div>
                    {reorderNote[ord.id] && (
                      <p role="status" className="rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-800">
                        {reorderNote[ord.id].text}{' '}
                        {reorderNote[ord.id].cart && (
                          <button type="button" onClick={() => navigate('/user/cart')} className="font-bold underline cursor-pointer">
                            Go to cart
                          </button>
                        )}
                      </p>
                    )}

                    {ord.trackingToken && (ord.feedback?.canRate || ratedHere.has(ord.id)) ? (
                      <div id={`rate-${ord.id}`} className="scroll-mt-4">
                        <FeedbackCard
                          order={ord}
                          initialRating={ord.id === rateId ? rateStars : 0}
                          onRated={() => setRatedHere((s) => new Set(s).add(ord.id))}
                        />
                      </div>
                    ) : ord.feedback?.rating ? (
                      <p className="text-[11px] font-semibold text-zinc-500">You rated this meal {ord.feedback.rating}★. Thank you!</p>
                    ) : null}

                    {PAYMENT_LABEL[ord.paymentStatus] && (
                      <p className="text-[11px] font-semibold text-zinc-500">{PAYMENT_LABEL[ord.paymentStatus]}</p>
                    )}

                    {ord.payOnline && ord.trackingToken && (
                      <div className="rounded-xl border border-zinc-200 p-3">
                        <OnlinePay order={ord} onPaid={() => userApiService.getOrderHistory().then(setOrders).catch(() => {})} />
                      </div>
                    )}

                    {needsPayment(ord) && ord.trackingToken && ord.upi && (
                      <div className="space-y-2.5 rounded-xl border border-zinc-200 p-3">
                        <p className="text-xs text-zinc-700">
                          Pay <strong className="text-zinc-950">{formatCurrency(ord.totalAmount)}</strong> to {ord.upi.name}
                        </p>
                        <UpiPay order={ord} onSubmitted={setOrders} />
                      </div>
                    )}

                    {/* Older orders saved before the payee was sent: reference only */}
                    {needsPayment(ord) && ord.trackingToken && !ord.upi && (
                      <div className="space-y-1.5 rounded-xl bg-zinc-50 p-3">
                        <label className="text-[11px] font-semibold text-zinc-700 block" htmlFor={`utr-${ord.id}`}>
                          Paid by UPI? Enter the reference (UTR) so staff can confirm.
                        </label>
                        <div className="flex gap-2">
                          <input
                            id={`utr-${ord.id}`}
                            value={utrByOrder[ord.id] || ''}
                            onChange={(e) => setUtrByOrder((m) => ({ ...m, [ord.id]: e.target.value }))}
                            maxLength={22}
                            placeholder="UTR"
                            className="flex-1 min-w-0 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-zinc-900"
                          />
                          <Button size="sm" variant="primary" onClick={() => submitUtr(ord)} disabled={!(utrByOrder[ord.id] || '').trim()}>
                            Submit
                          </Button>
                        </div>
                        {payError[ord.id] && <p className="text-[11px] font-semibold text-rose-600">{payError[ord.id]}</p>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <BottomNav />
      </div>

      <Modal isOpen={Boolean(billOrder)} onClose={closeBill} title={bill ? `Bill ${bill.bill_number}` : 'Your bill'}>
        {billLoading && <p className="py-6 text-center text-xs text-zinc-400">Loading bill...</p>}
        {billError && (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[11px] font-semibold text-rose-700">
            {billError}
          </p>
        )}
        {bill && (
          <div className="space-y-3 text-xs">
            <div className="text-center">
              <p className="text-sm font-extrabold text-zinc-900">{bill.cafe_name}</p>
              {bill.gstin && <p className="text-[10px] text-zinc-400">GSTIN {bill.gstin}</p>}
              <p className="text-[10px] text-zinc-400">
                Table {bill.table_number} · {formatDate(bill.created_at)}
              </p>
            </div>
            <div className="space-y-1.5 border-y border-dashed border-zinc-200 py-3">
              {bill.items.map((item, idx) => (
                <div key={`${item.name}-${idx}`} className="flex justify-between text-zinc-700">
                  <span>
                    {item.quantity}x {item.name}
                  </span>
                  <span className="font-semibold">{money(item.line_total)}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1 text-zinc-600">
              <div className="flex justify-between"><span>Subtotal</span><span>{money(bill.subtotal)}</span></div>
              {bill.discount > 0 && <div className="flex justify-between"><span>Discount</span><span>-{money(bill.discount)}</span></div>}
              <div className="flex justify-between"><span>Taxes &amp; charges</span><span>{money(bill.tax)}</span></div>
              <div className="flex justify-between border-t border-zinc-200 pt-1.5 text-sm font-black text-zinc-950">
                <span>Total</span><span>{money(bill.total)}</span>
              </div>
            </div>
            <p className="text-[11px] font-semibold text-zinc-500">
              {['paid', 'verified'].includes(bill.payment_status) ? 'Paid' : 'Payment pending'}
            </p>
            <Button variant="primary" size="full" className="rounded-full" leftIcon={Printer} onClick={() => window.open(userApiService.billHtmlUrl(billOrder), '_blank', 'noopener')}>
              Print bill
            </Button>
            <Button
              variant="secondary"
              size="full"
              className="rounded-full"
              leftIcon={WhatsAppIcon}
              onClick={() => window.open(userApiService.billWhatsAppUrl(bill, billOrder), '_blank', 'noopener')}
            >
              Share on WhatsApp
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default OrdersPage;
