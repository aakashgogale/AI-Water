import React, { useMemo, useState } from 'react';
import { Check, ClipboardCopy, FlaskConical, ImageUp, Trash2, X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { UPI_APP_TARGETS, linkFor, parseUpiUri, queryOf, upiText, withFields } from '@/shared/lib/upi';
import { Notice, card, inputClass, primaryBtn, secondaryBtn } from './AdminSecurityView';

const STORE_KEY = 'upi-lab-results';
const OUTCOMES = {
  paid: { label: 'Paid', tone: 'text-emerald-700 dark:text-emerald-400' },
  declined: { label: 'Declined', tone: 'text-rose-700 dark:text-rose-400' },
  noopen: { label: "Didn't open", tone: 'text-amber-700 dark:text-amber-400' },
};

function loadResults() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function saveResults(results) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(results));
  } catch {
    // private window: results stay on screen only
  }
}

/** Reads the QR in a photo with the browser's own detector (Chrome on Android). Null when it can't. */
async function readQrImage(file) {
  if (!('BarcodeDetector' in window)) return null;
  const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
  const bitmap = await createImageBitmap(file);
  const codes = await detector.detect(bitmap);
  return codes[0]?.rawValue || null;
}

/** "abc@ybl" → "***@ybl": enough to tell bank handles apart in shared results, without the full UPI ID. */
const maskPayee = (payee) => `***@${String(payee).split('@')[1] || '?'}`;

/**
 * Platform admin tool: try every reasonable UPI link for one payee on a real phone, with a small amount, and
 * record which ones the UPI apps accept. Nothing is sent to the server; results stay on this phone until copied.
 */
