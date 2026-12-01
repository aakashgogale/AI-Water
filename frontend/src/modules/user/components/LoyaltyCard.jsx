import React, { useEffect, useState } from 'react';
import { Crown, Gift, Share2 } from 'lucide-react';
import { loyaltyApi } from '../services/userApiService';

/**
 * The guest's points at this restaurant (M8). The phone is verified by a one-time code first, so nobody can use
 * someone else's points. `compact`: the cart's "use points" row (calls onChange with the points to use).
 */
export function LoyaltyCard({ compact = false, phone: givenPhone = '', payablePaise = 0, onChange }) {
  const [me, setMe] = useState(null);
  const [phone, setPhone] = useState(givenPhone || loyaltyApi.verifiedPhone() || '');
  const [step, setStep] = useState(loyaltyApi.verifiedPhone() ? 'loading' : 'phone');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [use, setUse] = useState(false);
  const [friend, setFriend] = useState('');
  const [notice, setNotice] = useState('');

  const [available, setAvailable] = useState(null);
  useEffect(() => {
    loyaltyApi.program().then((p) => setAvailable(Boolean(p?.enabled)));
  }, []);

  const load = async () => {
    try {
      setMe(await loyaltyApi.me());
      setStep('ready');
    } catch {
      setStep('phone');
    }
  };
  useEffect(() => {
    if (step === 'loading') load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The cart: the most points this bill allows, and whether the guest chose to use them.
  // Same rule as the server (which checks it again): at most max_redeem_bp of the bill, at least min_redeem points.
  const pointValue = me?.point_value_paise || 0;
  const usable = me && payablePaise > 0 && pointValue ? Math.min(me.balance, Math.floor((payablePaise * me.max_redeem_bp) / 10000 / pointValue)) : 0;
  const allowed = usable >= (me?.min_redeem ?? Infinity) ? usable : 0;
  useEffect(() => {
    onChange?.(use && allowed ? allowed : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [use, allowed]);

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await loyaltyApi.sendCode(phone.replace(/\D/g, '').slice(-10));
      setDevCode(res.dev_code || '');
      setStep('code');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const verify = async () => {
    setBusy(true);
    setError('');
    try {
      await loyaltyApi.verify(phone.replace(/\D/g, '').slice(-10), code.trim());
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const addFriend = async () => {
    try {
      await loyaltyApi.useReferral(friend.trim().toUpperCase());
      setNotice('Linked: you both get points when your first order is paid.');
    } catch (e) {
      setNotice(e.message);
    }
  };

  const box = 'rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900';
  if (!available) return null; // no points programme here (or still checking)
  if (step !== 'ready') {
    if (compact && step === 'loading') return null;
    return (
      <div className={box}>
        <p className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-white"><Crown className="size-4 text-amber-500" /> Your points</p>
        <p className="mt-1 text-xs text-zinc-500">Earn points on every paid order here. Verify your number to see and use them.</p>
        {step === 'phone' ? (
          <div className="mt-3 flex gap-2">
            <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="10-digit mobile" className="min-w-0 flex-1 rounded-xl border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800" />
            <button type="button" disabled={busy || phone.replace(/\D/g, '').length < 10} onClick={send} className="rounded-xl bg-zinc-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900">Get code</button>
          </div>
        ) : step === 'code' ? (
          <div className="mt-3 flex gap-2">
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" maxLength={6} placeholder="6-digit code" className="min-w-0 flex-1 rounded-xl border border-zinc-200 px-3 py-2 text-sm tracking-widest dark:border-zinc-700 dark:bg-zinc-800" />
            <button type="button" disabled={busy || code.trim().length < 4} onClick={verify} className="rounded-xl bg-zinc-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900">Verify</button>
          </div>
        ) : null}
        {devCode && <p className="mt-2 text-xs text-amber-600">Test mode code: {devCode}</p>}
        {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}
      </div>
    );
  }

  if (compact) {
    const verified = loyaltyApi.verifiedPhone();
    if (!allowed || (verified && givenPhone && verified !== givenPhone)) return null; // points belong to the verified number
    return (
      <label className={`${box} flex items-center gap-3`}>
        <input type="checkbox" checked={use} onChange={(e) => setUse(e.target.checked)} className="size-4" />
        <span className="flex-1 text-sm text-zinc-800 dark:text-zinc-100">
          Use {allowed} points <span className="font-semibold">(₹{Math.round((allowed * pointValue) / 100)} off)</span>
          <span className="block text-xs text-zinc-500">You have {me.balance} points</span>
        </span>
      </label>
    );
  }

  const share = () => {
    const text = `Use my code ${me.referral_code} on your first order and we both get points!`;
    if (navigator.share) navigator.share({ text }).catch(() => {});
    else navigator.clipboard?.writeText(text);
  };
  return (
    <div className={box}>
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-white"><Crown className="size-4 text-amber-500" /> Your points</p>
        <p className="text-xl font-bold text-zinc-900 dark:text-white">{me.balance}</p>
      </div>
      <p className="text-xs text-zinc-500">
        Worth ₹{Math.round(me.value_paise / 100)} · {me.points_per_100} points per ₹100 spent
        {me.expiry_days ? ` · lapse after ${me.expiry_days} days without a visit` : ''}
      </p>
      <div className="mt-3 flex items-center justify-between rounded-xl bg-amber-50 px-3 py-2 text-sm dark:bg-amber-500/10">
        <span className="flex items-center gap-2"><Gift className="size-4 text-amber-600" /> Your code <span className="font-mono font-bold">{me.referral_code}</span></span>
        <button type="button" onClick={share} className="flex items-center gap-1 text-xs font-semibold text-amber-700"><Share2 className="size-3.5" /> Share</button>
      </div>
      <div className="mt-3 flex gap-2">
        <input value={friend} onChange={(e) => setFriend(e.target.value)} placeholder="Friend's code (first visit)" className="min-w-0 flex-1 rounded-xl border border-zinc-200 px-3 py-2 text-sm uppercase dark:border-zinc-700 dark:bg-zinc-800" />
        <button type="button" disabled={friend.trim().length < 4} onClick={addFriend} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm font-semibold disabled:opacity-50 dark:border-zinc-700">Add</button>
      </div>
      {notice && <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-300">{notice}</p>}
      {me.history?.length > 0 && (
        <ul className="mt-3 space-y-1 text-xs text-zinc-600 dark:text-zinc-300">
          {me.history.slice(0, 8).map((h, i) => (
            <li key={i} className="flex justify-between">
              <span>{{ earn: 'Earned', earn_reversal: 'Order cancelled', redeem: 'Used', redeem_reversal: 'Given back', referral: 'Referral reward', expire: 'Lapsed', adjust: 'Adjusted' }[h.kind] || h.kind}</span>
              <span className={h.points < 0 ? 'text-rose-600' : 'text-emerald-600'}>{h.points > 0 ? '+' : ''}{h.points}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default LoyaltyCard;
