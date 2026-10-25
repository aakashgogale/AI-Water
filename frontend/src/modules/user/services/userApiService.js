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
    await sleep(150);
    let items = [...MENU_ITEMS];

    if (category && category !== 'all') {
      items = items.filter((item) => item.category === category);
    }

    if (search && search.trim()) {
      const q = search.toLowerCase().trim();
      items = items.filter(
        (item) => item.name.toLowerCase().includes(q) || item.description.toLowerCase().includes(q)
      );
    }

    return items;
  },

  async getPopularItems() {
    await sleep(100);
    return MENU_ITEMS.filter((item) => item.isPopular);
  },

  async getSpecialCombo() {
    await sleep(100);
    return SPECIAL_COMBO;
  },

  async placeOrder(orderPayload) {
    await sleep(500);
    const newOrder = {
      ...orderPayload,
      orderId: `ORD-${Math.floor(100000 + Math.random() * 900000)}`,
      createdAt: new Date().toISOString(),
      status: 'Preparing',
    };

    // Save to history
    const existing = storage.get(SHARED_STORAGE_KEYS.ORDER_HISTORY, []);
    storage.set(SHARED_STORAGE_KEYS.ORDER_HISTORY, [newOrder, ...existing]);

    return newOrder;
  },

  async getOrderHistory() {
    await sleep(150);
    return storage.get(SHARED_STORAGE_KEYS.ORDER_HISTORY, []);
  },
};

export default userApiService;

