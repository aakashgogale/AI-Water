import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, CalendarCheck, CalendarClock, Clock, Users } from 'lucide-react';
import { HelloTableLogo } from '@/shared/brand';
import { reservationsApi } from '../services/userApiService';

/**
 * Guest pages for reservations (M9), opened from a link on any phone:
 *   /book/:slug      pick a day, party and time, then name and mobile
 *   /booking/:token  see or cancel the booking
 *   /waitlist/:slug  join the restaurant's queue
 *   /waiting/:token  your place and estimated wait
 */

const TZ = 'Asia/Kolkata';
const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00+05:30`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA', { timeZone: TZ });
};
const timeOf = (at) => new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
const dayLabel = (iso) => new Date(`${iso}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ });
const whenOf = (at) => new Date(at).toLocaleString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: TZ });
const newRef = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const input = 'w-full rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-zinc-900';
const primary = 'w-full rounded-xl bg-zinc-900 px-4 py-3 text-sm font-semibold text-white disabled:opacity-40';

function Shell({ title, children }) {
  return (
    <div className="min-h-dvh bg-zinc-100 px-3 py-6 sm:py-10 flex justify-center items-start">
      <div className="w-full max-w-md">
        <div className="mb-4 flex justify-center"><HelloTableLogo /></div>
        <div className="rounded-3xl bg-white p-5 shadow-sm sm:p-6">
          {title && <h1 className="mb-4 text-lg font-bold text-zinc-900">{title}</h1>}
          {children}
        </div>
      </div>
    </div>
  );
}

function Problem({ title, text }) {
  return (
    <Shell>
      <div className="text-center">
        <AlertCircle className="mx-auto h-8 w-8 text-zinc-400" />
        <h1 className="mt-3 text-base font-bold text-zinc-900">{title}</h1>
        {text && <p className="mt-1 text-sm text-zinc-500">{text}</p>}
      </div>
    </Shell>
  );
}

const STATUS_TEXT = {
  requested: ['Waiting for the restaurant to accept', 'text-amber-600'],
  confirmed: ['Confirmed', 'text-emerald-600'],
  seated: ['You are seated. Enjoy!', 'text-emerald-600'],
  completed: ['Thanks for visiting', 'text-zinc-500'],
  cancelled: ['Cancelled', 'text-rose-600'],
  no_show: ['Missed', 'text-rose-600'],
};

// ------------------------------------------------------------------ book

