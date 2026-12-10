import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma.js';
import {
  api,
  CONCURRENCY,
  DEFAULT_PASSWORD,
  registerUser,
  sendConcurrently,
} from './helpers.js';

describe('POST /api/auth/register', () => {
  it('建立帳號並回傳 token 與使用者', async () => {
    const res = await api
      .post('/api/auth/register')
      .send({ email: 'alice@example.com', password: DEFAULT_PASSWORD });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      token: expect.any(String),
      user: { id: expect.any(String), email: 'alice@example.com' },
    });
  });

  it('email 會 trim 並轉成小寫後才存入', async () => {
    const res = await api
      .post('/api/auth/register')
      .send({ email: '  Alice@Example.COM ', password: DEFAULT_PASSWORD });

    expect(res.status).toBe(201);
    expect((res.body as { user: { email: string } }).user.email).toBe(
      'alice@example.com',
    );
  });

  it('密碼以 bcrypt hash 儲存，不存明文', async () => {
    const user = await registerUser();
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });

    expect(row.passwordHash).not.toBe(DEFAULT_PASSWORD);
    expect(row.passwordHash).toMatch(/^\$2[aby]\$10\$/);
  });

  it('email 重複（不分大小寫）回 400', async () => {
    await registerUser('alice@example.com');

    const res = await api
      .post('/api/auth/register')
      .send({ email: 'ALICE@example.com', password: DEFAULT_PASSWORD });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Email already in use' });
  });

  it('同時以相同 email 註冊：只有一個 201，其餘都是 400 + 專屬訊息', async () => {
    const results = await sendConcurrently(() =>
      api
        .post('/api/auth/register')
        .send({ email: 'race@example.com', password: DEFAULT_PASSWORD })
    );

    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status !== 201)).toEqual(
      Array.from({ length: CONCURRENCY - 1 }, () => ({
        status: 400,
        body: { error: 'Email already in use' },
      }))
    );
  });

  it.each([
    ['email 格式錯誤', { email: 'not-an-email', password: DEFAULT_PASSWORD }],
    ['缺少 email', { password: DEFAULT_PASSWORD }],
    ['密碼少於 8 字元', { email: 'a@example.com', password: 'short' }],
    ['密碼超過 72 bytes', { email: 'a@example.com', password: 'a'.repeat(73) }],
    // 每個中文字 3 bytes：25 個字只有 25 字元，但有 75 bytes
    ['密碼字元數合法但超過 72 bytes', { email: 'a@example.com', password: '密'.repeat(25) }],
  ])('%s 回 400', async (_label, body) => {
    const res = await api.post('/api/auth/register').send(body);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: 'Valid email and password (8-72 chars) are required',
    });
  });
});

describe('POST /api/auth/login', () => {
  it('帳密正確回 200 與 token', async () => {
    const user = await registerUser();

    const res = await api
      .post('/api/auth/login')
      .send({ email: user.email, password: DEFAULT_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      token: expect.any(String),
      user: { id: user.id, email: user.email },
    });
  });

  it('email 大小寫不同也能登入', async () => {
    await registerUser('alice@example.com');

    const res = await api
      .post('/api/auth/login')
      .send({ email: ' ALICE@Example.com', password: DEFAULT_PASSWORD });

    expect(res.status).toBe(200);
  });

  // 三種失敗都回同樣的訊息，不透露帳號是否存在
  it.each([
    ['密碼錯誤', { email: 'alice@example.com', password: 'wrong-password' }],
    ['email 不存在', { email: 'nobody@example.com', password: DEFAULT_PASSWORD }],
    ['body 格式錯誤', { email: 'alice@example.com' }],
  ])('%s 回 401 Invalid credentials', async (_label, body) => {
    await registerUser('alice@example.com');

    const res = await api.post('/api/auth/login').send(body);

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Invalid credentials' });
  });
});

describe('GET /api/auth/me', () => {
  it('帶有效 token 回傳目前使用者', async () => {
    const user = await registerUser();

    const res = await api
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${user.token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: user.id,
      email: user.email,
      created_at: expect.any(String),
    });
  });

  it('沒帶 token 回 401', async () => {
    const res = await api.get('/api/auth/me');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
  });

  it('token 不是 Bearer 格式回 401', async () => {
    const user = await registerUser();

    const res = await api.get('/api/auth/me').set('Authorization', user.token);

    expect(res.status).toBe(401);
  });

  it('用其他密鑰簽的 token 回 401', async () => {
    const user = await registerUser();
    const forged = jwt.sign(
      { userId: user.id },
      'some-other-secret-that-is-at-least-32-chars',
      { algorithm: 'HS256' },
    );

    const res = await api
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${forged}`);

    expect(res.status).toBe(401);
  });

  it('alg: none 的未簽章 token 回 401', async () => {
    const user = await registerUser();
    const unsigned = jwt.sign({ userId: user.id }, '', { algorithm: 'none' });

    const res = await api
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${unsigned}`);

    expect(res.status).toBe(401);
  });

  it('過期的 token 回 401', async () => {
    const user = await registerUser();
    const expired = jwt.sign(
      { userId: user.id, exp: Math.floor(Date.now() / 1000) - 60 },
      process.env['JWT_SECRET'] ?? '',
      { algorithm: 'HS256' },
    );

    const res = await api
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${expired}`);

    expect(res.status).toBe(401);
  });

  it('token 有效但使用者已被刪除回 401', async () => {
    const user = await registerUser();
    await prisma.user.delete({ where: { id: user.id } });

    const res = await api
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${user.token}`);

    expect(res.status).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  it('不需登入，回 200', async () => {
    const res = await api.post('/api/auth/logout');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: 'Logged out' });
  });
});
