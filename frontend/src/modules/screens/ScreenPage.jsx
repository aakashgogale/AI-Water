import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { env } from '@/shared/config/env';
import { fetchPublicMenu, setActiveCafe, startPickupSession } from '@/modules/user/services/userApiService';
import { storage } from '@/shared/utils/storage';
import { SHARED_STORAGE_KEYS } from '@/shared/constants';
import { setKioskConfig } from '@/modules/user/components/KioskGuard';
import { RELOAD_AFTER_MS, activeSlot, minutesIST, retryDelay } from './screenLogic';

/**
 * /screen: a TV or tablet paired to a restaurant (M15). Unpaired, it shows a 6-digit code for the owner to type in
 * Screens. Paired, it keeps its own device token (never a staff login) and shows what the owner chose:
 * the token display, the menu board, the kiosk, or the table-button tester.
 */

const TOKEN_KEY = 'ht_screen_token';
const readToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
};
const saveToken = (t) => {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // private mode: the screen pairs again after a reload
  }
};

class DeviceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function call(path, { method = 'GET', body } = {}) {
  const headers = {};
  const token = readToken();
  if (token) headers['X-Screen-Token'] = token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(new URL(`${env.NEXT_PUBLIC_API_BASE_URL}${path}`, window.location.origin).toString(), {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new DeviceError(0, 'No connection. Trying again…');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = typeof data?.detail === 'string' ? data.detail : 'Something went wrong';
    throw new DeviceError(res.status, detail);
  }
  return data;
}

const rupees = (paise) => `₹${(Number(paise || 0) / 100).toFixed(paise % 100 ? 2 : 0)}`;
const newKey = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export default function ScreenPage() {
  const [token, setToken] = useState(readToken);
  const [screen, setScreen] = useState(() => cacheGet('me'));
  const [problem, setProblem] = useState('');

  const load = useCallback(async () => {
    try {
      const me = await call('/v1/device/screen');
      setScreen(me);
      cacheSet('me', me);
      setProblem('');
    } catch (e) {
      if (e.status === 0) {
        setProblem(''); // no network: keep showing the last screen; it reconnects by itself
      } else if (e.status === 401) {
        cacheSet('me', null);
        saveToken(null);
        setToken(null);
        setScreen(null);
      } else {
        setProblem(e.status === 402 ? 'Screens are not on this restaurant’s plan.' : e.message);
      }
    }
  }, []);

  useEffect(() => {
    if (!token) return undefined;
    load();
    const id = setInterval(load, 60_000); // settings changes and removal reach the screen within a minute
    return () => clearInterval(id);
  }, [token, load]);

  if (!token) return <Pairing onPaired={(t) => { saveToken(t); setToken(t); }} />;
  if (problem && !screen) return <Centered dark><p className="text-2xl font-semibold">{problem}</p></Centered>;
  if (!screen) return <Centered dark><p className="text-xl opacity-70">Loading…</p></Centered>;
  const props = { screen, cfg: screen.config, slug: screen.restaurant?.slug, name: screen.config.title || screen.restaurant?.name };
  return (
    <>
      {screen.kind === 'token_board' && <TokenBoard {...props} />}
      {screen.kind === 'menu_board' && <MenuBoard {...props} />}
      {screen.kind === 'kiosk' && screen.config.mode === 'diner_app' && <KioskLauncher {...props} />}
      {screen.kind === 'kiosk' && screen.config.mode !== 'diner_app' && <Kiosk {...props} />}
      {screen.kind === 'button_hub' && <ButtonHub {...props} />}
      {problem && <div className="fixed bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-4 py-1.5 text-sm text-white">{problem}</div>}
    </>
  );
}

function Centered({ children, dark }) {
  return <div className={`flex min-h-dvh flex-col items-center justify-center p-8 text-center ${dark ? 'bg-zinc-950 text-white' : 'bg-zinc-50 text-zinc-900'}`}>{children}</div>;
}

// ------------------------------------------------------------------ pairing

function Pairing({ onPaired }) {
  const [pairing, setPairing] = useState(null);
  const [error, setError] = useState('');
  const start = useCallback(async () => {
    try {
      setPairing(await call('/v1/public/screens/pairing', { method: 'POST' }));
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    start();
  }, [start]);
  useEffect(() => {
    if (!pairing) return undefined;
    const id = setInterval(async () => {
      try {
        const r = await call(`/v1/public/screens/pairing/${pairing.poll_token}`);
        if (r.paired) onPaired(r.device_token);
      } catch (e) {
        if (e.status === 404) start(); // the code expired: show a new one
      }
    }, 3000);
    return () => clearInterval(id);
  }, [pairing, onPaired, start]);
  return (
    <Centered dark>
      <p className="text-lg uppercase tracking-[0.3em] text-zinc-400">Pair this screen</p>
      <p className="mt-6 font-mono text-7xl font-bold tracking-[0.25em] sm:text-8xl">{pairing ? pairing.code : '······'}</p>
      <p className="mt-8 max-w-lg text-lg text-zinc-300">In your restaurant panel, open <b>Screens → Add screen</b> and type this code.</p>
      {error && <p className="mt-4 text-rose-400">{error}</p>}
    </Centered>
  );
}

// ------------------------------------------------------------------ staying alive without a network

const cacheGet = (key) => {
  try {
    return JSON.parse(localStorage.getItem(`ht_screen_cache:${key}`) || 'null');
  } catch {
    return null;
  }
};
const cacheSet = (key, value) => {
  try {
    localStorage.setItem(`ht_screen_cache:${key}`, JSON.stringify(value));
  } catch {
    // storage full or blocked: the screen still works, it just can't show the last state after a reload
  }
};

/**
 * Polls `fetcher` every `everyMs`, keeping the last good answer (also across reloads) when the network drops,
 * backing off 2 s → 1 min while it is down, retrying at once when the browser says it is back, and reloading the
 * page after a long outage (the app may have been updated meanwhile). Returns [data, 'ok' | 'reconnecting'].
 */
function useLive(key, fetcher, everyMs) {
  const [data, setData] = useState(() => cacheGet(key));
  const [status, setStatus] = useState('ok');
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;
  useEffect(() => {
    if (!key) return undefined;
    let alive = true;
    let timer;
    let failures = 0;
    let downSince = null;
    const tick = async () => {
      clearTimeout(timer);
      try {
        const value = await fetchRef.current();
        if (!alive) return;
        if (downSince && Date.now() - downSince > RELOAD_AFTER_MS) {
          window.location.reload();
          return;
        }
        failures = 0;
        downSince = null;
        setData(value);
        cacheSet(key, value);
        setStatus('ok');
        timer = setTimeout(tick, everyMs);
      } catch {
        if (!alive) return;
        failures += 1;
        downSince = downSince || Date.now();
        setStatus('reconnecting');
        timer = setTimeout(tick, retryDelay(failures));
      }
    };
    tick();
    const onOnline = () => tick();
    window.addEventListener('online', onOnline);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener('online', onOnline);
    };
  }, [key, everyMs]);
  return [data, status];
}

function StatusDot({ status, dark = true }) {
  if (status === 'ok') return null;
  return (
    <div className={`fixed bottom-3 right-3 z-50 flex items-center gap-2 rounded-full px-3 py-1.5 text-sm ${dark ? 'bg-black/70 text-white' : 'bg-white/90 text-zinc-800 shadow'}`}>
      <span className="size-2 animate-pulse rounded-full bg-amber-400" /> Reconnecting…
    </div>
  );
}

// ------------------------------------------------------------------ token display

function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.25);
      g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + i * 0.25 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.25 + 0.4);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.25);
      o.stop(ctx.currentTime + i * 0.25 + 0.45);
    });
  } catch {
    // no audio on this device
  }
}

