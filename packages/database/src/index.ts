import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaPragmasInitialized: boolean | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

/**
 * Configures SQLite concurrency pragmas (WAL journal mode and 5s busy timeout)
 * to prevent SQLITE_BUSY errors when bot and dashboard access the DB concurrently.
 */
export async function configureSqlitePragmas(client: PrismaClient = prisma): Promise<void> {
  await client.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
  await client.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
}

if (!globalForPrisma.prismaPragmasInitialized) {
  globalForPrisma.prismaPragmasInitialized = true;
  void configureSqlitePragmas(prisma).catch(() => {
    // Ignore pragma initialization failures when DATABASE_URL is not yet initialized (e.g., build/typecheck).
  });
}

export * from '@prisma/client';
export * from './catalog.js';
export * from './permissions.js';
