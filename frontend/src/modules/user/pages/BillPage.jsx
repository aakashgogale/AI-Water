import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { AlertCircle, Printer } from 'lucide-react';
import { Button } from '@/shared/components/Button';
import { WhatsAppIcon } from '@/shared/components/WhatsAppIcon';
import { HelloTableLogo } from '@/shared/brand';
import { formatDate } from '@/shared/utils/formatters';
import { assetUrl, userApiService } from '../services/userApiService';

const money = (value) => `₹${Number(value || 0).toFixed(2)}`;

/**
 * The bill link the restaurant sends on WhatsApp (/bill/<order>?token=…). It opens on any phone without a table
 * session: the order's private tracking token is the only key, and the page only shows that one bill.
 */
export function BillPage() {
  const { orderId } = useParams();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const order = { id: orderId, trackingToken: token };
  const [state, setState] = useState({ status: token ? 'loading' : 'invalid', bill: null });

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    userApiService
      .getBill(order)
      .then((bill) => active && setState({ status: 'ready', bill }))
      .catch(() => active && setState({ status: 'invalid', bill: null }));
    return () => {
      active = false;
    };
  }, [orderId, token]);

  const { bill } = state;
  const paid = bill && ['paid', 'verified'].includes(bill.payment_status);

  return (
    <div className="min-h-dvh bg-zinc-100 px-3 sm:px-4 py-6 sm:py-8 flex justify-center items-start">
      <div className="w-full max-w-sm">
        {state.status === 'loading' && (
          <div className="space-y-3 rounded-3xl bg-white p-4 sm:p-6 shadow-sm" aria-busy="true">
            <div className="mx-auto h-4 w-32 animate-pulse rounded bg-zinc-100" />
            <div className="h-24 animate-pulse rounded-xl bg-zinc-100" />
            <div className="h-10 animate-pulse rounded-xl bg-zinc-100" />
          </div>
        )}

        {state.status === 'invalid' && (
          <div className="rounded-3xl bg-white p-4 sm:p-6 text-center shadow-sm">
            <AlertCircle className="mx-auto h-8 w-8 text-zinc-400" />
            <h1 className="mt-3 text-base font-bold text-zinc-900">This bill link isn&apos;t valid</h1>
            <p className="mt-1 text-sm text-zinc-500">Ask the restaurant to send the bill again.</p>
          </div>
        )}

        {bill && (
          <article className="overflow-hidden rounded-3xl bg-white shadow-sm">
            <header className="border-b border-dashed border-zinc-200 px-4 sm:px-6 pb-4 pt-6 text-center">
              {bill.logo_url && (
                <img
                  src={assetUrl(bill.logo_url)}
                  alt=""
                  className="mx-auto mb-2 size-14 rounded-2xl border border-zinc-200 bg-white object-cover"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              )}
              <h1 className="text-lg font-black tracking-tight text-zinc-950">{bill.cafe_name}</h1>
              {bill.header_text && <p className="whitespace-pre-line text-[11px] text-zinc-500">{bill.header_text}</p>}
              {bill.gstin && <p className="text-[11px] text-zinc-400">GSTIN {bill.gstin}</p>}
              {bill.customer_name && <p className="text-xs text-zinc-500">{bill.customer_name}</p>}
              <p className="mt-1 text-xs text-zinc-500">
                Bill {bill.bill_number}
                {bill.table_number ? ` · Table ${bill.table_number}` : ''} · {formatDate(bill.created_at)}
              </p>
              <span
                className={`mt-3 inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${paid ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}
              >
                {paid ? 'Paid' : 'Payment pending'}
              </span>
            </header>

            <div className="space-y-2 px-4 sm:px-6 py-4 text-sm">
              {bill.items.map((item, idx) => (
                <div key={`${item.name}-${idx}`} className="flex justify-between gap-3 text-zinc-700">
                  <span className="min-w-0">
                    <span className="font-semibold text-zinc-900">{item.quantity}×</span> {item.name}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{money(item.line_total)}</span>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 border-t border-dashed border-zinc-200 px-4 sm:px-6 py-4 text-sm text-zinc-600">
              <div className="flex justify-between"><span>Subtotal</span><span className="tabular-nums">{money(bill.subtotal)}</span></div>
              {bill.discount > 0 && <div className="flex justify-between"><span>Discount</span><span className="tabular-nums">-{money(bill.discount)}</span></div>}
              {bill.tax > 0 && <div className="flex justify-between"><span>Taxes &amp; charges</span><span className="tabular-nums">{money(bill.tax)}</span></div>}
              <div className="flex justify-between border-t border-zinc-200 pt-2 text-base font-black text-zinc-950">
                <span>Total</span><span className="tabular-nums">{money(bill.total)}</span>
              </div>
            </div>

            {!paid && bill.upi_link && (
              <div className="px-4 sm:px-6 pb-3">
                <a href={bill.upi_link} className="flex w-full items-center justify-center rounded-full bg-emerald-600 py-3 text-sm font-bold text-white">
                  Pay {money(bill.total)} by UPI
                </a>
              </div>
            )}
            {bill.footer_text && <p className="whitespace-pre-line px-4 sm:px-6 pb-3 text-center text-xs text-zinc-500">{bill.footer_text}</p>}
            <div className="space-y-2 px-4 sm:px-6 pb-6">
              <Button
                variant="primary"
                size="full"
                className="rounded-full"
                leftIcon={Printer}
                onClick={() => window.open(userApiService.billHtmlUrl(order), '_blank', 'noopener')}
              >
                Print or save as PDF
              </Button>
              <Button
                variant="secondary"
                size="full"
                className="rounded-full"
                leftIcon={WhatsAppIcon}
                onClick={() => window.open(userApiService.billWhatsAppUrl(bill, order), '_blank', 'noopener')}
              >
                Share on WhatsApp
              </Button>
            </div>
          </article>
        )}

        <p className="mt-5 flex items-center justify-center gap-1.5 text-[11px] text-zinc-400">
          Powered by <HelloTableLogo className="h-3 text-zinc-500" />
        </p>
      </div>
    </div>
  );
}

export default BillPage;
