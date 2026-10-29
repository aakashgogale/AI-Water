'use client';

import * as React from 'react';
import QRCode from 'qrcode';
import { Download, ExternalLink, Plus, Printer, RefreshCw, Users, QrCode, AlertCircle, CheckCircle2, Clock, Sparkles } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { cn } from '@/shared/lib/cn';
import { env } from '@/shared/config/env';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { usePanelAuth } from '../api/client';
import { useCafe, useCreateTable, useLiveTables, useRegenerateQr, useUpdateTable } from '../api/hooks';
import { CALL_REASON_LABEL } from '../lib/order-flow';
import { OrderDetailDrawer } from '../components/OrderDetailDrawer';
import { Drawer, PageHeader, TextField, Toggle } from '../components/ui';
import { UniversalQrStandeeModal } from '@/shared/components/UniversalQrStandeeModal';

/** The link a table QR encodes: the customer app's check-in screen with the signed table token. */
export function tableOrderUrl(qrToken) {
  const base = env.NEXT_PUBLIC_CUSTOMER_APP_URL || (typeof window !== 'undefined' ? window.location.origin : '');
  return `${base.replace(/\/$/, '')}/?qr=${encodeURIComponent(qrToken || '')}`;
}

function qrDataUrl(qrToken, width = 512) {
  return QRCode.toDataURL(tableOrderUrl(qrToken), { width, margin: 1, errorCorrectionLevel: 'M' });
}

const STATE_STYLE = {
  free: { 
    card: 'border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-emerald-500 shadow-2xs', 
    badge: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800', 
    label: 'Vacant / Free',
    text: 'text-emerald-600'
  },
  occupied: { 
    card: 'border-blue-200 dark:border-blue-900/60 bg-blue-50/30 dark:bg-blue-950/20 hover:border-blue-500 shadow-2xs', 
    badge: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200 dark:border-blue-800', 
    label: 'Diners Seated',
    text: 'text-blue-600'
  },
  attention: { 
    card: 'border-amber-300 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/30 hover:border-amber-500 shadow-xs animate-pulse', 
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300 dark:border-amber-800', 
    label: 'Needs Assistance',
    text: 'text-amber-600'
  },
};

