import { execSync } from 'node:child_process';
import { config } from 'dotenv';

/**
 * 跑測試前把 migration 套用到測試 DB。資料庫不存在時 `prisma migrate deploy`
 * 會自動建立，所以只要 `docker compose up -d` 起了 Postgres 就能直接跑測試。
 */
export default function setup(): void {
  const testEnv = config({ path: '.env.test', processEnv: {}, quiet: true })
    .parsed;
  const databaseUrl = testEnv?.['DATABASE_URL'];
  if (databaseUrl === undefined) {
    throw new Error('DATABASE_URL is missing from .env.test');
  }

  execSync('pnpm exec prisma migrate deploy', {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'pipe',
  });
}
