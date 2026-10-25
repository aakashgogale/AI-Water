'use client';

import * as React from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  IndianRupee,
  MessageCircle,
  Phone,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { Skeleton } from '@/shared/ui/skeleton';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { formatDateTimeIST } from '@/shared/lib/formatTime';
import { usePanelAuth } from '../api/client';
import { useCustomers } from '../api/hooks';
import { EmptyState, OwnerOnly, PageHeader, TextField, Toggle, downloadCsv } from '../components/ui';

export function CustomersView() {
  const role = usePanelAuth((s) => s.session?.role);
  const [search, setSearch] = React.useState('');
  const [q, setQ] = React.useState('');
  const [consentOnly, setConsentOnly] = React.useState(false);
  const { data: customers = [], isLoading } = useCustomers(q, consentOnly);

  React.useEffect(() => {
    const id = setTimeout(() => setQ(search.trim()), 350);
    return () => clearTimeout(id);
  }, [search]);

  if (role === 'staff') return <OwnerOnly />;

  const totalGuests = customers.length;
  const repeatGuests = customers.filter((c) => c.visits > 1).length;
  const consentedCount = customers.filter((c) => c.marketing_consent).length;
  const totalLTV = customers.reduce((sum, c) => sum + (c.total_spend_paise || 0), 0);

  return (
    <>
      <PageHeader
        title="Diner Directory & CRM"
        subtitle="Guest profiles captured when diners order from tables. Track repeat visits, average spend, and DPDP marketing consent."
        actions={
          <Button
            size="sm"
            variant="secondary"
            className="shadow-xs font-semibold"
            disabled={!customers.length}
            onClick={() =>
              downloadCsv(`customers-crm${consentOnly ? '-consented' : ''}.csv`, [
                ['Name', 'Phone', 'Marketing Consent', 'Visits', 'Orders', 'Total Spend (₹)', 'Last Order (IST)'],
                ...customers.map((c) => [
                  c.name ?? '',
                  c.phone,
                  c.marketing_consent ? 'yes' : 'no',
                  c.visits,
                  c.orders,
                  c.total_spend_paise / 100,
                  formatDateTimeIST(c.last_order_at),
                ]),
              ])
            }
          >
            <Download className="w-4 h-4 mr-1.5" /> Export Customers CSV
          </Button>
        }
      />

      {/* Top Level Metric Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <div className="p-4 rounded-xl border border-border/80 bg-surface shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-text-muted">Total Diners</p>
            <p className="text-2xl font-black text-text mt-0.5 tabular-nums">{totalGuests}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center font-bold">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border/80 bg-surface shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400">Repeat Guests</p>
            <p className="text-2xl font-black text-text mt-0.5 tabular-nums">{repeatGuests}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
            <UserCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border/80 bg-surface shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">DPDP Opted In</p>
            <p className="text-2xl font-black text-text mt-0.5 tabular-nums">{consentedCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border/80 bg-surface shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-purple-600 dark:text-purple-400">Total Customer Spend</p>
            <p className="text-2xl font-black text-text mt-0.5 tabular-nums">
              {formatCurrency(totalLTV)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center font-bold">
            <IndianRupee className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="mb-4 p-3 bg-surface rounded-2xl border border-border/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
          <input
            type="text"
            placeholder="Search by customer name or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-border bg-bg text-text placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-brand-500"
          />
        </div>

        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer select-none">
            <Toggle size="sm" checked={consentOnly} onChange={setConsentOnly} />
            <span>Only guests who opted-in for offers (DPDP compliant)</span>
          </label>
        </div>
      </div>

      {isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : customers.length === 0 ? (
        <div className="py-16 bg-surface rounded-2xl border border-border/80 shadow-xs">
          <EmptyState
            icon={<Users className="w-12 h-12 text-brand-500" />}
            title="No customers recorded"
            body="Guest profiles appear here when diners enter their mobile number while ordering at the table."
          />
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-alt/70 text-left text-xs uppercase tracking-wider text-text-muted">
                <tr>
                  <th className="px-4 py-3">Guest Profile</th>
                  <th className="px-4 py-3">Phone & Contact</th>
                  <th className="px-4 py-3">Marketing Consent</th>
                  <th className="px-4 py-3 text-right">Total Visits</th>
                  <th className="px-4 py-3 text-right">Orders Placed</th>
                  <th className="px-4 py-3 text-right">Lifetime Spend</th>
                  <th className="px-4 py-3">Last Visit (IST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {customers.map((c) => {
                  const initials = (c.name || 'Guest')
                    .split(' ')
                    .map((n) => n[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase();

                  return (
                    <tr key={c.id} className="hover:bg-surface-alt/40 transition-colors">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300 font-black text-xs flex items-center justify-center shrink-0 border border-brand-200/60">
                            {initials}
                          </div>
                          <div>
                            <p className="font-bold text-text">{c.name || 'Guest Diner'}</p>
                            <span className="text-[11px] text-text-muted">
                              {c.visits > 1 ? (
                                <span className="text-brand-600 font-semibold">Loyal Guest</span>
                              ) : (
                                'First-time Visitor'
                              )}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-text tabular-nums">
                          <Phone className="w-3.5 h-3.5 text-text-muted" />
                          {c.phone}
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        {c.marketing_consent ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" /> Opted In
                          </span>
                        ) : (
                          <span className="inline-flex items-center text-xs font-medium text-text-muted bg-surface-alt px-2 py-0.5 rounded-full">
                            No Consent
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right font-black text-text tabular-nums">
                        {c.visits}
                      </td>

                      <td className="px-4 py-3 text-right font-semibold text-text-muted tabular-nums">
                        {c.orders}
                      </td>

                      <td className="px-4 py-3 text-right font-black text-text tabular-nums text-sm">
                        {formatCurrency(c.total_spend_paise)}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap text-xs text-text-muted tabular-nums">
                        {formatDateTimeIST(c.last_order_at) || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
