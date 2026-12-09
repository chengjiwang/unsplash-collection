import { config } from 'dotenv';
import { defineConfig } from 'vitest/config';

// 只讀 .env.test，不寫進目前的 process.env；交給 vitest 注入測試 worker。
// src/lib/env.ts 的 dotenv 不會覆寫已存在的變數，所以 .env 的開發設定不會蓋掉這些值。
const testEnv = config({ path: '.env.test', processEnv: {}, quiet: true })
  .parsed;

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    env: testEnv,
    globalSetup: ['tests/globalSetup.ts'],
    setupFiles: ['tests/setup.ts'],
    // 所有測試檔共用同一個測試 DB，並在每個測試前清空資料表，必須依序執行
    fileParallelism: false,
  },
});