export function BookTablePage() {
  const { slug } = useParams();
  const [info, setInfo] = useState(null);
  const [failed, setFailed] = useState(false);
  const [date, setDate] = useState(todayIST());
  const [party, setParty] = useState(2);
  const [slots, setSlots] = useState(null);
  const [time, setTime] = useState('');
  const [form, setForm] = useState({ name: '', phone: '', notes: '' });
  const [ref] = useState(newRef);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  useEffect(() => {
    reservationsApi.info(slug).then(setInfo).catch(() => setFailed(true));
  }, [slug]);
  useEffect(() => {
    if (!info?.enabled || !info.online) return;
    setSlots(null);
    setTime('');
    reservationsApi.slots(slug, date, party).then((r) => setSlots(r.slots)).catch(() => setSlots([]));
  }, [slug, date, party, info]);

  const days = useMemo(() => Array.from({ length: Math.min(14, info?.max_days_ahead || 14) }, (_, i) => addDays(todayIST(), i)), [info]);

  if (failed) return <Problem title="This booking link isn't valid" text="Check the link with the restaurant." />;
  if (!info) return <Shell><div className="h-40 animate-pulse rounded-xl bg-zinc-100" /></Shell>;
  if (!info.enabled || !info.online) return <Problem title={`${info.name || 'This restaurant'} takes bookings by phone`} text="Call the restaurant to book a table." />;
  if (done) {
    return (
      <Shell>
        <div className="text-center">
          <CalendarCheck className="mx-auto h-10 w-10 text-emerald-500" />
          <h1 className="mt-3 text-lg font-bold">{done.status === 'requested' ? 'Request sent' : 'Table booked'}</h1>
          <p className="mt-1 text-sm text-zinc-600">{info.name} · {whenOf(done.start_at)} · {done.party_size} guests</p>
          <p className="mt-1 text-xs text-zinc-500">Booking #{done.code}{done.status === 'requested' ? '. The restaurant will confirm on WhatsApp.' : '. We sent the details on WhatsApp.'}</p>
          <Link to={`/booking/${done.token}`} className="mt-5 inline-block rounded-xl border border-zinc-200 px-4 py-2 text-sm font-semibold">See or cancel the booking</Link>
        </div>
      </Shell>
    );
  }

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await reservationsApi.book({ cafe_slug: slug, client_ref: ref, name: form.name.trim(), phone: form.phone.trim(), party_size: party, start_at: time, notes: form.notes.trim() });
      setDone(res);
    } catch (e) {
      setError(e.message);
      if (e.status === 409) reservationsApi.slots(slug, date, party).then((r) => setSlots(r.slots)).catch(() => {});
    } finally {
      setBusy(false);
    }
  };
  const open = (slots || []).filter((s) => s.available);
  return (
    <Shell title={`Book a table at ${info.name}`}>
      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500"><Users className="size-3.5" /> Guests</p>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {Array.from({ length: info.max_party_online - info.min_party + 1 }, (_, i) => info.min_party + i).map((n) => (
          <button key={n} type="button" onClick={() => setParty(n)} className={`size-10 rounded-xl border text-sm font-semibold ${party === n ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200'}`}>{n}</button>
        ))}
      </div>
      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500"><CalendarClock className="size-3.5" /> Day</p>
      <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1">
        {days.map((d) => (
          <button key={d} type="button" onClick={() => setDate(d)} className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold ${date === d ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200'}`}>
            {d === todayIST() ? 'Today' : dayLabel(d)}
          </button>
        ))}
      </div>
      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500"><Clock className="size-3.5" /> Time</p>
      {slots === null ? <div className="mb-4 h-16 animate-pulse rounded-xl bg-zinc-100" /> : open.length === 0 ? (
        <p className="mb-4 rounded-xl bg-zinc-50 p-3 text-sm text-zinc-500">No tables free that day for {party}. Try another day.</p>
      ) : (
        <div className="mb-4 grid grid-cols-4 gap-1.5">
          {open.map((s) => (
            <button key={s.at} type="button" onClick={() => setTime(s.at)} className={`rounded-xl border py-2 text-xs font-semibold tabular-nums ${time === s.at ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200'}`}>{timeOf(s.at)}</button>
          ))}
        </div>
      )}
      {time && (
        <div className="space-y-2.5">
          <input className={input} placeholder="Your name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" />
          <input className={input} placeholder="10-digit mobile (WhatsApp)" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" />
          <input className={input} placeholder="Anything we should know? (optional)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} maxLength={300} />
          {error && <p className="text-sm text-rose-600">{error}</p>}
          <button type="button" className={primary} disabled={busy || !form.name.trim() || form.phone.replace(/\D/g, '').length < 10} onClick={submit}>
            {busy ? 'Booking…' : `Book for ${party} · ${dayLabel(date)} ${timeOf(time)}`}
          </button>
          <p className="text-center text-[11px] text-zinc-400">We'll send the booking on WhatsApp. Your number is used only for this booking.</p>
        </div>
      )}
    </Shell>
  );
}

// ------------------------------------------------------------------ manage

