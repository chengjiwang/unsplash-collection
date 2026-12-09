import { env } from './env.js';

const UNSPLASH_API_BASE = 'https://api.unsplash.com';
const UNSPLASH_HEADERS = {
  Authorization: `Client-ID ${env.UNSPLASH_ACCESS_KEY}`,
  'Accept-Version': 'v1',
};

// Unsplash API calls are small JSON responses; 8s stays under the frontend
// axios timeout (10s) so the client gets our 504 rather than its own timeout.
const API_TIMEOUT_MS = 8_000;

/**
 * Call the Unsplash API with our access key and the API timeout.
 * `path` must start with `/`; encode any user input placed in it with
 * `encodeURIComponent`. Rejects with a `TimeoutError` after 8s.
 */
export const unsplashFetch = (
  path: string,
  params?: URLSearchParams
): Promise<Response> => {
  const query = params === undefined ? '' : `?${params.toString()}`;
  return fetch(`${UNSPLASH_API_BASE}${path}${query}`, {
    headers: UNSPLASH_HEADERS,
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
};
