import { describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma.js';
import {
  api,
  authHeader,
  CONCURRENCY,
  createCollection,
  imagePayload,
  registerUser,
  sendConcurrently,
} from './helpers.js';

const NONEXISTENT_ID = '00000000-0000-0000-0000-000000000000';

interface CollectionListItem {
  id: string;
  name: string;
  image_count: number;
  preview_images: { thumb_url: string; small_url: string }[];
}

describe('驗證', () => {
  it.each([
    ['get', '/api/collections'],
    ['post', '/api/collections'],
    ['get', `/api/collections/${NONEXISTENT_ID}`],
    ['post', `/api/collections/${NONEXISTENT_ID}/images`],
    ['get', `/api/collections/${NONEXISTENT_ID}/images`],
    ['delete', `/api/collections/${NONEXISTENT_ID}/images/abc123`],
  ] as const)('%s %s 沒帶 token 回 401', async (method, path) => {
    const res = await api[method](path);

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
  });
});

describe('POST /api/collections', () => {
  it('建立 collection 回 201，名稱會 trim', async () => {
    const alice = await registerUser();

    const res = await api
      .post('/api/collections')
      .set(authHeader(alice))
      .send({ name: '  Nature  ' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      name: 'Nature',
      created_at: expect.any(String),
    });
  });

  it.each([
    ['空字串', { name: '' }],
    ['只有空白', { name: '   ' }],
    ['超過 255 字元', { name: 'a'.repeat(256) }],
    ['缺少 name', {}],
    ['name 不是字串', { name: 123 }],
  ])('名稱%s回 400', async (_label, body) => {
    const alice = await registerUser();

    const res = await api
      .post('/api/collections')
      .set(authHeader(alice))
      .send(body);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: 'Collection name must be 1-255 characters',
    });
  });

  it('同時建立同名 collection：只有一個 201，其餘都是 400 + 專屬訊息', async () => {
    const alice = await registerUser();

    const results = await sendConcurrently(() =>
      api
        .post('/api/collections')
        .set(authHeader(alice))
        .send({ name: 'Travel' })
    );

    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status !== 201)).toEqual(
      Array.from({ length: CONCURRENCY - 1 }, () => ({
        status: 400,
        body: { error: 'Collection name already exists' },
      }))
    );
  });

  it('同一使用者名稱重複回 400', async () => {
    const alice = await registerUser();
    await createCollection(alice, 'Nature');

    const res = await api
      .post('/api/collections')
      .set(authHeader(alice))
      .send({ name: 'Nature' });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Collection name already exists' });
  });

  it('不同使用者可以使用相同名稱', async () => {
    const alice = await registerUser('alice@example.com');
    const bob = await registerUser('bob@example.com');
    await createCollection(alice, 'Nature');

    const res = await api
      .post('/api/collections')
      .set(authHeader(bob))
      .send({ name: 'Nature' });

    expect(res.status).toBe(201);
  });

  it('JSON 格式錯誤回 400，不是 500', async () => {
    const alice = await registerUser();

    const res = await api
      .post('/api/collections')
      .set(authHeader(alice))
      .set('Content-Type', 'application/json')
      .send('{"name": ');

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });
});

