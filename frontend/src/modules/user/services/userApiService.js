import { sleep } from '@/shared/utils/helpers';
import { MENU_ITEMS, SPECIAL_COMBO } from './menuData';
import { storage } from '@/shared/utils/storage';
import { SHARED_STORAGE_KEYS } from '@/shared/constants';

/**
 * User Module Service Layer.
 * Provides resilient access with mock fallback when live backend is offline.
 */
export const userApiService = {
  async getMenu(category = 'all', search = '') {
    const rawBase =
      (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) ||
      'http://localhost:8000';
    let items = [];

    try {
      const res = await fetch(`${rawBase}/v1/public/menu`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.items) && data.items.length > 0) {
          items = data.items.map((it) => ({
            id: it.id,
            name: it.name,
            description: it.description || '',
            price: Number(it.price) || (it.price_paise ? Math.round(it.price_paise / 100) : 0),
            category: it.category || 'all',
            image: it.image_url || it.image || '/assets/categories/burger.jpg',
            isVeg: it.isVeg !== undefined ? it.isVeg : it.dietary === 'veg',
            isPopular: Boolean(it.isPopular || it.is_promoted),
            rating: 4.8,
            prepTime: '12-15 mins',
          }));
        }
      }
    } catch {
      // Live server unreachable, use built-in fallback
    }

    if (items.length === 0) {
      items = [...MENU_ITEMS];
    }

    if (category && category !== 'all') {
      items = items.filter(
        (item) =>
          item.category?.toLowerCase() === category.toLowerCase() ||
          item.category?.toLowerCase().includes(category.toLowerCase()) ||
          category.toLowerCase().includes(item.category?.toLowerCase())
      );
    }

    if (search && search.trim()) {
      const q = search.toLowerCase().trim();
      items = items.filter(
        (item) => item.name.toLowerCase().includes(q) || item.description?.toLowerCase().includes(q)
      );
    }

    return items;
  },

  async getPopularItems() {
    const all = await this.getMenu('all');
    const pop = all.filter((item) => item.isPopular);
    return pop.length > 0 ? pop : all.slice(0, 4);
  },

  async getSpecialCombo() {
    await sleep(100);
    return SPECIAL_COMBO;
  },

  async placeOrder(orderPayload) {
    const rawBase =
      (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) ||
      'http://localhost:8000';
    let remoteOrder = null;

    try {
      const res = await fetch(`${rawBase}/v1/public/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cafe_slug: orderPayload.cafeSlug || orderPayload.cafeId,
          cafe_id: orderPayload.cafeId,
          table_number: String(orderPayload.tableNumber || '1'),
          guest_name: orderPayload.guestName || 'Guest',
          phone: orderPayload.phone || '',
          items: (orderPayload.items || []).map((it) => ({
            id: it.id,
            name: it.name,
            price: Number(it.price) || 0,
            quantity: Number(it.quantity) || 1,
            specialInstructions: it.specialInstructions,
          })),
          total_amount: Number(orderPayload.totalAmount) || 0,
          payment_method: orderPayload.paymentMethod || 'counter',
          payment_status: orderPayload.paymentStatus || 'Pending at Counter',
          special_instructions: orderPayload.specialInstructions,
        }),
      });

      if (res.ok) {
        remoteOrder = await res.json();
      }
    } catch (e) {
      console.warn('Realtime backend unavailable, using offline client storage:', e);
    }

    const newOrder = {
      ...orderPayload,
      orderId: remoteOrder?.orderId || `ORD-${Math.floor(100000 + Math.random() * 900000)}`,
      id: remoteOrder?.id,
      createdAt: remoteOrder?.createdAt || new Date().toISOString(),
      status: remoteOrder?.status || 'Preparing',
    };

    // Save to history
    const existing = storage.get(SHARED_STORAGE_KEYS.ORDER_HISTORY, []);
    storage.set(SHARED_STORAGE_KEYS.ORDER_HISTORY, [newOrder, ...existing]);

    return newOrder;
  },

  async callStaff(params = {}) {
    const rawBase =
      (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) ||
      'http://localhost:8000';
    try {
      const res = await fetch(`${rawBase}/v1/public/staff-calls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cafe_slug: params.cafeSlug,
          table_number: String(params.tableNumber || '1'),
          reason: params.reason || 'water',
          notes: params.notes,
        }),
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('Staff call failed:', e);
    }
    return { success: true };
  },

  async getOrderHistory() {
    await sleep(150);
    return storage.get(SHARED_STORAGE_KEYS.ORDER_HISTORY, []);
  },
};

export default userApiService;

