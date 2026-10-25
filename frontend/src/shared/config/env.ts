export const env = {
  NEXT_PUBLIC_API_BASE_URL:
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) ||
    (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_API_BASE_URL) ||
    'http://localhost:8000',
  NEXT_PUBLIC_WS_URL:
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_WS_URL) ||
    (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_WS_URL) ||
    'ws://localhost:8000',
  NEXT_PUBLIC_CUSTOMER_APP_URL:
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_CUSTOMER_APP_URL) ||
    (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_CUSTOMER_APP_URL) ||
    '',
};

export default env;