describe('GET /api/collections', () => {
  it('只回傳自己的 collection', async () => {
    const alice = await registerUser('alice@example.com');
    const bob = await registerUser('bob@example.com');
    await createCollection(alice, 'Alice Nature');
    await createCollection(bob, 'Bob City');

    const res = await api.get('/api/collections').set(authHeader(alice));

    expect(res.status).toBe(200);
    const names = (res.body as CollectionListItem[]).map((c) => c.name);
    expect(names).toEqual(['Alice Nature']);
  });

  it('回傳圖片數量，以及最新加入的最多 3 張預覽圖', async () => {
    const alice = await registerUser();
    const id = await createCollection(alice);
    for (const imageId of ['img1', 'img2', 'img3', 'img4']) {
      await api
        .post(`/api/collections/${id}/images`)
        .set(authHeader(alice))
        .send(
          imagePayload({
            image_id: imageId,
            thumb_url: `https://images.unsplash.com/${imageId}?w=200`,
          }),
        );
    }

    const res = await api.get('/api/collections').set(authHeader(alice));

    const [collection] = res.body as CollectionListItem[];
    expect(collection?.image_count).toBe(4);
    expect(collection?.preview_images.map((p) => p.thumb_url)).toEqual([
      'https://images.unsplash.com/img4?w=200',
      'https://images.unsplash.com/img3?w=200',
      'https://images.unsplash.com/img2?w=200',
    ]);
  });

  it('name 篩選不分大小寫、部分符合', async () => {
    const alice = await registerUser();
    await createCollection(alice, 'Mountain Views');
    await createCollection(alice, 'City Lights');

    const res = await api
      .get('/api/collections')
      .query({ name: 'mountain' })
      .set(authHeader(alice));

    const names = (res.body as CollectionListItem[]).map((c) => c.name);
    expect(names).toEqual(['Mountain Views']);
  });

  it('image_id 與 exclude_image_id 篩選有／沒有該圖片的 collection', async () => {
    const alice = await registerUser();
    const withImage = await createCollection(alice, 'With');
    await createCollection(alice, 'Without');
    await api
      .post(`/api/collections/${withImage}/images`)
      .set(authHeader(alice))
      .send(imagePayload({ image_id: 'target' }));

    const included = await api
      .get('/api/collections')
      .query({ image_id: 'target' })
      .set(authHeader(alice));
    const excluded = await api
      .get('/api/collections')
      .query({ exclude_image_id: 'target' })
      .set(authHeader(alice));

    expect((included.body as CollectionListItem[]).map((c) => c.name)).toEqual([
      'With',
    ]);
    expect((excluded.body as CollectionListItem[]).map((c) => c.name)).toEqual([
      'Without',
    ]);
  });
});

describe('GET /api/collections/:id', () => {
  it('回傳自己的 collection 與圖片數量', async () => {
    const alice = await registerUser();
    const id = await createCollection(alice, 'Nature');
    await api
      .post(`/api/collections/${id}/images`)
      .set(authHeader(alice))
      .send(imagePayload());

    const res = await api.get(`/api/collections/${id}`).set(authHeader(alice));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id,
      name: 'Nature',
      created_at: expect.any(String),
      image_count: 1,
    });
  });

  it('別人的 collection 回 404（不是 403，不透露它存在）', async () => {
    const alice = await registerUser('alice@example.com');
    const bob = await registerUser('bob@example.com');
    const id = await createCollection(alice);

    const res = await api.get(`/api/collections/${id}`).set(authHeader(bob));

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Collection not found' });
  });

  it('不存在的 collection 回 404', async () => {
    const alice = await registerUser();

    const res = await api
      .get(`/api/collections/${NONEXISTENT_ID}`)
      .set(authHeader(alice));

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Collection not found' });
  });
});

describe('POST /api/collections/:id/images', () => {
  it('加入圖片回 201', async () => {
    const alice = await registerUser();
    const id = await createCollection(alice);

    const res = await api
      .post(`/api/collections/${id}/images`)
      .set(authHeader(alice))
      .send(imagePayload());

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      collection_id: id,
      image_id: 'abc123',
      added_at: expect.any(String),
    });
  });

  it('同一張圖重複加入同一個 collection 回 409', async () => {
    const alice = await registerUser();
    const id = await createCollection(alice);
    await api
      .post(`/api/collections/${id}/images`)
      .set(authHeader(alice))
      .send(imagePayload());

    const res = await api
      .post(`/api/collections/${id}/images`)
      .set(authHeader(alice))
      .send(imagePayload());

    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: 'Image already exists in this collection',
    });
  });

  it('同時重複加入同一張圖：只有一個 201，其餘都是 409 + 專屬訊息', async () => {
    const alice = await registerUser();
    const id = await createCollection(alice);

    const results = await sendConcurrently(() =>
      api
        .post(`/api/collections/${id}/images`)
        .set(authHeader(alice))
        .send(imagePayload())
    );

    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status !== 201)).toEqual(
      Array.from({ length: CONCURRENCY - 1 }, () => ({
        status: 409,
        body: { error: 'Image already exists in this collection' },
      }))
    );
  });

  it('同一張圖可以加入不同 collection', async () => {
    const alice = await registerUser();
    const first = await createCollection(alice, 'First');
    const second = await createCollection(alice, 'Second');
    await api
      .post(`/api/collections/${first}/images`)
      .set(authHeader(alice))
      .send(imagePayload());

    const res = await api
      .post(`/api/collections/${second}/images`)
      .set(authHeader(alice))
      .send(imagePayload());

    expect(res.status).toBe(201);
  });

  it.each([
    ['非 Unsplash 網域的圖片網址', { image_url: 'https://evil.example.com/a.jpg' }],
    ['http 而非 https', { thumb_url: 'http://images.unsplash.com/a' }],
    ['無效的日期', { published_at: 'not-a-date' }],
    ['不帶時區的日期以外的格式', { published_at: '2016/05/03' }],
    ['image_id 含特殊字元', { image_id: '../etc/passwd' }],
    ['image_id 超過 100 字元', { image_id: 'a'.repeat(101) }],
    ['author_name 只有空白', { author_name: '   ' }],
  ])('%s回 400', async (_label, overrides) => {
    const alice = await registerUser();
    const id = await createCollection(alice);

    const res = await api
      .post(`/api/collections/${id}/images`)
      .set(authHeader(alice))
      .send(imagePayload(overrides));

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid image data' });
  });

  it('加到別人的 collection 回 404，且不會寫入', async () => {
    const alice = await registerUser('alice@example.com');
    const bob = await registerUser('bob@example.com');
    const id = await createCollection(alice);

    const res = await api
      .post(`/api/collections/${id}/images`)
      .set(authHeader(bob))
      .send(imagePayload());

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Collection not found' });
    expect(await prisma.collectionImage.count()).toBe(0);
  });
});