export function AdminUpiLabView() {
  const [qrText, setQrText] = useState('');
  const [upiId, setUpiId] = useState('');
  const [name, setName] = useState('Test Restaurant');
  const [amount, setAmount] = useState('1.00');
  const [readError, setReadError] = useState('');
  const [results, setResults] = useState(loadResults);
  const [copied, setCopied] = useState(false);

  const qr = useMemo(() => (qrText.trim() ? parseUpiUri(qrText) : null), [qrText]);
  const payee = qr?.payee || upiId.trim().toLowerCase();
  const amountOk = /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) > 0;
  const am = amountOk ? Number(amount).toFixed(2) : null;
  const note = encodeURIComponent(upiText('Order T123 test', 50));
  const tr = `HT${Date.now().toString().slice(-10)}`;

  const variants = useMemo(() => {
    const list = [];
    if (qr) {
      list.push({ id: 'qr-exact', title: 'Restaurant QR exactly', detail: 'The QR as printed. The guest types the amount.', query: queryOf(qr.pairs) });
      if (am) {
        list.push({
          id: 'qr-amount',
          title: 'QR + amount',
          detail: qr.signed ? 'This QR is signed: changing the amount may break the signature.' : 'Amount filled in.',
          query: queryOf(withFields(qr.pairs, { am, cu: 'INR' })),
        });
        list.push({
          id: 'qr-amount-note',
          title: 'QR + amount + order note',
          detail: 'Amount and order number filled in, with a fresh transaction reference.',
          query: queryOf(withFields(qr.pairs, { am, cu: 'INR', tn: note, tr })),
        });
      }
    }
    if (payee.includes('@')) {
      const pa = payee.replace(/[^a-z0-9.\-_@]/g, '');
      const pn = encodeURIComponent(upiText(qr?.name || name, 50) || 'Restaurant');
      if (am) {
        list.push({
          id: 'simple',
          title: 'Simple link (what the app uses today)',
          detail: 'pa, pn, am, cu, tn only.',
          query: queryOf([['pa', pa], ['pn', pn], ['am', am], ['cu', 'INR'], ['tn', note]]),
        });
      }
      list.push({ id: 'id-only', title: 'UPI ID only', detail: 'No amount or note. The guest types the amount.', query: queryOf([['pa', pa], ['pn', pn]]) });
    }
    return list;
  }, [qr, payee, am, name, note, tr]);

  const onImage = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setReadError('');
    try {
      const text = await readQrImage(file);
      if (!text) {
        setReadError("This browser can't read QR images. Scan the QR with Google Lens, copy the text and paste it below.");
        return;
      }
      if (!parseUpiUri(text)) {
        setReadError(`That QR isn't a UPI payment QR. It says: ${text.slice(0, 80)}`);
        return;
      }
      setQrText(text);
    } catch {
      setReadError('Could not read that image. Try a sharper photo, or paste the QR text below.');
    }
  };

  const mark = (variant, app, outcome) => {
    const key = `${variant.id}|${app}`;
    const next = { ...results };
    if (next[key]?.outcome === outcome) delete next[key];
    else next[key] = { outcome, variant: variant.title, app: UPI_APP_TARGETS[app].label, at: new Date().toISOString() };
    setResults(next);
    saveResults(next);
  };

  const summary = () => {
    const lines = [
      `UPI link test · ${new Date().toLocaleString('en-IN')}`,
      `Phone: ${navigator.userAgent}`,
      `Payee: ${maskPayee(payee)} · ${qr ? `from QR · ${qr.merchant ? `merchant (mc ${qr.mc})` : 'personal (no merchant code)'}${qr.signed ? ' · signed' : ''}` : 'typed UPI ID'}`,
      `QR fields: ${qr ? qr.pairs.map(([k]) => k).join(', ') : 'none'}`,
      '',
      ...Object.values(results).map((r) => `${OUTCOMES[r.outcome].label.padEnd(12)} ${r.variant} · ${r.app}`),
    ];
    return lines.join('\n');
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summary());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // the summary below stays selectable
    }
  };

  const clear = () => {
    setResults({});
    saveResults({});
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-zinc-900 dark:text-white">
          <FlaskConical className="size-5" /> UPI link lab
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Open this page on a phone, pay ₹1 with each link, and mark what happened. It shows which UPI links the apps accept for this
          payee. Nothing is saved on the server.
        </p>
      </div>

      <section className={cn(card, 'space-y-4')}>
        <div>
          <p className="text-sm font-semibold text-zinc-900 dark:text-white">1. The restaurant's payment QR</p>
          <p className="mt-0.5 text-xs text-zinc-500">Best: a merchant QR from PhonePe Business, Paytm for Business, BharatPe or the bank.</p>
        </div>
        <label className={cn(secondaryBtn, 'cursor-pointer')}>
          <ImageUp className="size-4" /> Upload QR photo
          <input type="file" accept="image/*" className="sr-only" onChange={onImage} />
        </label>
        <Notice>{readError}</Notice>
        <textarea
          value={qrText}
          onChange={(e) => setQrText(e.target.value)}
          placeholder="…or paste the QR text: upi://pay?pa=…"
          rows={3}
          className={cn(inputClass, 'h-auto py-2 font-mono text-xs')}
        />
        {qrText.trim() && !qr && <Notice>That isn't a UPI pay link. It should start with upi://pay?pa=</Notice>}
        {qr && (
          <p className="rounded-xl bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
            {qr.name || 'No name'} · {qr.payee} ·{' '}
            <strong className={qr.merchant ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
              {qr.merchant ? `Merchant QR (code ${qr.mc})` : 'Personal UPI ID: links will likely be declined'}
            </strong>
            {qr.signed ? ' · signed' : ''}
            <br />
            Fields: {qr.pairs.map(([k]) => k).join(', ')}
          </p>
        )}
        {!qr && (
          <div className="grid gap-3 sm:grid-cols-2">
            <input value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="…or just a UPI ID: name@bank" className={inputClass} />
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Payee name" className={inputClass} />
          </div>
        )}
        <label className="block max-w-40 text-xs font-medium text-zinc-600 dark:text-zinc-400">
          Test amount (₹)
          <input value={amount} onChange={(e) => setAmount(e.target.value.trim())} inputMode="decimal" className={cn(inputClass, 'mt-1')} />
        </label>
      </section>

      {variants.length > 0 && (
        <section className={cn(card, 'space-y-4')}>
          <p className="text-sm font-semibold text-zinc-900 dark:text-white">2. Tap a link, try to pay, then mark what happened</p>
          {variants.map((v) => (
            <div key={v.id} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-700">
              <p className="text-sm font-semibold text-zinc-900 dark:text-white">{v.title}</p>
              <p className="text-xs text-zinc-500">{v.detail}</p>
              <div className="mt-2 space-y-2">
                {Object.keys(UPI_APP_TARGETS).map((app) => {
                  const result = results[`${v.id}|${app}`];
                  return (
                    <div key={app} className="flex flex-wrap items-center gap-2">
                      <a href={linkFor(app, v.query)} className={cn(primaryBtn, 'min-w-28')}>
                        {UPI_APP_TARGETS[app].label}
                      </a>
                      {Object.entries(OUTCOMES).map(([id, o]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => mark(v, app, id)}
                          className={cn(
                            'rounded-lg border px-2 py-1 text-[11px] font-semibold',
                            result?.outcome === id
                              ? 'border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900'
                              : 'border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300',
                          )}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                  );
                })}
              </div>
              <details className="mt-2">
                <summary className="cursor-pointer text-[11px] text-zinc-500">Show link</summary>
                <p className="mt-1 break-all font-mono text-[11px] text-zinc-600 dark:text-zinc-400">upi://pay?{v.query}</p>
              </details>
            </div>
          ))}
        </section>
      )}

      {Object.keys(results).length > 0 && (
        <section className={cn(card, 'space-y-3')}>
          <p className="text-sm font-semibold text-zinc-900 dark:text-white">3. Results</p>
          <ul className="space-y-1 text-xs">
            {Object.values(results).map((r) => (
              <li key={`${r.variant}|${r.app}`} className="flex items-center gap-2">
                {r.outcome === 'paid' ? <Check className="size-3.5 text-emerald-600" /> : <X className="size-3.5 text-rose-600" />}
                <span className={cn('w-20 font-semibold', OUTCOMES[r.outcome].tone)}>{OUTCOMES[r.outcome].label}</span>
                <span className="text-zinc-700 dark:text-zinc-300">
                  {r.variant} · {r.app}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={copy} className={primaryBtn}>
              <ClipboardCopy className="size-4" /> {copied ? 'Copied' : 'Copy results'}
            </button>
            <button type="button" onClick={clear} className={secondaryBtn}>
              <Trash2 className="size-4" /> Clear
            </button>
          </div>
          <p className="text-[11px] text-zinc-500">The copied results hide the UPI ID (only the bank part, like @ybl, is kept).</p>
        </section>
      )}
    </div>
  );
}

export default AdminUpiLabView;
