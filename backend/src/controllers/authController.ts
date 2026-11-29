import bcrypt from 'bcryptjs';
import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { signToken } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';

const BCRYPT_ROUNDS = 10;

// email 不存在時拿來比對的 hash（cost 與 BCRYPT_ROUNDS 相同），
// 讓「email 不存在」和「密碼錯誤」花的時間接近，無法靠回應時間判斷帳號是否存在
const DUMMY_PASSWORD_HASH =
  '$2b$10$89rRriJ6LFbHr47.YfmPvO37AFIvOyCJQsJw3cvtOq6u/oS0peOCS';

const AuthSchema = z.object({
  // 正規化後再驗證格式，避免 A@x.com 和 a@x.com 變成兩個帳號
  email: z.string().trim().toLowerCase().pipe(z.email()),
  // bcrypt 只用前 72 bytes，超過的部分會被忽略，所以直接拒絕
  password: z
    .string()
    .min(8)
    .refine((value) => Buffer.byteLength(value, 'utf8') <= 72),
});

export const register = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = AuthSchema.safeParse(req.body);
    if (!result.success) {
      res
        .status(400)
        .json({ error: 'Valid email and password (8-72 chars) are required' });
      return;
    }

    const { email, password } = result.data;

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing !== null) {
      res.status(400).json({ error: 'Email already in use' });
      return;
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const user = await prisma.user.create({
      data: { email, passwordHash },
    });

    const token = signToken(user.id);
    res.status(201).json({ token, user: { id: user.id, email: user.email } });
  } catch (err) {
    next(err);
  }
};

export const login = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = AuthSchema.safeParse(req.body);
    if (!result.success) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const { email, password } = result.data;

    const user = await prisma.user.findUnique({ where: { email } });
    // email 不存在時也跑一次 bcrypt，讓兩種失敗的回應時間一致
    const isMatch = await bcrypt.compare(
      password,
      user?.passwordHash ?? DUMMY_PASSWORD_HASH
    );
    if (user === null || !isMatch) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const token = signToken(user.id);
    res.json({ token, user: { id: user.id, email: user.email } });
  } catch (err) {
    next(err);
  }
};

// 驗證只靠前端保存的 Bearer token，後端沒有狀態要清除；
// 保留這個端點讓前端的登出流程不用改
export const logout = (_req: Request, res: Response): void => {
  res.json({ message: 'Logged out' });
};

export const me = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (user === null) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    res.json({ id: user.id, email: user.email, created_at: user.createdAt });
  } catch (err) {
    next(err);
  }
};
