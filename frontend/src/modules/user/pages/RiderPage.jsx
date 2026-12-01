import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { env } from '@/shared/config/env';

/**
 * /rider/:token: a delivery rider's own page (no app, no login). Their orders, the address with a map link, call the
 * guest, and "Picked up" / "Delivered" (cash orders need the guest's last 4 digits). Refreshes every 20 seconds.
 */
async function call(path, body) {
  const res = await fetch(new URL(`${env.NEXT_PUBLIC_API_BASE_URL}${path}`, window.location.origin).toString(), {
    method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : 'Something went wrong');
  return data;
}

export default function RiderPage() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [codes, setCodes] = useState({});
  const load = useCallback(() => call(`/v1/public/hub/rider/${token}`).then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message)), [token]);
  useEffect(() => {
    load();
    const id = setInterval(load, 20_000);
    return () => clearInterval(id);
  }, [load]);
  const step = async (id, s) => {
    try {
      await call(`/v1/public/hub/rider/${token}/orders/${id}/${s}`, { code: codes[id] || null });
      load();
    } catch (e) {
      window.alert(e.message);
    }
  };
  if (error && !data) return <div className="flex min-h-dvh items-center justify-center p-6 text-center text-zinc-600">{error}</div>;
  if (!data) return <div className="p-6 text-zinc-500">Loading…</div>;
  return (
    <div className="min-h-dvh bg-zinc-100 p-4">
      <h1 className="text-lg font-bold">{data.rider} · {data.restaurant.name}</h1>
      <p className="mb-4 text-xs text-zinc-500">{data.orders.length ? 'Your orders' : 'No orders right now. This page refreshes by itself.'}</p>
      <div className="space-y-3">
        {data.orders.map((o) => (
          <div key={o.id} className="rounded-2xl bg-white p-4 shadow-sm">
            <p className="flex justify-between font-semibold"><span>#{o.token_no} · {o.customer_name}</span><span className="text-sm text-zinc-500">{o.status}</span></p>
            <p className="mt-1 text-sm">{o.address}{o.landmark && <span className="block text-xs text-zinc-500">{o.landmark}</span>}</p>
            <p className="mt-1 text-xs text-zinc-500">{o.items.join(', ')}</p>
            {o.collect_paise > 0 && <p className="mt-1 text-sm font-semibold text-amber-700">Collect ₹{(o.collect_paise / 100).toFixed(0)} cash</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {o.address && <a className="rounded-xl border px-3 py-2 text-sm" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.address)}`} target="_blank" rel="noreferrer">Map</a>}
              {o.phone && <a className="rounded-xl border px-3 py-2 text-sm" href={`tel:${o.phone}`}>Call</a>}
              {o.status === 'ready' && <button type="button" className="rounded-xl bg-zinc-900 px-4 py-2 text-sm font-semibold text-white" onClick={() => step(o.id, 'picked-up')}>Picked up</button>}
              {o.status === 'served' && (
                <>
                  {o.collect_paise > 0 && <input className="w-28 rounded-xl border px-3 py-2 text-sm" inputMode="numeric" placeholder="Last 4 digits" value={codes[o.id] || ''} onChange={(e) => setCodes({ ...codes, [o.id]: e.target.value.replace(/\D/g, '').slice(0, 4) })} />}
                  <button type="button" className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white" onClick={() => step(o.id, 'delivered')}>Delivered</button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
