import { rateLimit } from 'express-rate-limit';
import { env } from '../lib/env.js';

// 計數存在記憶體：Vercel 上每個 function instance 各自計數、冷啟動會歸零，
// 只能擋粗糙的濫用。需要可靠的限流時改接 Redis / Upstash store。

// 測試會在短時間內大量註冊與登入，不跳過的話很快就被 429 擋下
const skipInTest = (): boolean => env.NODE_ENV === 'test';

// 登入：防止暴力破解密碼。只計失敗的嘗試（status >= 400），正常登入不會被擋
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: skipInTest,
  message: { error: 'Too many login attempts, please try again later' },
});

// 註冊：防止大量建立帳號。成功的註冊也要計入，否則擋不住腳本
export const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: skipInTest,
  message: { error: 'Too many sign-up attempts, please try again later' },
});

// Unsplash proxy 不需登入，限制單一 IP 耗盡共用的 Unsplash 額度
export const unsplashLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: skipInTest,
  message: { error: 'Too many requests, please try again later' },
});