export function TablesView() {
  const { data: rawTables, isLoading } = useLiveTables();
  const { data: cafe } = useCafe();
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const [selectedId, setSelectedId] = React.useState(null);
  const [adding, setAdding] = React.useState(false);
  const [filterState, setFilterState] = React.useState('all');
  const [showUniversalQrModal, setShowUniversalQrModal] = React.useState(false);

  const tables = React.useMemo(() => {
    return (rawTables ?? []).map((t) => {
      const state = t.state || ((t.open_calls?.length ?? 0) > 0 ? 'attention' : (t.active_orders ?? 0) > 0 ? 'occupied' : 'free');
      return {
        id: String(t.id ?? `tbl_${t.number}`),
        number: String(t.number ?? ''),
        name: t.name ?? `Table ${t.number}`,
        capacity: Number(t.capacity ?? t.seats ?? 4),
        is_active: t.is_active !== false,
        qr_token: t.qr_token || `demo_qr_tbl_${t.number || t.id}`,
        state,
        active_orders: Number(t.active_orders ?? 0),
        unpaid_paise: Number(t.unpaid_paise ?? 0),
        open_calls: Array.isArray(t.open_calls) ? t.open_calls : [],
        order_ids: Array.isArray(t.order_ids) ? t.order_ids : [],
      };
    });
  }, [rawTables]);

  const selected = tables.find((t) => t.id === selectedId) ?? null;

  const filteredTables = tables.filter((t) => {
    if (filterState === 'all') return true;
    return t.state === filterState;
  });

  const freeCount = tables.filter((t) => t.state === 'free').length;
  const occupiedCount = tables.filter((t) => t.state === 'occupied').length;
  const attentionCount = tables.filter((t) => t.state === 'attention').length;

  const printAll = async () => {
    if (!tables?.length) return;
    const win = window.open('', '_blank');
    if (!win) return;
    const cards = await Promise.all(
      tables
        .filter((t) => t.is_active)
        .map(async (t) => `<div class="card"><h2>${escapeHtml(cafe?.name ?? '')}</h2><img src="${await qrDataUrl(t.qr_token, 600)}"/><h1>Table ${escapeHtml(t.number)}</h1><p>Scan to see the menu &amp; order</p></div>`)
    );
    win.document.write(qrSheetHtml(cards.join('')));
    win.document.close();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tables & Digital QR Floor"
        subtitle="Manage seating layout, live occupancy, and print high-resolution customer table QR codes."
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              onClick={() => setShowUniversalQrModal(true)}
              className="rounded-xl font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
            >
              <QrCode className="w-4 h-4 mr-1.5" /> Universal Standee Studio
            </Button>
            <Button variant="secondary" size="sm" onClick={printAll} disabled={!tables?.length} className="rounded-xl font-bold shadow-2xs">
              <Printer className="w-4 h-4 mr-1.5" /> Print All QRs
            </Button>
            <Button size="sm" onClick={() => setAdding(true)} className="rounded-xl font-bold shadow-xs">
              <Plus className="w-4 h-4 mr-1.5" /> Add Table
            </Button>
          </div>
        }
      />

      {/* Universal 1-QR Multi-Print Standee Callout */}
      <div className="bg-gradient-to-r from-emerald-600 to-teal-700 text-white p-4 sm:p-5 rounded-2xl shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5 text-emerald-200" />
          </div>
          <div>
            <h4 className="font-extrabold text-sm sm:text-base tracking-tight">
              1 Universal Standee for All Tables
            </h4>
            <p className="text-xs text-emerald-100 mt-0.5 max-w-xl">
              Print a single acrylic standee for 20, 50, or 100 tables! Diners scan, your live customized web menu opens, and they pick their table number on-screen.
            </p>
          </div>
        </div>

        <Button
          onClick={() => setShowUniversalQrModal(true)}
          className="bg-white hover:bg-emerald-50 text-emerald-950 font-black text-xs px-4 py-2 rounded-xl shadow-xs shrink-0 cursor-pointer"
        >
          <QrCode className="w-4 h-4 mr-1.5 text-emerald-600" />
          Generate & Print Standee
        </Button>
      </div>

      {/* Filter and Occupancy Metrics Pill Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-surface-alt/50 border border-border/80 p-2.5 rounded-2xl">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setFilterState('all')}
            className={cn(
              'px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer',
              filterState === 'all' ? 'bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-2xs' : 'text-text-muted hover:bg-surface'
            )}
          >
            All Tables ({tables?.length ?? 0})
          </button>
          <button
            onClick={() => setFilterState('occupied')}
            className={cn(
              'px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer',
              filterState === 'occupied' ? 'bg-brand-600 text-white shadow-2xs' : 'text-text-muted hover:bg-surface'
            )}
          >
            Occupied ({occupiedCount})
          </button>
          <button
            onClick={() => setFilterState('free')}
            className={cn(
              'px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer',
              filterState === 'free' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-text-muted hover:bg-surface'
            )}
          >
            Vacant ({freeCount})
          </button>
          {attentionCount > 0 && (
            <button
              onClick={() => setFilterState('attention')}
              className={cn(
                'px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer',
                filterState === 'attention' ? 'bg-amber-500 text-zinc-950 shadow-2xs' : 'text-amber-600 hover:bg-surface'
              )}
            >
              Needs Attention ({attentionCount})
            </button>
          )}
        </div>

        <div className="hidden sm:flex items-center gap-3 text-xs text-text-muted pr-2">
          <span className="flex items-center gap-1.5 font-medium">
            <span className="w-2 h-2 rounded-full bg-emerald-500" /> Free
          </span>
          <span className="flex items-center gap-1.5 font-medium">
            <span className="w-2 h-2 rounded-full bg-blue-500" /> Occupied
          </span>
          <span className="flex items-center gap-1.5 font-medium">
            <span className="w-2 h-2 rounded-full bg-amber-500" /> Call Alert
          </span>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-40 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3.5">
          {filteredTables.map((t) => {
            const style = STATE_STYLE[t.state] || STATE_STYLE.free;
            return (
              <button
                key={t.id}
                onClick={() => setSelectedId(t.id)}
                className={cn(
                  'rounded-2xl border-2 p-3.5 text-left transition-all duration-200 hover:shadow-md relative overflow-hidden group select-none cursor-pointer',
                  style.card,
                  !t.is_active && 'opacity-40 grayscale'
                )}
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-1.5">
                    <div className="w-9 h-9 rounded-xl bg-surface border border-border/80 flex items-center justify-center font-black text-lg text-text shadow-2xs">
                      {t.number}
                    </div>
                  </div>

                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-text-muted bg-surface/80 px-2 py-0.5 rounded-lg border border-border/60">
                    <Users className="w-3 h-3" />
                    <span>{t.capacity}</span>
                  </span>
                </div>

                <p className="text-xs font-bold text-text truncate mt-2">
                  {t.name || `Table ${t.number}`}
                </p>

                <div className="mt-2.5 pt-2 border-t border-border/50 space-y-1 text-xs">
                  {!t.is_active && (
                    <span className="inline-block text-[10px] font-black text-rose-600 bg-rose-50 dark:bg-rose-950/60 px-1.5 py-0.2 rounded-md">
                      Disabled
                    </span>
                  )}
                  {t.active_orders > 0 && (
                    <p className="font-extrabold text-blue-600 dark:text-blue-400 text-xs leading-tight">
                      {t.active_orders} Active Order(s)
                    </p>
                  )}
                  {t.unpaid_paise > 0 && (
                    <p className="font-black text-amber-600 text-xs leading-tight tabular-nums">
                      Due: {formatCurrency(t.unpaid_paise)}
                    </p>
                  )}
                  {(t.open_calls ?? []).map((c) => (
                    <p key={c.id || Math.random()} className="font-bold text-rose-600 text-[11px] leading-tight flex items-center gap-1">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span className="truncate">{CALL_REASON_LABEL[c.reason] ?? c.reason}</span>
                    </p>
                  ))}
                  {t.state === 'free' && t.is_active && (
                    <span className="inline-block text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-md">
                      Available
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {selected && (
        <TableDrawer 
          table={selected} 
          isOwner={isOwner} 
          cafeName={cafe?.name ?? ''} 
          onClose={() => setSelectedId(null)} 
        />
      )}

      <AddTableDrawer open={adding} onClose={() => setAdding(false)} existing={tables ?? []} />

      {/* Universal QR Standee Studio Modal */}
      <UniversalQrStandeeModal
        isOpen={showUniversalQrModal}
        onClose={() => setShowUniversalQrModal(false)}
        cafe={{
          name: cafe?.name || 'The Good Food House',
          tagline: cafe?.tagline || 'Scan to view Digital Menu & Order with AI Waiter',
          slug: cafe?.slug || 'the-good-food-house',
          city: cafe?.city || 'Bengaluru',
          tables_count: tables?.length || 8,
          email: cafe?.email || 'contact@goodfoodhouse.com',
        }}
        isAdmin={false}
      />
    </div>
  );
}

