import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { storage } from '@/shared/utils/storage';
import { SHARED_STORAGE_KEYS } from '@/shared/constants';

const DEFAULT_REFERENCE_CART = [
  {
    id: 'cheese-burger',
    name: 'Cheese Burger',
    price: 179,
    quantity: 1,
    imageUrl: 'https://images.unsplash.com/photo-1586190848861-99aa4a171e90?w=500&auto=format&fit=crop&q=80',
  },
  {
    id: 'french-fries',
    name: 'French Fries',
    price: 89,
    quantity: 1,
    imageUrl: 'https://images.unsplash.com/photo-1576107232684-1279f3908594?w=500&auto=format&fit=crop&q=80',
  },
  {
    id: 'coke-500ml',
    name: 'Coke (500ml)',
    price: 49,
    quantity: 1,
    imageUrl: 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?w=500&auto=format&fit=crop&q=80',
  },
];

const UserCartContext = createContext(null);

export function UserCartProvider({ children }) {
  const [items, setItems] = useState(() =>
    storage.get(SHARED_STORAGE_KEYS.USER_CART, DEFAULT_REFERENCE_CART)
  );

  useEffect(() => {
    storage.set(SHARED_STORAGE_KEYS.USER_CART, items);
  }, [items]);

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
  };

  const cartCount = useMemo(() => {
    return items.reduce((acc, curr) => acc + curr.quantity, 0);
  }, [items]);

  const cartTotal = useMemo(() => {
    return items.reduce((acc, curr) => acc + curr.price * curr.quantity, 0);
  }, [items]);

  const getItemQuantity = (id) => {
    const found = items.find((i) => i.id === id);
    return found ? found.quantity : 0;
  };

  const value = {
    items,
    addToCart,
    updateQuantity,
    removeFromCart,
    clearCart,
    cartCount,
    cartTotal,
    getItemQuantity,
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

