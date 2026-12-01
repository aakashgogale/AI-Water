'use client';

import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { WebSocketClient } from '@/shared/realtime/websocket-client';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { useToast } from '@/shared/ui/toast';
import { PanelApiError, panelFetch, usePanelAuth } from '../api/client';
import { panelKeys } from '../api/hooks';
import { CALL_REASON_LABEL } from '../lib/order-flow';
import { notifyDesktop, playAlert, resumeRingIfNeeded, unlockAudio } from '../lib/alerts';

const PanelRealtimeContext = React.createContext('disconnected');

export function usePanelConnection() {
  return React.useContext(PanelRealtimeContext);
}

async function fetchStaffTicket() {
  try {
    const res = await panelFetch('/v1/ws-ticket', { method: 'POST' });
    return res?.ticket ? { ticket: res.ticket } : null;
  } catch (err) {
    if (err instanceof PanelApiError && (err.status === 401 || err.status === 403)) return { unauthorized: true };
    return null;
  }
}

const ORDER_EVENTS = new Set([
  'order.created',
  'order.status_changed',
  'order.items_unavailable',
  'order.updated',
  'payment.submitted',
  'payment.approved',
  'payment.rejected',
  'payment.after_close',
  'table.moved',
]);
const CALL_EVENTS = new Set(['staff.called', 'staff_call.updated']);
const FEEDBACK_EVENTS = new Set(['feedback.created', 'feedback.updated']);

/**
 * One staff socket for the whole panel. Every backend event refreshes the affected
 * queries; new orders, payments to verify and table calls also ring + toast.
 */
