import { useEffect, useState } from 'react';
import { storage } from '@/shared/utils/storage';
import { getActiveCafe, userApiService } from '../services/userApiService';

/**
 * Favourite dishes and "your usuals", kept on this phone per restaurant (diners have no account). A heart on a
 * dish saves it; "Your usuals" on Home shows the favourites first, then what this phone orders most here.
 */
const KEY = (slug) => `ht_favourites_${slug || 'default'}`;
const CHANGED = 'ht-favourites-changed';
const MAX_FAVOURITES = 60;

export function getFavourites(slug = getActiveCafe()) {
  const list = storage.get(KEY(slug), []);
  return Array.isArray(list) ? list : [];
}

export function isFavourite(itemId, slug = getActiveCafe()) {
  return getFavourites(slug).includes(itemId);
}

export function toggleFavourite(itemId, slug = getActiveCafe()) {
  if (!itemId) return false;
  const list = getFavourites(slug);
  const on = !list.includes(itemId);
  const next = on ? [itemId, ...list].slice(0, MAX_FAVOURITES) : list.filter((id) => id !== itemId);
  storage.set(KEY(slug), next);
  window.dispatchEvent(new Event(CHANGED));
  return on;
}

/** The favourite dish ids, kept current when any heart on the page is tapped (or another tab changes them). */
export function useFavourites() {
  const [ids, setIds] = useState(() => getFavourites());
  useEffect(() => {
    const sync = () => setIds(getFavourites());
    window.addEventListener(CHANGED, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CHANGED, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return ids;
}

/** Dish ids this phone ordered at this restaurant, most portions first (cancelled orders don't count). */
export function mostOrdered() {
  const counts = new Map();
  userApiService
    .peekOrderHistory()
    .filter((o) => !['cancelled', 'expired'].includes(o.orderStatus))
    .forEach((o) => (o.items || []).forEach((i) => i.itemId && counts.set(i.itemId, (counts.get(i.itemId) || 0) + (i.quantity || 1))));
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

/** "Your usuals": favourites, then the most ordered, as menu items that can be ordered right now. */
export function usualsFrom(items, favouriteIds, limit = 6) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const ids = [...new Set([...favouriteIds, ...mostOrdered()])];
  return ids
    .map((id) => byId.get(id))
    .filter((item) => item && item.isAvailable !== false)
    .slice(0, limit);
}
