import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const CAPTCHA_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateCaptchaCode(difficulty: 'EASY' | 'MEDIUM' | 'HARD'): string {
  const length = difficulty === 'EASY' ? 4 : difficulty === 'HARD' ? 8 : 6;
  const bytes = randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CAPTCHA_ALPHABET[bytes[i] % CAPTCHA_ALPHABET.length];
  }
  return code;
}

export function hashPin(pin: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(pin, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  try {
    const actual = scryptSync(pin, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export class SlidingWindowTracker {
  private readonly timestamps = new Map<string, number[]>();

  public recordAndCheck(key: string, threshold: number, windowMs: number, now = Date.now()): boolean {
    if (this.timestamps.size > 2000) {
      const oldest = this.timestamps.keys().next().value;
      if (oldest !== undefined) this.timestamps.delete(oldest);
    }
    const cutoff = now - windowMs;
    const list = (this.timestamps.get(key) ?? []).filter((t) => t > cutoff);
    list.push(now);
    this.timestamps.set(key, list);
    return list.length >= threshold;
  }

  public clear(key?: string): void {
    if (key) {
      this.timestamps.delete(key);
    } else {
      this.timestamps.clear();
    }
  }
}
