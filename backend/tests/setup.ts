import { afterAll, beforeEach } from 'vitest';
import { env } from '../src/lib/env.js';
import { prisma } from '../src/lib/prisma.js';

// 防呆：清空資料表前確認連的是測試 DB，避免誤刪開發資料
if (env.NODE_ENV !== 'test' || !env.DATABASE_URL.includes('_test')) {
  throw new Error(
    'Tests must run with NODE_ENV=test against a *_test database (see .env.test)',
  );
}

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE collection_images, collections, users RESTART IDENTITY CASCADE',
  );
});

afterAll(async () => {
  await prisma.$disconnect();
});
