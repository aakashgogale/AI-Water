'use client';

import * as React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Banknote,
  History,
  Star,
  CheckCircle2,
  Clock,
  CreditCard,
  LayoutGrid,
  List,
  Minus,
  Phone,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
  Smartphone,
  StickyNote,
  Trash2,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { loyaltyGuest, posQuoteRequest, useCafe, useCombosAvailable, useCreateStaffOrder, useFlags, useFullMenu, useTables } from '../api/hooks';
import { buildIndex, parseQuery, readRecent, rememberRecent, searchItems } from '../lib/posSearch';
import { PrintBillButton } from '../components/PrintBillButton';
import { errorMessage, panelFetch } from '../api/client';
import { orderNo, orderPlace } from '../lib/order-flow';
import { enqueue as queueOffline, flush as flushOffline, queued as offlineQueued } from '../lib/offlineOutbox';
import { parseSpokenOrder } from '../lib/voiceOrder';
import { VoiceButton } from '@/modules/user/components/VoiceButton';
import { useToast } from '@/shared/ui/toast';
import {
  Badge,
  Button,
  Card,
  ChipToggle,
  Drawer,
  EmptyState,
  Input,
  Kbd,
  PageHeader,
  Segmented,
  Skeleton,
  Textarea,
} from '../components/ui';
import { FoodTypeMark, assetUrl, foodTypeOf, isLowStock, isSoldOutByStock, menuCategories, slotLabel, slotOpenNow, stockLeft } from './menu/menuShared';

const TYPE_KEY = 'panel_pos_type';
const ORDER_TYPES = [
  { value: 'takeaway', label: 'Parcel', icon: ShoppingBag },
  { value: 'dine_in', label: 'Dine-in', icon: UtensilsCrossed },
  { value: 'phone', label: 'Phone', icon: Phone },
];
const PAY_OPTIONS = [
  { value: '', label: 'Pay later', icon: Clock },
  { value: 'cash', label: 'Cash', icon: Banknote },
  { value: 'manual_upi', label: 'UPI', icon: Smartphone },
  { value: 'card', label: 'Card', icon: CreditCard },
];

const newKey = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `pos-${Date.now()}-${Math.random().toString(36).slice(2)}`);

const lineKey = (l) =>
  [
    l.itemId,
    l.variantId || '',
    [...l.addOns.map((a) => a.id)].sort().join('+'),
    (l.comboPicks || []).map((p) => `${p.group_id}:${p.item_id}`).sort().join('+'),
    (l.note || '').trim(),
    l.course || 0,
    l.hold ? 'hold' : '',
  ].join('|');

/** A dish that can go into a combo now (on the menu, switched on, not sold out). */
const canServe = (dish) => Boolean(dish) && dish.status === 'published' && dish.is_available !== false && !isSoldOutByStock(dish);

/** A combo's choice groups with only the options that can be served now (each option with its dish). */
function comboGroups(item, byId) {
  return (item.combo_choices ?? []).map((g) => ({
    ...g,
    options: (g.options ?? []).map((o) => ({ ...o, dish: byId.get(o.item_id) })).filter((o) => canServe(o.dish)),
  }));
}

/** Price shown before the server's quote arrives (the quote is what gets charged). */
function estimate(line) {
  return (line.unitPrice + line.addOns.reduce((s, a) => s + (a.price_paise || 0), 0)) * line.quantity;
}

function readType() {
  try {
    return localStorage.getItem(TYPE_KEY) || 'takeaway';
  } catch {
    return 'takeaway';
  }
}

