import { describe, expect, it } from 'vitest';
import { formatDuration, parseDuration } from './duration.js';
import { isBlockedIpAddress, safeFetchExternalText, validateSafeExternalUrl } from './ssrf.js';

describe('utils/duration', () => {
  it('parses valid durations in s, m, h, d, w', () => {
    expect(parseDuration('30s')).toBe(30_000);
    expect(parseDuration('15m')).toBe(900_000);
    expect(parseDuration('2h')).toBe(7_200_000);
    expect(parseDuration('7d')).toBe(604_800_000);
    expect(parseDuration('2w')).toBe(1_209_600_000);
    expect(parseDuration(' 10M ')).toBe(600_000);
  });

  it('rejects invalid formats, zero, negative, and out-of-bounds durations', () => {
    expect(parseDuration('0s')).toBeNull();
    expect(parseDuration('-5m')).toBeNull();
    expect(parseDuration('10x')).toBeNull();
    expect(parseDuration('abc')).toBeNull();
    expect(parseDuration('')).toBeNull();
    expect(parseDuration('10s', { minMs: 60_000 })).toBeNull();
    expect(parseDuration('91d', { maxMs: 90 * 86_400_000 })).toBeNull();
  });

  it('formats durations into human-readable French strings', () => {
    expect(formatDuration(45_000)).toBe('45 s');
    expect(formatDuration(3_660_000)).toBe('1 h 1 min');
    expect(formatDuration(2 * 86_400_000)).toBe('2 j');
  });
});

describe('utils/ssrf', () => {
  it('blocks loopback, private, link-local, and metadata IPs', () => {
    expect(isBlockedIpAddress('127.0.0.1')).toBe(true);
    expect(isBlockedIpAddress('10.0.0.1')).toBe(true);
    expect(isBlockedIpAddress('172.16.5.10')).toBe(true);
    expect(isBlockedIpAddress('192.168.1.1')).toBe(true);
    expect(isBlockedIpAddress('169.254.169.254')).toBe(true);
    expect(isBlockedIpAddress('0.0.0.0')).toBe(true);
    expect(isBlockedIpAddress('::1')).toBe(true);
    expect(isBlockedIpAddress('fe80::1')).toBe(true);
    expect(isBlockedIpAddress('fc00::1')).toBe(true);
    expect(isBlockedIpAddress('::ffff:127.0.0.1')).toBe(true);

    expect(isBlockedIpAddress('93.184.216.34')).toBe(false);
    expect(isBlockedIpAddress('1.1.1.1')).toBe(false);
  });

  it('enforces https:// only and blocks private DNS resolutions and redirects', async () => {
    const httpRes = await validateSafeExternalUrl('http://example.com/rss.xml');
    expect(httpRes.ok).toBe(false);

    const localRes = await validateSafeExternalUrl('https://localhost/feed.xml');
    expect(localRes.ok).toBe(false);

    const dnsPrivateRes = await validateSafeExternalUrl('https://evil.example/rss', async () => [
      { address: '169.254.169.254' },
    ]);
    expect(dnsPrivateRes.ok).toBe(false);

    const okRes = await validateSafeExternalUrl('https://example.com/rss.xml', async () => [
      { address: '93.184.216.34' },
    ]);
    expect(okRes.ok).toBe(true);

    const redirectFetch = (async () =>
      new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/' } })) as typeof fetch;
    const redirectBlocked = await safeFetchExternalText('https://example.com/rss.xml', {
      lookupFn: async () => [{ address: '93.184.216.34' }],
      fetchFn: redirectFetch,
    });
    expect(redirectBlocked.ok).toBe(false);
  });
});
