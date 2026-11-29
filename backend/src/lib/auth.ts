import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from './env.js';

// 明確鎖定演算法，驗證時不接受 token header 自稱的其他演算法
const JWT_ALGORITHM = 'HS256';

const TokenPayloadSchema = z.object({
  userId: z.string().min(1),
});

export const signToken = (userId: string): string => {
  return jwt.sign({ userId }, env.JWT_SECRET, {
    algorithm: JWT_ALGORITHM,
    expiresIn: env.JWT_EXPIRES_IN,
  } as jwt.SignOptions);
};

/**
 * 驗證 token 並回傳 userId。簽章、效期或 payload 形狀不對時回傳 null。
 */
export const verifyToken = (token: string): string | null => {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET, {
      algorithms: [JWT_ALGORITHM],
    });
    const result = TokenPayloadSchema.safeParse(payload);
    return result.success ? result.data.userId : null;
  } catch {
    return null;
  }
};
