import React, { useState, useEffect } from 'react';
import { storage } from '@/shared/utils/storage';

export const STOREFRONT_STORAGE_KEY = 'caffe_storefront_config';
export const STOREFRONT_EVENT_KEY = 'caffe_storefront_change';

export const DEFAULT_STOREFRONT_CONFIG = {
  // 1. Brand Identity & Colors
  brandName: 'The Good Food House',
  tagline: 'Great food. Better moments.',
  themeColor: 'amber', // 'amber' | 'emerald' | 'rose' | 'indigo' | 'violet' | 'dark'
  heroCurve: 'curved', // 'curved' | 'soft' | 'sharp'
  heroHeight: 'standard', // 'standard' | 'tall' | 'compact'

  // 2. Top Announcement Ticker
  announcement: {
    enabled: true,
    badge: 'FLASH OFFER',
    text: '🎉 Flat 20% OFF on all gourmet mocktails & burgers! Use code TASTE20',
    bgColor: 'amber', // 'amber' | 'emerald' | 'rose' | 'dark'
  },

  // 3. Hero Promo Banners (Rotating Carousel)
  banners: [
    {
      id: 'banner-1',
      badge: 'SPECIAL FESTIVAL OFFER',
      title: 'FLAT 30% OFF',
      subtitle: 'Delicious food for every celebration',
      code: 'TASTE30',
      extra: 'Applicable on all orders',
      imageUrl: '/assets/food_feast_promo_banner.jpg',
      isActive: true,
      buttonText: 'Order Now',
      targetCategory: 'pizzas',
    },
    {
      id: 'banner-2',
      badge: 'WEEKEND COMBO DEAL',
      title: 'BUY 1 GET 1 FREE',
      subtitle: 'On all gourmet cheeseburgers & pizzas',
      code: 'BOGOFEAST',
      extra: 'Dine-in special',
      imageUrl: '/assets/restaurant_hero_banner.jpg',
      isActive: true,
      buttonText: 'Claim BOGO',
      targetCategory: 'burgers',
    },
    {
      id: 'banner-3',
      badge: "CHEF'S SPECIAL TREAT",
      title: 'FREE DESSERT',
      subtitle: 'On all orders above ₹299',
      code: 'SWEET299',
      extra: 'Auto applied at checkout',
      imageUrl: '/assets/categories/burger.jpg',
      isActive: true,
      buttonText: 'View Desserts',
      targetCategory: 'desserts',
    },
  ],

  // 4. Section Visibility & Food Controls
  sections: {
    showAnnouncementTicker: true,
    showHeroBanner: true,
    showCategoryBubbles: true,
    showSpecialCombo: true,
    showPopularItems: true,
    showDietaryFilterBar: true,
    showPrepTimes: true,
    showVegToggleInHero: true,
    showRatings: true,
  },

  // 5. Category Bubbles Carousel
  categories: [
    {
      id: 'bhelpuri',
      label: 'Bhelpuri',
      image: '/assets/categories/bhelpuri.jpg',
      description: 'Crisp, spicy & tangy Mumbai street bhel',
      isVisible: true,
    },
    {
      id: 'burgers',
      label: 'Burger',
      image: '/assets/categories/burger.jpg',
      description: 'Grilled & crispy artisan burgers',
      isVisible: true,
    },
    {
      id: 'chaap',
      label: 'Chaap',
      image: '/assets/categories/chaap.jpg',
      description: 'Tandoori roasted masala soya chaap',
      isVisible: true,
    },
    {
      id: 'chatpati-chat',
      label: 'Chatpati Chat',
      image: '/assets/categories/chatpati_chat.jpg',
      description: 'Dahi papdi, sev puri & tangy street chaat',
      isVisible: true,
    },
    {
      id: 'pizzas',
      label: 'Pizza',
      image: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=400&auto=format&fit=crop&q=80',
      description: 'Stone-baked thin crust pizza',
      isVisible: true,
    },
    {
      id: 'pastas',
      label: 'Pastas',
      image: 'https://images.unsplash.com/photo-1621996346565-e3d5d62817d2?w=400&auto=format&fit=crop&q=80',
      description: 'Creamy Alfredo & tangy Arrabbiata',
      isVisible: true,
    },
    {
      id: 'drinks',
      label: 'Drinks',
      image: 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?w=400&auto=format&fit=crop&q=80',
      description: 'Chilled iced sodas & mocktails',
      isVisible: true,
    },
    {
      id: 'desserts',
      label: 'Desserts',
      image: 'https://images.unsplash.com/photo-1587314168485-3236d6710814?w=400&auto=format&fit=crop&q=80',
      description: 'Choco lava & sweet delights',
      isVisible: true,
    },
  ],

  // 6. Today's Special Combo Feature
  specialCombo: {
    id: 'combo-1',
    name: "Chef's Signature Feast Combo",
    badge: 'SAVE ₹120 TODAY',
    price: 249,
    originalPrice: 369,
    savingsText: '32% OFF',
    description: 'Juicy artisanal burger + seasoned crispy French fries + chilled beverage.',
    image: '/assets/categories/burger.jpg',
    tag: 'Bestseller Combo',
  },

  // 7. QR Welcome Dine-in Greeting & Amenities
  welcome: {
    greeting: 'Welcome to Our Dining Room',
    subtitle: 'Scan & Order directly from your table. Fast, contactless, and delightfully fresh.',
    wifiSsid: 'CafeGuest-HighSpeed',
    wifiPassword: 'FreshFood2026',
    tableCallingEnabled: true,
    supportPhone: '+91 98765 43210',
  },
};

