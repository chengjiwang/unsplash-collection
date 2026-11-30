import { NextFunction, Request, Response } from 'express';
import {
  PhotoIdSchema,
  SearchQuerySchema,
} from '../schemas/unsplashSchemas.js';
import { env } from '../lib/env.js';

const UNSPLASH_API_BASE = 'https://api.unsplash.com';
const UNSPLASH_HEADERS = {
  Authorization: `Client-ID ${env.UNSPLASH_ACCESS_KEY}`,
  'Accept-Version': 'v1',
};

// Unsplash API calls are small JSON responses; 8s stays under the frontend
// axios timeout (10s) so the client gets our 504 rather than its own timeout.
const API_TIMEOUT_MS = 8_000;
// The original image can be several MB, and the timeout also covers reading
// the body, so give it more room (the frontend download has no timeout).
const IMAGE_TIMEOUT_MS = 30_000;

// search / photo detail don't depend on the user, so Vercel's edge cache may
// serve them to everyone. Only set on successful responses.
const PUBLIC_CACHE_CONTROL = 'public, s-maxage=300, stale-while-revalidate=600';

/**
 * Translate a failed upstream (Unsplash / image CDN) response into a status
 * for our own client. Upstream 401/403 mean *our* access key is invalid or
 * the quota is used up — never forward them as-is, or the frontend treats
 * them as an expired login and logs the user out.
 */
const sendUpstreamError = (
  res: Response,
  upstream: globalThis.Response,
  context: string
): void => {
  const rateLimited =
    upstream.status === 429 ||
    (upstream.status === 403 &&
      upstream.headers.get('x-ratelimit-remaining') === '0');

  console.error(`[unsplash] ${context} failed: upstream ${upstream.status}`);

  if (upstream.status === 404) {
    res.status(404).json({ error: 'Photo not found' });
    return;
  }

  if (rateLimited) {
    res
      .status(429)
      .json({ error: 'Unsplash rate limit exceeded, please try again later' });
    return;
  }

  res.status(502).json({ error: 'Failed to fetch from Unsplash' });
};

/**
 * `AbortSignal.timeout()` rejects fetch (or a pending body read) with a
 * `TimeoutError`. Answer those with 504; pass anything else to errorHandler.
 */
const handleFetchError = (
  err: unknown,
  res: Response,
  next: NextFunction,
  context: string
): void => {
  if (err instanceof Error && err.name === 'TimeoutError') {
    console.error(`[unsplash] ${context} timed out`);
    res.status(504).json({ error: 'Unsplash request timed out' });
    return;
  }
  next(err);
};

export const searchPhotos = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const parsed = SearchQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      const queryInvalid = parsed.error.issues.some(
        (issue) => issue.path[0] === 'query'
      );
      res.status(400).json({
        error: queryInvalid
          ? 'query parameter is required'
          : 'Invalid pagination parameters',
      });
      return;
    }

    const { query, page, per_page } = parsed.data;

    const params = new URLSearchParams({
      query,
      page: String(page),
      per_page: String(per_page),
    });

    const response = await fetch(
      `${UNSPLASH_API_BASE}/search/photos?${params.toString()}`,
      {
        headers: UNSPLASH_HEADERS,
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      }
    );

    if (!response.ok) {
      sendUpstreamError(res, response, 'search');
      return;
    }

    const data: unknown = await response.json();
    res.setHeader('Cache-Control', PUBLIC_CACHE_CONTROL);
    res.json(data);
  } catch (err) {
    handleFetchError(err, res, next, 'search');
  }
};

export const getPhoto = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const parsedId = PhotoIdSchema.safeParse(req.params['id']);
    if (!parsedId.success) {
      res.status(400).json({ error: 'Invalid photo id' });
      return;
    }
    const id = parsedId.data;

    const response = await fetch(
      `${UNSPLASH_API_BASE}/photos/${encodeURIComponent(id)}`,
      {
        headers: UNSPLASH_HEADERS,
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      }
    );

    if (!response.ok) {
      sendUpstreamError(res, response, 'get photo');
      return;
    }

    const data: unknown = await response.json();
    res.setHeader('Cache-Control', PUBLIC_CACHE_CONTROL);
    res.json(data);
  } catch (err) {
    handleFetchError(err, res, next, 'get photo');
  }
};

export const downloadPhoto = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const parsedId = PhotoIdSchema.safeParse(req.params['id']);
    if (!parsedId.success) {
      res.status(400).json({ error: 'Invalid photo id' });
      return;
    }
    const id = parsedId.data;

    // Trigger download tracking as required by Unsplash API guidelines
    const trackResponse = await fetch(
      `${UNSPLASH_API_BASE}/photos/${encodeURIComponent(id)}/download`,
      {
        headers: UNSPLASH_HEADERS,
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      }
    );

    if (!trackResponse.ok) {
      sendUpstreamError(res, trackResponse, 'track download');
      return;
    }

    const trackData = (await trackResponse.json()) as { url: string };

    const imageUrl = trackData.url;

    // Fetch the actual image and send it back as a downloadable file
    // Not cached: Unsplash requires the tracking call on every download.
    const imageResponse = await fetch(imageUrl, {
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
    });

    if (!imageResponse.ok) {
      sendUpstreamError(res, imageResponse, 'fetch image');
      return;
    }

    // Read the body before setting headers, so a timeout while reading
    // doesn't leave Content-Disposition on the 504 JSON response.
    const buffer = await imageResponse.arrayBuffer();

    const contentType =
      imageResponse.headers.get('content-type') ?? 'image/jpeg';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${id}.jpg"`);
    res.send(Buffer.from(buffer));
  } catch (err) {
    handleFetchError(err, res, next, 'download');
  }
};
