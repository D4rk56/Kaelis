const UNIT_MS: Record<string, number> = {
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
};

export const DURATION_REGEX = /^(\d+)([smhdw])$/;

export interface ParseDurationOptions {
  minMs?: number;
  maxMs?: number;
}

export const DEFAULT_MIN_DURATION_MS = 1_000;
export const DEFAULT_MAX_DURATION_MS = 365 * 86_400_000;

/**
 * Parses a duration string matching `^\d+[smhdw]$` into milliseconds.
 * Returns null if the format is invalid, value is <= 0, overflows, or violates bounds.
 */
export function parseDuration(
  input: string,
  options: ParseDurationOptions = {},
): number | null {
  const trimmed = input.trim().toLowerCase();
  const match = DURATION_REGEX.exec(trimmed);
  if (!match) return null;

  const amount = Number(match[1]);
  const unit = match[2];
  const factor = UNIT_MS[unit];

  if (!Number.isSafeInteger(amount) || amount <= 0 || !factor) {
    return null;
  }

  const ms = amount * factor;
  if (!Number.isSafeInteger(ms) || ms <= 0) {
    return null;
  }

  const minMs = options.minMs ?? DEFAULT_MIN_DURATION_MS;
  const maxMs = options.maxMs ?? DEFAULT_MAX_DURATION_MS;
  if (ms < minMs || ms > maxMs) {
    return null;
  }

  return ms;
}

/**
 * Formats a duration in milliseconds into a concise French human-readable string.
 */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const weeks = Math.floor(totalSeconds / 604_800);
  const days = Math.floor((totalSeconds % 604_800) / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;

  const parts: string[] = [];
  if (weeks > 0) parts.push(`${weeks} sem.`);
  if (days > 0) parts.push(`${days} j`);
  if (hours > 0) parts.push(`${hours} h`);
  if (minutes > 0) parts.push(`${minutes} min`);
  if (seconds > 0 && parts.length === 0) parts.push(`${seconds} s`);
  return parts.join(' ') || '0 s';
}
