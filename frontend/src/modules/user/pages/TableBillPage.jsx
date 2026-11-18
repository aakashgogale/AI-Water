import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ArrowRight, BellRing, CheckCircle2, ChevronDown, Clock, Receipt, UserRound, Users } from 'lucide-react';
import { Button } from '@/shared/components/Button';
import { BottomNav } from '../components/BottomNav';
import { UpiPay } from '../components/UpiPay';
import { useUserSession } from '../context/UserSessionContext';
import { userApiService } from '../services/userApiService';

const REFRESH_MS = 8_000;
const card = 'rounded-2xl bg-white shadow-[0_1px_3px_rgba(0,0,0,0.06)]';
const money = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const timeOf = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');

const STATUS = {
  awaiting_payment: 'Waiting for payment',
  new: 'Sent to kitchen',
  preparing: 'Being prepared',
  ready: 'Ready',
  served: 'Served',
};

function Line({ label, value, strong = false, tone = 'text-zinc-600' }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${strong ? 'text-zinc-900' : tone}`}>
      <span className={strong ? 'text-sm font-bold' : 'text-xs'}>{label}</span>
      <span className={`tabular-nums ${strong ? 'text-lg font-extrabold tracking-tight' : 'text-xs font-semibold'}`}>{value}</span>
    </div>
  );
}

/** Where the bill stands, in one line the guest can trust: paid, being confirmed, or asked for. */
function StatusNote({ bill }) {
  if (bill.toPay <= 0 && bill.confirming <= 0) {
    return (
      <div className="flex items-start gap-3 rounded-2xl bg-emerald-50 p-4 text-emerald-800">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="text-sm font-bold">All paid. Thank you!</p>
          <p className="text-xs text-emerald-700">Everything ordered at your table is settled.</p>
        </div>
      </div>
    );
  }
  if (bill.toPay <= 0) {
    return (
      <div className="flex items-start gap-3 rounded-2xl bg-amber-50 p-4 text-amber-900">
        <Clock className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="text-sm font-bold">{money(bill.confirming)} being confirmed</p>
          <p className="text-xs text-amber-800">The restaurant is checking your UPI payment.</p>
        </div>
      </div>
    );
  }
  if (bill.upiReference) {
    return (
      <div className="flex items-start gap-3 rounded-2xl bg-amber-50 p-4 text-amber-900">
        <Clock className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="min-w-0">
          <p className="text-sm font-bold">UPI payment sent to the staff</p>
          <p className="text-xs text-amber-800 break-all">
            Reference {bill.upiReference}. They will check it and close the bill. No need to pay again.
          </p>
        </div>
      </div>
    );
  }
  if (bill.billRequested) {
    return (
      <div className="flex items-start gap-3 rounded-2xl bg-zinc-900 p-4 text-white">
        <BellRing className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="text-sm font-bold">{bill.billAcknowledged ? 'A staff member is coming with your bill' : 'Bill requested'}</p>
          <p className="text-xs text-white/75">Staff have the total for Table {bill.tableNumber}. Pay once for the whole table.</p>
        </div>
      </div>
    );
  }
  return null;
}

/**
 * One running bill per table visit: every round ordered at the table, from every phone, in one bill that is paid
 * once at the end. "Ask for the bill" tells the staff the total; paying by UPI sends them the reference to check.
 */
export function TableBillPage() {
  const navigate = useNavigate();
  const { session } = useUserSession();
  const [bill, setBill] = useState(null);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);
  const [showUpi, setShowUpi] = useState(false);

  const load = useCallback(async () => {
    try {
      setBill(await userApiService.getTableBill());
      setError('');
    } catch (err) {
      setError(err.message || 'The bill could not be loaded. Please try again.');
    }
  }, []);

  useEffect(() => {
    load();
    // Staff settle or acknowledge from the panel: keep the bill current while it is on screen.
    const timer = setInterval(() => !document.hidden && load(), REFRESH_MS);
    const onVisible = () => !document.hidden && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  const askForBill = async () => {
    setAsking(true);
    setError('');
    try {
      setBill(await userApiService.requestTableBill({ method: 'counter' }));
    } catch (err) {
      setError(err.message || 'The staff could not be told. Please try again or call a waiter.');
      load();
    } finally {
      setAsking(false);
    }
  };

  const table = bill?.tableNumber || session.tableNumber;
  const unpaidRounds = bill ? bill.rounds.filter((r) => !r.paid).length : 0;
  const shared = bill ? bill.rounds.some((r) => !r.mine) : false;

  return (
    <div className="min-h-dvh bg-zinc-100 sm:bg-zinc-200/60 flex justify-center items-start">
      <div className="w-full max-w-md bg-[#f4f4f5] min-h-dvh sm:border-x sm:border-zinc-200/80 sm:shadow-xl flex flex-col px-4 pt-5 pb-28 relative overflow-hidden">
        <header className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="w-11 h-11 shrink-0 rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.1)] flex items-center justify-center text-zinc-900 active:scale-95 transition cursor-pointer"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-zinc-900 tracking-tight">Table bill</h1>
            <p className="text-xs text-zinc-500 truncate">{table ? `Table ${table} · ` : ''}everything ordered this visit</p>
          </div>
        </header>

        <div className="space-y-3 pt-5 flex-1">
          {error && (
            <p role="alert" className="flex items-start gap-2 rounded-2xl bg-rose-50 p-3.5 text-sm text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              {error}
            </p>
          )}

          {!bill && !error && <div className={`${card} p-6 text-center text-xs text-zinc-400`}>Loading the bill...</div>}

          {bill && bill.rounds.length === 0 && (
            <div className={`${card} flex flex-col items-center gap-3 p-8 text-center`}>
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-zinc-100 text-zinc-400">
                <Receipt className="h-7 w-7" />
              </span>
              <p className="text-sm font-bold text-zinc-800">Nothing ordered at your table yet</p>
              <p className="max-w-xs text-xs text-zinc-500">Every order from this table adds up here, so you pay once at the end.</p>
              <Button variant="primary" size="sm" onClick={() => navigate('/user/menu')} rightIcon={ArrowRight}>
                Explore menu
              </Button>
            </div>
          )}

          {bill && bill.rounds.length > 0 && (
            <>
              <StatusNote bill={bill} />

              {shared && (
                <p className="flex items-center gap-2 px-1 text-xs text-zinc-500">
                  <Users className="h-3.5 w-3.5 shrink-0" />
                  Includes orders from everyone at your table.
                </p>
              )}

              {bill.rounds.map((round, idx) => (
                <section key={round.orderNo} className={`${card} p-4 space-y-2.5`} aria-label={`Order ${idx + 1}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-zinc-900">
                        Order {idx + 1}
                        <span className="ml-1.5 font-mono text-[11px] font-semibold text-zinc-400">{round.orderNo}</span>
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        {timeOf(round.placedAt)} · {STATUS[round.orderStatus] || 'Received'}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {round.mine ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-diner/20 px-2 py-0.5 text-[10px] font-bold text-zinc-800">
                          <UserRound className="h-3 w-3" /> You
                        </span>
                      ) : (
                        <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-bold text-zinc-600">Table</span>
                      )}
                      {round.paid && <span className="text-[10px] font-bold text-emerald-600">Paid</span>}
                      {round.confirmingPayment && <span className="text-[10px] font-bold text-amber-600">Confirming UPI</span>}
                    </div>
                  </div>
                  <ul className="space-y-1 border-t border-dashed border-zinc-200 pt-2.5">
                    {round.items.map((item, i) => (
                      <li key={`${round.orderNo}-${i}`} className="flex items-baseline justify-between gap-3 text-xs">
                        <span className="min-w-0 text-zinc-700">
                          <span className="font-semibold tabular-nums text-zinc-900">{item.quantity} ×</span> {item.name}
                          {item.variant ? <span className="text-zinc-400"> · {item.variant}</span> : null}
                        </span>
                        <span className="shrink-0 tabular-nums text-zinc-600">{money(item.total)}</span>
                      </li>
                    ))}
                  </ul>
                  <Line label="Order total" value={money(round.total)} tone="text-zinc-800" />
                </section>
              ))}

              <section className={`${card} p-4 space-y-2`} aria-label="Bill total">
                <Line label="Items" value={money(bill.subtotal)} />
                {bill.discount > 0 && <Line label="Discount" value={`− ${money(bill.discount)}`} tone="text-emerald-700" />}
                {bill.taxesAndCharges > 0 && <Line label="Taxes and charges" value={money(bill.taxesAndCharges)} />}
                <div className="border-t border-zinc-100 pt-2">
                  <Line label="Table total" value={money(bill.total)} tone="text-zinc-800" />
                </div>
                {bill.paid > 0 && <Line label="Already paid" value={`− ${money(bill.paid)}`} tone="text-emerald-700" />}
                {bill.confirming > 0 && <Line label="Being confirmed" value={`− ${money(bill.confirming)}`} tone="text-amber-700" />}
                <div className="border-t border-zinc-100 pt-2">
                  <Line label="To pay" value={money(bill.toPay)} strong />
                </div>
                {bill.notServed > 0 && bill.toPay > 0 && (
                  <p className="text-[11px] text-zinc-500">
                    {bill.notServed} order{bill.notServed > 1 ? 's are' : ' is'} still on the way. Anything else you order adds to this bill.
                  </p>
                )}
              </section>

              {bill.toPay > 0 && (
                <div className="space-y-2.5">
                  <Button
                    variant="primary"
                    onClick={askForBill}
                    isLoading={asking}
                    disabled={bill.billRequested}
                    className="w-full rounded-2xl py-3.5 text-sm font-bold"
                  >
                    {bill.billRequested ? 'Bill requested' : `Ask for the bill · ${money(bill.toPay)}`}
                  </Button>
                  <p className="px-1 text-center text-[11px] text-zinc-500">
                    Pay once for {unpaidRounds > 1 ? `all ${unpaidRounds} orders` : 'the table'}, by cash, card or UPI. Staff can split it between you.
                  </p>

                  {bill.upi && !bill.upiReference && (
                    <div className={`${card} overflow-hidden`}>
                      <button
                        type="button"
                        onClick={() => setShowUpi((v) => !v)}
                        aria-expanded={showUpi}
                        className="flex w-full items-center justify-between gap-3 p-4 text-left cursor-pointer"
                      >
                        <span>
                          <span className="block text-sm font-bold text-zinc-900">Pay {money(bill.toPay)} now by UPI</span>
                          <span className="block text-xs text-zinc-500">One payment for the whole table</span>
                        </span>
                        <ChevronDown className={`h-5 w-5 shrink-0 text-zinc-400 transition-transform ${showUpi ? 'rotate-180' : ''}`} />
                      </button>
                      {showUpi && (
                        <div className="border-t border-zinc-100 p-4">
                          <UpiPay
                            order={{
                              id: 'table-bill',
                              upi: bill.upi,
                              totalAmount: bill.toPay,
                              orderId: `Table ${bill.tableNumber}`,
                              upiNote: `Table ${bill.tableNumber} bill`,
                            }}
                            sendReference={(utr) => userApiService.requestTableBill({ method: 'upi', utr })}
                            onSubmitted={(updated) => {
                              setBill(updated);
                              setShowUpi(false);
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <BottomNav />
      </div>
    </div>
  );
}

export default TableBillPage;
