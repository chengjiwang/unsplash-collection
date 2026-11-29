import 'dotenv/config';
import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  // HS256 的密鑰太短可被離線暴力破解，進而偽造任意使用者的 token
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
  // 必須帶單位：jsonwebtoken 會把純數字字串當成毫秒
  JWT_EXPIRES_IN: z
    .string()
    .regex(/^\d+[smhdwy]$/, 'must be a number followed by s/m/h/d/w/y, e.g. 7d')
    .default('7d'),
  // 瀏覽器送出的 Origin 不含路徑與結尾斜線，多一個字元 CORS 就比對不到
  FRONTEND_URL: z
    .url({ protocol: /^https?$/ })
    .refine((value) => new URL(value).origin === value, {
      message: 'must be an origin only (no path or trailing slash)',
    }),
  UNSPLASH_ACCESS_KEY: z.string().min(1),
});

export type Env = z.infer<typeof EnvSchema>;

const parseEnv = (): Env => {
  const result = EnvSchema.safeParse(process.env);
  if (result.success) {
    return result.data;
  }

  // 只列出變數名稱與原因，不輸出值，避免機密進入 log
  const details = result.error.issues
    .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  throw new Error(`Invalid environment variables:\n${details}`);
};

export const env = parseEnv();
