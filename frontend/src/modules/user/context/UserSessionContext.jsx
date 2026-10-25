import React, { createContext, useContext, useState, useEffect } from 'react';
import { storage } from '@/shared/utils/storage';
import { SHARED_STORAGE_KEYS, RESTAURANT_CONFIG } from '@/shared/constants';

const UserSessionContext = createContext(null);

export function UserSessionProvider({ children }) {
  const [session, setSession] = useState(() =>
    storage.get(SHARED_STORAGE_KEYS.USER_SESSION, {
      guestName: '',
      phone: '',
      countryCode: '+91',
      tableNumber: RESTAURANT_CONFIG.DEFAULT_TABLE.number,
      isTableVerified: RESTAURANT_CONFIG.DEFAULT_TABLE.verified,
      tableCapacity: RESTAURANT_CONFIG.DEFAULT_TABLE.capacity,
      dietaryPreferences: ['veg_only'], // Selected by default as in reference image
    })
  );

  const [language, setLanguage] = useState(() =>
    storage.get(SHARED_STORAGE_KEYS.LANGUAGE, 'EN')
  );

  const [theme, setTheme] = useState(() =>
    storage.get(SHARED_STORAGE_KEYS.APP_THEME, 'light')
  );

  useEffect(() => {
    storage.set(SHARED_STORAGE_KEYS.USER_SESSION, session);
  }, [session]);

  useEffect(() => {
    storage.set(SHARED_STORAGE_KEYS.LANGUAGE, language);
  }, [language]);

  useEffect(() => {
    storage.set(SHARED_STORAGE_KEYS.APP_THEME, theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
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

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const value = {
    session,
    updateSession,
    toggleDietaryPreference,
    language,
    setLanguage,
    theme,
    toggleTheme,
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