export const storefrontConfigService = {
  getConfig() {
    const saved = storage.get(STOREFRONT_STORAGE_KEY, null);
    if (!saved) return DEFAULT_STOREFRONT_CONFIG;
    // Deep merge with defaults to avoid missing keys
    return {
      ...DEFAULT_STOREFRONT_CONFIG,
      ...saved,
      announcement: { ...DEFAULT_STOREFRONT_CONFIG.announcement, ...(saved.announcement || {}) },
      sections: { ...DEFAULT_STOREFRONT_CONFIG.sections, ...(saved.sections || {}) },
      specialCombo: { ...DEFAULT_STOREFRONT_CONFIG.specialCombo, ...(saved.specialCombo || {}) },
      welcome: { ...DEFAULT_STOREFRONT_CONFIG.welcome, ...(saved.welcome || {}) },
      banners: saved.banners && saved.banners.length > 0 ? saved.banners : DEFAULT_STOREFRONT_CONFIG.banners,
      categories: saved.categories && saved.categories.length > 0 ? saved.categories : DEFAULT_STOREFRONT_CONFIG.categories,
    };
  },

  saveConfig(newConfig) {
    storage.set(STOREFRONT_STORAGE_KEY, newConfig);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(STOREFRONT_EVENT_KEY, { detail: newConfig }));
    }
    return newConfig;
  },

  resetToDefaults() {
    storage.remove(STOREFRONT_STORAGE_KEY);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(STOREFRONT_EVENT_KEY, { detail: DEFAULT_STOREFRONT_CONFIG })
      );
    }
    return DEFAULT_STOREFRONT_CONFIG;
  },
};

/**
 * React hook to reactively subscribe to storefront design changes
 */
export function useStorefrontConfig() {
  const [config, setConfig] = useState(() => storefrontConfigService.getConfig());

  useEffect(() => {
    const handleUpdate = (e) => {
      if (e.detail) {
        setConfig(e.detail);
      } else {
        setConfig(storefrontConfigService.getConfig());
      }
    };

    window.addEventListener(STOREFRONT_EVENT_KEY, handleUpdate);
    window.addEventListener('storage', handleUpdate);

    return () => {
      window.removeEventListener(STOREFRONT_EVENT_KEY, handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  const updateConfig = (updater) => {
    setConfig((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };
      storefrontConfigService.saveConfig(next);
      return next;
    });
  };

  return { config, updateConfig, resetToDefaults: storefrontConfigService.resetToDefaults };
}

export default storefrontConfigService;

