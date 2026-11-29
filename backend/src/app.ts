import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './lib/env.js';
import errorHandler from './middlewares/errorHandler.js';
import { unsplashLimiter } from './middlewares/rateLimit.js';
import authRouter from './routes/auth.js';
import collectionsRouter from './routes/collections.js';
import unsplashRouter from './routes/unsplash.js';

const app = express();

// Vercel 在前面有一層 proxy，信任一層才能從 X-Forwarded-For 取得真實 IP，
// 否則所有人會共用同一個限流計數。本機沒有 proxy，不信任以免被偽造標頭。
if (env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

// 安全標頭，同時移除 X-Powered-By
app.use(helmet());

app.use(
  cors({
    origin: env.FRONTEND_URL,
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json());

app.use('/api/auth', authRouter);
app.use('/api/collections', collectionsRouter);
app.use('/api/unsplash', unsplashLimiter, unsplashRouter);

app.use(errorHandler);

export default app;