export function PanelRealtimeProvider({ children }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [status, setStatus] = React.useState('disconnected');

  React.useEffect(() => {
    // Phones and tablets only count the END of a tap (touchend/click) as permission to play sound,
    // not pointerdown, so listen to all of them. Capture phase: a button that stops propagation still counts.
    const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];
    const onGesture = () => unlockAudio();
    GESTURES.forEach((g) => window.addEventListener(g, onGesture, true));
    return () => GESTURES.forEach((g) => window.removeEventListener(g, onGesture, true));
  }, []);

  React.useEffect(() => {
    // The panel stays open all day: never give up reconnecting (backoff is capped at ~15s).
    const client = new WebSocketClient(undefined, { fetchTicket: fetchStaffTicket, maxReconnectAttempts: Infinity });

    // Back on wifi, or the tablet woke up / tab came to the front: reconnect now and catch up on orders.
    const wake = () => {
      if (document.visibilityState === 'hidden') return;
      resumeRingIfNeeded();
      qc.invalidateQueries({ queryKey: panelKeys.board });
      if (client.getStatus() === 'disconnected') void client.connect();
    };
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    let hasConnected = false;
    let wasDown = false;

    const unStatus = client.onStatusChange((s) => {
      setStatus(s);
      if (s === 'connected') hasConnected = true;
      if (hasConnected && (s === 'reconnecting' || s === 'disconnected')) wasDown = true;
      // Back online after a drop: refetch everything rather than trust partial replays.
      if (s === 'connected' && wasDown) {
        wasDown = false;
        qc.invalidateQueries({ queryKey: panelKeys.all });
      }
    });

    // A support "view as" session watches quietly: no rings or desktop notifications on the admin's computer.
    const watching = Boolean(usePanelAuth.getState().session?.view_as);
    const alert = (kind, title, body, variant = 'info') => {
      if (!watching) {
        playAlert(kind);
        notifyDesktop(title, body);
      }
      toast(`${title}: ${body}`, variant, 8000);
    };

    const unSub = client.subscribe((evt) => {
      const { type, data, replay } = evt;

      if (ORDER_EVENTS.has(type)) {
        qc.invalidateQueries({ queryKey: panelKeys.board });
        qc.invalidateQueries({ queryKey: panelKeys.overview });
        qc.invalidateQueries({ queryKey: panelKeys.tablesLive });
        qc.invalidateQueries({ queryKey: ['panel', 'orders'] });
        qc.invalidateQueries({ queryKey: panelKeys.dayCloseAll });
        qc.invalidateQueries({ queryKey: panelKeys.stock });
        qc.invalidateQueries({ queryKey: ['panel', 'table-bill'] });
        if (data?.order_id) qc.invalidateQueries({ queryKey: panelKeys.order(data.order_id) });
      }
      if (CALL_EVENTS.has(type)) {
        qc.invalidateQueries({ queryKey: panelKeys.calls });
        qc.invalidateQueries({ queryKey: panelKeys.overview });
        qc.invalidateQueries({ queryKey: panelKeys.tablesLive });
      }
      if (type === 'print.failed' || type === 'print.job') qc.invalidateQueries({ queryKey: panelKeys.printing });
      if (type === 'day.closed') qc.invalidateQueries({ queryKey: panelKeys.dayCloseAll });
      if (type === 'menu.stock') {
        qc.invalidateQueries({ queryKey: panelKeys.stock });
        qc.invalidateQueries({ queryKey: panelKeys.menu });
        // Orders ran it down: tell whoever is on shift so the kitchen can make more (not for a manual restock).
        if (!replay && !data?.manual) {
          if (data?.sold_out) toast(`${data.name} is now sold out`, 'warning', 8000);
          else if (data?.stock != null) toast(`Only ${data.stock} left of ${data.name}`, 'warning', 6000);
        }
      }
      if (type === 'announcement.published') {
        qc.invalidateQueries({ queryKey: ['panel', 'announcements'] });
        if (!replay) toast(`New from HelloTable: ${data?.title ?? 'an announcement'}`, data?.severity === 'critical' ? 'danger' : 'info', 8000);
      }
      if (type === 'support.replied') {
        qc.invalidateQueries({ queryKey: ['panel', 'support'] });
        if (!replay) toast(`HelloTable support replied: ${data?.subject ?? 'your request'}`, 'info', 8000);
      }
      if (FEEDBACK_EVENTS.has(type)) {
        qc.invalidateQueries({ queryKey: panelKeys.feedback });
        qc.invalidateQueries({ queryKey: ['panel', 'brief'] });
        qc.invalidateQueries({ queryKey: ['panel', 'brief-history'] });
      }
      if (replay) return;

      const table = data?.place || (data?.table_number ? `Table ${data.table_number}` : 'A table');
      if (type === 'order.created' && data?.source === 'staff') {
        // Entered at the counter: the kitchen sees the ticket; no ring, the person who took it already knows.
        toast(`${table} sent to the kitchen · ${formatCurrency(data?.total_paise)}`, 'default', 4000);
      } else if (type === 'order.created') {
        const awaiting = data?.order_status === 'awaiting_payment';
        const note = data?.note ? ` · Note: ${data.note}` : '';
        alert('order', 'New order', `${table} · ${formatCurrency(data?.total_paise)}${awaiting ? ' · awaiting payment' : ''}${note}`, 'info');
      } else if (type === 'payment.submitted') {
        alert('payment', 'Payment to verify', `${table} · UTR ${data?.utr ?? 'not given'}`, 'warning');
      } else if (type === 'staff.called') {
        const reason = CALL_REASON_LABEL[data?.reason ?? 'other'] ?? 'Assistance';
        alert('call', table, reason, 'warning');
      } else if (type === 'feedback.created' && data?.sentiment === 'negative') {
        const who = data?.wants_manager ? ' · wants the manager' : '';
        alert('complaint', `${table} is unhappy`, `Rated ${data?.rating}★${who}`, 'danger');
      } else if (type === 'feedback.created' && data?.rating >= 4) {
        toast(`${table} rated their meal ${data.rating}★`, 'success', 4000);
      } else if (type === 'print.failed') {
        const what = data?.kot_no ? `KOT #${data.kot_no}` : 'A ticket';
        alert('call', `${what} didn't print`, `${data?.place ?? ''} on ${data?.printer ?? 'the printer'}: ${data?.error ?? 'printer error'}`.trim(), 'danger');
      } else if (type === 'payment.after_close') {
        const refunding = ['processed', 'pending'].includes(data?.refund_status);
        const what = `${table} paid ${formatCurrency(data?.amount_paise)} after the order was ${data?.order_status ?? 'closed'}`;
        if (refunding) toast(`${what} · refunded to the guest automatically`, 'default', 8000);
        else if (data?.refund_status === 'held') alert('payment', 'Late payment', `${what} · open the order in History to refund or keep it`, 'warning');
        else alert('payment', 'Refund needed', `${what} · open the order in History to retry the refund`, 'danger');
      } else if (type === 'order.status_changed' && data?.order_status === 'expired') {
        toast(`${table}: unpaid order expired`, 'default', 5000);
      } else if (type === 'order.items_unavailable') {
        // Every screen (kitchen, counter) learns that these won't be made; the guest has already been told.
        const what = (data?.items ?? []).join(', ') || 'A dish';
        toast(`${table}: ${what} taken off, not available`, 'default', 6000);
      }
    });

    client.connect();
    return () => {
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
      unStatus();
      unSub();
      client.close();
    };
  }, [qc, toast]);

  return <PanelRealtimeContext.Provider value={status}>{children}</PanelRealtimeContext.Provider>;
}

export default PanelRealtimeProvider;

