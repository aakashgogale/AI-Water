import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { env } from '@/shared/config/env';
import { fetchPublicMenu, setActiveCafe, startPickupSession } from '@/modules/user/services/userApiService';
import { storage } from '@/shared/utils/storage';
import { SHARED_STORAGE_KEYS } from '@/shared/constants';

/**
 * /s/:slug: the restaurant's own website (add-on 7), made from its menu and storefront design with no setup.
 * Home, menu, about, hours, map, reviews, book a table, and "Order now" (pickup, zero commission): that opens the
 * diner app with a pickup session, so it is the same cart and checkout as the QR menu, and the order reaches the
 * POS, kitchen and online-orders inbox as a parcel with a token.
 */
async function call(path, method = 'GET', body) {
  const res = await fetch(new URL(`${env.NEXT_PUBLIC_API_BASE_URL}${path}`, window.location.origin).toString(), {
    method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : 'Something went wrong');
  return data;
}

const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function setMeta(name, content, attr = 'name') {
  if (!content) return;
  let tag = document.head.querySelector(`meta[${attr}="${name}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attr, name);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

/** SEO basics: title, description, Open Graph and schema.org Restaurant data. */
function useSeo(site) {
  useEffect(() => {
    if (!site) return undefined;
    const desc = site.tagline || site.about || `Order online from ${site.name}`;
    document.title = `${site.name}${site.tagline ? ` | ${site.tagline}` : ''}`;
    setMeta('description', desc.slice(0, 160));
    setMeta('og:title', site.name, 'property');
    setMeta('og:description', desc.slice(0, 200), 'property');
    setMeta('og:image', site.cover_url || site.logo_url, 'property');
    const ld = document.createElement('script');
    ld.type = 'application/ld+json';
    ld.text = JSON.stringify({
      '@context': 'https://schema.org', '@type': 'Restaurant', name: site.name, description: desc,
      address: site.address || undefined, telephone: site.phone || undefined, image: site.cover_url || site.logo_url || undefined,
      url: window.location.href,
      ...(site.rating?.count ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: site.rating.average, reviewCount: site.rating.count } } : {}),
    });
    document.head.appendChild(ld);
    return () => ld.remove();
  }, [site]);
}

export default function SitePage() {
  const { slug } = useParams();
  const [site, setSite] = useState(null);
  const [menu, setMenu] = useState(null);
  const [error, setError] = useState('');
  const [cat, setCat] = useState('');
  const [starting, setStarting] = useState(false);
  const [deliver, setDeliver] = useState(null); // {address, landmark, lat, lng} while the guest fills it in
  useSeo(site);

  useEffect(() => {
    call(`/v1/public/site/${encodeURIComponent(slug)}`).then(setSite).catch((e) => setError(e.message));
    fetchPublicMenu(slug).then(setMenu).catch(() => setMenu({ items: [], categories: [] }));
  }, [slug]);

  const shown = useMemo(() => (menu?.items || []).filter((i) => !cat || i.category === cat), [menu, cat]);

  const orderNow = async (mode = 'pickup') => {
    setStarting(true);
    try {
      const body = mode === 'delivery' ? { mode, ...deliver } : { mode };
      const s = await call(`/v1/public/site/${encodeURIComponent(slug)}/order-session`, 'POST', body);
      setActiveCafe(s.cafe_slug);
      startPickupSession(s.cafe_slug, s, 'website');
      const prev = storage.get(SHARED_STORAGE_KEYS.USER_SESSION, {}) || {};
      storage.set(SHARED_STORAGE_KEYS.USER_SESSION, { ...prev, cafeId: s.cafe_slug, cafeName: s.cafe_name, tableNumber: '', isTableVerified: true });
      window.location.assign('/user/home');
    } catch (e) {
      window.alert(e.message);
      setStarting(false);
    }
  };

  const locate = () => navigator.geolocation?.getCurrentPosition(
    (p) => setDeliver((d) => ({ ...d, lat: p.coords.latitude, lng: p.coords.longitude })),
    () => window.alert('Allow location access so we can check you are within our delivery area.'),
    { enableHighAccuracy: true, timeout: 15000 },
  );

  if (error && !site) return <div className="flex min-h-dvh items-center justify-center p-6 text-center text-zinc-600">{error}</div>;
  if (!site) return <div className="p-6 text-zinc-500">Loading…</div>;
  const open = site.ordering?.open !== false;
  const rows = (site.hours || []).map((h) => [h.day, h.time]);

  return (
    <div className="min-h-dvh bg-zinc-50 text-zinc-900">
      {site.announcement && <div className="bg-zinc-900 px-4 py-2 text-center text-sm text-white">{site.announcement}</div>}

      {/* Home */}
      <header className="relative">
        {site.cover_url ? (
          <img src={site.cover_url} alt="" className="h-56 w-full object-cover sm:h-80" />
        ) : (
          <div className="h-40 w-full bg-gradient-to-br from-amber-200 to-rose-200 sm:h-56" />
        )}
        <div className="mx-auto -mt-12 max-w-4xl px-4">
          <div className="flex items-end gap-4 rounded-2xl bg-white p-4 shadow-sm">
            {site.logo_url && <img src={site.logo_url} alt={`${site.name} logo`} className="h-16 w-16 rounded-xl object-cover" />}
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold">{site.name}</h1>
              {site.tagline && <p className="text-zinc-600">{site.tagline}</p>}
              {site.rating?.count > 0 && <p className="mt-1 text-sm text-zinc-600">★ {site.rating.average} · {site.rating.count} reviews</p>}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {site.order_online && (
              <button onClick={() => orderNow('pickup')} disabled={starting || !open}
                className="rounded-xl bg-zinc-900 px-5 py-3 font-semibold text-white disabled:opacity-50">
                {starting ? 'Opening…' : open ? 'Order now · pickup' : 'Ordering closed'}
              </button>
            )}
            {site.order_online && site.delivery && open && (
              <button onClick={() => setDeliver((d) => d || { address: '', landmark: '', lat: null, lng: null })}
                className="rounded-xl border border-zinc-900 bg-white px-5 py-3 font-semibold">
                Delivery · {rupees(site.delivery.fee_paise / 100)}
              </button>
            )}
            {site.book_table && <a href={`/book/${site.slug}`} className="rounded-xl border border-zinc-300 bg-white px-5 py-3 font-semibold">Book a table</a>}
            {site.phone && <a href={`tel:${site.phone}`} className="rounded-xl border border-zinc-300 bg-white px-5 py-3 font-semibold">Call</a>}
            {site.map_url && <a href={site.map_url} target="_blank" rel="noreferrer" className="rounded-xl border border-zinc-300 bg-white px-5 py-3 font-semibold">Directions</a>}
          </div>
          {!open && site.ordering?.message && <p className="mt-2 text-sm text-zinc-600">{site.ordering.message}</p>}
          {deliver && site.delivery && (
            <div className="mt-3 space-y-2 rounded-xl bg-white p-4 shadow-xs">
              <p className="text-sm text-zinc-600">
                We deliver within {site.delivery.radius_km} km for a flat {rupees(site.delivery.fee_paise / 100)}
                {site.delivery.min_order_paise ? ` on orders over ${rupees(site.delivery.min_order_paise / 100)}` : ''}. The fee is added to your bill.
              </p>
              <textarea value={deliver.address} onChange={(e) => setDeliver({ ...deliver, address: e.target.value })} maxLength={300} rows={2}
                placeholder="Flat / house, street, area" className="w-full rounded-lg border border-zinc-300 p-2" aria-label="Delivery address" />
              <input value={deliver.landmark} onChange={(e) => setDeliver({ ...deliver, landmark: e.target.value })} maxLength={120}
                placeholder="Landmark (optional)" className="w-full rounded-lg border border-zinc-300 p-2" aria-label="Landmark" />
              <div className="flex flex-wrap gap-2">
                <button onClick={locate} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm">
                  {deliver.lat != null ? '✓ Location shared' : 'Share my location'}
                </button>
                <button onClick={() => orderNow('delivery')} disabled={starting || !deliver.address.trim() || deliver.lat == null}
                  className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  {starting ? 'Opening…' : 'Continue to menu'}
                </button>
              </div>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-8 px-4 py-8">
        {/* Menu */}
        <section aria-labelledby="menu">
          <h2 id="menu" className="mb-3 text-xl font-bold">Menu</h2>
          {(menu?.categories || []).length > 1 && (
            <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
              {[{ id: '', label: 'All' }, ...menu.categories].map((c) => (
                <button key={c.id || 'all'} onClick={() => setCat(c.id ? c.label : '')}
                  className={`shrink-0 rounded-full border px-3 py-1 text-sm ${(c.id ? c.label : '') === cat ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300 bg-white'}`}>
                  {c.label}
                </button>
              ))}
            </div>
          )}
          {!menu && <p className="text-zinc-500">Loading the menu…</p>}
          <ul className="grid gap-3 sm:grid-cols-2">
            {shown.map((i) => (
              <li key={i.id} className="flex gap-3 rounded-xl bg-white p-3 shadow-xs">
                {i.imageUrl && <img src={i.imageUrl} alt="" loading="lazy" className="h-20 w-20 shrink-0 rounded-lg object-cover" />}
                <div className="min-w-0">
                  <p className="font-semibold">
                    <span className={`mr-1 inline-block h-2.5 w-2.5 rounded-sm border ${i.isVeg ? 'border-green-600 bg-green-500' : 'border-red-700 bg-red-600'}`} aria-label={i.isVeg ? 'Veg' : 'Non-veg'} />
                    {i.name}
                  </p>
                  {i.description && <p className="line-clamp-2 text-sm text-zinc-600">{i.description}</p>}
                  <p className="mt-1 font-medium">{rupees(i.price)}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* About & hours */}
        {(site.about || site.welcome || rows.length > 0 || site.address) && (
          <section aria-labelledby="about" className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl bg-white p-4 shadow-xs">
              <h2 id="about" className="mb-2 text-xl font-bold">About</h2>
              <p className="whitespace-pre-line text-zinc-700">{site.about || site.welcome || site.tagline}</p>
              {site.address && <p className="mt-3 text-sm text-zinc-600">{site.address}</p>}
            </div>
            {rows.length > 0 && (
              <div className="rounded-xl bg-white p-4 shadow-xs">
                <h2 className="mb-2 text-xl font-bold">Hours</h2>
                <table className="w-full text-sm"><tbody>
                  {rows.map(([d, t]) => <tr key={d}><td className="py-0.5 pr-3 text-zinc-500">{d}</td><td>{t}</td></tr>)}
                </tbody></table>
              </div>
            )}
          </section>
        )}

        {/* Reviews */}
        {site.reviews?.length > 0 && (
          <section aria-labelledby="reviews">
            <h2 id="reviews" className="mb-3 text-xl font-bold">What guests say</h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {site.reviews.map((r, n) => (
                <li key={n} className="rounded-xl bg-white p-4 shadow-xs">
                  <p className="text-amber-500" aria-label={`${r.rating} stars`}>{'★'.repeat(r.rating)}</p>
                  <p className="mt-1 text-zinc-700">“{r.comment}”</p>
                  <p className="mt-2 text-sm text-zinc-500">{r.name}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
      <footer className="pb-8 text-center text-xs text-zinc-400">© {site.name}</footer>
    </div>
  );
}
