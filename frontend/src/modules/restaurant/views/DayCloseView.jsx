'use client';

import * as React from 'react';
import { Banknote, CheckCircle2, CreditCard, History, Smartphone, TriangleAlert, Wallet } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { useCafe, useCloseDay, useDayClose, useDayCloseHistory } from '../api/hooks';
import { OrderDetailDrawer } from '../components/OrderDetailDrawer';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  EmptyState,
  Input,
  OrderStatusBadge,
  PageHeader,
  Skeleton,
  Stat,
  StatGroup,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Textarea,
} from '../components/ui';

const METHOD_META = {
  cash: { icon: Banknote, hint: 'Cash in the drawer right now, including the opening float.' },
  manual_upi: { icon: Smartphone, hint: "Today's UPI total in your bank or UPI app." },
  card: { icon: CreditCard, hint: 'Settlement total printed by the card machine.' },
};

const REASON_TONE = {
  served_unpaid: 'red',
  rejected: 'red',
  to_verify: 'amber',
  bill_requested: 'amber',
  in_progress: 'gray',
  awaiting_payment: 'gray',
};

const FLOAT_KEY = 'panel_opening_float';

// "1,234.50" or "1234.5" -> 123450 paise; '' stays null (not counted yet).
function toPaise(text) {
  const clean = String(text ?? '').replace(/[,\s₹]/g, '');
  if (clean === '') return null;
  const value = Number(clean);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : NaN;
}

const toRupeesText = (paise) => (paise == null ? '' : String(paise / 100));

function istToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

function shiftDay(day, delta) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function prettyDay(day) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function clock(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
}

function DiffLabel({ diff, className }) {
  if (diff == null) return <span className={cn('text-xs text-text-subtle', className)}>Not counted</span>;
  if (Number.isNaN(diff)) return <span className={cn('text-xs font-medium text-tone-red-fg', className)}>Check amount</span>;
  if (diff === 0) {
    return (
      <span className={cn('inline-flex items-center gap-1 text-xs font-semibold text-tone-green-fg', className)}>
        <CheckCircle2 className="size-3.5" /> Matches
      </span>
    );
  }
  return (
    <span className={cn('text-xs font-semibold tabular-nums', diff < 0 ? 'text-tone-red-fg' : 'text-tone-amber-fg', className)}>
      {diff < 0 ? 'Short' : 'Extra'} {formatCurrency(Math.abs(diff))}
    </span>
  );
}

