import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  SESSION_ENDED_EVENT,
  SESSION_STARTED_EVENT,
  getTableSession,
  getTableSessionId,
  mapCart,
  trackDish,
  trackVisit,
  userApiService,
} from '../services/userApiService';

/**
 * The diner's cart. It lives on the server for the table session and is shared with the AI waiter (and with
 * everyone at the table when a Group Order is active). Changes show at once (optimistic) and are sent one after
 * another; the server's answer then replaces the local copy.
 *
 * Without a table session (only the demo menu) the cart is kept in memory and sent with the order.
 */
const EMPTY_CART = { lines: [], dealCode: null, removed: [], aiAssisted: false, groupId: null, locked: false };

const UserCartContext = createContext(null);

const sameDish = (line, itemId, variantId) => line.itemId === itemId && (line.variantId || null) === (variantId || null);
const picksKey = (picks) =>
  (picks || [])
    .map((p) => `${p.group_id}:${p.item_id}`)
    .sort()
    .join('|');

// The plain line of a dish (no note or add-ons) is where taps on the menu land; the server merges the same way.
// In a group cart, only merge into the current diner's own line so each person's items stay attributed to them.
const plainLine = (lines, itemId, variantId, isGroup, mySessionId) =>
  lines.find(
    (l) =>
      sameDish(l, itemId, variantId) &&
      !l.note &&
      !(l.addOns || []).length &&
      !(l.comboPicks || []).length &&
      (!isGroup || !mySessionId || l.addedBySessionId === mySessionId),
  );

