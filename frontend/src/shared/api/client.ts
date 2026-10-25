import createClient from 'openapi-fetch';
import type { paths } from './generated/schema';
import { env } from '@/shared/config/env';
import { ApiError, type ApiErrorPayload } from './errors';

// Global session token storage (in-memory + sessionStorage sync)
let inMemorySessionToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setSessionToken(token: string | null) {
  inMemorySessionToken = token;
  if (typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined') {
    if (token) {
      sessionStorage.setItem('ai_waiter_session_token', token);
    } else {
      sessionStorage.removeItem('ai_waiter_session_token');
    }
  }
}

export function getSessionToken(): string | null {
  if (inMemorySessionToken) return inMemorySessionToken;
  if (typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined') {
    const stored = sessionStorage.getItem('ai_waiter_session_token');
    if (stored) {
      inMemorySessionToken = stored;
      return stored;
    }
  }
  return null;
}

export function setOnUnauthorized(handler: () => void) {
  onUnauthorizedHandler = handler;
}

/**
 * Custom fetch wrapper with timeout, headers injection, and error normalization.
 */
async function customFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const token = getSessionToken();
  const headers = new Headers(init?.headers);

  // Set ngrok skip warning
  headers.set('ngrok-skip-browser-warning', 'true');

  // Inject session token if present
  if (token) {
    headers.set('X-Customer-Session', token);
  }

  // Ensure JSON content type if body is present and not form data
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const signal = init?.signal;

  try {
    const response = await fetch(input, {
      ...init,
      headers,
      ...(signal ? { signal } : {}),
    });

    // Handle 401 Unauthorized globally
    if (response.status === 401) {
      if (onUnauthorizedHandler) {
        onUnauthorizedHandler();
      }
    }

    // Handle 429 Too Many Requests
    if (response.status === 429) {
      const retryAfterSec = parseInt(response.headers.get('Retry-After') || '0', 10);
      throw new ApiError(429, 'Rate limit exceeded', undefined, false, retryAfterSec || 5);
    }

    return response;
  } catch (err: any) {
    if (err.name === 'AbortError') {
      throw new ApiError(408, 'Request timed out or aborted', undefined, true);
    }
    if (err instanceof ApiError) {
      throw err;
    }
    throw new ApiError(0, err.message || 'Network error occurred', undefined, true);
  }
}

/**
 * Typed OpenAPI Fetch client
 */
export const openApiClient = createClient<paths>({
  baseUrl: env.NEXT_PUBLIC_API_BASE_URL,
  fetch: customFetch,
});

/**
 * High level typed helper functions with error unwrapping
 */
export async function fetchWithRetry<T>(
  fn: () => Promise<{ data?: T; error?: any; response: Response }>,
  retries = 2
): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const result = await fn();
      if (result.error) {
        throw new ApiError(
          result.response.status,
          result.error?.detail || 'Request failed',
          result.error as ApiErrorPayload
        );
      }
      return result.data as T;
    } catch (err: any) {
      lastError = err;
      if (err instanceof ApiError && (err.status === 401 || err.status === 422 || err.status === 400)) {
        // Do not retry client/auth errors
        throw err;
      }
      if (attempt === retries) throw err;
      // Exponential backoff
      await new Promise((res) => setTimeout(res, 200 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}
