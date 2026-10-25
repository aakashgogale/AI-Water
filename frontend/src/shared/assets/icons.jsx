import React from 'react';

/**
 * Professional, clean SVG icons (Zero Emojis).
 * Pixel-crafted for enterprise restaurant mobile UI.
 */

// Veg Symbol (Standard Indian FSSAI green dot in square)
export function VegIcon({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
      <rect x="1.5" y="1.5" width="13" height="13" rx="2.5" stroke="#16a34a" strokeWidth="1.5" />
      <circle cx="8" cy="8" r="3.5" fill="#16a34a" />
    </svg>
  );
}

// Eggless Icon (Minimalist egg outline)
export function EgglessIcon({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M12 2C8 2 5 8 5 14a7 7 0 0 0 14 0c0-6-3-12-7-12z" />
    </svg>
  );
}

// Jain Icon (Dharmachakra / clean ahimsa wheel)
export function JainIcon({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v6m0 6v6m-9-9h6m6 0h6m-4.2-6.4-4.2 4.2m-4.2 4.2-4.2 4.2m12.6 0-4.2-4.2m-4.2-4.2-4.2-4.2" />
    </svg>
  );
}

// Vegan Leaf Icon
export function VeganIcon({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M11 20A7 7 0 0 1 4 13C4 7 11 3 11 3s7 4 7 10a7 7 0 0 1-7 7Z" />
      <path d="M11 20V10" />
    </svg>
  );
}

// No Nuts Icon (Nut outline with slash)
export function NoNutsIcon({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
    </svg>
  );
}

// No Dairy Icon (Milk bottle with slash)
export function NoDairyIcon({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M8 2h8v3H8z" />
      <path d="M9 5v3l-3 3v9a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-9l-3-3V5" />
      <line x1="3" y1="3" x2="21" y2="21" />
    </svg>
  );
}

// No Gluten Icon (Wheat stalk with slash)
export function NoGlutenIcon({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M2 22 16 8" />
      <path d="M9 15a4 4 0 0 0 0-6 4 4 0 0 0-6 0 4 4 0 0 0 6 6Z" />
      <path d="M15 9a4 4 0 0 0 0-6 4 4 0 0 0-6 0 4 4 0 0 0 6 6Z" />
      <path d="M20 4a4 4 0 0 0-4 4 4 4 0 0 0 4 4 4 4 0 0 0 0-8Z" />
      <line x1="3" y1="3" x2="21" y2="21" />
    </svg>
  );
}

// Clean Indian Flag SVG (Minimalist & Crisp)
export function IndiaFlagIcon({ className = 'w-4 h-3' }) {
  return (
    <svg viewBox="0 0 640 480" className={className}>
      <path fill="#f93" d="M0 0h640v160H0z" />
      <path fill="#fff" d="M0 160h640v160H0z" />
      <path fill="#128807" d="M0 320h640v160H0z" />
      <circle cx="320" cy="240" r="40" fill="#008" />
      <circle cx="320" cy="240" r="34" fill="#fff" />
      <circle cx="320" cy="240" r="10" fill="#008" />
    </svg>
  );
}

// Food Category: Burger Icon
export function BurgerCategoryIcon({ className = 'w-6 h-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M4 11a8 8 0 0 1 16 0H4Z" />
      <path d="M3 15h18" />
      <path d="M5 19h14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2Z" />
      <line x1="4" y1="13" x2="20" y2="13" />
    </svg>
  );
}

// Food Category: Pizza Icon
export function PizzaCategoryIcon({ className = 'w-6 h-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="m12 2 9 17a2 2 0 0 1-1.7 3H4.7A2 2 0 0 1 3 19L12 2Z" />
      <circle cx="12" cy="14" r="1" fill="currentColor" />
      <circle cx="9" cy="17" r="1" fill="currentColor" />
      <circle cx="15" cy="17" r="1" fill="currentColor" />
    </svg>
  );
}

// Food Category: Pasta Icon
export function PastaCategoryIcon({ className = 'w-6 h-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M4 12h16a8 8 0 0 1-16 0Z" />
      <path d="M12 4v4" />
      <path d="M8 5v3" />
      <path d="M16 5v3" />
    </svg>
  );
}

// Food Category: Drinks Icon
export function DrinkCategoryIcon({ className = 'w-6 h-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="m6 8 1.5 12a2 2 0 0 0 2 1.8h5a2 2 0 0 0 2-1.8L18 8" />
      <path d="M5 8h14" />
      <path d="m14 2-3 6" />
    </svg>
  );
}

// Food Category: Desserts Icon
export function DessertCategoryIcon({ className = 'w-6 h-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8" />
      <path d="M4 16s2-1 4-1 4 1 4 1 2-1 4-1 4 1 4 1" />
      <path d="M2 21h20" />
      <path d="M12 7V4" />
      <circle cx="12" cy="3" r="1" fill="currentColor" />
    </svg>
  );
}