export function UserCartProvider({ children }) {
  const [cart, setCart] = useState(EMPTY_CART);
  const [cartError, setCartError] = useState('');
  const [mySessionId, setMySessionId] = useState(() => getTableSessionId());
  const cartRef = useRef(cart);
  const queue = useRef(Promise.resolve());

  const apply = useCallback((next) => {
    cartRef.current = next;
    setCart(next);
  }, []);
  const update = useCallback((fn) => apply(fn(cartRef.current)), [apply]);

  /** Fetches the server cart. Returns the names of lines it dropped (dish gone or sold out). */
  const refreshCart = useCallback(async () => {
    setMySessionId(getTableSessionId());
    if (!getTableSession()) return [];
    try {
      const fresh = await userApiService.getCart();
      apply(fresh);
      return fresh.removed;
    } catch {
      return [];
    }
  }, [apply]);

  useEffect(() => {
    refreshCart();
    const onStart = () => {
      setMySessionId(getTableSessionId());
      refreshCart();
    };
    const onEnd = () => {
      setMySessionId(null);
      apply(EMPTY_CART);
    };
    window.addEventListener(SESSION_STARTED_EVENT, onStart);
    window.addEventListener(SESSION_ENDED_EVENT, onEnd);
    return () => {
      window.removeEventListener(SESSION_STARTED_EVENT, onStart);
      window.removeEventListener(SESSION_ENDED_EVENT, onEnd);
    };
  }, [refreshCart, apply]);

  /** Queues a server change; on failure the message is shown and the server's cart is reloaded. */
  const send = useCallback(
    (call) => {
      if (!getTableSession()) return Promise.resolve();
      queue.current = queue.current.then(async () => {
        try {
          apply(await call());
          setCartError('');
        } catch (err) {
          if (err?.status !== 401) setCartError(err?.message || 'Your cart could not be updated.');
          await refreshCart();
        }
      });
      return queue.current;
    },
    [apply, refreshCart],
  );

  // Optimistic edits address a line by dish + size + note (+ owner in group mode), so an edit made before the
  // server has answered an earlier add still reaches the right line once the server's ids arrive.
  const serverLineFor = (line) =>
    cartRef.current.lines.find(
      (l) =>
        sameDish(l, line.itemId, line.variantId) &&
        (l.note || '') === (line.note || '') &&
        picksKey(l.comboPicks) === picksKey(line.comboPicks) &&
        (l.addedBySessionId || null) === (line.addedBySessionId || null),
    ) || line;

  const addToCart = (product, quantity = 1) => {
    const itemId = product.itemId || product.id;
    const variantId = product.variantId || null;
    // "suggestion" when added from the cart's "Complete your meal" row (the restaurant's Growth report).
    const source = product.source === 'suggestion' ? 'suggestion' : undefined;
    // From the dish sheet: chosen extras and a note for the kitchen make their own cart line.
    const addOnIds = product.addOnIds || [];
    // A combo: the dish picked in each choice group ([{group_id, item_id}]); the same picks share a line.
    const comboPicks = product.comboPicks || [];
    const note = (product.note || '').trim();
    const custom = addOnIds.length > 0 || Boolean(note);
    const sid = getTableSessionId();
    trackVisit('add_to_cart');
    trackDish('add', itemId);
    update((c) => {
      const isGroup = Boolean(c.groupId);
      const existing = custom
        ? null
        : comboPicks.length
          ? c.lines.find(
              (l) =>
                sameDish(l, itemId, variantId) &&
                !l.note &&
                !(l.addOns || []).length &&
                picksKey(l.comboPicks) === picksKey(comboPicks) &&
                (!isGroup || !sid || l.addedBySessionId === sid),
            )
          : plainLine(c.lines, itemId, variantId, isGroup, sid);
      const lines = existing
        ? c.lines.map((l) => (l === existing ? { ...l, quantity: l.quantity + quantity } : l))
        : [
            ...c.lines,
            {
              id: `local-${itemId}-${variantId || ''}-${custom || comboPicks.length ? Date.now() : sid || ''}`,
              itemId,
              variantId,
              name: product.name,
              price: product.price,
              quantity,
              imageUrl: product.imageUrl,
              note,
              addOns: product.addOnNames || [],
              comboPicks,
              comboParts: product.comboPartNames || [],
              source,
              addedBySessionId: isGroup ? sid : null,
              addedByName: isGroup ? 'You' : null,
            },
          ];
      return { ...c, lines };
    });
    send(() => userApiService.addCartItem({ itemId, variantId, quantity, note, addOnIds, comboPicks, source }));
  };

  const updateQuantity = (lineId, newQty) => {
    const line = cartRef.current.lines.find((l) => l.id === lineId);
    if (!line) return;
    update((c) => ({
      ...c,
      lines: newQty <= 0 ? c.lines.filter((l) => l.id !== lineId) : c.lines.map((l) => (l.id === lineId ? { ...l, quantity: newQty } : l)),
    }));
    send(() => userApiService.updateCartLine(serverLineFor(line).id, Math.max(0, newQty)));
  };

  const removeFromCart = (lineId) => updateQuantity(lineId, 0);

  const clearCart = () => {
    update((c) => ({ ...EMPTY_CART, groupId: c.groupId, locked: c.locked }));
    send(() => userApiService.clearCart());
  };

  const applyDealCode = (code) => {
    const clean = String(code).trim().toUpperCase();
    update((c) => ({ ...c, dealCode: clean }));
    send(() => userApiService.applyCartDeal(clean));
  };

  const removeDealCode = () => {
    update((c) => ({ ...c, dealCode: null }));
    send(() => userApiService.removeCartDeal());
  };

  /** A cart the server sent some other way (the AI waiter's `ui.cart` event). */
  const setServerCart = useCallback((raw) => apply(mapCart(raw)), [apply]);

  /** After an order: the server has already emptied the session/group cart. */
  const resetAfterOrder = useCallback(() => {
    update((c) => ({ ...EMPTY_CART, groupId: c.groupId, locked: false }));
  }, [update]);

  const items = cart.lines;
  const isGroupCart = Boolean(cart.groupId);
  const isCartLocked = Boolean(cart.locked);
  const cartCount = useMemo(() => items.reduce((n, l) => n + l.quantity, 0), [items]);
  const cartTotal = useMemo(() => items.reduce((n, l) => n + l.price * l.quantity, 0), [items]);

  const isOwnLine = useCallback(
    (line) => !isGroupCart || !line.addedBySessionId || !mySessionId || line.addedBySessionId === mySessionId,
    [isGroupCart, mySessionId],
  );

  const value = {
    items,
    addToCart,
    updateQuantity,
    removeFromCart,
    clearCart,
    cartCount,
    cartTotal,
    isGroupCart,
    isCartLocked,
    mySessionId,
    isOwnLine,
    /** Quantity of a dish without sizes, across all lines in the cart. */
    getItemQuantity: (itemId) => items.filter((l) => sameDish(l, itemId, null)).reduce((n, l) => n + l.quantity, 0),
    /** Quantity of a dish without sizes added by THIS phone (equals getItemQuantity in solo mode). */
    getMyItemQuantity: (itemId) =>
      items.filter((l) => sameDish(l, itemId, null) && isOwnLine(l)).reduce((n, l) => n + l.quantity, 0),
    /** Lines of one dish across all its sizes, most recently added last. */
    getDishLines: (itemId) => items.filter((l) => l.itemId === itemId),
    /** Lines of one dish added by THIS phone (equals getDishLines in solo mode). */
    getMyDishLines: (itemId) => items.filter((l) => l.itemId === itemId && isOwnLine(l)),
    refreshCart,
    setServerCart,
    resetAfterOrder,
    appliedDealCode: cart.dealCode,
    applyDealCode,
    removeDealCode,
    cartError,
    dismissCartError: () => setCartError(''),
  };

  return <UserCartContext.Provider value={value}>{children}</UserCartContext.Provider>;
}

/** Empty, read-only cart for the panel's Storefront preview, so previewing never touches a real cart. */
export function PreviewUserCartProvider({ children }) {
  const noop = () => {};
  const value = {
    items: [],
    addToCart: noop,
    updateQuantity: noop,
    removeFromCart: noop,
    clearCart: noop,
    cartCount: 0,
    cartTotal: 0,
    isGroupCart: false,
    isCartLocked: false,
    mySessionId: null,
    isOwnLine: () => true,
    getItemQuantity: () => 0,
    getMyItemQuantity: () => 0,
    getDishLines: () => [],
    getMyDishLines: () => [],
    refreshCart: async () => [],
    setServerCart: noop,
    resetAfterOrder: noop,
    appliedDealCode: null,
    applyDealCode: noop,
    removeDealCode: noop,
    cartError: '',
    dismissCartError: noop,
  };
  return <UserCartContext.Provider value={value}>{children}</UserCartContext.Provider>;
}

export function useUserCart() {
  const context = useContext(UserCartContext);
  if (!context) {
    throw new Error('useUserCart must be used within a UserCartProvider');
  }
  return context;
}

export default UserCartContext;
