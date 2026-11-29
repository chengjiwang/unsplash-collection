import { NextFunction, Request, Response } from 'express';
import { verifyToken } from '../lib/auth.js';

// 只接受 Authorization: Bearer。不讀 cookie：瀏覽器會自動附上 cookie，
// 跨站請求也一樣，等於開放 CSRF；前端本來就只用 Bearer token。
export const authenticate = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
  const userId = token ? verifyToken(token) : null;
  if (userId === null) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  req.userId = userId;
  next();
};