export function DayCloseView() {
  const today = istToday();
  const [day, setDay] = React.useState(today);
  const { data, isLoading, isError, refetch } = useDayClose(day);
  const { data: history } = useDayCloseHistory();
  const { data: cafe } = useCafe();
  const closeDay = useCloseDay();
  const [openId, setOpenId] = React.useState(null);

  const [counted, setCounted] = React.useState({ cash: '', manual_upi: '', card: '' });
  const [opening, setOpening] = React.useState('');
  const [notes, setNotes] = React.useState('');

  // Load the saved count for the chosen day (or a blank sheet with the usual float) when the day changes.
  const close = data?.close ?? null;
  const loadedFor = React.useRef(null);
  React.useEffect(() => {
    if (!data || loadedFor.current === `${day}:${close?.revision ?? 0}`) return;
    loadedFor.current = `${day}:${close?.revision ?? 0}`;
    if (close) {
      const byMethod = Object.fromEntries((close.lines ?? []).map((l) => [l.method, toRupeesText(l.counted_paise)]));
      setCounted({ cash: byMethod.cash ?? '', manual_upi: byMethod.manual_upi ?? '', card: byMethod.card ?? '' });
      setOpening(toRupeesText(close.opening_cash_paise));
      setNotes(close.notes ?? '');
    } else {
      let float = '';
      try {
        float = localStorage.getItem(FLOAT_KEY) ?? '';
      } catch {
        // storage unavailable
      }
      setCounted({ cash: '', manual_upi: '', card: '' });
      setOpening(float);
      setNotes('');
    }
  }, [data, day, close]);

  const openingPaise = toPaise(opening) ?? 0;
  const rows = (data?.by_method ?? []).filter((r) => METHOD_META[r.method]).map((r) => {
    const expected = r.recorded_paise + (r.method === 'cash' ? (Number.isNaN(openingPaise) ? 0 : openingPaise) : 0);
    const got = toPaise(counted[r.method]);
    const diff = got == null ? null : Number.isNaN(got) ? NaN : got - expected;
    return { ...r, expected, got, diff };
  });
  const other = (data?.by_method ?? []).find((r) => r.method === 'other');
  const allCounted = rows.length > 0 && rows.every((r) => r.got != null && !Number.isNaN(r.got));
  const invalid = Number.isNaN(openingPaise) || rows.some((r) => Number.isNaN(r.got));
  const totalDiff = allCounted ? rows.reduce((sum, r) => sum + r.diff, 0) : null;

  const submit = (e) => {
    e.preventDefault();
    if (!allCounted || invalid) return;
    try {
      localStorage.setItem(FLOAT_KEY, opening);
    } catch {
      // storage unavailable
    }
    const get = (m) => rows.find((r) => r.method === m)?.got ?? 0;
    closeDay.mutate({
      day,
      counted_cash_paise: get('cash'),
      counted_upi_paise: get('manual_upi'),
      counted_card_paise: get('card'),
      opening_cash_paise: openingPaise,
      notes: notes.trim() || undefined,
    });
  };

  const unpaid = data?.unpaid ?? [];
  const isToday = day === today;

  return (
    <div>
      <PageHeader
        title="Day close"
        description="Match what the system recorded against the cash drawer, your UPI app and the card machine, and catch every unpaid order."
        meta={close ? <Badge tone={close.total_difference_paise === 0 && close.unpaid_orders === 0 ? 'green' : 'amber'} dot>Closed</Badge> : <Badge>Open</Badge>}
        actions={
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setDay(shiftDay(day, -1))}>
              Previous
            </Button>
            <Input
              type="date"
              value={day}
              max={today}
              onChange={(e) => e.target.value && setDay(e.target.value > today ? today : e.target.value)}
              className="h-8 w-[150px]"
              aria-label="Day"
            />
            <Button size="sm" variant="ghost" onClick={() => setDay(shiftDay(day, 1))} disabled={isToday}>
              Next
            </Button>
            {!isToday && (
              <Button size="sm" onClick={() => setDay(today)}>
                Today
              </Button>
            )}
          </div>
        }
      />

      {isError && (
        <Callout tone="red" icon={<TriangleAlert />} title="Couldn't load this day" className="mb-6" actions={<Button size="sm" onClick={() => refetch()}>Retry</Button>}>
          Check the connection and try again.
        </Callout>
      )}

      {isLoading || !data ? (
        <div className="space-y-4">
          <Skeleton className="h-28 rounded-card" />
          <Skeleton className="h-72 rounded-card" />
        </div>
      ) : (
        <>
          <StatGroup className="mb-6">
            <Stat label="Billed" value={formatCurrency(data.billed_paise)} sub={`${data.orders} order${data.orders === 1 ? '' : 's'} · ${prettyDay(day)}`} />
            <Stat label="Collected" tone="green" value={formatCurrency(data.collected_paise)} sub="Paid or UPI approved" />
            <Stat
              label="Still unpaid"
              tone={data.unpaid_orders ? 'red' : 'gray'}
              value={formatCurrency(data.unpaid_paise)}
              sub={
                data.unpaid_orders
                  ? `${data.unpaid_orders} order${data.unpaid_orders === 1 ? '' : 's'}${data.served_unpaid_orders ? ` · ${data.served_unpaid_orders} already served` : ''}`
                  : 'Everything is paid'
              }
            />
            <Stat label="Cancelled" tone="gray" value={data.cancelled_orders} sub={data.cancelled_orders ? `${formatCurrency(data.cancelled_paise)} not billed` : 'None'} />
          </StatGroup>

          {close && (
            <Callout
              tone={close.total_difference_paise === 0 && close.unpaid_orders === 0 ? 'green' : 'amber'}
              icon={close.total_difference_paise === 0 ? <CheckCircle2 /> : <TriangleAlert />}
              title={`Closed by ${close.closed_by} at ${clock(close.closed_at)}${close.revision > 1 ? ` · updated ${close.revision - 1}×` : ''}`}
              className="mb-6"
            >
              {close.total_difference_paise === 0
                ? 'The count matched the system.'
                : `The count was ${close.total_difference_paise < 0 ? 'short' : 'over'} by ${formatCurrency(Math.abs(close.total_difference_paise))}.`}
              {close.unpaid_orders > 0 && ` ${close.unpaid_orders} order${close.unpaid_orders === 1 ? ' was' : 's were'} unpaid at closing.`}
              {close.notes && <span className="block mt-1 italic">“{close.notes}”</span>}
            </Callout>
          )}

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            {/* ---------------------------------------------------------------- count & close */}
            <Card as="form" onSubmit={submit} className="self-start">
              <CardHeader
                title="Count the money"
                description="Enter what you actually have. The difference updates as you type."
              />
              <CardBody className="space-y-5">
                <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl bg-surface-alt/60 px-4 py-3">
                  <div>
                    <p className="text-[13px] font-semibold text-text">Opening float</p>
                    <p className="text-xs text-text-muted">Cash that was in the drawer when the day started.</p>
                  </div>
                  <RupeeInput value={opening} onChange={setOpening} label="Opening float" className="w-36" />
                </div>

                <div className="space-y-3">
                  {rows.map((r) => {
                    const meta = METHOD_META[r.method];
                    const Icon = meta.icon;
                    return (
                      <div key={r.method} className="rounded-xl border border-border/80 p-4">
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-surface-alt text-text-muted">
                            <Icon className="size-[18px]" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[14px] font-semibold text-text">{r.label}</p>
                            <p className="text-xs text-text-muted">
                              System: <span className="font-medium tabular-nums text-text">{formatCurrency(r.recorded_paise)}</span>
                              {' · '}
                              {r.orders} order{r.orders === 1 ? '' : 's'}
                              {r.method === 'cash' && openingPaise > 0 && (
                                <> · expected in drawer <span className="font-medium tabular-nums text-text">{formatCurrency(r.expected)}</span></>
                              )}
                            </p>
                          </div>
                          <RupeeInput
                            value={counted[r.method]}
                            onChange={(v) => setCounted((c) => ({ ...c, [r.method]: v }))}
                            label={`Counted ${r.label}`}
                            className="w-36"
                          />
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-3 pl-12">
                          <p className="text-[11px] text-text-subtle">{meta.hint}</p>
                          <DiffLabel diff={r.diff} className="shrink-0" />
                        </div>
                      </div>
                    );
                  })}
                  {other && (
                    <p className="text-xs text-text-muted">
                      {formatCurrency(other.recorded_paise)} from {other.orders} order{other.orders === 1 ? '' : 's'} was recorded with another method and is not part of the count.
                    </p>
                  )}
                </div>

                <Textarea
                  label="Notes"
                  optional
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={500}
                  placeholder="e.g. ₹200 given to the supplier from the drawer"
                  className="min-h-[64px]"
                />

                {data.unpaid_orders > 0 && (
                  <Callout tone="amber" icon={<TriangleAlert />}>
                    {data.unpaid_orders} order{data.unpaid_orders === 1 ? ' is' : 's are'} still unpaid ({formatCurrency(data.unpaid_paise)}). You can close now and close again
                    after collecting; the record updates.
                  </Callout>
                )}
              </CardBody>
              <CardFooter className="justify-between">
                <div className="text-[13px]">
                  <span className="text-text-muted">Total difference </span>
                  {totalDiff == null ? <span className="text-text-subtle">— count every method</span> : <DiffLabel diff={totalDiff} className="text-[13px]" />}
                </div>
                <Button type="submit" variant="primary" loading={closeDay.isPending} disabled={!allCounted || invalid}>
                  <Wallet />
                  {close ? 'Update close' : 'Close day'}
                </Button>
              </CardFooter>
            </Card>

            {/* ---------------------------------------------------------------- unpaid + history */}
            <div className="space-y-6">
              <Card className="overflow-hidden">
                <CardHeader
                  title={
                    <span className="flex items-center gap-2">
                      Unpaid orders
                      {unpaid.length > 0 && <Badge tone="red">{unpaid.length}</Badge>}
                    </span>
                  }
                  description="Served orders without payment come first. Open one to collect cash, UPI or card."
                />
                {unpaid.length === 0 ? (
                  <EmptyState bare icon={<CheckCircle2 />} title="Every order is paid" description="Nothing is waiting to be collected for this day." />
                ) : (
                  <ul className="divide-y divide-border/70">
                    {unpaid.map((u) => (
                      <li key={u.id}>
                        <button
                          type="button"
                          onClick={() => setOpenId(u.id)}
                          className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-alt/60"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[13px] font-semibold text-text">{u.place || `Table ${u.table_number}`}</span>
                              <Badge tone={REASON_TONE[u.reason] ?? 'gray'}>{u.reason_label}</Badge>
                            </div>
                            <p className="mt-0.5 truncate text-xs text-text-muted">
                              <span className="font-mono">{u.order_no}</span> · {u.customer_name || 'Guest'} · {clock(u.created_at)}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <span className="text-[14px] font-semibold tabular-nums text-text">{formatCurrency(u.total_paise)}</span>
                            <OrderStatusBadge status={u.order_status} />
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card className="overflow-hidden">
                <CardHeader
                  title={
                    <span className="flex items-center gap-2">
                      <History className="size-4 text-text-subtle" /> Recent closes
                    </span>
                  }
                  description={cafe?.name ? `Saved day closes for ${cafe.name}.` : undefined}
                />
                {!history?.length ? (
                  <EmptyState bare title="No closes yet" description="Your first close will appear here." />
                ) : (
                  <Table>
                    <THead>
                      <tr>
                        <TH>Day</TH>
                        <TH align="right">Collected</TH>
                        <TH align="right">Difference</TH>
                        <TH align="right">Unpaid</TH>
                      </tr>
                    </THead>
                    <TBody>
                      {history.map((h) => (
                        <TR key={h.day} onClick={() => setDay(h.day)} className={h.day === day ? 'bg-surface-alt/60' : undefined}>
                          <TD>
                            <span className="text-[13px] font-medium">{prettyDay(h.day)}</span>
                            <span className="block text-[11px] text-text-subtle">{h.closed_by} · {clock(h.closed_at)}</span>
                          </TD>
                          <TD align="right">{formatCurrency(h.collected_paise)}</TD>
                          <TD align="right">
                            <DiffLabel diff={h.total_difference_paise} />
                          </TD>
                          <TD align="right" className={h.unpaid_orders ? 'text-tone-red-fg' : 'text-text-subtle'}>
                            {h.unpaid_orders || '—'}
                          </TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                )}
              </Card>
            </div>
          </div>
        </>
      )}

      <OrderDetailDrawer orderId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}

function RupeeInput({ value, onChange, label, className }) {
  return (
    <div className={cn('relative', className)}>
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-text-subtle">₹</span>
      <Input
        inputMode="decimal"
        aria-label={label}
        placeholder="0"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ''))}
        className="pl-7 text-right tabular-nums"
      />
    </div>
  );
}

export default DayCloseView;
