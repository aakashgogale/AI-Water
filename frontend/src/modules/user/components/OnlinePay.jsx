import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import { Button } from '@/shared/components/Button';
import { userApiService } from '../services/userApiService';

/** Loads Razorpay's Checkout script once, when it is first needed. */
function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Payment page did not load')));
    s.onerror = () => reject(new Error('Could not open the payment page. Check your internet and try again.'));
    document.body.appendChild(s);
  });
}

const CHECK_EVERY_MS = 5_000;

/**
 * Pays an order online through the restaurant's own Razorpay (UPI apps, cards, net banking); the money goes
 * straight to the restaurant. Confirmation is automatic: from the checkout itself, or, if that is lost (the
 * guest paid in their UPI app and came back), from the server asking Razorpay while this waits.
 */
export function OnlinePay({ order, guest, onPaid, autoStart = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(order?.gatewayError || '');
  const done = useRef(false);

  const finish = useCallback(
    (live) => {
      if (done.current) return;
      done.current = true;
      onPaid?.(live);
    },
    [onPaid],
  );

  // Watches for the payment landing some other way (webhook, or the guest coming back from a UPI app).
  useEffect(() => {
    if (!order?.id || !order?.trackingToken) return undefined;
    const check = () =>
      userApiService
        .trackOrder(order)
        .then((live) => {
          if (live.paymentStatus === 'paid' || live.paymentStatus === 'verified') finish(live);
        })
        .catch(() => {});
    const timer = setInterval(() => !document.hidden && check(), CHECK_EVERY_MS);
    const onBack = () => !document.hidden && check();
    document.addEventListener('visibilitychange', onBack);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onBack);
    };
  }, [order, finish]);

  const pay = async () => {
    setBusy(true);
    setError('');
    try {
      const [Razorpay, checkout] = await Promise.all([
        loadRazorpay(),
        order.gateway ? Promise.resolve(order.gateway) : userApiService.getGatewayCheckout(order),
      ]);
      const rz = new Razorpay({
        key: checkout.key_id,
        order_id: checkout.razorpay_order_id,
        amount: checkout.amount_paise,
        currency: checkout.currency || 'INR',
        name: checkout.name,
        description: checkout.description,
        prefill: { name: guest?.name || undefined, contact: guest?.phone || undefined },
        theme: { color: '#18181b' },
        handler: async (res) => {
          try {
            const live = await userApiService.confirmGatewayPayment(order, res);
            finish(live);
          } catch (err) {
            setError('Checking your payment with the bank. This page updates by itself in a few seconds.');
          } finally {
            setBusy(false);
          }
        },
        modal: { ondismiss: () => setBusy(false) },
      });
      rz.on('payment.failed', (r) => setError(r?.error?.description || 'The payment did not go through. Please try again.'));
      rz.open();
    } catch (err) {
      setError(err.message || 'Could not start the payment.');
      setBusy(false);
    }
  };

  // Right after ordering, the payment page opens by itself: one tap less, and no order is left unpaid by mistake.
  const started = useRef(false);
  useEffect(() => {
    if (autoStart && !started.current && !order?.gatewayError) {
      started.current = true;
      pay();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

  return (
    <div className="space-y-2">
      <Button variant="primary" size="full" isLoading={busy} onClick={pay} className="rounded-full font-bold">
        Pay ₹{Number(order.totalAmount || 0).toFixed(2)} online
      </Button>
      <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-400">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
        UPI, cards or net banking · secured by Razorpay
      </p>
      {error && (
        <p role="alert" className="flex items-start gap-1.5 rounded-lg bg-rose-50 px-2.5 py-2 text-xs font-medium text-rose-700">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          {error}
        </p>
      )}
    </div>
  );
}

export default OnlinePay;
