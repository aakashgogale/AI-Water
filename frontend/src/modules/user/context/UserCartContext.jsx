import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  SESSION_ENDED_EVENT,
  SESSION_STARTED_EVENT,
  getTableSession,
  mapCart,
  trackDish,
  trackVisit,
  userApiService,
} from '../services/userApiService';

/**
 * The diner's cart. It lives on the server for the table session and is shared with the AI waiter, so a dish
 * the waiter adds shows up here and the waiter sees what the diner tapped. Changes show at once (optimistic)
 * and are sent one after another; the server's answer then replaces the local copy.
 *
 * Without a table session (only the demo menu) the cart is kept in memory and sent with the order.
 */
const EMPTY_CART = { lines: [], dealCode: null, removed: [], aiAssisted: false };

const UserCartContext = createContext(null);

const sameDish = (line, itemId, variantId) => line.itemId === itemId && (line.variantId || null) === (variantId || null);
// The plain line of a dish (no note or add-ons) is where taps on the menu land; the server merges the same way.
const plainLine = (lines, itemId, variantId) =>
  lines.find((l) => sameDish(l, itemId, variantId) && !l.note && !(l.addOns || []).length);

export function UserCartProvider({ children }) {
  const [cart, setCart] = useState(EMPTY_CART);
  const [cartError, setCartError] = useState('');
  const cartRef = useRef(cart);
  const queue = useRef(Promise.resolve());

  const apply = useCallback((next) => {
    cartRef.current = next;
    setCart(next);
  }, []);
  const update = useCallback((fn) => apply(fn(cartRef.current)), [apply]);

  /** Fetches the server cart. Returns the names of lines it dropped (dish gone or sold out). */
  const refreshCart = useCallback(async () => {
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
    const onStart = () => refreshCart();
    const onEnd = () => apply(EMPTY_CART);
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

  // Optimistic edits address a line by dish + size + note, so an edit made before the server has answered an
  // earlier add still reaches the right line once the server's ids arrive.
  const serverLineFor = (line) =>
    cartRef.current.lines.find((l) => sameDish(l, line.itemId, line.variantId) && (l.note || '') === (line.note || '')) || line;

  const addToCart = (product, quantity = 1) => {
    const itemId = product.itemId || product.id;
    const variantId = product.variantId || null;
    // "suggestion" when added from the cart's "Complete your meal" row (the restaurant's Growth report).
    const source = product.source === 'suggestion' ? 'suggestion' : undefined;
    // From the dish sheet: chosen extras and a note for the kitchen make their own cart line.
    const addOnIds = product.addOnIds || [];
    const note = (product.note || '').trim();
    const custom = addOnIds.length > 0 || Boolean(note);
    trackVisit('add_to_cart');
    trackDish('add', itemId);
    update((c) => {
      const existing = custom ? null : plainLine(c.lines, itemId, variantId);
      const lines = existing
        ? c.lines.map((l) => (l === existing ? { ...l, quantity: l.quantity + quantity } : l))
        : [
            ...c.lines,
            {
              id: `local-${itemId}-${variantId || ''}-${custom ? Date.now() : ''}`,
              itemId,
              variantId,
              name: product.name,
              price: product.price,
              quantity,
              imageUrl: product.imageUrl,
              note,
              addOns: product.addOnNames || [],
              source,
            },
          ];
      return { ...c, lines };
    });
    send(() => userApiService.addCartItem({ itemId, variantId, quantity, note, addOnIds, source }));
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
    update(() => EMPTY_CART);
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

  /** After an order: the server has already emptied the session cart. */
  const resetAfterOrder = () => apply(EMPTY_CART);

  const items = cart.lines;
  const cartCount = useMemo(() => items.reduce((n, l) => n + l.quantity, 0), [items]);
  const cartTotal = useMemo(() => items.reduce((n, l) => n + l.price * l.quantity, 0), [items]);

  const value = {
    items,
    addToCart,
    updateQuantity,
    removeFromCart,
    clearCart,
    cartCount,
    cartTotal,
    /** Quantity of a dish without sizes, across its lines. */
    getItemQuantity: (itemId) => items.filter((l) => sameDish(l, itemId, null)).reduce((n, l) => n + l.quantity, 0),
    /** Lines of one dish across all its sizes, most recently added last. */
    getDishLines: (itemId) => items.filter((l) => l.itemId === itemId),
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
    getItemQuantity: () => 0,
    getDishLines: () => [],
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