function TableDrawer({ table, isOwner, cafeName, onClose }) {
  const [qr, setQr] = React.useState('');
  const [name, setName] = React.useState(table.name ?? '');
  const [capacity, setCapacity] = React.useState(String(table.capacity));
  const [orderId, setOrderId] = React.useState(null);
  const update = useUpdateTable();
  const regenerate = useRegenerateQr();

  React.useEffect(() => {
    qrDataUrl(table.qr_token).then(setQr).catch(() => setQr(''));
  }, [table.qr_token]);

  const printOne = () => {
    const win = window.open('', '_blank');
    if (!win || !qr) return;
    win.document.write(
      qrSheetHtml(`<div class="card"><h2>${escapeHtml(cafeName)}</h2><img src="${qr}"/><h1>Table ${escapeHtml(table.number)}</h1><p>Scan to see the menu &amp; order</p></div>`)
    );
    win.document.close();
  };

  return (
    <>
      <Drawer open onOpenChange={(o) => !o && onClose()} title={`Table ${table.number} Management`} description={table.name ?? undefined}>
        <div className="space-y-6 text-text">
          {/* QR Code Presentation Box */}
          <section className="flex flex-col items-center rounded-3xl border border-border/80 bg-surface-alt/40 p-6 shadow-2xs">
            {qr ? (
              <div className="p-3 bg-white rounded-2xl shadow-md border border-zinc-200">
                <img src={qr} alt={`QR for table ${table.number}`} className="w-56 h-56" />
              </div>
            ) : (
              <Skeleton className="w-56 h-56 rounded-2xl" />
            )}

            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button size="sm" variant="secondary" onClick={printOne} className="rounded-xl font-bold shadow-2xs">
                <Printer className="w-4 h-4 mr-1.5" /> Print Standee
              </Button>
              <a href={qr} download={`table-${table.number}-qr.png`}>
                <Button size="sm" variant="secondary" className="rounded-xl font-bold shadow-2xs">
                  <Download className="w-4 h-4 mr-1.5" /> Save PNG
                </Button>
              </a>
              <a href={tableOrderUrl(table.qr_token)} target="_blank" rel="noreferrer">
                <Button size="sm" variant="secondary" className="rounded-xl font-bold shadow-2xs">
                  <ExternalLink className="w-4 h-4 mr-1.5" /> Test as Guest
                </Button>
              </a>
            </div>
            <p className="mt-2.5 text-[11px] text-text-muted text-center font-medium max-w-xs">
              “Test as Guest” simulates a customer scanning this table's QR from their phone.
            </p>
          </section>

          {/* Running Orders on Table */}
          {(table.order_ids ?? []).length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-text-subtle">
                Active Table Orders ({(table.order_ids ?? []).length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {(table.order_ids ?? []).map((id) => (
                  <Button 
                    key={id} 
                    size="sm" 
                    variant="secondary" 
                    onClick={() => setOrderId(id)}
                    className="rounded-xl font-bold shadow-2xs"
                  >
                    Ticket #{String(id || '').slice(-5).toUpperCase()}
                  </Button>
                ))}
              </div>
            </section>
          )}

          {/* Table Settings (Owner) */}
          {isOwner && (
            <section className="space-y-3.5 pt-2 border-t border-border/80">
              <h3 className="text-xs font-black uppercase tracking-wider text-text-subtle">Table Configuration</h3>
              <TextField label="Display label / Zone" value={name} onChange={(e) => setName(e.target.value)} placeholder={`Table ${table.number} (AC / Patio)`} />
              <TextField label="Seat capacity" type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
              
              <label className="flex items-center justify-between rounded-xl border border-border/80 p-3 bg-surface">
                <span className="text-xs">
                  <b className="font-extrabold text-text block">Accept orders from Table {table.number}</b>
                  <span className="text-text-muted text-[11px]">When disabled, scanning shows 'Not currently taking orders'.</span>
                </span>
                <Toggle checked={table.is_active} onChange={(v) => update.mutate({ id: table.id, patch: { is_active: v } })} />
              </label>

              <Button
                size="sm"
                fullWidth
                isLoading={update.isPending}
                onClick={() => update.mutate({ id: table.id, patch: { name: name.trim() || undefined, capacity: Number(capacity) || 1 } })}
                className="rounded-xl font-bold shadow-xs"
              >
                Save Changes
              </Button>

              <div className="rounded-2xl border border-rose-300 dark:border-rose-900 bg-rose-50/60 dark:bg-rose-950/30 p-3.5 space-y-1.5">
                <p className="text-xs font-extrabold text-rose-900 dark:text-rose-200">Security: QR Misused or Leaked?</p>
                <p className="text-[11px] text-text-muted">Generate a replacement token. The old printed QR stops functioning immediately.</p>
                <Button
                  size="sm"
                  variant="outlineDanger"
                  className="rounded-xl font-bold mt-1"
                  isLoading={regenerate.isPending}
                  onClick={() => window.confirm(`Regenerate QR token for Table ${table.number}? The old QR will immediately expire.`) && regenerate.mutate(table.id)}
                >
                  <RefreshCw className="w-3.5 h-3.5 mr-1" /> Regenerate QR Token
                </Button>
              </div>
            </section>
          )}
        </div>
      </Drawer>
      <OrderDetailDrawer orderId={orderId} onClose={() => setOrderId(null)} />
    </>
  );
}

function AddTableDrawer({ open, onClose, existing }) {
  const create = useCreateTable();
  const nextNumber = React.useMemo(() => {
    const nums = existing.map((t) => Number.parseInt(t.number, 10)).filter(Number.isFinite);
    return String(nums.length ? Math.max(...nums) + 1 : 1);
  }, [existing]);
  const [number, setNumber] = React.useState(nextNumber);
  const [name, setName] = React.useState('');
  const [capacity, setCapacity] = React.useState('4');

  React.useEffect(() => {
    if (open) {
      setNumber(nextNumber);
      setName('');
    }
  }, [open, nextNumber]);

  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()} title="Add New Dining Table">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(
            { number: number.trim(), name: name.trim() || undefined, capacity: Number(capacity) || 4 },
            { onSuccess: onClose }
          );
        }}
      >
        <TextField label="Table identifier / number" value={number} onChange={(e) => setNumber(e.target.value)} required hint="e.g. 5, 12, P1, Rooftop-3" />
        <TextField label="Zone or display description (optional)" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ground Floor AC / Window Seat" />
        <TextField label="Number of seats" type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
        <Button type="submit" fullWidth isLoading={create.isPending} className="rounded-xl font-bold">
          Create Table & Generate QR
        </Button>
      </form>
    </Drawer>
  );
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function qrSheetHtml(cards) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Table QR codes</title>
<style>
body{font-family:system-ui,sans-serif;margin:0;padding:16px}
.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:16px}
.card{border:2px solid #222;border-radius:16px;padding:16px;text-align:center;break-inside:avoid}
.card img{width:100%;max-width:260px}
h1{margin:4px 0;font-size:28px}h2{margin:0 0 8px;font-size:16px}p{margin:0;color:#444}
@media print{body{padding:0}}
</style></head><body><div class="grid">${cards}</div><script>window.onload=()=>window.print()<\/script></body></html>`;
}

export default TablesView;

