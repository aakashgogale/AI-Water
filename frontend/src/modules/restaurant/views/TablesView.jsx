'use client';

import * as React from 'react';
import QRCode from 'qrcode';
import { Download, ExternalLink, Info, LayoutGrid, Plus, Printer, QrCode, RefreshCw, Users } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { env } from '@/shared/config/env';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { usePanelAuth } from '../api/client';
import { useCafe, useCreateTable, useLiveTables, useRegenerateQr, useUpdateTable } from '../api/hooks';
import { CALL_REASON_LABEL, orderNo } from '../lib/order-flow';
import { OrderDetailDrawer } from '../components/OrderDetailDrawer';
import {
  Badge,
  Button,
  buttonVariants,
  Callout,
  Drawer,
  EmptyState,
  PageHeader,
  Segmented,
  Skeleton,
  TextField,
  Toggle,
} from '../components/ui';
import { UniversalQrStandeeModal } from '@/shared/components/UniversalQrStandeeModal';

/** The link a table QR encodes: the backend's diner check-in link (cafe slug + table); the token link is only a fallback. */
export function tableOrderUrl(table) {
  if (table?.qr_url) return table.qr_url;
  const base = env.NEXT_PUBLIC_CUSTOMER_APP_URL || (typeof window !== 'undefined' ? window.location.origin : '');
  return `${base.replace(/\/$/, '')}/?qr=${encodeURIComponent(table?.qr_token || '')}`;
}

function qrDataUrl(table, width = 512) {
  return QRCode.toDataURL(tableOrderUrl(table), { width, margin: 1, errorCorrectionLevel: 'M' });
}

/** Small scannable QR for a table card; the full-size one is in the table drawer. */
function TableQrThumb({ table, className }) {
  const [src, setSrc] = React.useState('');
  React.useEffect(() => {
    let active = true;
    qrDataUrl(table, 200)
      .then((url) => active && setSrc(url))
      .catch(() => active && setSrc(''));
    return () => {
      active = false;
    };
  }, [table.qr_token, table.qr_url]);
  return (
    <div className={cn('shrink-0 rounded-md border border-border bg-white p-1', className)}>
      {src ? (
        <img src={src} alt={`QR code for table ${table.number}`} className="size-full" />
      ) : (
        <Skeleton className="size-full rounded-sm" />
      )}
    </div>
  );
}

