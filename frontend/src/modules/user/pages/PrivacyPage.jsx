import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, ShieldCheck } from 'lucide-react';
import { env } from '@/shared/config/env';
import { Button } from '@/shared/components/Button';
import { getActiveCafe } from '../services/userApiService';

const api = async (path, { method = 'GET', body, query } = {}) => {
  const url = new URL(`${env.NEXT_PUBLIC_API_BASE_URL}${path}`, window.location.origin);
  Object.entries(query || {}).forEach(([k, v]) => v && url.searchParams.set(k, v));
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const d = data?.detail;
    throw new Error(typeof d === 'string' ? d : Array.isArray(d) ? d.map((x) => x.msg).join(', ') : 'Something went wrong. Please try again.');
  }
  return data;
};
const when = (ts) => (ts ? new Date(ts).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' }) : '');
const input = 'w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none focus:border-zinc-900';

/** For diners: what data is kept, and a way to see, correct or delete it, or stop marketing (DPDP Act 2023). */
export function PrivacyPage() {
  const navigate = useNavigate();
  const [info, setInfo] = useState(null);
  const [form, setForm] = useState({ type: 'access', phone: '', name: '', email: '', message: '' });
  const [sent, setSent] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState({ number: '', phone: '' });
  const [status, setStatus] = useState(null);

  useEffect(() => {
    api('/v1/public/privacy').then(setInfo).catch(() => {});
  }, []);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  return (
    <div className="min-h-dvh bg-zinc-100 sm:bg-zinc-200/60 flex justify-center">
      <div className="w-full max-w-md bg-white min-h-dvh sm:border-x sm:border-zinc-200/80 p-5 sm:p-7 space-y-6">
        <button type="button" onClick={() => navigate(-1)} className="inline-flex items-center gap-1.5 text-sm text-zinc-600"><ArrowLeft className="w-4 h-4" /> Back</button>
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-zinc-950"><ShieldCheck className="w-5 h-5 text-emerald-600" /> Your data &amp; privacy</h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">
            When you order, the restaurant keeps your name and mobile number with your order, and whether you agreed to offers.
            {info?.retention?.enabled ? ` Names and numbers are removed from orders after ${info.retention.personal_months} months.` : ''}{' '}
            You can ask for a copy, a correction, deletion, or for marketing to stop. We reply within {info?.sla_days ?? 30} days.
          </p>
          {(info?.officer_name || info?.contact_email) && (
            <p className="mt-2 text-xs text-zinc-500">Grievance officer: {info.officer_name || '—'}{info.contact_email ? ` · ${info.contact_email}` : ''}</p>
          )}
        </div>

        {sent ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <p className="flex items-center gap-2 font-semibold"><CheckCircle2 className="w-4 h-4" /> Request {sent.number} received</p>
            <p className="mt-1">{sent.status === 'completed' ? 'Done: you will not get marketing messages any more.' : `We will check it is you (we may call this number) and reply by ${when(sent.due_at)}. Keep the number ${sent.number} to check the status.`}</p>
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError('');
              try {
                setSent(await api('/v1/public/privacy-requests', { method: 'POST', body: { ...form, email: form.email || undefined, cafe_slug: getActiveCafe() || undefined } }));
              } catch (err) {
                setError(err.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="block text-xs font-semibold text-zinc-600">What would you like?
              <select className={`${input} mt-1`} value={form.type} onChange={(e) => set({ type: e.target.value })}>
                {(info?.request_types || [{ key: 'access', label: 'Get a copy of my data' }]).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
            </label>
            <input className={input} required inputMode="numeric" placeholder="Mobile number you ordered with" value={form.phone} onChange={(e) => set({ phone: e.target.value })} />
            <input className={input} required placeholder="Your name" value={form.name} onChange={(e) => set({ name: e.target.value })} />
            <input className={input} type="email" placeholder="Email for the reply (optional)" value={form.email} onChange={(e) => set({ email: e.target.value })} />
            <textarea className={input} rows={3} maxLength={2000} placeholder="Anything else we should know (optional)" value={form.message} onChange={(e) => set({ message: e.target.value })} />
            {error && <p role="alert" className="text-xs font-medium text-rose-600">{error}</p>}
            <Button type="submit" variant="primary" size="full" isLoading={busy} className="rounded-full">Send request</Button>
          </form>
        )}

        <div className="border-t border-zinc-100 pt-5">
          <p className="text-sm font-semibold text-zinc-900">Check a request</p>
          <form
            className="mt-2 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                setStatus(await api(`/v1/public/privacy-requests/${encodeURIComponent(check.number.trim())}`, { query: { phone: check.phone } }));
              } catch (err) {
                setStatus({ error: err.message });
              }
            }}
          >
            <input className={input} placeholder="P-00012" value={check.number} onChange={(e) => setCheck({ ...check, number: e.target.value })} />
            <input className={input} placeholder="Mobile" inputMode="numeric" value={check.phone} onChange={(e) => setCheck({ ...check, phone: e.target.value })} />
            <Button type="submit" variant="secondary">Check</Button>
          </form>
          {status && (
            <p className="mt-2 text-sm text-zinc-700">
              {status.error || `${status.number}: ${status.type_label} · ${status.status}${status.completed_at ? ` on ${when(status.completed_at)}` : ` · reply by ${when(status.due_at)}`}${status.rejection_reason ? ` · ${status.rejection_reason}` : ''}`}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default PrivacyPage;
