import React, { createContext, useContext, useState, useEffect } from 'react';
import { storage } from '@/shared/utils/storage';
import { SHARED_STORAGE_KEYS } from '@/shared/constants';
import { applyStorefrontTheme } from '@/shared/constants/storefrontThemes';
import { setActiveCafe } from '../services/userApiService';

const UserSessionContext = createContext(null);

const EMPTY_SESSION = {
  guestName: '',
  phone: '',
  countryCode: '+91',
  cafeId: '',
  cafeName: '',
  cafeTagline: '',
  tableNumber: '',
  isTableVerified: false,
  isAcceptingOrders: true,
  dietaryPreferences: [],
  // The restaurant's diner-page look from the panel's Storefront page (accent, logo, cover, texts, sections).
  storefront: null,
};

function loadSession() {
  const stored = storage.get(SHARED_STORAGE_KEYS.USER_SESSION, null);
  if (!stored) return { ...EMPTY_SESSION };
  // Sessions saved by older builds carried a made-up table 5 and a "verified" flag with no restaurant behind them.
  if (!stored.cafeId) {
    return { ...EMPTY_SESSION, guestName: stored.guestName || '', phone: stored.phone || '', dietaryPreferences: stored.dietaryPreferences || [] };
  }
  return { ...EMPTY_SESSION, ...stored };
}

export function UserSessionProvider({ children }) {
  const [session, setSession] = useState(loadSession);

  const [language, setLanguage] = useState(() =>
    storage.get(SHARED_STORAGE_KEYS.LANGUAGE, 'EN')
  );

  const [theme, setTheme] = useState(() =>
    storage.get(SHARED_STORAGE_KEYS.APP_THEME, 'light')
  );

  setActiveCafe(session.cafeId);

  useEffect(() => {
    storage.set(SHARED_STORAGE_KEYS.USER_SESSION, session);
  }, [session]);

  useEffect(() => {
    applyStorefrontTheme(session.storefront?.theme_color);
  }, [session.storefront?.theme_color]);

  useEffect(() => {
    storage.set(SHARED_STORAGE_KEYS.LANGUAGE, language);
  }, [language]);

  // The diner pages are light-only (ThemeProvider keeps the customer area light), so the stored
  // preference is kept for later but never switches the page to dark.
  useEffect(() => {
    storage.set(SHARED_STORAGE_KEYS.APP_THEME, theme);
  }, [theme]);

  const updateSession = (fields) => {
    setSession((prev) => ({ ...prev, ...fields }));
  };

  const toggleDietaryPreference = (prefId) => {
    setSession((prev) => {
      const current = prev.dietaryPreferences || [];
      const exists = current.includes(prefId);
      const updated = exists ? current.filter((id) => id !== prefId) : [...current, prefId];
      return { ...prev, dietaryPreferences: updated };
    });
  };

  /** Turns one choice on or off (e.g. Veg Mode from the menu's Pure Veg / All filter). */
  const setDietaryPreference = (prefId, on) => {
    setSession((prev) => {
      const current = (prev.dietaryPreferences || []).filter((id) => id !== prefId);
      return { ...prev, dietaryPreferences: on ? [...current, prefId] : current };
    });
  };

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const value = {
    session,
    updateSession,
    toggleDietaryPreference,
    setDietaryPreference,
    language,
    setLanguage,
    theme,
    toggleTheme,
  };

  return <UserSessionContext.Provider value={value}>{children}</UserSessionContext.Provider>;
}

/**
 * In-memory session for the restaurant panel's Storefront preview: the real diner screens render inside it,
 * but nothing is read from or written to the diner's stored session. `isPreview` lets screens use the
 * unsaved storefront it carries instead of what the server has saved.
 */
export function PreviewUserSessionProvider({ session, children }) {
  const noop = () => {};
  const value = {
    session: { ...EMPTY_SESSION, ...session, isPreview: true },
    updateSession: noop,
    toggleDietaryPreference: noop,
    setDietaryPreference: noop,
    language: 'EN',
    setLanguage: noop,
    theme: 'light',
    toggleTheme: noop,
  };
  return <UserSessionContext.Provider value={value}>{children}</UserSessionContext.Provider>;
}

export function useUserSession() {
  const context = useContext(UserSessionContext);
  if (!context) {
    throw new Error('useUserSession must be used within a UserSessionProvider');
  }
  return context;
}

export default UserSessionContext;