describe('GET /api/collections/:id/images', () => {
  it('依加入時間由新到舊回傳圖片', async () => {
    const alice = await registerUser();
    const id = await createCollection(alice);
    for (const imageId of ['first', 'second']) {
      await api
        .post(`/api/collections/${id}/images`)
        .set(authHeader(alice))
        .send(imagePayload({ image_id: imageId }));
    }

    const res = await api
      .get(`/api/collections/${id}/images`)
      .set(authHeader(alice));

    expect(res.status).toBe(200);
    const images = res.body as { image_id: string }[];
    expect(images.map((img) => img.image_id)).toEqual(['second', 'first']);
    expect(images[0]).toEqual({
      id: expect.any(String),
      image_id: 'second',
      image_url: 'https://images.unsplash.com/photo-abc123',
      thumb_url: 'https://images.unsplash.com/photo-abc123?w=200',
      small_url: 'https://images.unsplash.com/photo-abc123?w=400',
      author_name: 'Jane Doe',
      published_at: '2016-05-03T15:00:28.000Z',
      added_at: expect.any(String),
    });
  });

  it('別人的 collection 回 404', async () => {
    const alice = await registerUser('alice@example.com');
    const bob = await registerUser('bob@example.com');
    const id = await createCollection(alice);

    const res = await api
      .get(`/api/collections/${id}/images`)
      .set(authHeader(bob));

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Collection not found' });
  });
});

describe('DELETE /api/collections/:id/images/:imageId', () => {
  it('以 Unsplash 圖片 id 移除圖片', async () => {
    const alice = await registerUser();
    const id = await createCollection(alice);
    await api
      .post(`/api/collections/${id}/images`)
      .set(authHeader(alice))
      .send(imagePayload({ image_id: 'abc123' }));

    const res = await api
      .delete(`/api/collections/${id}/images/abc123`)
      .set(authHeader(alice));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: 'Image removed from collection' });
    expect(await prisma.collectionImage.count()).toBe(0);
  });

  it('圖片不在這個 collection 回 404', async () => {
    const alice = await registerUser();
    const id = await createCollection(alice);

    const res = await api
      .delete(`/api/collections/${id}/images/missing`)
      .set(authHeader(alice));

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Image not found in this collection' });
  });

  it('刪除別人 collection 的圖片回 404，且圖片仍在', async () => {
    const alice = await registerUser('alice@example.com');
    const bob = await registerUser('bob@example.com');
    const id = await createCollection(alice);
    await api
      .post(`/api/collections/${id}/images`)
      .set(authHeader(alice))
      .send(imagePayload({ image_id: 'abc123' }));

    const res = await api
      .delete(`/api/collections/${id}/images/abc123`)
      .set(authHeader(bob));

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Collection not found' });
    expect(await prisma.collectionImage.count()).toBe(1);
  });
});
