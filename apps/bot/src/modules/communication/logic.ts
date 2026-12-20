import { randomBytes } from 'node:crypto';
import type { Guild } from 'discord.js';
import { COLORS } from '../../utils/embeds.js';
import { safeFetchExternalText, validateSafeExternalUrl, type SafeFetchOptions } from '../../utils/ssrf.js';

export function parseHexColor(raw?: string | null, fallback = COLORS.PRIMARY as number): number {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (/^#?[0-9a-fA-F]{6}$/.test(trimmed)) {
    return Number.parseInt(trimmed.replace('#', ''), 16);
  }
  return fallback;
}

export function generateInterserverCode(): string {
  return `KAELIS-${randomBytes(3).toString('hex').toUpperCase()}`;
}

export type StatMetric = 'MEMBERS' | 'HUMANS' | 'BOTS' | 'ONLINE' | 'BOOSTS' | 'ROLES';

export function computeGuildStatMetric(guild: Guild, metric: StatMetric): number {
  switch (metric) {
    case 'MEMBERS':
      return guild.memberCount;
    case 'HUMANS':
      return guild.members.cache.filter((m) => !m.user.bot).size;
    case 'BOTS':
      return guild.members.cache.filter((m) => m.user.bot).size;
    case 'ONLINE':
      return guild.members.cache.filter((m) => m.presence?.status && m.presence.status !== 'offline').size;
    case 'BOOSTS':
      return guild.premiumSubscriptionCount ?? 0;
    case 'ROLES':
      return Math.max(0, guild.roles.cache.size - 1);
  }
}

export function formatStatChannelName(template: string, count: number): string {
  return template.replaceAll('{compte}', String(count)).replaceAll('{count}', String(count)).slice(0, 100);
}

export function isTwitchConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.TWITCH_CLIENT_ID?.trim() && env.TWITCH_CLIENT_SECRET?.trim());
}

export async function validateSocialSubscription(
  platform: 'TWITCH' | 'YOUTUBE' | 'RSS',
  handle: string,
  options?: { lookupFn?: SafeFetchOptions['lookupFn']; env?: Record<string, string | undefined> },
): Promise<{ ok: true; normalizedHandle: string } | { ok: false; error: string }> {
  const trimmed = handle.trim();
  if (!trimmed) {
    return { ok: false, error: 'Identifiant ou URL requis.' };
  }

  if (platform === 'TWITCH') {
    if (!isTwitchConfigured(options?.env)) {
      return {
        ok: false,
        error:
          'Les notifications Twitch ne sont pas configurées sur ce bot (`TWITCH_CLIENT_ID` et `TWITCH_CLIENT_SECRET` manquants).',
      };
    }
    const clean = trimmed.replace(/^https?:\/\/(www\.)?twitch\.tv\//i, '').replace(/\/.*$/, '').toLowerCase();
    if (!/^[a-z0-9_]{2,25}$/.test(clean)) {
      return { ok: false, error: 'Nom de chaîne Twitch invalide.' };
    }
    return { ok: true, normalizedHandle: clean };
  }

  if (platform === 'YOUTUBE') {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const check = await validateSafeExternalUrl(trimmed, options?.lookupFn);
      if (!check.ok) return check;
      return { ok: true, normalizedHandle: check.url.toString() };
    }
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(trimmed)) {
      return { ok: false, error: 'Identifiant de chaîne YouTube invalide (ex: `UC...`).' };
    }
    return { ok: true, normalizedHandle: trimmed };
  }

  // RSS
  const check = await validateSafeExternalUrl(trimmed, options?.lookupFn);
  if (!check.ok) return check;
  return { ok: true, normalizedHandle: check.url.toString() };
}

export async function fetchSocialFeedPreview(
  platform: 'TWITCH' | 'YOUTUBE' | 'RSS',
  handle: string,
  options?: SafeFetchOptions & { env?: Record<string, string | undefined> },
): Promise<{ ok: true; title: string; link: string } | { ok: false; error: string }> {
  if (platform === 'TWITCH') {
    if (!isTwitchConfigured(options?.env)) {
      return {
        ok: false,
        error:
          'Les notifications Twitch ne sont pas configurées sur ce bot (`TWITCH_CLIENT_ID` et `TWITCH_CLIENT_SECRET` manquants).',
      };
    }
    return {
      ok: true,
      title: `Vérification Twitch prête pour ${handle}`,
      link: `https://www.twitch.tv/${encodeURIComponent(handle.toLowerCase())}`,
    };
  }

  const targetUrl =
    platform === 'YOUTUBE' && !handle.startsWith('https://')
      ? `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(handle)}`
      : handle;

  const res = await safeFetchExternalText(targetUrl, options);
  if (!res.ok) return res;

  const titleMatch = /<(?:item|entry)\b[^>]*>[\s\S]*?<title[^>]*>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([\s\S]*?))<\/title>/i.exec(
    res.text,
  );
  const title = (titleMatch?.[1] ?? titleMatch?.[2] ?? 'Flux RSS valide').trim();
  return { ok: true, title, link: targetUrl };
}
