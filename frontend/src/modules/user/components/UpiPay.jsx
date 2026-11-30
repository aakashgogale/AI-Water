import React, { useRef, useState } from 'react';
import { Check, Copy, Download, FlaskConical, ImagePlus, X } from 'lucide-react';
import { Button } from '@/shared/components/Button';
import { env } from '@/shared/config/env';
import { assetUrl, userApiService, upiPayLink } from '../services/userApiService';
import { BrandLogo, UpiBadge } from './PaymentLogos';

const APPS = [
  { id: 'gpay', label: 'GPay' },
  { id: 'phonepe', label: 'PhonePe' },
  { id: 'paytm', label: 'Paytm' },
  { id: 'any', label: 'Other UPI' },
];

/** The server takes screenshots up to 5 MB; bigger ones are shrunk on the phone first. */
const MAX_SCREENSHOT_BYTES = 4.5 * 1024 * 1024;

/** Re-encodes a large image as a JPEG at most 1600 px on its long side. Small images are sent as they are. */
async function shrinkImage(file) {
  if (file.size <= MAX_SCREENSHOT_BYTES) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return blob ? new File([blob], 'payment.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file; // the server explains if it's still too big
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * The restaurant's UPI QR code. A diner can't scan their own screen, so they save it and pick it from the gallery
 * in their UPI app (or tap it to show it full screen for someone else to scan). This works with personal UPI IDs,
 * which refuse the one-tap payment links.
 */
function UpiQr({ upi, amount, primary = false }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const src = assetUrl(upi.qr);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(src, { mode: 'cors' });
      if (!res.ok) throw new Error('download failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${String(upi.name || 'restaurant').replace(/[^\w-]+/g, '-').toLowerCase()}-upi-qr.${blob.type.includes('png') ? 'png' : 'jpg'}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // The storage didn't allow a direct download: open the image so the diner can long-press and save it.
      window.open(src, '_blank', 'noopener');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {/* primary: the restaurant takes UPI only through this QR (no merchant UPI ID), so it leads the box. */}
      <div className={primary ? 'flex flex-col items-center gap-3 rounded-xl border border-zinc-200 p-4 text-center' : 'flex items-center gap-3 rounded-xl border border-zinc-200 p-3'}>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="shrink-0 rounded-lg border border-zinc-100 bg-white p-1 cursor-zoom-in"
          aria-label="Show the QR code full screen"
        >
          <img src={src} alt={`UPI QR code for ${upi.name}`} className={primary ? 'w-44 h-44 object-contain' : 'w-24 h-24 object-contain'} />
        </button>
        <div className={primary ? 'w-full space-y-2' : 'min-w-0 flex-1 space-y-2'}>
          <p className={primary ? 'text-sm font-semibold text-zinc-900' : 'text-xs font-semibold text-zinc-800'}>
            {primary ? 'Scan this QR to pay' : 'Or scan the QR to pay'}
          </p>
          <p className="text-[11px] leading-4 text-zinc-500">
            Save it, then in your UPI app tap <strong>Scan</strong> and pick it from your gallery. Pay{' '}
            <strong className="text-zinc-800">₹{Number(amount || 0).toFixed(Number.isInteger(Number(amount)) ? 0 : 2)}</strong>.
          </p>
          <Button
            size="sm"
            variant={primary ? 'primary' : 'outline'}
            onClick={save}
            isLoading={saving}
            className={primary ? 'w-full rounded-xl' : 'rounded-xl'}
          >
            <Download className="w-3.5 h-3.5" /> Save QR
          </Button>
        </div>
      </div>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="UPI QR code"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-[80] flex flex-col items-center justify-center gap-4 bg-black/80 p-6"
        >
          <img src={src} alt={`UPI QR code for ${upi.name}`} className="w-full max-w-sm rounded-2xl bg-white p-3 object-contain" />
          <p className="text-sm font-medium text-white">Pay ₹{Number(amount || 0).toFixed(Number.isInteger(Number(amount)) ? 0 : 2)} to {upi.name}</p>
          <button type="button" className="flex items-center gap-1.5 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold text-white">
            <X className="w-4 h-4" /> Close
          </button>
        </div>
      )}
    </>
  );
}

/**
 * Pay an unpaid UPI order: open a UPI app with the payee, amount and order number filled in, or copy the UPI ID,
 * then send the payment reference (UTR) or a screenshot of the payment so the staff can confirm it.
 * `order.upi` comes from the server. Restaurants without a payment gateway (no merchant ID) rely on this proof.
 * `sendReference(utr)` replaces the default (one order's payment), e.g. to pay a whole table's bill at once;
 * the screenshot option is only offered for a single order's payment.
 */
export function UpiPay({ order, onSubmitted, sendReference }) {
  const [utr, setUtr] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [demoSending, setDemoSending] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileInput = useRef(null);

  if (!order?.upi) return null;
  // The restaurant has no merchant UPI ID and takes UPI by its QR code: the one-tap app links would be refused.
  const qrOnly = order.upi.mode === 'qr' && Boolean(order.upi.qr);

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

  const sendScreenshot = async (event) => {
    const picked = event.target.files?.[0];
    event.target.value = ''; // picking the same file again still triggers a change
    if (!picked) return;
    if (!picked.type.startsWith('image/')) {
      setError('Please choose a screenshot (an image) of your payment.');
      return;
    }
    setUploading(true);
    setError('');
    try {
      const file = await shrinkImage(picked);
      const result = await userApiService.submitPaymentScreenshot(order, file, utr.trim() || undefined);
      onSubmitted?.(result);
    } catch (err) {
      setError(err.message || 'The screenshot could not be sent. Please try again.');
    } finally {
      setUploading(false);
    }
  };
  const busy = sending || uploading || demoSending;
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

      {qrOnly && <UpiQr upi={order.upi} amount={order.totalAmount} primary />}

      {!qrOnly && (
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
      )}

      {order.upi.payee && (
      <div className="flex items-center justify-between gap-2 rounded-xl bg-zinc-50 px-3 py-2">
        <span className="min-w-0 text-xs text-zinc-500">
          UPI ID <strong className="select-all font-semibold text-zinc-900">{order.upi.payee}</strong>
        </span>
        <button type="button" onClick={copy} className="shrink-0 flex items-center gap-1 text-xs font-semibold text-zinc-700 cursor-pointer">
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      )}

      {order.upi.qr && !qrOnly && <UpiQr upi={order.upi} amount={order.totalAmount} />}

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
          <Button size="sm" variant="primary" onClick={submit} isLoading={sending} disabled={!utr.trim() || demoSending || uploading} className="rounded-xl">
            Send
          </Button>
        </div>
        {!sendReference && order.trackingToken && (
          <>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              onChange={sendScreenshot}
              className="hidden"
              aria-hidden="true"
              tabIndex={-1}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() => fileInput.current?.click()}
              isLoading={uploading}
              disabled={busy && !uploading}
              className="w-full rounded-xl"
            >
              <ImagePlus className="w-4 h-4" /> Can't find the UTR? Send a screenshot
            </Button>
          </>
        )}
        {error && <p role="alert" className="text-xs font-medium text-rose-600">{error}</p>}
      </div>
    </div>
  );
}

export default UpiPay;
