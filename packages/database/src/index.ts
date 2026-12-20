import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export * from '@prisma/client';

export interface AutomodConfig {
  antiSpam: boolean;
  antiLinks: boolean;
  antiInvites: boolean;
  antiCaps: boolean;
  antiMentions: boolean;
  antiRaid: boolean;
  maxMentions: number;
  spamThreshold: number;
  spamIntervalMs: number;
}

export const DEFAULT_AUTOMOD_CONFIG: AutomodConfig = {
  antiSpam: true,
  antiLinks: false,
  antiInvites: true,
  antiCaps: true,
  antiMentions: true,
  antiRaid: false,
  maxMentions: 5,
  spamThreshold: 5,
  spamIntervalMs: 5000,
};

export function parseAutomodConfig(raw?: string | null): AutomodConfig {
  if (!raw) return { ...DEFAULT_AUTOMOD_CONFIG };
  try {
    return { ...DEFAULT_AUTOMOD_CONFIG, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_AUTOMOD_CONFIG };
  }
}

export function parseJsonArray<T = string>(raw?: string | null): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
