import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from './generated/prisma/client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const prismaDir = path.resolve(__dirname, '../prisma');

export function resolveSqliteDatabaseUrl(rawUrl?: string): string {
  const effectiveUrl = rawUrl ?? process.env.DATABASE_URL ?? 'file:./dev.db';
  const [urlWithoutQuery] = effectiveUrl.split('?');

  if (urlWithoutQuery === ':memory:') {
    return ':memory:';
  }
  if (!urlWithoutQuery.startsWith('file:')) {
    return urlWithoutQuery;
  }

  const filePath = urlWithoutQuery.slice('file:'.length);
  if (filePath === ':memory:') {
    return ':memory:';
  }
  if (path.isAbsolute(filePath) || /^[a-zA-Z]:[\\/]/.test(filePath) || filePath.startsWith('/')) {
    return `file:${filePath.replace(/\\/g, '/')}`;
  }

  const absolutePath = path.resolve(prismaDir, filePath);
  return `file:${absolutePath.replace(/\\/g, '/')}`;
}

export function createPrismaClient(databaseUrl?: string): PrismaClient {
  const adapter = new PrismaBetterSqlite3(
    { url: resolveSqliteDatabaseUrl(databaseUrl) },
    { timestampFormat: 'unixepoch-ms' },
  );

  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaPragmasInitialized: boolean | undefined;
};

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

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

export * from './generated/prisma/client.js';
export * from './catalog.js';
export * from './permissions.js';