function TokenBoard({ cfg, name }) {
  const [board, status] = useLive('tokens', () => call('/v1/device/tokens'), 4000);
  const [soundOn, setSoundOn] = useState(false);
  const seen = useRef(null);
  const [fresh, setFresh] = useState([]);
  const ready = board?.ready ?? [];
  useEffect(() => {
    const before = seen.current;
    const added = before ? ready.filter((t) => !before.has(t)) : [];
    seen.current = new Set(ready);
    if (added.length) {
      setFresh(added);
      if (cfg.chime && soundOn) chime();
      const id = setTimeout(() => setFresh([]), 8000);
      return () => clearTimeout(id);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready.join(',')]);
  return (
    <div className="flex min-h-dvh flex-col bg-zinc-950 text-white" onClick={() => setSoundOn(true)}>
      <header className="flex items-center justify-between px-10 py-6">
        <h1 className="text-3xl font-bold">{name}</h1>
        {cfg.chime && !soundOn && <p className="rounded-full bg-white/10 px-4 py-1.5 text-sm">Tap once to turn the chime on</p>}
      </header>
      <div className="grid flex-1 grid-cols-2 gap-6 px-10 pb-10">
        <section className="rounded-3xl bg-white/5 p-8">
          <h2 className="mb-6 text-3xl font-semibold text-amber-300">Preparing</h2>
          <div className="flex flex-wrap gap-4">
            {(board?.preparing ?? []).map((t) => <span key={t} className="min-w-[5.5rem] rounded-2xl bg-white/10 px-5 py-3 text-center text-5xl font-bold tabular-nums">{t}</span>)}
          </div>
        </section>
        <section className="rounded-3xl bg-emerald-500/10 p-8">
          <h2 className="mb-6 text-3xl font-semibold text-emerald-300">Ready · please collect</h2>
          <div className="flex flex-wrap gap-4">
            {ready.map((t) => (
              <span key={t} className={`min-w-[6.5rem] rounded-2xl px-6 py-4 text-center text-6xl font-extrabold tabular-nums ${fresh.includes(t) ? 'animate-pulse bg-emerald-400 text-zinc-950' : 'bg-emerald-500/20 text-emerald-100'}`}>{t}</span>
            ))}
          </div>
        </section>
      </div>
      <StatusDot status={status} />
    </div>
  );
}

// ------------------------------------------------------------------ menu board

function useMenu(slug, everyMs) {
  return useLive(slug ? `menu:${slug}` : '', () => fetchPublicMenu(slug), everyMs);
}

const PER_PAGE = 16;

/** Chunks sections into pages of about PER_PAGE dishes. */
function paginate(sections) {
  const out = [];
  let current = [];
  let count = 0;
  sections.forEach((s) => {
    for (let i = 0; i < s.items.length; i += PER_PAGE) {
      const chunk = { label: s.label, items: s.items.slice(i, i + PER_PAGE) };
      if (count + chunk.items.length > PER_PAGE && current.length) {
        out.push({ kind: 'menu', sections: current });
        current = [];
        count = 0;
      }
      current.push(chunk);
      count += chunk.items.length;
    }
  });
  if (current.length) out.push({ kind: 'menu', sections: current });
  return out;
}

function MenuBoard({ cfg, slug, name }) {
  const [menu, status] = useMenu(slug, 60_000); // prices, sold-out dishes and time-slot sections follow the menu within a minute
  const [page, setPage] = useState(0);
  const [clock, setClock] = useState(() => minutesIST());
  useEffect(() => {
    const id = setInterval(() => setClock(minutesIST()), 60_000);
    return () => clearInterval(id);
  }, []);
  const slot = activeSlot(cfg.slots, clock);
  const pages = useMemo(() => {
    if (!menu) return [];
    const wanted = new Set(((slot ? slot.categories : cfg.categories) || []).map((c) => c.toLowerCase()));
    const sections = menu.categories
      .filter((c) => !wanted.size || wanted.has(c.label.toLowerCase()))
      .map((c) => ({ label: c.label, items: menu.items.filter((i) => i.category.toLowerCase() === c.label.toLowerCase() && !i.isCombo) }))
      .filter((s) => s.items.length);
    const out = paginate(sections);
    const combos = menu.items.filter((i) => i.isCombo);
    if (cfg.combos && combos.length) out.push({ kind: 'combos', items: combos.slice(0, 8) });
    if (cfg.offers && (menu.deals ?? []).length) out.push({ kind: 'offers', deals: menu.deals.slice(0, 6) });
    return out;
  }, [menu, cfg.categories, cfg.combos, cfg.offers, slot]);
  useEffect(() => {
    if (pages.length < 2) return undefined;
    const id = setInterval(() => setPage((p) => (p + 1) % pages.length), cfg.rotate_seconds * 1000);
    return () => clearInterval(id);
  }, [pages.length, cfg.rotate_seconds]);
  const dark = cfg.theme !== 'light';
  const shown = pages[page % Math.max(1, pages.length)];
  const accent = dark ? 'text-amber-300' : 'text-amber-700';
  return (
    <div className={`min-h-dvh px-10 py-8 ${dark ? 'bg-zinc-950 text-white' : 'bg-amber-50 text-zinc-900'}`}>
      <header className="mb-6 flex items-end justify-between">
        <h1 className="text-4xl font-bold">{name || 'Menu'}{slot && <span className="ml-4 text-xl font-normal opacity-60">{slot.categories.join(' · ')}</span>}</h1>
        {pages.length > 1 && <p className="text-lg opacity-60">{(page % pages.length) + 1} / {pages.length}</p>}
      </header>
      {!menu ? <p className="text-2xl opacity-60">Loading the menu…</p> : !shown ? null : shown.kind === 'offers' ? (
        <section>
          <h2 className={`mb-6 text-4xl font-bold ${accent}`}>Today’s offers</h2>
          <div className="grid grid-cols-2 gap-6">
            {shown.deals.map((d, i) => (
              <div key={d.code || i} className={`rounded-3xl p-8 ${dark ? 'bg-white/10' : 'bg-white shadow'}`}>
                <p className="text-3xl font-bold">{d.title || d.description || d.code}</p>
                {d.code && <p className="mt-3 text-xl opacity-70">Use code <span className="font-mono font-bold">{d.code}</span></p>}
              </div>
            ))}
          </div>
        </section>
      ) : shown.kind === 'combos' ? (
        <section>
          <h2 className={`mb-6 text-4xl font-bold ${accent}`}>Combos</h2>
          <div className="grid grid-cols-2 gap-6">
            {shown.items.map((i) => (
              <div key={i.id} className={`flex items-center gap-5 rounded-3xl p-6 ${dark ? 'bg-white/10' : 'bg-white shadow'}`}>
                {cfg.show_images && i.imageUrl && <img src={i.imageUrl} alt="" className="size-24 rounded-2xl object-cover" />}
                <span className="flex-1">
                  <span className="block text-2xl font-semibold">{i.name}</span>
                  {i.originalPrice && <span className="text-lg line-through opacity-50">₹{i.originalPrice}</span>}
                </span>
                <span className="text-3xl font-bold tabular-nums">₹{i.price}</span>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <div className="columns-2 gap-10">
          {shown.sections.map((section) => (
            <section key={`${section.label}-${section.items[0]?.id}`} className="mb-8 break-inside-avoid">
              <h2 className={`mb-3 border-b pb-2 text-2xl font-semibold ${dark ? 'border-white/20' : 'border-zinc-300'} ${accent}`}>{section.label}</h2>
              <ul className="space-y-3">
                {section.items.map((i) => (
                  <li key={i.id} className="flex items-center gap-4">
                    {cfg.show_images && i.imageUrl && <img src={i.imageUrl} alt="" className="size-16 shrink-0 rounded-xl object-cover" />}
                    <span className={`size-3 shrink-0 rounded-sm border-2 ${i.foodType === 'veg' ? 'border-emerald-500' : 'border-rose-500'}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xl font-medium">{i.name}</span>
                      {cfg.show_descriptions && i.description && <span className="block truncate text-sm opacity-60">{i.description}</span>}
                    </span>
                    <span className="text-xl font-semibold tabular-nums">{i.variants.length ? i.variants.map((v) => `₹${v.price}`).join(' / ') : `₹${i.price}`}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      <StatusDot status={status} dark={dark} />
    </div>
  );
}

// ------------------------------------------------------------------ kiosk

function Kiosk({ cfg, slug, name }) {
  const [menu, netStatus] = useMenu(slug, 120_000);
  const [cat, setCat] = useState(null);
  const [cart, setCart] = useState([]);
  const [picking, setPicking] = useState(null);
  const [step, setStep] = useState('menu'); // menu | checkout | done
  const [details, setDetails] = useState({ name: '', phone: '', pay: cfg.pay_counter ? 'counter' : 'upi' });
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const [qr, setQr] = useState('');
  const keyRef = useRef(newKey());
  const lastTouch = useRef(Date.now());

  const reset = useCallback(() => {
    setCart([]);
    setStep('menu');
    setDetails({ name: '', phone: '', pay: cfg.pay_counter ? 'counter' : 'upi' });
    setQuote(null);
    setDone(null);
    setQr('');
    setError('');
    setPicking(null);
    keyRef.current = newKey();
  }, [cfg.pay_counter]);

  // Back to the start when nobody touches it for a while (and a while after the token is shown).
  useEffect(() => {
    const touch = () => { lastTouch.current = Date.now(); };
    window.addEventListener('pointerdown', touch);
    const id = setInterval(() => {
      const idle = (Date.now() - lastTouch.current) / 1000;
      if ((step === 'done' && idle > 25) || ((cart.length || step !== 'menu') && idle > cfg.idle_seconds)) reset();
    }, 2000);
    return () => {
      window.removeEventListener('pointerdown', touch);
      clearInterval(id);
    };
  }, [step, cart.length, cfg.idle_seconds, reset]);

  const lines = cart.map((c) => ({ id: c.item.id, variant_id: c.variant?.id || undefined, add_on_ids: c.addOns.map((a) => a.id), quantity: c.qty }));
  useEffect(() => {
    if (!cart.length) {
      setQuote(null);
      return;
    }
    let alive = true;
    call('/v1/device/kiosk/quote', { method: 'POST', body: { items: lines } }).then((q) => alive && setQuote(q)).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(lines)]);

  if (!menu) return <Centered><p className="text-xl opacity-60">Loading the menu…</p></Centered>;
  const categories = menu.categories.filter((c) => menu.items.some((i) => i.category.toLowerCase() === c.label.toLowerCase()));
  const active = cat || categories[0]?.label;
  const dishes = menu.items.filter((i) => i.category.toLowerCase() === String(active).toLowerCase());
  const unitPrice = (c) => (c.variant ? c.variant.price : c.item.price) + c.addOns.reduce((s, a) => s + a.price, 0);
  const count = cart.reduce((s, c) => s + c.qty, 0);

  const add = (item, variant = null, addOns = []) => {
    const key = `${item.id}|${variant?.id || ''}|${addOns.map((a) => a.id).sort().join(',')}`;
    setCart((prev) => {
      const found = prev.find((c) => c.key === key);
      return found ? prev.map((c) => (c.key === key ? { ...c, qty: Math.min(20, c.qty + 1) } : c)) : [...prev, { key, item, variant, addOns, qty: 1 }];
    });
  };
  const change = (key, d) => setCart((prev) => prev.map((c) => (c.key === key ? { ...c, qty: c.qty + d } : c)).filter((c) => c.qty > 0));

  const place = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await call('/v1/device/kiosk/orders', {
        method: 'POST',
        body: { items: lines, idempotency_key: keyRef.current, customer_name: details.name.trim() || undefined, customer_phone: details.phone.trim() || undefined, pay: details.pay },
      });
      setDone(res);
      setStep('done');
      if (res.upi?.link) QRCode.toDataURL(res.upi.link, { width: 320, margin: 1 }).then(setQr).catch(() => {});
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (step === 'done' && done) {
    return (
      <Centered>
        <p className="text-2xl text-zinc-500">Your token</p>
        <p className="my-4 text-[9rem] font-extrabold leading-none tabular-nums">{done.token_no}</p>
        <p className="text-xl">{rupees(done.total_paise)} · {done.pay === 'upi' ? 'Pay by UPI now, then show this at the counter' : 'Please pay at the counter'}</p>
        {qr && <img src={qr} alt="UPI payment QR" className="mt-6 size-64 rounded-2xl border" />}
        {done.upi && <p className="mt-2 text-sm text-zinc-500">{done.upi.upi_id}</p>}
        <p className="mt-6 text-zinc-500">We’ll call your number when it’s ready.</p>
        <button type="button" onClick={reset} className="mt-8 rounded-2xl bg-zinc-900 px-8 py-4 text-xl font-semibold text-white">New order</button>
      </Centered>
    );
  }

  return (
    <div className="flex h-dvh flex-col bg-zinc-50 text-zinc-900 select-none">
      <header className="flex items-center justify-between bg-white px-6 py-4 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold">{name}</h1>
          <p className="text-sm text-zinc-500">{cfg.welcome || 'Order here, collect at the counter'}</p>
        </div>
        {step === 'checkout' && <button type="button" onClick={() => setStep('menu')} className="rounded-xl border px-4 py-2 text-lg">Back to menu</button>}
      </header>
      {step === 'menu' ? (
        <div className="flex min-h-0 flex-1">
          <nav className="w-48 shrink-0 overflow-y-auto border-r bg-white">
            {categories.map((c) => (
              <button key={c.id} type="button" onClick={() => setCat(c.label)} className={`block w-full px-4 py-4 text-left text-lg ${active === c.label ? 'bg-zinc-900 font-semibold text-white' : ''}`}>{c.label}</button>
            ))}
          </nav>
          <main className="grid flex-1 auto-rows-min grid-cols-2 gap-4 overflow-y-auto p-5 lg:grid-cols-3">
            {dishes.map((i) => (
              <button key={i.id} type="button" disabled={i.isCombo}
                onClick={() => (i.variants.length || i.addOns.length ? setPicking({ item: i, variant: i.variants[0] || null, addOns: [] }) : add(i))}
                className="overflow-hidden rounded-2xl bg-white text-left shadow-sm disabled:opacity-50">
                {i.imageUrl && <img src={i.imageUrl} alt="" className="h-32 w-full object-cover" />}
                <span className="block p-4">
                  <span className="block text-lg font-semibold leading-tight">{i.name}</span>
                  <span className="mt-1 block text-lg tabular-nums text-zinc-600">{i.isCombo ? 'Order at the counter' : `₹${i.variants[0]?.price ?? i.price}`}</span>
                </span>
              </button>
            ))}
          </main>
          <aside className="flex w-80 shrink-0 flex-col border-l bg-white">
            <p className="px-5 pt-5 text-lg font-semibold">Your order</p>
            <ul className="min-h-0 flex-1 overflow-y-auto px-5">
              {cart.map((c) => (
                <li key={c.key} className="flex items-center gap-2 border-b py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{c.item.name}</span>
                    <span className="block text-xs text-zinc-500">{[c.variant?.name, ...c.addOns.map((a) => a.name)].filter(Boolean).join(', ')}</span>
                  </span>
                  <button type="button" className="size-9 rounded-lg border text-xl" onClick={() => change(c.key, -1)}>−</button>
                  <span className="w-6 text-center tabular-nums">{c.qty}</span>
                  <button type="button" className="size-9 rounded-lg border text-xl" onClick={() => change(c.key, 1)}>+</button>
                </li>
              ))}
            </ul>
            <div className="border-t p-5">
              <p className="mb-3 flex justify-between text-lg"><span>Total</span><span className="font-bold tabular-nums">{quote ? rupees(quote.total_paise) : `₹${cart.reduce((s, c) => s + unitPrice(c) * c.qty, 0)}`}</span></p>
              <button type="button" disabled={!count} onClick={() => setStep('checkout')} className="w-full rounded-2xl bg-zinc-900 py-4 text-xl font-semibold text-white disabled:opacity-40">
                {count ? `Checkout (${count})` : 'Tap a dish to add'}
              </button>
            </div>
          </aside>
        </div>
      ) : (
        <div className="mx-auto w-full max-w-xl flex-1 overflow-y-auto p-6">
          <div className="space-y-1 rounded-2xl bg-white p-5 text-lg shadow-sm">
            {(quote?.lines || []).map((l, idx) => (
              <p key={idx} className="flex justify-between"><span>{l.quantity} × {l.name}</span><span className="tabular-nums">{rupees(l.line_total_paise)}</span></p>
            ))}
            {quote && quote.tax_paise > 0 && <p className="flex justify-between text-base text-zinc-500"><span>GST</span><span>{rupees(quote.tax_paise)}</span></p>}
            {quote && <p className="flex justify-between border-t pt-2 font-bold"><span>Total</span><span>{rupees(quote.total_paise)}</span></p>}
          </div>
          <div className="mt-5 space-y-3">
            <input className="w-full rounded-2xl border px-4 py-4 text-lg" placeholder="Your name (optional)" value={details.name} onChange={(e) => setDetails({ ...details, name: e.target.value })} />
            {cfg.ask_phone && <input className="w-full rounded-2xl border px-4 py-4 text-lg" inputMode="tel" placeholder="Mobile (optional)" value={details.phone} onChange={(e) => setDetails({ ...details, phone: e.target.value })} />}
            <div className="grid grid-cols-2 gap-3">
              {cfg.pay_counter && <button type="button" onClick={() => setDetails({ ...details, pay: 'counter' })} className={`rounded-2xl border py-4 text-lg font-semibold ${details.pay === 'counter' ? 'border-zinc-900 bg-zinc-900 text-white' : 'bg-white'}`}>Pay at counter</button>}
              {cfg.pay_upi && <button type="button" onClick={() => setDetails({ ...details, pay: 'upi' })} className={`rounded-2xl border py-4 text-lg font-semibold ${details.pay === 'upi' ? 'border-zinc-900 bg-zinc-900 text-white' : 'bg-white'}`}>Pay by UPI</button>}
            </div>
            {error && <p className="text-lg text-rose-600">{error}</p>}
            {netStatus !== 'ok' && <p className="text-lg text-amber-700">Waiting for the internet. Orders can’t be placed for a moment.</p>}
            <button type="button" disabled={busy || !quote || netStatus !== 'ok'} onClick={place} className="w-full rounded-2xl bg-emerald-600 py-5 text-2xl font-bold text-white disabled:opacity-40">
              {busy ? 'Placing…' : `Place order${quote ? ` · ${rupees(quote.total_paise)}` : ''}`}
            </button>
          </div>
        </div>
      )}
      {picking && (
        <div className="fixed inset-0 z-10 flex items-end justify-center bg-black/40 sm:items-center" onClick={() => setPicking(null)}>
          <div className="w-full max-w-lg rounded-t-3xl bg-white p-6 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <p className="text-2xl font-bold">{picking.item.name}</p>
            {picking.item.variants.length > 0 && (
              <div className="mt-4 grid grid-cols-2 gap-2">
                {picking.item.variants.map((v) => (
                  <button key={v.id} type="button" onClick={() => setPicking({ ...picking, variant: v })}
                    className={`rounded-xl border py-3 text-lg ${picking.variant?.id === v.id ? 'border-zinc-900 bg-zinc-900 text-white' : ''}`}>{v.name} · ₹{v.price}</button>
                ))}
              </div>
            )}
            {picking.item.addOns.length > 0 && (
              <div className="mt-4 space-y-2">
                {picking.item.addOns.map((a) => {
                  const on = picking.addOns.some((x) => x.id === a.id);
                  return (
                    <button key={a.id} type="button" onClick={() => setPicking({ ...picking, addOns: on ? picking.addOns.filter((x) => x.id !== a.id) : [...picking.addOns, a] })}
                      className={`flex w-full justify-between rounded-xl border px-4 py-3 text-lg ${on ? 'border-zinc-900 bg-zinc-100' : ''}`}><span>{a.name}</span><span>+₹{a.price}</span></button>
                  );
                })}
              </div>
            )}
            <button type="button" onClick={() => { add(picking.item, picking.variant, picking.addOns); setPicking(null); }} className="mt-5 w-full rounded-2xl bg-zinc-900 py-4 text-xl font-semibold text-white">Add</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ table-button tester (mock adapter)

function ButtonHub({ screen, cfg }) {
  const [button, setButton] = useState('');
  const [log, setLog] = useState([]);
  const send = async (b, action) => {
    try {
      const r = await call(`/v1/device/buttons/${cfg.adapter || 'mock'}/events`, { method: 'POST', body: { events: [{ button: b, action }] } });
      const res = r.results[0];
      setLog((l) => [`${b} ${action}: ${res.result === 'called' ? `request for table ${res.table}` : res.result === 'unknown' ? 'new button, assign it in Screens' : res.result}`, ...l].slice(0, 12));
    } catch (e) {
      setLog((l) => [`${b} ${action}: ${e.message}`, ...l].slice(0, 12));
    }
  };
  const mapped = Object.entries(cfg.buttons || {});
  return (
    <div className="min-h-dvh bg-zinc-50 p-6 text-zinc-900">
      <h1 className="text-2xl font-bold">{screen.name}: table buttons (test)</h1>
      <p className="text-sm text-zinc-500">Real button hubs send the same presses. A new button shows in Screens to assign to a table.</p>
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {mapped.map(([b, spec]) => (
          <div key={b} className="rounded-2xl bg-white p-4 shadow-sm">
            <p className="font-semibold">{b} · Table {spec.table}</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {['call', 'water', 'bill'].map((a) => <button key={a} type="button" onClick={() => send(b, a)} className="rounded-xl border py-3 capitalize">{a}</button>)}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-5 flex max-w-md gap-2">
        <input className="flex-1 rounded-xl border px-3 py-2" placeholder="New button id (e.g. B12)" value={button} onChange={(e) => setButton(e.target.value)} />
        <button type="button" disabled={!button.trim()} onClick={() => send(button.trim(), 'call')} className="rounded-xl bg-zinc-900 px-4 py-2 font-semibold text-white disabled:opacity-40">Press</button>
      </div>
      <ul className="mt-5 space-y-1 text-sm text-zinc-600">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
    </div>
  );
}

// ------------------------------------------------------------------ kiosk running the diner app

/** Opens a fresh pickup session and hands the tablet to the diner app, locked (see KioskGuard). */
function KioskLauncher({ cfg }) {
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    const go = async () => {
      try {
        const s = await call('/v1/device/kiosk/session', { method: 'POST' });
        if (!alive) return;
        setActiveCafe(s.cafe_slug);
        startPickupSession(s.cafe_slug, s, 'kiosk');
        const prev = storage.get(SHARED_STORAGE_KEYS.USER_SESSION, {}) || {};
        storage.set(SHARED_STORAGE_KEYS.USER_SESSION, { ...prev, cafeId: s.cafe_slug, cafeName: s.cafe_name, tableNumber: '', isTableVerified: true, guestName: '', phone: '' });
        setKioskConfig({ idle_seconds: cfg.idle_seconds, exit_pin: cfg.exit_pin || '' });
        window.location.assign('/user/home');
      } catch (e) {
        if (alive) setError(e.message);
        setTimeout(() => alive && go(), retryDelay(2)); // no network: keep trying
      }
    };
    go();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Centered><p className="text-2xl font-semibold">{cfg.welcome || 'Welcome! Getting the menu ready…'}</p>{error && <p className="mt-3 text-zinc-500">{error}</p>}</Centered>;
}
