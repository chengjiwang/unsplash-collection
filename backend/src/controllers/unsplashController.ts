import { NextFunction, Request, Response } from 'express';
import {
  DownloadTrackSchema,
  PhotoIdSchema,
  SearchQuerySchema,
} from '../schemas/unsplashSchemas.js';
import { unsplashFetch } from '../lib/unsplash.js';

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

    const response = await unsplashFetch('/search/photos', params);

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

    const response = await unsplashFetch(`/photos/${encodeURIComponent(id)}`);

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
    const trackResponse = await unsplashFetch(
      `/photos/${encodeURIComponent(id)}/download`
    );

    if (!trackResponse.ok) {
      sendUpstreamError(res, trackResponse, 'track download');
      return;
    }

    const parsedTrack = DownloadTrackSchema.safeParse(
      await trackResponse.json()
    );
    if (!parsedTrack.success) {
      console.error('[unsplash] track download returned an unexpected URL');
      res.status(502).json({ error: 'Failed to fetch from Unsplash' });
      return;
    }

    // Don't proxy the image itself: originals are often larger than Vercel's
    // response body limit (~4.5 MB). Hand the browser the CDN URL instead;
    // imgix's `dl` param makes the CDN serve it as an attachment with this name.
    // Not cached: Unsplash requires the tracking call on every download.
    const downloadUrl = new URL(parsedTrack.data.url);
    downloadUrl.searchParams.set('dl', `${id}.jpg`);
    res.json({ url: downloadUrl.href });
  } catch (err) {
    handleFetchError(err, res, next, 'download');
  }
};
