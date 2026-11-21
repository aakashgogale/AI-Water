/**
 * KOT (kitchen order ticket): a narrow slip for an 80 mm thermal printer (prints fine on A4 too) with the
 * place, order number, the guest's note in a bold box above the dishes (read first, so it is never missed), and
 * every dish with its add-ons and notes. Prices are left off: the kitchen does not need them.
 */
import { ORDER_TYPE_META, isCounterOrder, orderNo, orderPlace } from './order-flow';

const AUTO_PRINT_KEY = 'ht.kot.autoPrint';

/** Whether accepting an order also prints its KOT on this device (set per device, like the order sound). */
export function isKotAutoPrint() {
  try {
    return localStorage.getItem(AUTO_PRINT_KEY) === 'on';
  } catch {
    return false;
  }
}

export function setKotAutoPrint(on) {
  try {
    localStorage.setItem(AUTO_PRINT_KEY, on ? 'on' : 'off');
  } catch {
    // private mode: the switch just doesn't stick
  }
}

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function timeLabel(iso) {
  const at = iso ? new Date(iso) : new Date();
  return at.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export function kotHtml(order, { cafeName } = {}) {
  const items = (order.items ?? [])
    .map((item) => {
      const addOns = (item.selected_add_ons ?? item.add_ons ?? []).map((a) => a?.name || a).filter(Boolean);
      const note = item.special_instructions ?? item.notes;
      // A combo lists every dish the kitchen makes for it (per combo x combos ordered).
      const parts = (item.combo_parts ?? []).map((p) => `${(Number(item.quantity) || 1) * (Number(p.quantity) || 1)} × ${p.name}`);
      return `<li>
        <div class="row"><b class="qty">${esc(item.quantity)} ×</b><span>${esc(item.name)}</span></div>
        ${parts.map((p) => `<div class="part">– ${esc(p)}</div>`).join('')}
        ${addOns.length ? `<div class="sub">+ ${addOns.map(esc).join(', ')}</div>` : ''}
        ${note ? `<div class="item-note">» ${esc(note)}</div>` : ''}
      </li>`;
    })
    .join('');
  const type = isCounterOrder(order) ? ORDER_TYPE_META[order.order_type].label : 'Dine-in';
  const count = (order.items ?? []).reduce((n, i) => n + (Number(i.quantity) || 0), 0);

  return `<!doctype html><html><head><meta charset="utf-8"><title>KOT ${esc(order.order_no || orderNo(order.id))}</title>
<style>
  @page { size: 80mm auto; margin: 4mm; }
  * { box-sizing: border-box; }
  body { font-family: ui-monospace, Menlo, Consolas, monospace; color: #000; margin: 0 auto; max-width: 72mm; font-size: 13px; }
  h1 { font-size: 15px; margin: 0; text-align: center; letter-spacing: .08em; }
  .cafe { text-align: center; font-size: 11px; margin-top: 2px; }
  .place { font-size: 20px; font-weight: 800; text-align: center; margin: 8px 0 2px; }
  .meta { display: flex; justify-content: space-between; font-size: 11px; }
  hr { border: 0; border-top: 1px dashed #000; margin: 8px 0; }
  ul { list-style: none; padding: 0; margin: 0; }
  li { padding: 4px 0; }
  .row { display: flex; gap: 6px; font-size: 15px; }
  .qty { min-width: 30px; }
  .sub { padding-left: 36px; font-size: 11px; }
  .part { padding-left: 36px; font-size: 13px; font-weight: 700; }
  .item-note { padding-left: 36px; font-weight: 700; font-size: 12px; }
  .note { border: 2px solid #000; padding: 6px 8px; margin-top: 8px; font-size: 15px; font-weight: 800; white-space: pre-wrap; word-break: break-word; }
  .note small { display: block; font-size: 10px; letter-spacing: .1em; font-weight: 700; }
  .foot { text-align: center; font-size: 10px; margin-top: 8px; }
</style></head><body>
  <h1>KITCHEN ORDER TICKET</h1>
  ${cafeName ? `<div class="cafe">${esc(cafeName)}</div>` : ''}
  <div class="place">${esc(orderPlace(order))}</div>
  <div class="meta"><span>${esc(order.order_no || orderNo(order.id))}</span><span>${esc(type)}</span></div>
  <div class="meta"><span>${esc(order.customer_name || 'Guest')}</span><span>${esc(timeLabel(order.created_at))}</span></div>
  ${order.pickup_time ? `<div class="meta"><b>Pickup ${esc(order.pickup_time)}</b></div>` : ''}
  ${order.special_instructions ? `<div class="note"><small>NOTE FROM GUEST</small>${esc(order.special_instructions)}</div>` : ''}
  <hr>
  <ul>${items}</ul>
  <hr>
  <div class="meta"><span>${count} item${count === 1 ? '' : 's'}</span><span>Printed ${esc(timeLabel())}</span></div>
  <div class="foot">— HelloTable —</div>
  <script>window.onload = function () { window.focus(); window.print(); }; window.onafterprint = function () { window.close(); };</script>
</body></html>`;
}

/** Opens the KOT in a small window and starts printing. Call it from a tap so pop-up blockers allow it. */
export function printKot(order, options) {
  const win = window.open('', '_blank', 'width=380,height=640');
  if (!win) throw new Error('Allow pop-ups for this site to print KOTs');
  win.document.open();
  win.document.write(kotHtml(order, options));
  win.document.close();
}
