import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Merges Tailwind CSS classes cleanly.
 */
export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

/**
 * Resolves after ms milliseconds.
 */
export const sleep = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Generates unique random ID.
 */
export function generateId(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).substring(2, 9)}_${Date.now()}`;
}

/**
 * Truncate text with ellipsis.
 */
export function truncate(str = '', length = 40) {
  if (str.length <= length) return str;
  return `${str.substring(0, length)}...`;
}

