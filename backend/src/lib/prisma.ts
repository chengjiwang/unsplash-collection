import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { env } from './env.js';

const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

const connectDB = async () => {
  try {
    await prisma.$connect();
    console.log('DB Connected via Prisma');
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Database connection error: ${message}`);
    throw error;
  }
};

const disconnectDB = async () => {
  await prisma.$disconnect();
};

/**
 * 是否為違反唯一約束（Prisma P2002）。
 * 新增時直接 create 再捕捉這個錯誤，而不是先查再寫，
 * 讓 DB 的唯一索引負責擋重複，避免併發請求都通過檢查後撞約束變成 500。
 */
const isUniqueViolation = (err: unknown): boolean =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

export { connectDB, disconnectDB, isUniqueViolation, prisma };
