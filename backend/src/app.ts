import cors from 'cors';
import express, { type RequestHandler } from 'express';
import helmetImport, { type HelmetOptions } from 'helmet';
import { env } from './lib/env.js';
import errorHandler from './middlewares/errorHandler.js';
import { unsplashLimiter } from './middlewares/rateLimit.js';
import authRouter from './routes/auth.js';
import collectionsRouter from './routes/collections.js';
import unsplashRouter from './routes/unsplash.js';

// helmet 的 package.json exports 沒有 types 條件，而 @vercel/node 型別檢查時
// 解析模組不帶 ESM mode，會拿到 index.d.cts，ESM default import 因此被推成整個
// CJS namespace（TS2349 not callable）。執行期 Node 走 index.mjs，default 就是
// helmet 函式，所以這裡只修正型別。
const helmet = helmetImport as unknown as (
  options?: Readonly<HelmetOptions>,
) => RequestHandler;

const app = express();

// Vercel 在前面有一層 proxy，信任一層才能從 X-Forwarded-For 取得真實 IP，
// 否則所有人會共用同一個限流計數。本機沒有 proxy，不信任以免被偽造標頭。
if (env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

// 安全標頭，同時移除 X-Powered-By
app.use(helmet());

// 驗證只用 Authorization 標頭，後端不讀也不設 cookie。
// TODO: credentials 只是為了相容還帶著 withCredentials 的舊版前端，
// 新版前端部署完成後移除（前後端同時自動部署，無法保證先後順序）。
app.use(cors({ origin: env.FRONTEND_URL, credentials: true }));
app.use(express.json());

app.use('/api/auth', authRouter);
app.use('/api/collections', collectionsRouter);
app.use('/api/unsplash', unsplashLimiter, unsplashRouter);

app.use(errorHandler);

export default app;
