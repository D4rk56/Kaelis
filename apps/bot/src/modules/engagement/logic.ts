import { prisma } from '@bot/database';

export function parseRoadNumber(content: string, allowTextAfterNumber: boolean): number | null {
  const trimmed = content.trim();
  if (!trimmed) return null;
  if (allowTextAfterNumber) {
    const m = /^(\d+)(?:\s|$)/.exec(trimmed);
    if (!m) return null;
    const n = Number(m[1]);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function parseContributorsMap(raw: string): Record<string, number> {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export type InfiniteRoadOutcome =
  | { kind: 'IGNORED' }
  | { kind: 'VALID'; number: number; highest: number; isMilestone: boolean }
  | { kind: 'BROKEN'; reason: 'CONSECUTIVE' | 'WRONG_NUMBER'; expected: number; previousNumber: number };

export async function processInfiniteRoadAttempt(params: {
  guildId: string;
  channelId: string;
  userId: string;
  content: string;
}): Promise<InfiniteRoadOutcome> {
  const cfg = await prisma.guildConfig.findUnique({ where: { id: params.guildId } });
  if (cfg && !cfg.modEngagement) return { kind: 'IGNORED' };

  const state = await prisma.infiniteRoadState.findUnique({ where: { guildId: params.guildId } });
  if (!state || state.channelId !== params.channelId) return { kind: 'IGNORED' };

  const parsedNum = parseRoadNumber(params.content, state.allowTextAfterNumber);
  if (parsedNum === null) return { kind: 'IGNORED' };

  return prisma.$transaction(async (tx) => {
    const fresh = await tx.infiniteRoadState.findUnique({ where: { guildId: params.guildId } });
    if (!fresh || fresh.channelId !== params.channelId) return { kind: 'IGNORED' as const };

    const expected = fresh.currentNumber + 1;

    if (!fresh.allowConsecutive && fresh.lastUserId === params.userId) {
      await tx.infiniteRoadState.update({
        where: { guildId: params.guildId },
        data: { currentNumber: 0, lastUserId: null },
      });
      return {
        kind: 'BROKEN' as const,
        reason: 'CONSECUTIVE' as const,
        expected,
        previousNumber: fresh.currentNumber,
      };
    }

    if (parsedNum !== expected) {
      await tx.infiniteRoadState.update({
        where: { guildId: params.guildId },
        data: { currentNumber: 0, lastUserId: null },
      });
      return {
        kind: 'BROKEN' as const,
        reason: 'WRONG_NUMBER' as const,
        expected,
        previousNumber: fresh.currentNumber,
      };
    }

    const contributors = parseContributorsMap(fresh.contributors);
    contributors[params.userId] = (contributors[params.userId] ?? 0) + 1;
    const nextHighest = Math.max(fresh.highestNumber, parsedNum);

    await tx.infiniteRoadState.update({
      where: { guildId: params.guildId },
      data: {
        currentNumber: parsedNum,
        lastUserId: params.userId,
        highestNumber: nextHighest,
        contributors: JSON.stringify(contributors),
      },
    });

    return {
      kind: 'VALID' as const,
      number: parsedNum,
      highest: nextHighest,
      isMilestone: parsedNum % 100 === 0,
    };
  });
}

export function resolveAdventDay(requestedDay: number | null, now = new Date()): { ok: true; day: number; year: number } | { ok: false; error: string } {
  const year = now.getFullYear();
  const isDecember = now.getMonth() === 11;
  const currentDay = now.getDate();

  if (!isDecember) {
    return {
      ok: false,
      error: 'Le calendrier de l’Avent n’est ouvert qu’en décembre (du 1er au 25 décembre).',
    };
  }

  const day = requestedDay ?? currentDay;
  if (day < 1 || day > 25) {
    return { ok: false, error: 'Le jour doit être compris entre **1** et **25**.' };
  }
  if (day > currentDay) {
    return { ok: false, error: `Patience ! La case du **${day} décembre** n’est pas encore débloquée.` };
  }
  return { ok: true, day, year };
}