export function BookingManagePage() {
  const { token } = useParams();
  const [b, setB] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    reservationsApi.booking(token).then(setB).catch(() => setFailed(true));
  }, [token]);
  if (failed) return <Problem title="This booking link isn't valid" text="Ask the restaurant to send it again." />;
  if (!b) return <Shell><div className="h-32 animate-pulse rounded-xl bg-zinc-100" /></Shell>;
  const [label, tone] = STATUS_TEXT[b.status] || [b.status, 'text-zinc-500'];
  const cancel = async () => {
    if (!window.confirm('Cancel this booking?')) return;
    setBusy(true);
    try {
      const res = await reservationsApi.cancel(token);
      setB({ ...b, status: res.status });
    } catch (e) {
      window.alert(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell title={b.restaurant?.name || 'Your booking'}>
      <p className={`text-sm font-semibold ${tone}`}>{label}</p>
      <p className="mt-2 text-base font-bold text-zinc-900">{whenOf(b.start_at)}</p>
      <p className="text-sm text-zinc-600">{b.party_size} guests · {b.name} · #{b.code}</p>
      {b.notes && <p className="mt-1 text-xs italic text-zinc-500">“{b.notes}”</p>}
      {b.restaurant?.address && <p className="mt-3 text-xs text-zinc-500">{b.restaurant.address}</p>}
      {b.restaurant?.phone && <a href={`tel:${b.restaurant.phone}`} className="mt-1 block text-xs font-semibold text-zinc-700">Call {b.restaurant.phone}</a>}
      {['requested', 'confirmed'].includes(b.status) && (
        <button type="button" disabled={busy} onClick={cancel} className="mt-5 w-full rounded-xl border border-rose-200 px-4 py-2.5 text-sm font-semibold text-rose-600 disabled:opacity-50">Cancel booking</button>
      )}
      {b.restaurant?.slug && <Link to={`/book/${b.restaurant.slug}`} className="mt-3 block text-center text-xs font-semibold text-zinc-600">Make another booking</Link>}
    </Shell>
  );
}

// ------------------------------------------------------------------ waitlist

export function WaitlistJoinPage() {
  const { slug } = useParams();
  const [info, setInfo] = useState(null);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', party: 2 });
  const [ref] = useState(newRef);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [token, setToken] = useState(null);
  useEffect(() => {
    reservationsApi.info(slug).then(setInfo).catch(() => setFailed(true));
  }, [slug]);
  if (token) return <WaitlistStatus token={token} />;
  if (failed) return <Problem title="This link isn't valid" />;
  if (!info) return <Shell><div className="h-32 animate-pulse rounded-xl bg-zinc-100" /></Shell>;
  if (!info.enabled || !info.waitlist_online) return <Problem title="Ask at the door" text={`${info.name || 'The restaurant'} adds guests to the waitlist at the door.`} />;
  const join = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await reservationsApi.joinWaitlist({ cafe_slug: slug, client_ref: ref, name: form.name.trim(), phone: form.phone.trim(), party_size: form.party });
      setToken(res.token);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell title={`Join the waitlist at ${info.name}`}>
      <div className="space-y-2.5">
        <input className={input} placeholder="Your name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className={input} placeholder="10-digit mobile (WhatsApp)" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        <div className="flex flex-wrap gap-1.5">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button key={n} type="button" onClick={() => setForm({ ...form, party: n })} className={`size-10 rounded-xl border text-sm font-semibold ${form.party === n ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200'}`}>{n}</button>
          ))}
        </div>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <button type="button" className={primary} disabled={busy || !form.name.trim() || form.phone.replace(/\D/g, '').length < 10} onClick={join}>{busy ? 'Joining…' : 'Join the waitlist'}</button>
        <p className="text-center text-[11px] text-zinc-400">We'll message you on WhatsApp when your table is ready.</p>
      </div>
    </Shell>
  );
}

export function WaitlistStatusPage() {
  const { token } = useParams();
  return <WaitlistStatus token={token} />;
}

function WaitlistStatus({ token }) {
  const [s, setS] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => reservationsApi.waitStatus(token).then((r) => alive && setS(r)).catch(() => alive && setFailed(true));
    load();
    const id = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [token]);
  if (failed) return <Problem title="This waitlist link isn't valid" />;
  if (!s) return <Shell><div className="h-32 animate-pulse rounded-xl bg-zinc-100" /></Shell>;
  const leave = async () => {
    if (!window.confirm('Leave the waitlist?')) return;
    const r = await reservationsApi.leaveWaitlist(token).catch((e) => window.alert(e.message));
    if (r) setS({ ...s, status: r.status });
  };
  const text = {
    waiting: s.estimated_wait_minutes === 0 ? 'A table is about to be free' : s.estimated_wait_minutes == null ? 'The team will find you a table' : `About ${s.estimated_wait_minutes} minutes`,
    called: 'Your table is ready! Please come to the host.',
    seated: 'You are seated. Enjoy!',
    left: 'You left the waitlist',
    no_show: 'We called you but missed you. Ask at the door.',
  }[s.status];
  return (
    <Shell title={s.restaurant}>
      <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{s.name} · {s.party_size} guests</p>
      {s.status === 'waiting' && s.position && <p className="mt-3 text-4xl font-bold text-zinc-900">#{s.position}</p>}
      <p className={`mt-2 text-base font-semibold ${s.status === 'called' ? 'text-emerald-600' : 'text-zinc-800'}`}>{text}</p>
      {['waiting', 'called'].includes(s.status) && (
        <button type="button" onClick={leave} className="mt-5 w-full rounded-xl border border-zinc-200 px-4 py-2.5 text-sm font-semibold text-zinc-600">Leave the waitlist</button>
      )}
      <p className="mt-3 text-center text-[11px] text-zinc-400">This page updates by itself.</p>
    </Shell>
  );
}
