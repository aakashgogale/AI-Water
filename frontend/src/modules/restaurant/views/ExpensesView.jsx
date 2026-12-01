'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight, Download, Landmark, Paperclip, Plus, Repeat } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { usePanelAuth, errorMessage } from '../api/client';
import {
  downloadCsv, uploadDocumentRequest, useExpenseCategories, useExpenses, useExpenseWrite, usePnl, usePnlTrend, useRecurringExpenses,
} from '../api/hooks';
import {
  Badge, Button, Callout, Card, CardHeader, Drawer, EmptyState, PageHeader, Segmented, Select, Skeleton, Stat, StatGroup,
  Table, TBody, TD, TH, THead, TR, TextField, Toggle,
} from '../components/ui';

/**
 * Expenses & P&L (M17). Staff with the Expenses right add expenses (and see theirs); the owner also has categories,
 * recurring expenses, corrections, voids, the monthly P&L and CSV exports. Money is paise throughout.
 */

const TZ = 'Asia/Kolkata';
const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ }).slice(0, 7);
const todayISO = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const shiftMonth = (ym, n) => {
  const [y, m] = ym.split('-').map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};
const monthLabel = (ym) => new Date(`${ym}-15T12:00:00+05:30`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: TZ });
const money = (paise) => formatCurrency((paise || 0) / 100);
const pct = (bp) => (bp == null ? '—' : `${(bp / 100).toFixed(1)}%`);
const toPaise = (text) => Math.round(Number(String(text).replace(/[^\d.]/g, '') || 0) * 100);
const newRef = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
const PAID_BY = [['cash', 'Cash'], ['upi', 'UPI'], ['card', 'Card'], ['bank', 'Bank transfer'], ['other', 'Other']];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function ExpensesView() {
  const role = usePanelAuth((s) => s.session?.role);
  const owner = role !== 'staff';
  const [tab, setTab] = React.useState('expenses');
  const [month, setMonth] = React.useState(thisMonth());
  const { data: categories, isError, error, isLoading } = useExpenseCategories();

  if (isLoading) return <Skeleton className="h-64 rounded-card" />;
  if (isError) {
    return (
      <div>
        <PageHeader title="Expenses & P&L" />
        <EmptyState icon={<Landmark />} title={error?.status === 402 ? 'Expenses are not on your plan' : 'Expenses are not available'}
          description="Track rent, salaries and bills, and see your monthly profit." />
      </div>
    );
  }
  const tabs = [{ value: 'expenses', label: 'Expenses' }, ...(owner ? [{ value: 'recurring', label: 'Recurring', icon: Repeat }, { value: 'pnl', label: 'Profit & loss' }] : [])];
  return (
    <div>
      <PageHeader title="Expenses & P&L" description={owner ? 'What the restaurant spends, and what it earns after food cost and expenses.' : 'Add expenses with their receipts.'} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented value={tab} onChange={setTab} options={tabs} label="Expenses" />
        {tab !== 'recurring' && (
          <div className="flex items-center gap-1.5">
            <Button size="icon" variant="ghost" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft /></Button>
            <span className="min-w-[9rem] text-center text-[13px] font-semibold">{monthLabel(month)}</span>
            <Button size="icon" variant="ghost" aria-label="Next month" disabled={month >= thisMonth()} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight /></Button>
          </div>
        )}
      </div>
      {tab === 'expenses' && <Expenses month={month} categories={categories} owner={owner} />}
      {tab === 'recurring' && owner && <Recurring categories={categories} />}
      {tab === 'pnl' && owner && <Pnl month={month} />}
    </div>
  );
}

// ------------------------------------------------------------------ expenses

