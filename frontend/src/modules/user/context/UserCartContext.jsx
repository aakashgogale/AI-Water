import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { storage } from '@/shared/utils/storage';
import { SHARED_STORAGE_KEYS } from '@/shared/constants';
import { getActiveCafe } from '../services/userApiService';

const PROMO_KEY = 'tgfh_diner_promo';

const UserCartContext = createContext(null);

export function UserCartProvider({ children }) {
  const [items, setItems] = useState(() =>
    storage.get(SHARED_STORAGE_KEYS.USER_CART, [])
  );

  useEffect(() => {
    storage.set(SHARED_STORAGE_KEYS.USER_CART, items);
  }, [items]);

  // {slug, code}: a promo only counts for the restaurant it was applied at. It is kept while the cart is
  // empty (an offer can be picked from the banner first) and cleared with the cart.
  const [promo, setPromo] = useState(() => storage.get(PROMO_KEY, null));

  useEffect(() => {
    if (promo) storage.set(PROMO_KEY, promo);
    else storage.remove(PROMO_KEY);
  }, [promo]);

  const appliedDealCode = promo && items.length > 0 && promo.slug === getActiveCafe() ? promo.code : null;

  const applyDealCode = (code) => setPromo({ slug: getActiveCafe(), code: String(code).trim().toUpperCase() });
  const removeDealCode = () => setPromo(null);

  const addToCart = (product, quantity = 1) => {
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.id === product.id);
      if (idx > -1) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + quantity };
        return copy;
      }
      return [
        ...prev,
        {
          id: product.id,
          // A dish with sizes gets one cart line per size: id is "<item>::<size>", itemId/variantId go to the order.
          itemId: product.itemId || product.id,
          variantId: product.variantId || null,
          name: product.name,
          price: product.price,
          quantity,
          imageUrl: product.imageUrl,
        },
      ];
    });
  };

  const updateQuantity = (id, newQty) => {
    if (newQty <= 0) {
      removeFromCart(id);
      return;
    }
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, quantity: newQty } : item))
    );
  };

  const removeFromCart = (id) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const clearCart = () => {
    setItems([]);
    setPromo(null);
  };

  const cartCount = useMemo(() => {
    return items.reduce((acc, curr) => acc + curr.quantity, 0);
  }, [items]);

  const cartTotal = useMemo(() => {
    return items.reduce((acc, curr) => acc + curr.price * curr.quantity, 0);
  }, [items]);

  /**
   * Reconciles the saved cart with the live menu: drops dishes that are gone (or belong to another restaurant)
   * and refreshes prices. Returns the names that were removed.
   */
  const syncWithMenu = (menuItems) => {
    const byId = new Map(menuItems.map((m) => [m.id, m]));
    // The live version of a cart line: the dish itself, or the chosen size of it.
    const liveLine = (i) => {
      const dish = byId.get(i.itemId || i.id);
      if (!dish) return null;
      if (!i.variantId) return { name: dish.name, price: dish.price, imageUrl: dish.imageUrl };
      const size = (dish.variants || []).find((v) => v.id === i.variantId);
      return size ? { name: `${dish.name} (${size.name})`, price: size.price, imageUrl: dish.imageUrl } : null;
    };
    const removed = items.filter((i) => !liveLine(i)).map((i) => i.name);
    const changed = items.some((i) => liveLine(i) && liveLine(i).price !== i.price);
    if (removed.length > 0 || changed) {
      setItems((prev) =>
        prev
          .filter((i) => liveLine(i))
          .map((i) => ({ ...i, ...liveLine(i) }))
      );
    }
    return removed;
  };

  const getItemQuantity = (id) => {
    const found = items.find((i) => i.id === id);
    return found ? found.quantity : 0;
  };

  /** Lines of one dish across all its sizes, most recently added last. */
  const getDishLines = (itemId) => items.filter((i) => (i.itemId || i.id) === itemId);

  const value = {
    items,
    addToCart,
    getDishLines,
    updateQuantity,
    removeFromCart,
    clearCart,
    cartCount,
    cartTotal,
    getItemQuantity,
    syncWithMenu,
    appliedDealCode,
    applyDealCode,
    removeDealCode,
  };

  return <UserCartContext.Provider value={value}>{children}</UserCartContext.Provider>;
}

/** Empty, read-only cart for the panel's Storefront preview, so previewing never touches a real cart. */
export function PreviewUserCartProvider({ children }) {
  const noop = () => {};
  const value = {
    items: [],
    addToCart: noop,
    getDishLines: () => [],
    updateQuantity: noop,
    removeFromCart: noop,
    clearCart: noop,
    cartCount: 0,
    cartTotal: 0,
    getItemQuantity: () => 0,
    syncWithMenu: () => [],
    appliedDealCode: null,
    applyDealCode: noop,
    removeDealCode: noop,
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