export function NewOrderView() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { data: menu, isLoading: menuLoading } = useFullMenu();
  const combos = useCombosAvailable();
  const { data: tables } = useTables();
  const create = useCreateStaffOrder();
  const searchRef = React.useRef(null);
  const { data: flags } = useFlags();
  // Fast billing (codes, initials, 3* quantities, F1-F4): on unless switched off for this restaurant.
  const fast = flags?.['pos.fast_billing'] !== false;
  const [active, setActive] = React.useState(0); // highlighted search result: arrow keys move it, Enter adds it
  const [settleWith, setSettleWith] = React.useState(0); // F1-F4 pressed: place the order once its price is ready
  const [recentIds, setRecentIds] = React.useState(readRecent);
  const pendingQty = React.useRef(1); // "3*" typed before a dish that opens the size / add-on picker

  const [search, setSearch] = React.useState('');
  const [category, setCategory] = React.useState('all');
  const [viewMode, setViewMode] = React.useState('grid');
  const [picking, setPicking] = React.useState(null); // dish with sizes / add-ons being configured

  // Opened from Captain for a table (?table=5): a dine-in order for that table.
  const [params] = useSearchParams();
  const forTable = params.get('table');
  const [orderType, setOrderType] = React.useState(() => (forTable ? 'dine_in' : readType()));
  const [tableNumber, setTableNumber] = React.useState(forTable || '');
  const { data: cafeInfo } = useCafe();
  // Courses and "hold until fired" for table orders, when captain mode is on and in the plan.
  const courses = flags?.['captain.mode'] !== false && Boolean(cafeInfo?.plan_info?.entitlements?.captain_mode);
  const [customerName, setCustomerName] = React.useState('');
  const [customerPhone, setCustomerPhone] = React.useState('');
  const [pickupTime, setPickupTime] = React.useState('');
  const [note, setNote] = React.useState('');
  const [dealCode, setDealCode] = React.useState('');
  // Loyalty: the guest's mobile, the points to use (the server checks the balance and the rules), a friend's code.
  const [loyaltyPhone, setLoyaltyPhone] = React.useState('');
  const [redeemPoints, setRedeemPoints] = React.useState(0);
  const [referralCode, setReferralCode] = React.useState('');
  const [lines, setLines] = React.useState([]);
  const [payMethod, setPayMethod] = React.useState('');
  const [cashReceived, setCashReceived] = React.useState('');
  const [utr, setUtr] = React.useState('');
  const [ticketKey, setTicketKey] = React.useState(newKey);
  const [placed, setPlaced] = React.useState(null);

  const [quote, setQuote] = React.useState(null);
  const [quoting, setQuoting] = React.useState(false);
  const [quoteError, setQuoteError] = React.useState('');
  const quoteSeq = React.useRef(0);

  // ------------------------------------------------------------------ menu
  // Combos only while the restaurant sells them (plan and Settings), like on the diner menu.
  const items = React.useMemo(
    () => (menu?.items ?? []).filter((i) => (i.status ?? 'published') === 'published' && (!i.is_combo || combos.active)),
    [menu, combos.active]
  );
  const menuById = React.useMemo(() => new Map((menu?.items ?? []).map((i) => [i.id, i])), [menu]);
  const categories = React.useMemo(() => menuCategories(menu).filter((c) => c.is_active !== false && items.some((i) => i.category === c.name)), [menu, items]);
  const searchIndex = React.useMemo(() => buildIndex(items), [items]);
  const { quantity: typedQty, query: typedQuery } = parseQuery(search);
  const shown = React.useMemo(() => {
    const inCategory = (i) => category === 'all' || i.category === category;
    if (fast) return typedQuery ? searchItems(searchIndex, typedQuery, 200).filter(inCategory) : items.filter(inCategory);
    const q = search.trim().toLowerCase();
    return items.filter((i) => inCategory(i) && (!q || i.name.toLowerCase().includes(q) || (i.category || '').toLowerCase().includes(q)));
  }, [items, searchIndex, category, search, typedQuery, fast]);
  React.useEffect(() => setActive(0), [search, category]);
  const favourites = React.useMemo(() => items.filter((i) => i.pos_favourite).slice(0, 12), [items]);
  const recent = React.useMemo(() => {
    const live = new Set(items.map((i) => i.id));
    return recentIds.filter((id) => live.has(id)).map((id) => menuById.get(id)).slice(0, 8);
  }, [recentIds, items, menuById]);
  const categoryCounts = React.useMemo(() => {
    const counts = { all: items.length };
    items.forEach((item) => {
      if (item.category) {
        counts[item.category] = (counts[item.category] || 0) + 1;
      }
    });
    return counts;
  }, [items]);
  // Sections that cannot be ordered right now (switched off, or outside their time slot), re-checked every minute.
  const [minute, setMinute] = React.useState(0);
  React.useEffect(() => {
    const id = setInterval(() => setMinute((m) => m + 1), 60_000);
    return () => clearInterval(id);
  }, []);
  const blockedSections = React.useMemo(() => {
    const map = new Map();
    menuCategories(menu).forEach((c) => {
      if (c.is_active === false) map.set(c.name, 'Section switched off');
      else if (c.time_slot && !slotOpenNow(c.time_slot)) map.set(c.name, `Served ${slotLabel(c.time_slot)}`);
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu, minute]);
  const qtyByItem = React.useMemo(() => {
    const m = {};
    lines.forEach((l) => (m[l.itemId] = (m[l.itemId] || 0) + l.quantity));
    return m;
  }, [lines]);

  const activeTables = (tables ?? []).filter((t) => t.is_active !== false);

  // ------------------------------------------------------------------ ticket editing
  const addLine = (item, { variant = null, addOns = [], comboPicks = [], lineNote = '' } = {}, qty = 1) => {
    const line = {
      itemId: item.id,
      name: item.name,
      variantId: variant?.id || null,
      variantName: variant?.name || null,
      unitPrice: (variant ? variant.price_paise : item.price_paise) + comboPicks.reduce((s, p) => s + (p.extra || 0), 0),
      addOns,
      comboPicks,
      note: lineNote,
      quantity: Math.min(50, qty),
    };
    setLines((ls) => {
      const key = lineKey(line);
      const at = ls.findIndex((l) => lineKey(l) === key);
      if (at >= 0) return ls.map((l, i) => (i === at ? { ...l, quantity: Math.min(50, l.quantity + qty) } : l));
      return [...ls, line];
    });
    setRecentIds(rememberRecent(item.id));
  };

  const tapDish = (item, qty = 1) => {
    if (item.is_available === false || isSoldOutByStock(item) || blockedSections.has(item.category)) {
      toast(`${item.name}: ${blockedSections.get(item.category) || 'sold out'}`, 'danger', 2500);
      return;
    }
    const needsChoice = item.is_combo && comboGroups(item, menuById).some((g) => g.options.length > 1);
    if ((item.variants?.length ?? 0) > 0 || (item.add_ons?.length ?? 0) > 0 || needsChoice) {
      pendingQty.current = qty;
      setPicking(item);
    } else addLine(item, {}, qty);
  };

  // Search box keys (fast billing): arrows pick a result, Enter adds it (with a typed "3*" quantity), Esc clears.
  const onSearchKey = (e) => {
    if (!fast) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, Math.max(0, shown.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && typedQuery) {
      e.preventDefault();
      const item = shown[active];
      if (item) {
        tapDish(item, typedQty);
        setSearch('');
      }
    } else if (e.key === 'Escape') {
      setSearch('');
    }
  };

  const setQty = (index, qty) =>
    setLines((ls) => (qty <= 0 ? ls.filter((_, i) => i !== index) : ls.map((l, i) => (i === index ? { ...l, quantity: Math.min(50, qty) } : l))));
  const setLineNote = (index, text) => setLines((ls) => ls.map((l, i) => (i === index ? { ...l, note: text } : l)));
  const setLineCourse = (index, patch) => setLines((ls) => ls.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  const reset = () => {
    setLines([]);
    setTableNumber('');
    setCustomerName('');
    setCustomerPhone('');
    setPickupTime('');
    setNote('');
    setDealCode('');
    setLoyaltyPhone('');
    setRedeemPoints(0);
    setReferralCode('');
    setPayMethod('');
    setCashReceived('');
    setUtr('');
    setQuote(null);
    setPlaced(null);
    setTicketKey(newKey());
    setTimeout(() => searchRef.current?.focus(), 0);
  };

  const chooseType = (value) => {
    setOrderType(value);
    try {
      localStorage.setItem(TYPE_KEY, value);
    } catch {
      // storage unavailable
    }
  };

  // ------------------------------------------------------------------ live price from the server
  const requestItems = React.useMemo(
    () =>
      lines.map((l) => ({
        id: l.itemId,
        variant_id: l.variantId || undefined,
        add_on_ids: l.addOns.map((a) => a.id),
        combo_picks: (l.comboPicks || []).map((p) => ({ group_id: p.group_id, item_id: p.item_id })),
        quantity: l.quantity,
        note: l.note.trim() || undefined,
        ...(courses && orderType === 'dine_in' && l.course ? { course: l.course } : {}),
        ...(courses && orderType === 'dine_in' && l.hold ? { hold: true } : {}),
      })),
    [lines, courses, orderType]
  );
  const appliedCode = dealCode.trim();
  React.useEffect(() => {
    if (!requestItems.length) {
      setQuote(null);
      setQuoteError('');
      return undefined;
    }
    const seq = ++quoteSeq.current;
    setQuoting(true);
    const t = setTimeout(async () => {
      try {
        const q = await posQuoteRequest({
          items: requestItems, deal_code: appliedCode || undefined,
          ...(redeemPoints ? { loyalty_phone: loyaltyPhone, redeem_points: redeemPoints } : {}),
        });
        if (seq === quoteSeq.current) {
          setQuote(q);
          setQuoteError('');
        }
      } catch (err) {
        if (seq === quoteSeq.current) setQuoteError(errorMessage(err));
      } finally {
        if (seq === quoteSeq.current) setQuoting(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [requestItems, appliedCode, redeemPoints, loyaltyPhone]);

  const fresh = quote && !quoting && quote.lines?.length === lines.length;
  const total = fresh ? quote.total_paise : lines.reduce((s, l) => s + estimate(l), 0);
  const cashPaise = Math.round((Number(String(cashReceived).replace(/[^\d.]/g, '')) || 0) * 100);
  const change = cashPaise - total;

  const problem =
    !lines.length
      ? 'Add a dish'
      : orderType === 'dine_in' && !tableNumber
        ? 'Choose a table'
        : orderType === 'phone' && (!customerName.trim() || customerPhone.replace(/\D/g, '').length < 10)
          ? 'Add the customer’s name and phone'
          : quoteError || (quote?.deal_error && appliedCode ? quote.deal_error : '');

  const saveOffline = (body) => {
    try {
      queueOffline(body);
      setOutboxCount(offlineQueued().length);
      toast('No internet: order saved on this phone. It goes to the kitchen as soon as you are back online.', 'warning', 5000);
      reset();
    } catch (err) {
      toast(err.message, 'danger', 6000);
    }
  };

  const submit = () => {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (problem || create.isPending || (!fresh && !offline)) return;
    const body = {
        order_type: orderType,
        table_number: orderType === 'dine_in' ? tableNumber : undefined,
        customer_name: customerName.trim() || undefined,
        customer_phone: customerPhone.trim() || undefined,
        pickup_time: orderType === 'dine_in' ? undefined : pickupTime.trim() || undefined,
        special_instructions: note.trim() || undefined,
        deal_code: appliedCode || undefined,
        items: requestItems,
        payment_method: payMethod || undefined,
        utr: payMethod === 'manual_upi' ? utr.trim() || undefined : undefined,
        loyalty_phone: loyaltyPhone.trim() || undefined,
        redeem_points: redeemPoints || undefined,
        referral_code: referralCode.trim() || undefined,
        idempotency_key: ticketKey,
    };
    if (offline) {
      saveOffline(body);
      return;
    }
    create.mutate(body, {
      onSuccess: (order) => {
        setPlaced({ order, change: payMethod === 'cash' && cashPaise > 0 ? change : null });
        toast(`${orderPlace(order)} sent to the kitchen`, 'success', 2500);
      },
      onError: (err) => {
        if (!err?.status) saveOffline(body); // the network dropped while sending: keep it, same key, sent once later
      },
    });
  };

  // Orders saved offline go out (oldest first, each once) when the connection is back, and every 15 s meanwhile.
  const [outboxCount, setOutboxCount] = React.useState(() => offlineQueued().length);
  const sendQueued = React.useCallback(async () => {
    if (!offlineQueued().length) return;
    const res = await flushOffline((b) => panelFetch('/v1/pos/orders', { method: 'POST', body: b }));
    setOutboxCount(res.left);
    if (res.sent) toast(`${res.sent} saved order${res.sent > 1 ? 's' : ''} sent to the kitchen`, 'success', 3000);
    if (res.failed) toast(`${res.failed} saved order${res.failed > 1 ? 's were' : ' was'} refused: check the list`, 'danger', 6000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  React.useEffect(() => {
    sendQueued();
    window.addEventListener('online', sendQueued);
    const id = setInterval(sendQueued, 15_000);
    return () => {
      window.removeEventListener('online', sendQueued);
      clearInterval(id);
    };
  }, [sendQueued]);

  // Voice: "do paneer tikka aur ek lassi" → lines (on the phone itself, works offline).
  const onVoice = (text) => {
    const { lines: spoken, unmatched } = parseSpokenOrder(text, searchIndex);
    spoken.forEach((l) => (l.variant ? addLine(l.item, { variant: l.variant }, l.quantity) : tapDish(l.item, l.quantity)));
    if (spoken.length) toast(`Added: ${spoken.map((l) => `${l.quantity} × ${l.item.name}`).join(', ')}`, 'success', 2500);
    if (unmatched.length) toast(`Didn't catch: ${unmatched.join(', ')}`, 'warning', 4000);
  };

  // F1-F4 pressed: the order goes out as soon as the server has priced it (usually a fraction of a second).
  React.useEffect(() => {
    if (!settleWith) return;
    if (create.isPending) return;
    if (problem && (!quoting || !lines.length)) {
      toast(problem, 'danger', 2500);
      setSettleWith(0);
    } else if (fresh && !problem) {
      setSettleWith(0);
      submit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settleWith, fresh, problem, quoting, create.isPending]);

  // Keyboard: "/" searches the menu, Ctrl/⌘+Enter places the order; fast billing adds F1-F4 to pay and place at once.
  React.useEffect(() => {
    const onKey = (e) => {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
      const quickPay = { F1: 'cash', F2: 'manual_upi', F3: 'card', F4: '' };
      if (e.key === '/' && !typing) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        submit();
      } else if (fast && !placed && e.key in quickPay) {
        e.preventDefault();
        setPayMethod(quickPay[e.key]);
        setSettleWith(Date.now());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div>
      <PageHeader
        title="New order"
        description="Parcel, walk-in, phone or a table order taken by staff. It goes straight to the kitchen."
        actions={
          fast ? (
            <span className="hidden flex-wrap items-center gap-1.5 text-xs text-text-subtle xl:flex">
              <Kbd>/</Kbd> search <Kbd className="ml-2">↑↓</Kbd> <Kbd>Enter</Kbd> add <Kbd className="ml-2">3*</Kbd> quantity
              <Kbd className="ml-2">F1</Kbd> Cash <Kbd>F2</Kbd> UPI <Kbd>F3</Kbd> Card <Kbd>F4</Kbd> Pay later
            </span>
          ) : (
            <span className="hidden items-center gap-1.5 text-xs text-text-subtle xl:flex">
              <Kbd>/</Kbd> search <Kbd className="ml-2">Ctrl</Kbd>
              <Kbd>Enter</Kbd> place order
            </span>
          )
        }
      />

      <div className="grid items-start gap-3 sm:gap-4 lg:gap-5 md:grid-cols-[minmax(0,1fr)_285px] lg:grid-cols-[minmax(0,1fr)_295px] xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* ------------------------------------------------------------ menu */}
        <div className="min-w-0">
          {outboxCount > 0 && (
            <div className="mb-2 flex items-center justify-between rounded-lg border border-tone-amber/50 bg-tone-amber-soft px-3 py-2 text-[13px] text-tone-amber-fg">
              <span>{outboxCount} order{outboxCount > 1 ? 's' : ''} saved offline, waiting to go to the kitchen</span>
              <Button size="sm" onClick={sendQueued}>Send now</Button>
            </div>
          )}
          {/* Sticky search, view toggle & category filter */}
          <div className="sticky top-14 z-10 -mx-1 mb-3.5 bg-bg/95 pt-1 pb-2.5 backdrop-blur-md">
            <div className="mb-2.5 flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-subtle" />
                <Input
                  ref={searchRef}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={onSearchKey}
                  placeholder={fast ? 'Code, name or initials: 12, pt, pnr tk, 3*pt…' : 'Search dishes…'}
                  className="h-10 pl-9 pr-8"
                  aria-label="Search dishes"
                  autoFocus
                />
                <span className="absolute right-9 top-1/2 -translate-y-1/2"><VoiceButton onText={onVoice} /></span>
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-text-subtle hover:text-text"
                    aria-label="Clear search"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
              <div className="flex shrink-0 items-center rounded-lg border border-border bg-surface p-0.5 shadow-sm">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={cn(
                    'flex size-8 items-center justify-center rounded-md transition-colors',
                    viewMode === 'grid' ? 'bg-surface-alt font-semibold text-text shadow-sm' : 'text-text-muted hover:text-text'
                  )}
                  title="Grid view (photos)"
                  aria-label="Grid view"
                >
                  <LayoutGrid className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('dense')}
                  className={cn(
                    'flex size-8 items-center justify-center rounded-md transition-colors',
                    viewMode === 'dense' ? 'bg-surface-alt font-semibold text-text shadow-sm' : 'text-text-muted hover:text-text'
                  )}
                  title="Compact POS view"
                  aria-label="Compact POS view"
                >
                  <List className="size-4" />
                </button>
              </div>
            </div>

            <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto touch-pan-x scroll-smooth px-1 pb-0.5">
              <ChipToggle active={category === 'all'} onClick={() => setCategory('all')} className="shrink-0">
                All <span className="ml-1 opacity-65">({items.length})</span>
              </ChipToggle>
              {categories.map((c) => {
                const count = categoryCounts[c.name] ?? 0;
                return (
                  <ChipToggle key={c.id} active={category === c.name} onClick={() => setCategory(c.name)} className="shrink-0">
                    {c.name} {count > 0 && <span className="ml-1 opacity-65">({count})</span>}
                  </ChipToggle>
                );
              })}
            </div>
          </div>

          {fast && !typedQuery && (favourites.length > 0 || recent.length > 0) && (
            <div className="mb-3 space-y-1.5">
              <QuickRow icon={Star} label="Favourites" items={favourites} onPick={tapDish} />
              <QuickRow icon={History} label="Recent" items={recent} onPick={tapDish} />
            </div>
          )}

          {menuLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 gap-2 sm:gap-2.5">
              {Array.from({ length: 9 }).map((_, i) => (
                <Skeleton key={i} className="h-[72px] rounded-xl" />
              ))}
            </div>
          ) : shown.length === 0 ? (
            <EmptyState icon={<Search />} title={items.length ? 'No dishes match' : 'Your menu is empty'} description={items.length ? 'Try another word or section.' : 'Add dishes in Menu first.'} />
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 gap-2 sm:gap-2.5">
              {shown.map((item, idx) => {
                const blockedWhy = blockedSections.get(item.category);
                const soldOut =
                  item.is_available === false || isSoldOutByStock(item) || Boolean(blockedWhy) || (item.is_combo && item.combo_info?.problems?.length > 0);
                const qty = qtyByItem[item.id];
                const from = item.variants?.length ? Math.min(...item.variants.map((v) => v.price_paise)) : item.price_paise;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => tapDish(item)}
                    disabled={soldOut}
                    className={cn(
                      'group relative flex items-center gap-2 rounded-xl border bg-surface p-1.5 sm:p-2 text-left shadow-apple transition-all active:scale-[0.98]',
                      qty ? 'border-accent/60 ring-2 ring-accent/15' : 'border-border/70 hover:border-border-strong',
                      soldOut && 'cursor-not-allowed opacity-50',
                      fast && typedQuery && idx === active && 'ring-2 ring-accent'
                    )}
                  >
                    <span className="relative h-11 w-11 sm:h-12 sm:w-12 shrink-0 overflow-hidden rounded-lg bg-surface-alt flex items-center justify-center text-text-subtle">
                      {item.image_url ? (
                        <img src={assetUrl(item.image_url)} alt="" loading="lazy" className="h-full w-full object-cover" />
                      ) : (
                        <UtensilsCrossed className="size-4 opacity-35" />
                      )}
                      <span className="absolute left-0.5 top-0.5 drop-shadow">
                        <FoodTypeMark type={foodTypeOf(item)} className="bg-surface/90 shadow-sm" />
                      </span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-xs sm:text-[13px] font-semibold leading-tight text-text break-words">
                        {fast && item.short_code && <ShortCode code={item.short_code} />}
                        {item.name}
                      </span>
                      <span className="mt-1 flex items-center justify-between gap-1 text-[11px] sm:text-xs tabular-nums text-text-muted">
                        <span className="font-semibold text-text">
                          {blockedWhy || (soldOut ? 'Sold out' : `${item.variants?.length ? 'from ' : ''}${formatCurrency(from)}`)}
                        </span>
                        {!soldOut && isLowStock(item) && (
                          <span className="font-semibold text-tone-amber-fg shrink-0 text-[10px]">
                            {stockLeft(item)} left
                          </span>
                        )}
                      </span>
                    </span>
                    {qty > 0 && (
                      <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold text-accent-fg shadow">
                        {qty}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-3 gap-2">
              {shown.map((item, idx) => {
                const blockedWhy = blockedSections.get(item.category);
                const soldOut =
                  item.is_available === false || isSoldOutByStock(item) || Boolean(blockedWhy) || (item.is_combo && item.combo_info?.problems?.length > 0);
                const qty = qtyByItem[item.id];
                const from = item.variants?.length ? Math.min(...item.variants.map((v) => v.price_paise)) : item.price_paise;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => tapDish(item)}
                    disabled={soldOut}
                    className={cn(
                      'group relative flex items-center justify-between gap-2 rounded-lg border bg-surface px-2.5 py-2 text-left shadow-apple transition-all active:scale-[0.98]',
                      qty ? 'border-accent/60 bg-accent/5 ring-1 ring-accent/20' : 'border-border/70 hover:border-border-strong',
                      soldOut && 'cursor-not-allowed opacity-50',
                      fast && typedQuery && idx === active && 'ring-2 ring-accent'
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-1.5 flex-1">
                      <FoodTypeMark type={foodTypeOf(item)} className="shrink-0" />
                      {fast && item.short_code && <ShortCode code={item.short_code} />}
                      <span className="truncate text-xs font-semibold text-text">{item.name}</span>
                      {!soldOut && isLowStock(item) && (
                        <span className="shrink-0 text-[10px] font-medium text-tone-amber-fg">({stockLeft(item)} left)</span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="text-xs font-semibold tabular-nums text-text">
                        {blockedWhy || (soldOut ? 'Sold out' : formatCurrency(from))}
                      </span>
                      {qty > 0 ? (
                        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold text-accent-fg shadow">
                          {qty}
                        </span>
                      ) : (
                        <span className="flex size-5 items-center justify-center rounded text-text-subtle group-hover:text-text">
                          <Plus className="size-3.5" />
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* ------------------------------------------------------------ ticket */}
        <Card className="flex flex-col md:sticky md:top-20 md:min-h-[480px] lg:min-h-[540px] md:max-h-[calc(100dvh-6.5rem)] md:overflow-y-auto shadow-apple">
          {placed ? (
            <Placed placed={placed} onNew={reset} onBoard={() => navigate('/restaurant/orders')} toast={toast} />
          ) : (
            <div className="flex flex-1 flex-col p-3.5 sm:p-4">
              <Segmented value={orderType} onChange={chooseType} options={ORDER_TYPES} label="Order type" className="flex w-full [&>button]:flex-1 [&>button]:justify-center" />

              <div className="mt-3 space-y-2">
                {orderType === 'dine_in' && (
                  <select
                    value={tableNumber}
                    onChange={(e) => setTableNumber(e.target.value)}
                    className="h-9 w-full rounded-input border border-border-strong/60 bg-surface px-3 text-sm text-text"
                    aria-label="Table"
                  >
                    <option value="">Choose table…</option>
                    {activeTables.map((t) => (
                      <option key={t.id ?? t.number} value={t.number}>
                        Table {t.number}
                      </option>
                    ))}
                  </select>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder={orderType === 'phone' ? 'Customer name *' : 'Name (optional)'} maxLength={80} aria-label="Customer name" />
                  <Input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder={orderType === 'phone' ? 'Phone *' : 'Phone (optional)'} inputMode="tel" maxLength={24} aria-label="Customer phone" />
                </div>
                {orderType !== 'dine_in' && (
                  <Input value={pickupTime} onChange={(e) => setPickupTime(e.target.value)} placeholder={orderType === 'phone' ? 'Pickup time, e.g. 7:30 pm' : 'Ready by (optional)'} maxLength={40} aria-label="Pickup time" />
                )}
              </div>

              {/* lines */}
              <div className="mt-4 flex-1 border-t border-border/70 pt-3">
                {lines.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-10 text-center text-text-subtle">
                    <div className="mb-2.5 flex size-11 items-center justify-center rounded-xl bg-surface-alt/70 text-text-subtle">
                      <ShoppingBag className="size-5 opacity-60" />
                    </div>
                    <p className="text-xs font-semibold text-text">Cart is empty</p>
                    <p className="mt-0.5 max-w-[200px] text-[11px] text-text-muted">
                      Tap dishes on the left to add them to this order.
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {lines.map((l, i) => (
                      <TicketLine
                        key={lineKey(l)}
                        line={l}
                        total={fresh ? quote.lines[i]?.line_total_paise : estimate(l)}
                        onQty={(q) => setQty(i, q)}
                        onNote={(t) => setLineNote(i, t)}
                        onCourse={courses && orderType === 'dine_in' ? (patch) => setLineCourse(i, patch) : undefined}
                      />
                    ))}
                  </ul>
                )}
              </div>

              {lines.length > 0 && (
                <div className="mt-auto pt-3">
                  <div className="grid grid-cols-[1fr_auto] gap-2">
                    <Input value={dealCode} onChange={(e) => setDealCode(e.target.value.toUpperCase())} placeholder="Deal code" maxLength={32} aria-label="Deal code" />
                    <span className="self-center text-xs">
                      {quote?.deal_code ? (
                        <span className="font-semibold text-tone-green-fg">Saved {formatCurrency(quote.discount_paise)}</span>
                      ) : quote?.deal_error && appliedCode ? (
                        <span className="text-tone-red-fg">Not valid</span>
                      ) : null}
                    </span>
                  </div>
                  {quote?.deal_error && appliedCode && <p className="mt-1 text-xs text-tone-red-fg">{quote.deal_error}</p>}
                  <OftenWith lines={lines} menuById={menuById} onAdd={(item) => tapDish(item)} />
                  <PosLoyalty
                    phone={loyaltyPhone || customerPhone}
                    setPhone={setLoyaltyPhone}
                    billPaise={quote ? quote.subtotal_paise - (quote.discount_paise - (quote.loyalty_discount_paise || 0)) : 0}
                    redeemPoints={redeemPoints}
                    setRedeemPoints={setRedeemPoints}
                    referralCode={referralCode}
                    setReferralCode={setReferralCode}
                    quote={quote}
                  />

                  <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the kitchen (optional)" maxLength={300} className="min-h-[44px]" wrapperClassName="mt-2" />

                  {/* totals */}
                  <dl className={cn('mt-3 space-y-1 rounded-xl bg-surface-alt/60 px-3 py-2.5 text-[13px] transition-opacity', !fresh && 'opacity-60')}>
                    <Row label="Subtotal" value={fresh ? quote.subtotal_paise : null} />
                    {fresh && quote.discount_paise > 0 && <Row label={`Discount (${quote.deal_code})`} value={-quote.discount_paise} />}
                    {fresh && quote.tax_paise > 0 && <Row label="GST" value={quote.tax_paise} />}
                    {fresh && quote.service_charge_paise > 0 && <Row label="Service charge" value={quote.service_charge_paise} />}
                    <div className="flex items-center justify-between border-t border-border/70 pt-1.5 text-[15px] font-bold text-text">
                      <dt>Total</dt>
                      <dd className="tabular-nums">{formatCurrency(total)}</dd>
                    </div>
                  </dl>

                  {/* payment */}
                  <p className="mt-3 mb-1.5 text-xs font-semibold text-text-muted">Payment</p>
                  <Segmented value={payMethod} onChange={setPayMethod} options={PAY_OPTIONS} label="Payment" size="sm" className="flex w-full [&>button]:flex-1 [&>button]:justify-center" />
                  {payMethod === 'cash' && (
                    <div className="mt-2 grid grid-cols-2 items-center gap-2">
                      <Input value={cashReceived} onChange={(e) => setCashReceived(e.target.value)} placeholder="Cash received" inputMode="decimal" aria-label="Cash received" />
                      <span className={cn('text-right text-[13px] font-semibold tabular-nums', !cashPaise ? 'text-text-subtle' : change < 0 ? 'text-tone-red-fg' : 'text-tone-green-fg')}>
                        {!cashPaise ? 'Change —' : change < 0 ? `Short ${formatCurrency(-change)}` : `Return ${formatCurrency(change)}`}
                      </span>
                    </div>
                  )}
                  {payMethod === 'manual_upi' && (
                    <Input value={utr} onChange={(e) => setUtr(e.target.value.replace(/\s/g, ''))} placeholder="UTR (optional)" maxLength={22} className="mt-2" aria-label="UPI reference" />
                  )}
                  <p className="mt-1 text-[11px] text-text-subtle">
                    {payMethod ? 'Recorded as paid now.' : 'Collect later from the order (Live orders, Payments or Day close).'}
                  </p>
                </div>
              )}

              <div className={cn('mt-4', lines.length === 0 && 'mt-auto')}>
                <Button variant="primary" size="xl" fullWidth onClick={submit} loading={create.isPending} disabled={Boolean(problem) || !fresh}>
                  {problem || (quoting ? 'Updating total…' : `Place order · ${formatCurrency(total)}`)}
                </Button>
                {lines.length > 0 && (
                  <Button variant="ghost" size="sm" fullWidth className="mt-1.5" onClick={reset}>
                    <X className="size-4" /> Clear ticket
                  </Button>
                )}
              </div>
            </div>
          )}
        </Card>
      </div>

      <OptionsPicker item={picking} menuById={menuById} onClose={() => { pendingQty.current = 1; setPicking(null); }} onAdd={(opts) => { addLine(picking, opts, pendingQty.current); pendingQty.current = 1; setPicking(null); }} />
    </div>
  );
}

/** Loyalty at the counter: look the guest up, use points (within the rules), add a friend's code for a first visit. */
function PosLoyalty({ phone, setPhone, billPaise, redeemPoints, setRedeemPoints, referralCode, setReferralCode, quote }) {
  const [guest, setGuest] = React.useState(null);
  const [error, setError] = React.useState('');
  const digits = String(phone || '').replace(/\D/g, '').slice(-10);
  const check = async () => {
    setError('');
    try {
      setGuest(await loyaltyGuest(digits, billPaise));
      setPhone(digits);
    } catch (err) {
      setGuest(null);
      setError(err?.status === 402 || err?.status === 404 ? '' : errorMessage(err));
    }
  };
  if (!guest && !digits && !error) {
    return (
      <div className="mt-2 flex gap-2">
        <Input value={phone || ''} onChange={(e) => setPhone(e.target.value)} placeholder="Guest mobile for points" inputMode="tel" maxLength={14} aria-label="Guest mobile for points" />
      </div>
    );
  }
  return (
    <div className="mt-2 rounded-lg border border-border/70 p-2 text-xs">
      <div className="flex gap-2">
        <Input value={phone || ''} onChange={(e) => { setPhone(e.target.value); setGuest(null); setRedeemPoints(0); }} placeholder="Guest mobile" inputMode="tel" maxLength={14} className="h-8" />
        <Button size="sm" disabled={digits.length < 10} onClick={check}>Points</Button>
      </div>
      {error && <p className="mt-1 text-tone-red-fg">{error}</p>}
      {guest && guest.enabled && (
        <div className="mt-1.5 space-y-1">
          <p className="text-text-muted">{guest.balance} points (worth {formatCurrency(guest.value_paise)})</p>
          {guest.max_redeem_points > 0 && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={redeemPoints > 0} onChange={(e) => setRedeemPoints(e.target.checked ? guest.max_redeem_points : 0)} />
              Use {guest.max_redeem_points} points on this bill
            </label>
          )}
          {quote?.loyalty_error && redeemPoints > 0 && <p className="text-tone-red-fg">{quote.loyalty_error}</p>}
          {quote?.loyalty_discount_paise > 0 && <p className="font-semibold text-tone-green-fg">Points: −{formatCurrency(quote.loyalty_discount_paise)}</p>}
          {guest.balance === 0 && (
            <Input value={referralCode} onChange={(e) => setReferralCode(e.target.value.toUpperCase())} placeholder="Friend's code (first visit)" maxLength={10} className="h-8" />
          )}
        </div>
      )}
    </div>
  );
}

function ShortCode({ code }) {
  return (
    <span className="mr-1 inline-flex shrink-0 rounded bg-surface-alt px-1 font-mono text-[10px] font-bold leading-4 text-text-muted">{code}</span>
  );
}

/** One strip of quick picks (favourites or recent dishes): tap to add. */
function QuickRow({ icon: Icon, label, items, onPick }) {
  if (!items.length) return null;
  return (
    <div className="no-scrollbar -mx-1 flex items-center gap-1.5 overflow-x-auto px-1">
      <span className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-text-subtle">
        <Icon className="size-3.5" /> {label}
      </span>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => onPick(item)}
          className="flex shrink-0 items-center rounded-full border border-border/70 bg-surface px-2.5 py-1 text-xs font-medium text-text hover:border-border-strong"
        >
          {item.short_code && <ShortCode code={item.short_code} />}
          {item.name}
        </button>
      ))}
    </div>
  );
}

function Row({ label, value }) {
  return (
    <div className="flex items-center justify-between text-text-muted">
      <dt>{label}</dt>
      <dd className="tabular-nums">{value == null ? '…' : value < 0 ? `−${formatCurrency(-value)}` : formatCurrency(value)}</dd>
    </div>
  );
}

function TicketLine({ line, total, onQty, onNote, onCourse }) {
  const [editing, setEditing] = React.useState(false);
  const extras = [line.variantName, ...(line.comboPicks || []).map((p) => p.name), ...line.addOns.map((a) => `+ ${a.name}`)]
    .filter(Boolean)
    .join(' · ');
  return (
    <li className="rounded-xl border border-border/70 p-2.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold leading-5 text-text">{line.name}</p>
          {extras && <p className="text-[11px] text-text-muted">{extras}</p>}
          {line.note && !editing && <p className="mt-0.5 text-[11px] font-medium text-tone-amber-fg">“{line.note}”</p>}
        </div>
        <span className="shrink-0 text-[13px] font-semibold tabular-nums text-text">{total == null ? '…' : formatCurrency(total)}</span>
      </div>
      <div className="mt-2 flex items-center justify-between">
        <button type="button" onClick={() => setEditing((e) => !e)} className="inline-flex items-center gap-1 text-[11px] font-medium text-text-muted hover:text-text">
          <StickyNote className="size-3.5" /> {line.note ? 'Edit note' : 'Add note'}
        </button>
        <div className="flex items-center gap-1 rounded-full bg-surface-alt p-0.5">
          <button type="button" onClick={() => onQty(line.quantity - 1)} className="flex size-7 items-center justify-center rounded-full text-text hover:bg-surface" aria-label="Less">
            {line.quantity === 1 ? <Trash2 className="size-3.5 text-tone-red-fg" /> : <Minus className="size-3.5" />}
          </button>
          <span className="w-6 text-center text-[13px] font-bold tabular-nums">{line.quantity}</span>
          <button type="button" onClick={() => onQty(line.quantity + 1)} className="flex size-7 items-center justify-center rounded-full text-text hover:bg-surface" aria-label="More">
            <Plus className="size-3.5" />
          </button>
        </div>
      </div>
      {onCourse && (
        <div className="mt-2 flex items-center gap-1.5 text-[11px]">
          <span className="text-text-muted">Course</span>
          {[1, 2, 3].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => onCourse({ course: line.course === c ? null : c })}
              className={cn('rounded-md border px-1.5 py-0.5 font-semibold', line.course === c ? 'border-accent bg-accent/10 text-text' : 'border-border/70 text-text-muted')}
            >
              C{c}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onCourse({ hold: !line.hold })}
            className={cn('ml-auto rounded-md border px-1.5 py-0.5 font-semibold', line.hold ? 'border-tone-amber-line bg-tone-amber-soft text-tone-amber-fg' : 'border-border/70 text-text-muted')}
            title="Hold: not sent to the kitchen until you fire it from Captain"
          >
            {line.hold ? 'Held' : 'Hold'}
          </button>
        </div>
      )}
      {editing && (
        <Input
          autoFocus
          value={line.note}
          onChange={(e) => onNote(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && setEditing(false)}
          onBlur={() => setEditing(false)}
          placeholder="e.g. less spicy, no onion"
          maxLength={200}
          className="mt-2 h-8 text-[13px]"
        />
      )}
    </li>
  );
}

/** Size, add-ons and (for a combo) the guest's choice in each group, for a dish that has them. */
function OptionsPicker({ item, menuById, onClose, onAdd }) {
  const [variantId, setVariantId] = React.useState(null);
  const [addOns, setAddOns] = React.useState([]);
  const [picks, setPicks] = React.useState({});
  const [lineNote, setLineNote] = React.useState('');
  const groups = React.useMemo(() => (item?.is_combo ? comboGroups(item, menuById) : []), [item, menuById]);
  React.useEffect(() => {
    setVariantId(item?.variants?.[0]?.id ?? null);
    setAddOns([]);
    setPicks(Object.fromEntries(groups.map((g) => [g.id, g.options[0]?.item_id ?? null])));
    setLineNote('');
  }, [item, groups]);
  if (!item) return null;
  const variant = item.variants?.find((v) => v.id === variantId) ?? null;
  const comboPicks = groups
    .map((g) => {
      const o = g.options.find((x) => x.item_id === picks[g.id]);
      return o && { group_id: g.id, item_id: o.item_id, name: o.dish.name, extra: o.extra_price_paise || 0 };
    })
    .filter(Boolean);
  const price =
    (variant ? variant.price_paise : item.price_paise) +
    addOns.reduce((s, a) => s + (a.price_paise || 0), 0) +
    comboPicks.reduce((s, p) => s + p.extra, 0);
  const toggle = (a) => setAddOns((list) => (list.some((x) => x.id === a.id) ? list.filter((x) => x.id !== a.id) : [...list, a]));

  return (
    <Drawer
      open={Boolean(item)}
      onOpenChange={(open) => !open && onClose()}
      title={item.name}
      description={item.category}
      footer={
        <Button
          variant="primary"
          size="lg"
          onClick={() => onAdd({ variant, addOns, comboPicks, lineNote: lineNote.trim() })}
          disabled={(Boolean(item.variants?.length) && !variant) || comboPicks.length < groups.length}
        >
          <Plus /> Add · {formatCurrency(price)}
        </Button>
      }
    >
      {item.is_combo && item.combo_info?.summary && (
        <p className="mb-4 rounded-xl bg-surface-alt px-3 py-2 text-[13px] text-text-muted">Combo: {item.combo_info.summary}</p>
      )}
      {groups.map((g) => (
        <section key={g.id} className="mb-5">
          <p className="mb-2 text-[13px] font-semibold text-text">{g.name}</p>
          <div className="space-y-1.5">
            {g.options.map((o) => (
              <label
                key={o.item_id}
                className={cn('flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5 text-[14px]', picks[g.id] === o.item_id ? 'border-accent bg-accent/5' : 'border-border')}
              >
                <span className="flex items-center gap-2.5">
                  <input
                    type="radio"
                    name={`combo-${g.id}`}
                    checked={picks[g.id] === o.item_id}
                    onChange={() => setPicks((p) => ({ ...p, [g.id]: o.item_id }))}
                    className="accent-[rgb(var(--color-accent))]"
                  />
                  {o.dish.name}
                </span>
                <span className="tabular-nums text-text-muted">{o.extra_price_paise ? `+${formatCurrency(o.extra_price_paise)}` : 'Included'}</span>
              </label>
            ))}
          </div>
        </section>
      ))}
      {item.variants?.length > 0 && (
        <section className="mb-5">
          <p className="mb-2 text-[13px] font-semibold text-text">Size</p>
          <div className="space-y-1.5">
            {item.variants.map((v) => (
              <label key={v.id} className={cn('flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5 text-[14px]', variantId === v.id ? 'border-accent bg-accent/5' : 'border-border')}>
                <span className="flex items-center gap-2.5">
                  <input type="radio" name="variant" checked={variantId === v.id} onChange={() => setVariantId(v.id)} className="accent-[rgb(var(--color-accent))]" />
                  {v.name}
                </span>
                <span className="tabular-nums text-text-muted">{formatCurrency(v.price_paise)}</span>
              </label>
            ))}
          </div>
        </section>
      )}
      {item.add_ons?.length > 0 && (
        <section className="mb-5">
          <p className="mb-2 text-[13px] font-semibold text-text">Add-ons</p>
          <div className="space-y-1.5">
            {item.add_ons.map((a) => {
              const on = addOns.some((x) => x.id === a.id);
              return (
                <label key={a.id} className={cn('flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5 text-[14px]', on ? 'border-accent bg-accent/5' : 'border-border')}>
                  <span className="flex items-center gap-2.5">
                    <input type="checkbox" checked={on} onChange={() => toggle(a)} className="accent-[rgb(var(--color-accent))]" />
                    {a.name}
                  </span>
                  <span className="tabular-nums text-text-muted">+{formatCurrency(a.price_paise)}</span>
                </label>
              );
            })}
          </div>
        </section>
      )}
      <Input value={lineNote} onChange={(e) => setLineNote(e.target.value)} placeholder="Note (optional), e.g. less sugar" maxLength={200} />
    </Drawer>
  );
}

function Placed({ placed, onNew, onBoard, toast }) {
  const { order, change } = placed;
  React.useEffect(() => {
    const onKey = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        document.getElementById('pos-print-bill')?.click();
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        onNew();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onNew]);
  const paid = order.payment_status === 'paid';
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-tone-green-soft text-tone-green-fg">
        <CheckCircle2 className="size-7" />
      </span>
      <p className="mt-4 text-[13px] font-medium text-text-muted">Sent to the kitchen</p>
      <p className="mt-0.5 text-[30px] font-bold leading-9 tracking-[-0.02em] text-text">{orderPlace(order)}</p>
      <p className="mt-1 font-mono text-xs text-text-subtle">{order.order_no || orderNo(order.id)}</p>
      <div className="mt-4 flex items-center gap-2">
        <span className="text-[17px] font-semibold tabular-nums text-text">{formatCurrency(order.total_paise)}</span>
        <Badge tone={paid ? 'green' : 'amber'} dot>
          {paid ? 'Paid' : 'Pay later'}
        </Badge>
      </div>
      {change != null && change > 0 && (
        <p className="mt-2 rounded-lg bg-tone-amber-soft px-3 py-1.5 text-[13px] font-semibold text-tone-amber-fg">
          Return {formatCurrency(change)} change
        </p>
      )}
      {order.pickup_time && <p className="mt-2 text-[13px] text-text-muted">Pickup {order.pickup_time}</p>}
      <div className="mt-6 grid w-full gap-2">
        <Button variant="primary" size="lg" onClick={onNew} autoFocus>
          <Plus /> New order
        </Button>
        <div className="grid grid-cols-2 gap-2">
          <PrintBillButton orderId={order.id} id="pos-print-bill" title="Print bill (P)" />
          <Button onClick={onBoard}>
            <Wallet /> Live orders
          </Button>
        </div>
      </div>
    </div>
  );
}

export default NewOrderView;

/** Upsell: what guests usually add to these dishes (last 30 days of orders). Tap to add. Hidden offline. */
function OftenWith({ lines, menuById, onAdd }) {
  const ids = [...new Set(lines.map((l) => l.itemId))].sort().join(',');
  const [pairs, setPairs] = React.useState([]);
  React.useEffect(() => {
    if (!ids || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      setPairs([]);
      return undefined;
    }
    let alive = true;
    const t = setTimeout(() => {
      panelFetch('/v1/pos/pairs', { query: { ids }, noMock: true }).then((p) => alive && setPairs(p)).catch(() => alive && setPairs([]));
    }, 400);
    return () => { alive = false; clearTimeout(t); };
  }, [ids]);
  const shown = pairs.filter((p) => menuById.get(p.id));
  if (!shown.length) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-text-muted">Often with this:</span>
      {shown.map((p) => (
        <button key={p.id} type="button" onClick={() => onAdd(menuById.get(p.id))} className="rounded-full border border-border px-2.5 py-1 hover:border-accent">
          + {p.name}
        </button>
      ))}
    </div>
  );
}
