import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './helpers.js';

const CACHE_CONTROL = 'public, s-maxage=300, stale-while-revalidate=600';

// supertest 走 node:http，不經過全域 fetch，所以只有 controller 呼叫 Unsplash 的部分會被攔截
const fetchMock = vi.fn<typeof fetch>();

const jsonResponse = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

const timeoutError = (): DOMException =>
  new DOMException('The operation was aborted due to timeout', 'TimeoutError');

/** 第 n 次 fetch 呼叫的 URL 與 headers */
const fetchCall = (n = 0): { url: URL; headers: Record<string, string> } => {
  const [input, init] = fetchMock.mock.calls[n] ?? [];
  return {
    url: new URL(input instanceof Request ? input.url : String(input)),
    headers: (init?.headers ?? {}) as Record<string, string>,
  };
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  // controller 失敗時會 console.error，測試輸出保持乾淨
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GET /api/unsplash/search', () => {
  it('轉發查詢並原樣回傳 Unsplash JSON，設定邊緣快取', async () => {
    const upstream = { total: 1, results: [{ id: 'abc123' }] };
    fetchMock.mockResolvedValue(jsonResponse(upstream));

    const res = await api
      .get('/api/unsplash/search')
      .query({ query: 'cats', page: 2, per_page: 5 });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(upstream);
    expect(res.headers['cache-control']).toBe(CACHE_CONTROL);

    const { url, headers } = fetchCall();
    expect(url.origin + url.pathname).toBe('https://api.unsplash.com/search/photos');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      query: 'cats',
      page: '2',
      per_page: '5',
    });
    expect(headers).toEqual({
      Authorization: 'Client-ID test-unsplash-access-key',
      'Accept-Version': 'v1',
    });
  });

  it('不需要登入', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ results: [] }));

    const res = await api.get('/api/unsplash/search').query({ query: 'cats' });

    expect(res.status).toBe(200);
  });

  it('沒給 page / per_page 時使用預設值 1 與 10', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ results: [] }));

    await api.get('/api/unsplash/search').query({ query: 'cats' });

    const { url } = fetchCall();
    expect(url.searchParams.get('page')).toBe('1');
    expect(url.searchParams.get('per_page')).toBe('10');
  });

  it.each([
    ['缺少 query', {}, 'query parameter is required'],
    ['query 只有空白', { query: '   ' }, 'query parameter is required'],
    ['page 為 0', { query: 'cats', page: 0 }, 'Invalid pagination parameters'],
    ['per_page 超過 30', { query: 'cats', per_page: 31 }, 'Invalid pagination parameters'],
    ['page 不是數字', { query: 'cats', page: 'abc' }, 'Invalid pagination parameters'],
  ])('%s 回 400，不呼叫上游', async (_label, query, error) => {
    const res = await api.get('/api/unsplash/search').query(query);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // 上游 401/403 是後端的 access key 有問題，不能轉成 401，否則前端會把使用者登出
  it.each([
    ['上游 401', jsonResponse({}, 401), 502],
    ['上游 403（非限流）', jsonResponse({}, 403), 502],
    ['上游 500', jsonResponse({}, 500), 502],
    ['上游 429', jsonResponse({}, 429), 429],
    ['上游 403 且額度用完', jsonResponse({}, 403, { 'X-Ratelimit-Remaining': '0' }), 429],
  ])('%s 轉成 %i，且不設快取', async (_label, upstream, expected) => {
    fetchMock.mockResolvedValue(upstream);

    const res = await api.get('/api/unsplash/search').query({ query: 'cats' });

    expect(res.status).toBe(expected);
    expect(res.body).toHaveProperty('error');
    expect(res.headers['cache-control']).toBeUndefined();
  });

  it('上游逾時回 504', async () => {
    fetchMock.mockRejectedValue(timeoutError());

    const res = await api.get('/api/unsplash/search').query({ query: 'cats' });

    expect(res.status).toBe(504);
    expect(res.body).toEqual({ error: 'Unsplash request timed out' });
  });

  it('其他網路錯誤交給 errorHandler，回 500 且不外洩訊息', async () => {
    fetchMock.mockRejectedValue(new Error('getaddrinfo ENOTFOUND secret-host'));

    const res = await api.get('/api/unsplash/search').query({ query: 'cats' });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal Server Error' });
  });
});

describe('GET /api/unsplash/photos/:id', () => {
  it('回傳照片 JSON 並設定邊緣快取', async () => {
    const upstream = { id: 'abc123', urls: { full: 'https://images.unsplash.com/x' } };
    fetchMock.mockResolvedValue(jsonResponse(upstream));

    const res = await api.get('/api/unsplash/photos/abc123');

    expect(res.status).toBe(200);
    expect(res.body).toEqual(upstream);
    expect(res.headers['cache-control']).toBe(CACHE_CONTROL);
    expect(fetchCall().url.href).toBe('https://api.unsplash.com/photos/abc123');
  });

  it.each([
    ['含不允許的字元', 'abc!123'],
    ['超過 64 字元', 'a'.repeat(65)],
  ])('id %s 回 400，不呼叫上游', async (_label, id) => {
    const res = await api.get(`/api/unsplash/photos/${id}`);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid photo id' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('上游 404 回 404', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, 404));

    const res = await api.get('/api/unsplash/photos/abc123');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Photo not found' });
  });
});

describe('GET /api/unsplash/photos/:id/download', () => {
  const imageBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

  it('先呼叫追蹤 API，再下載圖片並以附件回傳', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ url: 'https://images.unsplash.com/photo-abc123?ixid=x' }),
      )
      .mockResolvedValueOnce(
        new Response(imageBytes, { headers: { 'Content-Type': 'image/png' } }),
      );

    const res = await api
      .get('/api/unsplash/photos/abc123/download')
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => callback(null, Buffer.concat(chunks)));
      });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="abc123.jpg"',
    );
    expect(res.body).toEqual(imageBytes);
    // Unsplash 規定每次下載都要觸發追蹤，所以不能被快取
    expect(res.headers['cache-control']).toBeUndefined();

    expect(fetchCall(0).url.href).toBe(
      'https://api.unsplash.com/photos/abc123/download',
    );
    expect(fetchCall(1).url.href).toBe(
      'https://images.unsplash.com/photo-abc123?ixid=x',
    );
  });

  it('追蹤 API 失敗時不下載圖片', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 404));

    const res = await api.get('/api/unsplash/photos/abc123/download');

    expect(res.status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('下載圖片逾時回 504，不帶附件標頭', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ url: 'https://images.unsplash.com/photo-abc123' }),
      )
      .mockRejectedValueOnce(timeoutError());

    const res = await api.get('/api/unsplash/photos/abc123/download');

    expect(res.status).toBe(504);
    expect(res.headers['content-disposition']).toBeUndefined();
  });

  it('id 不合法回 400', async () => {
    const res = await api.get('/api/unsplash/photos/abc!123/download');

    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
