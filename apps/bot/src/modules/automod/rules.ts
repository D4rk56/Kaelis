import type { AutomodConfig } from '@bot/database';

export interface AutomodViolation {
  rule: 'ANTI_INVITES' | 'ANTI_LINKS' | 'ANTI_CAPS' | 'ANTI_MENTIONS' | 'ANTI_SPAM' | 'FORBIDDEN_WORD';
  reason: string;
}

const INVITE_REGEX = /(discord\.gg|discord\.com\/invite|discordapp\.com\/invite)\/[a-zA-Z0-9-]+/i;
const LINK_REGEX = /https?:\/\/[^\s]+/i;

export function evaluateMessageRules(
  content: string,
  mentionCount: number,
  config: AutomodConfig,
  forbiddenWords: string[] = [],
): AutomodViolation | null {
  if (forbiddenWords.length > 0) {
    const normalized = content.toLowerCase();
    for (const rawWord of forbiddenWords) {
      const word = rawWord.trim().toLowerCase();
      if (word.length > 0 && normalized.includes(word)) {
        return {
          rule: 'FORBIDDEN_WORD',
          reason: 'Mot ou expression interdite détectée.',
        };
      }
    }
  }

  if (config.antiInvites && INVITE_REGEX.test(content)) {
    return {
      rule: 'ANTI_INVITES',
      reason: 'Invitation Discord non autorisée.',
    };
  }

  if (config.antiLinks && LINK_REGEX.test(content)) {
    return {
      rule: 'ANTI_LINKS',
      reason: 'Lien externe non autorisé.',
    };
  }

  if (config.antiMentions && mentionCount > config.maxMentions) {
    return {
      rule: 'ANTI_MENTIONS',
      reason: `Trop de mentions dans un seul message (${mentionCount}/${config.maxMentions}).`,
    };
  }

  if (config.antiCaps) {
    const letters = content.replace(/[^a-zA-ZÀ-ÖØ-öø-ÿ]/g, '');
    if (letters.length >= 12) {
      const upper = letters.replace(/[^A-ZÀ-ÖØ-Þ]/g, '').length;
      if (upper / letters.length >= 0.75) {
        return {
          rule: 'ANTI_CAPS',
          reason: 'Usage excessif des majuscules.',
        };
      }
    }
  }

  return null;
}

export class SpamTracker {
  private history = new Map<string, number[]>();

  public check(key: string, threshold: number, intervalMs: number, now = Date.now()): boolean {
    if (this.history.size > 5000) {
      for (const [k, ts] of this.history.entries()) {
        const fresh = ts.filter((t) => now - t < intervalMs);
        if (fresh.length === 0) this.history.delete(k);
        else this.history.set(k, fresh);
      }
    }
    const timestamps = (this.history.get(key) ?? []).filter((t) => now - t < intervalMs);
    timestamps.push(now);
    this.history.set(key, timestamps);
    return timestamps.length >= threshold;
  }

  public reset(key: string): void {
    this.history.delete(key);
  }
}
