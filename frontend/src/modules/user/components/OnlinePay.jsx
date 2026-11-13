import { useState } from 'react';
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

/**
 * Pays an order online through Razorpay (UPI apps, cards, net banking). The restaurant is paid its share
 * automatically; the diner sees one payment.
 */
export function OnlinePay({ order, guest, onPaid }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(order?.gatewayError || '');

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
            onPaid?.(live);
          } catch (err) {
            setError(err.message || 'We could not confirm the payment yet. If money was taken, it will show as paid in a minute.');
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