const STATE_META = {
  free: { label: 'Free', tone: 'green' },
  occupied: { label: 'Seated', tone: 'blue' },
  attention: { label: 'Needs help', tone: 'amber' },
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
    const list = Array.isArray(rawTables)
      ? rawTables
      : Array.isArray(rawTables?.tables)
      ? rawTables.tables
      : Array.isArray(rawTables?.data)
      ? rawTables.data
      : [];

    return list.map((t) => {
      const calls = Array.isArray(t.staff_calls) ? t.staff_calls : Array.isArray(t.open_calls) ? t.open_calls : [];
      const activeOrdersList = Array.isArray(t.active_orders) ? t.active_orders : [];
      const activeOrdersCount = Array.isArray(t.active_orders) ? t.active_orders.length : Number(t.active_orders ?? 0);
      const tableNumber = String(t.table_number ?? t.number ?? '');
      const tableId = String(t.table_id ?? t.id ?? (tableNumber ? `tbl_${tableNumber}` : ''));
      const calculatedUnpaid = activeOrdersList.reduce(
        (sum, o) => sum + (o.payment_status !== 'paid' ? Number(o.total_paise || 0) : 0),
        0
      );
      const unpaidPaise = Number(t.unpaid_paise ?? calculatedUnpaid ?? 0);
      const state = t.state || (calls.length > 0 ? 'attention' : activeOrdersCount > 0 || t.is_occupied ? 'occupied' : 'free');
      const orderIds =
        activeOrdersList.length > 0
          ? activeOrdersList.map((o) => o.order_id || o.id)
          : Array.isArray(t.order_ids)
          ? t.order_ids
          : [];

      return {
        id: tableId,
        number: tableNumber,
        name: t.name ?? (tableNumber ? `Table ${tableNumber}` : 'Unnamed table'),
        capacity: Number(t.capacity ?? t.seats ?? 4),
        is_active: t.is_active !== false,
        qr_token: t.qr_token || t.qrToken || '',
        qr_url: t.qr_url || '',
        state,
        active_orders: activeOrdersCount,
        unpaid_paise: unpaidPaise,
        open_calls: calls,
        order_ids: orderIds,
      };
    });
  }, [rawTables]);

  const selected = tables.find((t) => t.id === selectedId) ?? null;
  const tableLimit = cafe?.table_limit ?? null;
  const atLimit = tableLimit != null && tables.length >= tableLimit;
  const planName = cafe?.plan ? cafe.plan.charAt(0).toUpperCase() + cafe.plan.slice(1) : '';
  const filteredTables = tables.filter((t) => filterState === 'all' || t.state === filterState);

  const freeCount = tables.filter((t) => t.state === 'free').length;
  const occupiedCount = tables.filter((t) => t.state === 'occupied').length;
  const attentionCount = tables.filter((t) => t.state === 'attention').length;

  const filterOptions = [
    { value: 'all', label: 'All', count: tables.length },
    { value: 'occupied', label: 'Seated', count: occupiedCount },
    { value: 'free', label: 'Free', count: freeCount },
    ...(attentionCount > 0 ? [{ value: 'attention', label: 'Needs help', count: attentionCount }] : []),
  ];

  const printAll = async () => {
    if (!tables?.length) return;
    const win = window.open('', '_blank');
    if (!win) return;
    const cards = await Promise.all(
      tables
        .filter((t) => t.is_active)
        .map(
          async (t) =>
            `<div class="card"><h2>${escapeHtml(cafe?.name ?? '')}</h2><img src="${await qrDataUrl(t, 600)}"/><h1>Table ${escapeHtml(t.number)}</h1><p>Scan to see the menu &amp; order</p></div>`
        )
    );
    win.document.write(qrSheetHtml(cards.join('')));
    win.document.close();
  };

  return (
    <div>
      <PageHeader
        title="Tables & QR"
        description="Live occupancy and the QR codes diners scan to order."
        meta={tableLimit != null && !isLoading ? <Badge>{tables.length} of {tableLimit} tables</Badge> : null}
        actions={
          <>
            <Button onClick={() => setShowUniversalQrModal(true)} disabled={!cafe}>
              <QrCode />
              Shared standee
            </Button>
            <Button onClick={printAll} disabled={!tables?.length}>
              <Printer />
              Print all QR codes
            </Button>
            <Button
              variant="primary"
              onClick={() => setAdding(true)}
              disabled={atLimit}
              title={atLimit ? `The ${planName} plan includes up to ${tableLimit} tables` : undefined}
            >
              <Plus />
              Add table
            </Button>
          </>
        }
      />

      {atLimit && !isLoading && (
        <Callout tone="amber" icon={<Info />} title={`All ${tableLimit} tables on your ${planName} plan are in use`} className="mb-4">
          To add more tables, ask the platform admin to move {cafe?.name || 'your restaurant'} to a larger plan. You can still rename, resize or switch off existing tables.
        </Callout>
      )}

      {tables.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Segmented label="Filter tables" value={filterState} onChange={setFilterState} options={filterOptions} />
          <p className="text-xs text-text-muted">One shared standee QR lets diners pick their table on screen.</p>
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-lg" />
          ))}
        </div>
      ) : tables.length === 0 ? (
        <EmptyState
          icon={<LayoutGrid />}
          title="No tables yet"
          description="Add a table to generate its QR code."
          action={
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus />
              Add table
            </Button>
          }
        />
      ) : filteredTables.length === 0 ? (
        <EmptyState title="No tables in this view" description="Try another filter." />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
          {filteredTables.map((t) => {
            const meta = STATE_META[t.state] || STATE_META.free;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedId(t.id)}
                className={cn(
                  'flex min-h-[148px] flex-col rounded-lg border bg-surface p-3 text-left shadow-hairline transition-colors hover:border-border-strong',
                  t.state === 'attention' ? 'border-tone-amber-line' : 'border-border',
                  !t.is_active && 'opacity-60'
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-lg font-semibold leading-6 text-text">{t.number}</span>
                    <p className="truncate text-xs text-text-muted">
                      {t.name && t.name !== `Table ${t.number}` ? t.name : 'Table'}
                    </p>
                    <span className="mt-1 inline-flex items-center gap-1 text-xs tabular-nums text-text-subtle">
                      <Users className="size-3" />
                      {t.capacity}
                    </span>
                  </div>
                  <TableQrThumb table={t} className="size-16" />
                </div>

                <div className="mt-2 space-y-0.5 text-xs">
                  {t.active_orders > 0 && (
                    <p className="text-text-muted">
                      {t.active_orders} active order{t.active_orders === 1 ? '' : 's'}
                    </p>
                  )}
                  {t.unpaid_paise > 0 && <p className="tabular-nums text-text">Due {formatCurrency(t.unpaid_paise)}</p>}
                  {(t.open_calls ?? []).map((c, i) => (
                    <p key={c.id || c.call_id || i} className="truncate text-tone-amber-fg">
                      {CALL_REASON_LABEL[c.reason] ?? c.reason}
                    </p>
                  ))}
                </div>

                <div className="mt-auto pt-2">
                  {t.is_active ? (
                    <Badge tone={meta.tone} dot>
                      {meta.label}
                    </Badge>
                  ) : (
                    <Badge>Off</Badge>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {selected && <TableDrawer table={selected} isOwner={isOwner} cafeName={cafe?.name ?? ''} onClose={() => setSelectedId(null)} />}

      <AddTableDrawer
        open={adding}
        onClose={() => setAdding(false)}
        onCreated={(t) => t?.id && setSelectedId(String(t.id))}
        existing={tables ?? []}
      />

      {cafe && (
        <UniversalQrStandeeModal
          isOpen={showUniversalQrModal}
          onClose={() => setShowUniversalQrModal(false)}
          cafe={{
            name: cafe.name || '',
            tagline: cafe.tagline || 'Scan to view the menu and order',
            slug: cafe.slug || '',
            city: cafe.city || '',
            tables_count: tables?.length || 0,
            email: cafe.email || '',
          }}
          isAdmin={false}
        />
      )}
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
    qrDataUrl(table)
      .then(setQr)
      .catch(() => setQr(''));
  }, [table.qr_token, table.qr_url]);

  const printOne = () => {
    const win = window.open('', '_blank');
    if (!win || !qr) return;
    win.document.write(
      qrSheetHtml(
        `<div class="card"><h2>${escapeHtml(cafeName)}</h2><img src="${qr}"/><h1>Table ${escapeHtml(table.number)}</h1><p>Scan to see the menu &amp; order</p></div>`
      )
    );
    win.document.close();
  };

  const linkButton = buttonVariants({ variant: 'secondary', size: 'md' });
  const meta = STATE_META[table.state] || STATE_META.free;

  return (
    <>
      <Drawer
        open
        onOpenChange={(o) => !o && onClose()}
        title={`Table ${table.number}`}
        description={
          <span className="flex items-center gap-2">
            {table.name}
            {table.is_active ? (
              <Badge tone={meta.tone} dot>
                {meta.label}
              </Badge>
            ) : (
              <Badge>Off</Badge>
            )}
          </span>
        }
        footer={
          isOwner ? (
            <>
              <Button onClick={onClose}>Cancel</Button>
              <Button
                variant="primary"
                loading={update.isPending}
                onClick={() => update.mutate({ id: table.id, patch: { name: name.trim() || undefined, capacity: Number(capacity) || 1 } })}
              >
                Save changes
              </Button>
            </>
          ) : null
        }
      >
        <div className="space-y-6">
          <section className="flex flex-col items-center rounded-lg border border-border bg-surface-alt/50 p-5">
            {qr ? (
              <div className="rounded-lg border border-border bg-white p-2.5">
                <img src={qr} alt={`QR code for table ${table.number}`} className="size-48" />
              </div>
            ) : (
              <Skeleton className="size-[212px] rounded-lg" />
            )}
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button onClick={printOne} disabled={!qr}>
                <Printer />
                Print
              </Button>
              <a href={qr || undefined} download={`table-${table.number}-qr.png`} className={cn(linkButton, !qr && 'pointer-events-none opacity-50')}>
                <Download />
                Download PNG
              </a>
              <a href={tableOrderUrl(table)} target="_blank" rel="noreferrer" className={linkButton}>
                <ExternalLink />
                Open as guest
              </a>
            </div>
            <p className="mt-2 text-center text-xs text-text-muted">Open as guest shows what a diner sees after scanning.</p>
          </section>

          {(table.order_ids ?? []).length > 0 && (
            <section>
              <h3 className="mb-2 text-sm font-semibold text-text">
                Active orders <span className="font-normal tabular-nums text-text-subtle">{table.order_ids.length}</span>
              </h3>
              <div className="flex flex-wrap gap-2">
                {table.order_ids.map((id) => (
                  <Button key={id} size="sm" onClick={() => setOrderId(id)} className="font-mono">
                    {orderNo(id)}
                  </Button>
                ))}
              </div>
            </section>
          )}

          {isOwner && (
            <section className="space-y-4 border-t border-border pt-6">
              <h3 className="text-sm font-semibold text-text">Table settings</h3>
              <TextField label="Label" value={name} onChange={(e) => setName(e.target.value)} placeholder={`Table ${table.number} · Patio`} />
              <TextField label="Seats" type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
              <div className="flex items-center justify-between gap-4 rounded-lg border border-border px-3 py-2.5">
                <div>
                  <p className="text-[13px] font-medium text-text">Accept orders from this table</p>
                  <p className="mt-0.5 text-xs text-text-muted">When off, scanning shows that the table isn&apos;t taking orders.</p>
                </div>
                <Toggle
                  label="Accept orders from this table"
                  checked={table.is_active}
                  onChange={(v) => update.mutate({ id: table.id, patch: { is_active: v } })}
                />
              </div>

              <div className="rounded-lg border border-tone-red-line p-3">
                <p className="text-[13px] font-medium text-text">Replace QR code</p>
                <p className="mt-0.5 text-xs text-text-muted">
                  Issues a new code if the printed one was copied or misused. The old code stops working immediately.
                </p>
                <Button
                  variant="danger-ghost"
                  size="sm"
                  className="mt-2 -ml-2.5"
                  loading={regenerate.isPending}
                  onClick={() =>
                    window.confirm(`Regenerate QR token for Table ${table.number}? The old QR will immediately expire.`) &&
                    regenerate.mutate(table.id)
                  }
                >
                  <RefreshCw />
                  Regenerate QR code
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

function AddTableDrawer({ open, onClose, onCreated, existing }) {
  const create = useCreateTable();
  const nextNumber = React.useMemo(() => {
    const nums = existing.map((t) => Number.parseInt(t.number, 10)).filter(Number.isFinite);
    return String(nums.length ? Math.max(...nums) + 1 : 1);
  }, [existing]);
  const [number, setNumber] = React.useState(nextNumber);
  const taken = existing.some((t) => String(t.number).trim().toLowerCase() === number.trim().toLowerCase());
  const [name, setName] = React.useState('');
  const [capacity, setCapacity] = React.useState('4');

  React.useEffect(() => {
    if (open) {
      setNumber(nextNumber);
      setName('');
    }
  }, [open, nextNumber]);

  return (
    <Drawer
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Add table"
      description="Its QR code opens as soon as the table is created, ready to print or download."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form="add-table-form" variant="primary" loading={create.isPending} disabled={taken || !number.trim()}>
            Add table
          </Button>
        </>
      }
    >
      <form
        id="add-table-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(
            { number: number.trim(), name: name.trim() || undefined, capacity: Number(capacity) || 4 },
            {
              onSuccess: (created) => {
                onClose();
                onCreated?.(created);
              },
            }
          );
        }}
      >
        <TextField
          label="Table number"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          required
          error={taken ? `Table ${number.trim()} already exists` : undefined}
          hint="For example 5, 12, P1 or Rooftop-3."
        />
        <TextField label="Label" optional value={name} onChange={(e) => setName(e.target.value)} placeholder="Ground floor · window" />
        <TextField label="Seats" type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
      </form>
    </Drawer>
  );
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Standalone print document (opens in its own window), so it carries its own print-friendly styles.
function qrSheetHtml(cards) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Table QR codes</title>
<style>
body{font-family:Inter,system-ui,sans-serif;margin:0;padding:16px;color:#111}
.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:16px}
.card{border:1px solid #d4d4d8;border-radius:12px;padding:16px;text-align:center;break-inside:avoid}
.card img{width:100%;max-width:260px}
h1{margin:4px 0;font-size:28px;font-weight:600}h2{margin:0 0 8px;font-size:15px;font-weight:500}p{margin:0;color:#52525b}
@media print{body{padding:0}}
</style></head><body><div class="grid">${cards}</div><script>window.onload=()=>window.print()<\/script></body></html>`;
}

export default TablesView;
