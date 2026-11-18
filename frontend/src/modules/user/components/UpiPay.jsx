import React, { useState } from 'react';
import { Check, Copy, FlaskConical } from 'lucide-react';
import { Button } from '@/shared/components/Button';
import { env } from '@/shared/config/env';
import { userApiService, upiPayLink } from '../services/userApiService';
import { BrandLogo, UpiBadge } from './PaymentLogos';

const APPS = [
  { id: 'gpay', label: 'GPay' },
  { id: 'phonepe', label: 'PhonePe' },
  { id: 'paytm', label: 'Paytm' },
  { id: 'any', label: 'Other UPI' },
];

/**
 * Pay an unpaid UPI order: open a UPI app with the payee, amount and order number filled in, or copy the UPI ID,
 * then send the payment reference (UTR) so the staff can confirm it. `order.upi` comes from the server.
 * `sendReference(utr)` replaces the default (one order's payment), e.g. to pay a whole table's bill at once.
 */
export function UpiPay({ order, onSubmitted, sendReference }) {
  const [utr, setUtr] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [demoSending, setDemoSending] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!order?.upi) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(order.upi.payee);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // the UPI ID stays selectable on screen
    }
  };

  const send = async (reference, setBusy) => {
    setBusy(true);
    setError('');
    try {
      const result = sendReference ? await sendReference(reference) : await userApiService.submitPayment(order, reference);
      onSubmitted?.(result);
    } catch (err) {
      setError(err.message || 'The reference could not be sent. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const submit = () => send(utr.trim(), setSending);
  // Test mode only: a unique fake reference ("DEMO" + 8 digits) goes through the same path as a real UTR,
  // so the panel gets "Payment to verify" exactly as it would after a real UPI payment.
  const demoPay = () => send(`DEMO${String(Date.now()).slice(-8)}`, setDemoSending);

  return (
    <div className="space-y-3 text-left">
      {env.ENABLE_DEMO_PAYMENTS && (
        <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50 p-3">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 shrink-0 text-amber-700" />
            <p className="text-xs font-semibold text-amber-900">Test mode · no real money</p>
          </div>
          <p className="mt-1 text-[11px] leading-4 text-amber-800">
            Sends a demo payment reference to the restaurant, just like a real UPI payment. Staff then verify it in the panel.
          </p>
          <Button
            size="sm"
            variant="primary"
            onClick={demoPay}
            isLoading={demoSending}
            disabled={sending}
            className="mt-2.5 w-full rounded-xl"
          >
            Pay with demo payment
          </Button>
        </div>
      )}

      <div className="grid grid-cols-4 gap-2">
        {APPS.map((app) => (
          <a
            key={app.id}
            href={upiPayLink(app.id, order)}
            className="flex flex-col items-center gap-1.5 rounded-xl border border-zinc-200 bg-white py-2.5 hover:border-zinc-300 active:scale-[0.97] transition"
          >
            <span className="w-8 h-8 rounded-full bg-zinc-50 flex items-center justify-center">
              {app.id === 'any' ? <UpiBadge /> : <BrandLogo brand={app.id} className="w-5 h-5" />}
            </span>
            <span className="text-[11px] font-semibold text-zinc-700">{app.label}</span>
          </a>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 rounded-xl bg-zinc-50 px-3 py-2">
        <span className="min-w-0 text-xs text-zinc-500">
          UPI ID <strong className="select-all font-semibold text-zinc-900">{order.upi.payee}</strong>
        </span>
        <button type="button" onClick={copy} className="shrink-0 flex items-center gap-1 text-xs font-semibold text-zinc-700 cursor-pointer">
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`utr-${order.id}`} className="block text-xs font-medium text-zinc-600">
          Paid? Enter the 12-digit UTR from your UPI app so the staff can confirm it.
        </label>
        <div className="flex gap-2">
          <input
            id={`utr-${order.id}`}
            value={utr}
            onChange={(e) => setUtr(e.target.value.replace(/\s/g, ''))}
            inputMode="numeric"
            maxLength={22}
            placeholder="UTR / reference no."
            className="flex-1 min-w-0 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900"
          />
          <Button size="sm" variant="primary" onClick={submit} isLoading={sending} disabled={!utr.trim() || demoSending} className="rounded-xl">
            Send
          </Button>
        </div>
        {error && <p role="alert" className="text-xs font-medium text-rose-600">{error}</p>}
      </div>
    </div>
  );
}

export default UpiPay;
