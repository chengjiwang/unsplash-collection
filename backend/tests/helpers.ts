import request from 'supertest';
import app from '../src/app.js';

export const api = request(app);

export const DEFAULT_PASSWORD = 'password123';

export interface TestUser {
  id: string;
  email: string;
  token: string;
}

interface AuthBody {
  token: string;
  user: { id: string; email: string };
}

/** 註冊一個新使用者並回傳 token，供需要登入的測試使用 */
export const registerUser = async (
  email = 'alice@example.com',
  password = DEFAULT_PASSWORD,
): Promise<TestUser> => {
  const res = await api.post('/api/auth/register').send({ email, password });
  if (res.status !== 201) {
    throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const body = res.body as AuthBody;
  return { id: body.user.id, email: body.user.email, token: body.token };
};

export const authHeader = (user: TestUser): Record<string, string> => ({
  Authorization: `Bearer ${user.token}`,
});

/** 建立 collection 並回傳 id */
export const createCollection = async (
  user: TestUser,
  name = 'Nature',
): Promise<string> => {
  const res = await api
    .post('/api/collections')
    .set(authHeader(user))
    .send({ name });
  if (res.status !== 201) {
    throw new Error(
      `create collection failed: ${res.status} ${JSON.stringify(res.body)}`,
    );
  }
  return (res.body as { id: string }).id;
};

/** 符合 AddImageSchema 的圖片資料，可用 overrides 改個別欄位 */
export const imagePayload = (
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => ({
  image_id: 'abc123',
  image_url: 'https://images.unsplash.com/photo-abc123',
  thumb_url: 'https://images.unsplash.com/photo-abc123?w=200',
  small_url: 'https://images.unsplash.com/photo-abc123?w=400',
  author_name: 'Jane Doe',
  published_at: '2016-05-03T11:00:28-04:00',
  ...overrides,
});