function Expenses({ month, categories, owner }) {
  const { data, isLoading } = useExpenses(month);
  const [adding, setAdding] = React.useState(false);
  const voider = useExpenseWrite('Expense voided');
  const items = data?.items ?? [];
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
      <Card>
        <CardHeader title={`${monthLabel(month)}: ${money(data?.total_paise)}`} description={data?.gst_paise ? `Includes ${money(data.gst_paise)} GST` : undefined}
          actions={
            <div className="flex gap-1.5">
              {owner && <Button size="sm" onClick={() => downloadCsv('/v1/expenses/export.csv', { month }, `expenses-${month}.csv`)}><Download /> CSV</Button>}
              <Button variant="primary" onClick={() => setAdding(true)}><Plus /> Add expense</Button>
            </div>
          } />
        {isLoading ? <Skeleton className="m-5 h-40" /> : items.length === 0 ? (
          <EmptyState icon={<Landmark />} title="No expenses this month" description="Add rent, salaries, bills and petty cash as they happen." />
        ) : (
          <Table>
            <THead><TR><TH>Date</TH><TH>Category</TH><TH>Payee / note</TH><TH>Paid by</TH><TH className="text-right">Amount</TH>{owner && <TH />}</TR></THead>
            <TBody>
              {items.map((e) => (
                <TR key={e.id} className={cn(e.voided && 'opacity-50')}>
                  <TD className="tabular-nums">{e.date.slice(8)}/{e.date.slice(5, 7)}</TD>
                  <TD>
                    {e.category}
                    {e.kind === 'cogs' && <Badge tone="amber" className="ml-1.5">Food cost</Badge>}
                    {e.recurring && <Badge tone="blue" className="ml-1.5">Recurring</Badge>}
                  </TD>
                  <TD>
                    <div className={cn(e.voided && 'line-through')}>{e.payee || '—'}</div>
                    <div className="text-xs text-text-muted">
                      {e.note}{e.voided ? ` · voided: ${e.void_reason}` : ''}{e.created_by ? ` · ${e.created_by}` : ''}
                    </div>
                  </TD>
                  <TD className="text-xs capitalize">{e.paid_by}</TD>
                  <TD className={cn('text-right tabular-nums font-semibold', e.voided && 'line-through')}>
                    {money(e.amount_paise)}
                    {e.receipt_url && <a href={e.receipt_url} target="_blank" rel="noreferrer" className="ml-1.5 inline-flex align-middle text-text-muted" aria-label="Receipt"><Paperclip className="size-3.5" /></a>}
                  </TD>
                  {owner && (
                    <TD className="text-right">
                      {!e.voided && <Button size="sm" variant="ghost" onClick={() => {
                        const reason = window.prompt('Why void this expense? (kept in the records)');
                        if (reason && reason.trim().length >= 3) voider.mutate({ path: `/${e.id}/void`, body: { reason: reason.trim() } });
                      }}>Void</Button>}
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <Card>
        <CardHeader title="By category" />
        <ul className="divide-y divide-border px-5 pb-3 text-[13px]">
          {(data?.by_category ?? []).map((c) => (
            <li key={c.category} className="flex justify-between py-2"><span>{c.category}</span><span className="tabular-nums font-medium">{money(c.amount_paise)}</span></li>
          ))}
          {!data?.by_category?.length && <li className="py-3 text-text-muted">Nothing yet</li>}
        </ul>
      </Card>
      {adding && <AddExpense categories={categories} onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddExpense({ categories, onClose }) {
  const live = categories.filter((c) => !c.archived);
  const [form, setForm] = React.useState({ date: todayISO(), category_id: live[0]?.id || '', amount: '', gst: '', paid_by: 'cash', payee: '', note: '', receipt_url: '', ref: newRef() });
  const [uploading, setUploading] = React.useState(false);
  const [uploadError, setUploadError] = React.useState('');
  const save = useExpenseWrite('Expense added');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const attach = async (file) => {
    if (!file) return;
    setUploading(true);
    setUploadError('');
    try {
      const res = await uploadDocumentRequest(file);
      setForm((f) => ({ ...f, receipt_url: res.url }));
    } catch (err) {
      setUploadError(errorMessage(err));
    } finally {
      setUploading(false);
    }
  };
  const amount = toPaise(form.amount);
  return (
    <Drawer open onOpenChange={(o) => !o && onClose()} title="Add expense" description="Amounts include GST. Keep the receipt with it."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!amount || !form.category_id || uploading}
        onClick={() => save.mutate({ path: '', body: { client_ref: form.ref, date: form.date, category_id: form.category_id, amount_paise: amount,
          gst_paise: toPaise(form.gst), paid_by: form.paid_by, payee: form.payee.trim(), note: form.note.trim(), receipt_url: form.receipt_url || undefined } }, { onSuccess: onClose })}>Save</Button></>}>
      <div className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Date" type="date" value={form.date} max={todayISO()} onChange={set('date')} />
          <Select label="Category" value={form.category_id} onChange={set('category_id')}>
            {live.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <TextField label="Amount (₹)" inputMode="decimal" value={form.amount} onChange={set('amount')} placeholder="0.00" />
          <TextField label="GST in it (₹)" optional inputMode="decimal" value={form.gst} onChange={set('gst')} placeholder="0.00" />
          <Select label="Paid by" value={form.paid_by} onChange={set('paid_by')}>
            {PAID_BY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
          <TextField label="Paid to" optional value={form.payee} onChange={set('payee')} placeholder="e.g. Landlord, Gas agency" />
        </div>
        <TextField label="Note" optional value={form.note} onChange={set('note')} />
        <div>
          <p className="mb-1.5 text-[13px] font-medium">Receipt <span className="font-normal text-text-muted">(photo or PDF, up to 10 MB)</span></p>
          <input type="file" accept="image/jpeg,image/png,application/pdf" capture="environment" onChange={(e) => attach(e.target.files?.[0])} className="text-[13px]" />
          {uploading && <p className="mt-1 text-xs text-text-muted">Uploading…</p>}
          {form.receipt_url && <p className="mt-1 text-xs text-tone-green-fg">Receipt attached</p>}
          {uploadError && <p className="mt-1 text-xs text-tone-red-fg">{uploadError}</p>}
        </div>
      </div>
    </Drawer>
  );
}

// ------------------------------------------------------------------ recurring

function Recurring({ categories }) {
  const { data, isLoading } = useRecurringExpenses();
  const write = useExpenseWrite('Saved');
  const [adding, setAdding] = React.useState(false);
  const names = Object.fromEntries(categories.map((c) => [c.id, c.name]));
  const rows = data ?? [];
  return (
    <Card>
      <CardHeader title="Recurring expenses" description="Each month's (or week's) expense is added once, on its day."
        actions={<Button variant="primary" onClick={() => setAdding(true)}><Plus /> Add</Button>} />
      {isLoading ? <Skeleton className="m-5 h-32" /> : rows.length === 0 ? (
        <EmptyState icon={<Repeat />} title="Nothing recurring" description="Rent, salaries, a weekly gas cylinder: add them once." />
      ) : (
        <Table>
          <THead><TR><TH>Name</TH><TH>Category</TH><TH>When</TH><TH className="text-right">Amount</TH><TH>On</TH></TR></THead>
          <TBody>
            {rows.map((t) => (
              <TR key={t.id}>
                <TD className="font-medium">{t.name}{t.payee && <div className="text-xs text-text-muted">{t.payee}</div>}</TD>
                <TD>{names[t.category_id] || '—'}</TD>
                <TD className="text-[13px]">{t.every === 'month' ? `Every month on the ${t.day}` : `Every ${WEEKDAYS[t.day]}`}<div className="text-xs text-text-muted">from {t.start_date}{t.end_date ? ` to ${t.end_date}` : ''}</div></TD>
                <TD className="text-right tabular-nums font-semibold">{money(t.amount_paise)}</TD>
                <TD><Toggle checked={t.active} onChange={(v) => write.mutate({ path: `/recurring/${t.id}`, method: 'PATCH', body: { active: v } })} label={`${t.name} on`} /></TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {adding && <AddRecurring categories={categories} onClose={() => setAdding(false)} />}
    </Card>
  );
}

function AddRecurring({ categories, onClose }) {
  const live = categories.filter((c) => !c.archived);
  const [form, setForm] = React.useState({ name: '', category_id: live[0]?.id || '', amount: '', paid_by: 'bank', payee: '', every: 'month', day: '1', start_date: todayISO(), end_date: '' });
  const save = useExpenseWrite('Recurring expense added');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const amount = toPaise(form.amount);
  return (
    <Drawer open onOpenChange={(o) => !o && onClose()} title="Recurring expense" description="Added automatically on its day. Pause it any time; past ones stay."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!amount || form.name.trim().length < 2}
        onClick={() => save.mutate({ path: '/recurring', body: { name: form.name.trim(), category_id: form.category_id, amount_paise: amount, paid_by: form.paid_by,
          payee: form.payee.trim(), every: form.every, day: Number(form.day), start_date: form.start_date, end_date: form.end_date || undefined } }, { onSuccess: onClose })}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Name" value={form.name} onChange={set('name')} placeholder="e.g. Shop rent" wrapperClassName="sm:col-span-2" />
        <Select label="Category" value={form.category_id} onChange={set('category_id')}>{live.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <TextField label="Amount (₹)" inputMode="decimal" value={form.amount} onChange={set('amount')} />
        <Select label="Repeats" value={form.every} onChange={(e) => setForm({ ...form, every: e.target.value, day: e.target.value === 'month' ? '1' : '0' })}>
          <option value="month">Every month</option><option value="week">Every week</option>
        </Select>
        {form.every === 'month' ? (
          <Select label="On day" value={form.day} onChange={set('day')}>{Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}</Select>
        ) : (
          <Select label="On" value={form.day} onChange={set('day')}>{WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</Select>
        )}
        <TextField label="Starting" type="date" value={form.start_date} onChange={set('start_date')} />
        <TextField label="Ending" optional type="date" value={form.end_date} onChange={set('end_date')} />
        <Select label="Paid by" value={form.paid_by} onChange={set('paid_by')}>{PAID_BY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
        <TextField label="Paid to" optional value={form.payee} onChange={set('payee')} />
      </div>
    </Drawer>
  );
}

// ------------------------------------------------------------------ P&L

function Line({ label, value, strong, sub, tone }) {
  return (
    <div className={cn('flex items-baseline justify-between px-5 py-2 text-[13px]', strong && 'bg-surface-alt font-semibold', sub && 'pl-9 text-text-muted')}>
      <span>{label}</span>
      <span className={cn('tabular-nums', tone === 'red' && 'text-tone-red-fg', tone === 'green' && 'text-tone-green-fg')}>{value}</span>
    </div>
  );
}

function Pnl({ month }) {
  const { data: p, isLoading } = usePnl(month);
  const { data: trend } = usePnlTrend();
  if (isLoading || !p) return <Skeleton className="h-64 rounded-card" />;
  const netTone = p.net_profit_paise < 0 ? 'red' : 'green';
  return (
    <div className="grid gap-4">
      <StatGroup>
        <Stat label="Revenue" value={money(p.revenue.total_paise)} sub={`${p.revenue.orders} orders`} />
        <Stat label="Food cost" value={money(p.food_cost.total_paise)} sub={pct(p.food_cost.food_cost_bp)} />
        <Stat label="Expenses" value={money(p.operating.total_paise)} />
        <Stat label="Net profit" value={money(p.net_profit_paise)} sub={pct(p.net_margin_bp)} tone={netTone} />
      </StatGroup>
      {!p.inventory_used && (
        <Callout tone="amber" title="Food cost is only what you entered">
          Without recipes in Inventory, food cost comes only from expenses in “Raw materials (without inventory)”. Set up recipes for food cost from every order.
        </Callout>
      )}
      <Card>
        <CardHeader title={`Profit & loss · ${monthLabel(month)}`} actions={<Button size="sm" onClick={() => downloadCsv('/v1/expenses/pnl/export.csv', { months: 12 }, 'profit-and-loss.csv')}><Download /> 12 months CSV</Button>} />
        <div className="divide-y divide-border/60">
          <Line label="Food sales (after discounts)" value={money(p.revenue.net_sales_paise)} />
          <Line label="Service charge" value={money(p.revenue.service_charge_paise)} />
          <Line label="Revenue" value={money(p.revenue.total_paise)} strong />
          <Line label="Food used (from stock)" value={money(p.food_cost.stock_paise)} sub />
          <Line label="Wastage" value={money(p.food_cost.wastage_paise)} sub />
          {p.food_cost.expenses.map((e) => <Line key={e.category} label={e.category} value={money(e.amount_paise)} sub />)}
          <Line label="Food cost" value={money(p.food_cost.total_paise)} strong />
          <Line label="Gross profit" value={`${money(p.gross_profit_paise)} · ${pct(p.gross_margin_bp)}`} strong />
          {p.operating.items.map((e) => <Line key={e.category} label={e.category} value={money(e.amount_paise)} sub />)}
          <Line label="Operating expenses" value={money(p.operating.total_paise)} strong />
          <Line label="Net profit" value={`${money(p.net_profit_paise)} · ${pct(p.net_margin_bp)}`} strong tone={netTone} />
          <Line label="GST collected (owed to the government, not income)" value={money(p.revenue.gst_collected_paise)} sub />
        </div>
      </Card>
      {trend && (
        <Card>
          <CardHeader title="Last 12 months" />
          <Table>
            <THead><TR><TH>Month</TH><TH className="text-right">Revenue</TH><TH className="text-right">Food cost</TH><TH className="text-right">Expenses</TH><TH className="text-right">Net profit</TH></TR></THead>
            <TBody>
              {trend.map((t) => (
                <TR key={t.month}>
                  <TD>{monthLabel(t.month)}</TD>
                  <TD className="text-right tabular-nums">{money(t.revenue_paise)}</TD>
                  <TD className="text-right tabular-nums">{money(t.food_cost_paise)}</TD>
                  <TD className="text-right tabular-nums">{money(t.operating_paise)}</TD>
                  <TD className={cn('text-right tabular-nums font-semibold', t.net_profit_paise < 0 && 'text-tone-red-fg')}>{money(t.net_profit_paise)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </div>
  );
}

export default ExpensesView;
