/**
 * Resilient localStorage wrapper with JSON parsing and fallback error handling.
 */
export const storage = {
  get(key, defaultValue = null) {
    try {
      if (typeof window === 'undefined') return defaultValue;
      const item = window.localStorage.getItem(key);
      return item ? JSON.parse(item) : defaultValue;
    } catch (e) {
      console.warn(`[storage] Error reading "${key}":`, e);
      return defaultValue;
    }
  },

  set(key, value) {
    try {
      if (typeof window === 'undefined') return;
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      console.warn(`[storage] Error setting "${key}":`, e);
    }
  },

  remove(key) {
    try {
      if (typeof window === 'undefined') return;
      window.localStorage.removeItem(key);
    } catch (e) {
      console.warn(`[storage] Error removing "${key}":`, e);
    }
  },

  clear() {
    try {
      if (typeof window === 'undefined') return;
      window.localStorage.clear();
    } catch (e) {
      console.warn('[storage] Error clearing localStorage:', e);
    }
  },
};

