import { ChannelType } from 'discord.js';
import { describe, expect, it } from 'vitest';
import {
  buildAutoThreadName,
  shouldAutoThreadMessage,
  type AutoThreadSettings,
} from './autoThread.js';

const baseSettings: AutoThreadSettings = {
  enabled: true,
  allowedChannelIds: [],
  ignoredChannelIds: [],
  ignoredRoleIds: [],
  autoArchiveDuration: 1440,
  deleteOriginal: true,
  useWebhook: true,
  threadNamePrefix: '',
};

const baseInput = {
  moduleEnabled: true,
  settings: baseSettings,
  hasGuild: true,
  channelType: ChannelType.GuildText,
  channelId: '111111111111111111',
  isBot: false,
  isWebhook: false,
  isReply: true,
  memberRoleIds: [] as string[],
};

describe('buildAutoThreadName', () => {
  it('uses cleaned message content and strips @everyone / @here', () => {
    expect(buildAutoThreadName('  Salut @everyone\nregarde @here ! ', 'Fallback')).toBe(
      'Salut everyone regarde here !',
    );
  });

  it('falls back to fallbackLabel when content is empty', () => {
    expect(buildAutoThreadName('   ', 'image.png')).toBe('image.png');
    expect(buildAutoThreadName('', '')).toBe('Fil de discussion');
  });

  it('prepends trimmed prefix when configured', () => {
    expect(buildAutoThreadName('Question sur le bot', 'Fallback', '  💬  ')).toBe(
      '💬 Question sur le bot',
    );
  });

  it('truncates titles exceeding Discord 100-character limit', () => {
    const longText = 'A'.repeat(150);
    const result = buildAutoThreadName(longText, 'Fallback', 'Fil:');
    expect(result.length).toBeLessThanOrEqual(100);
    expect(result.endsWith('…')).toBe(true);
    expect(result.startsWith('Fil: ')).toBe(true);
  });
});

describe('shouldAutoThreadMessage', () => {
  it('accepts valid guild text reply when enabled', () => {
    expect(shouldAutoThreadMessage(baseInput)).toBe(true);
  });

  it('rejects when module or autoThread setting is disabled', () => {
    expect(shouldAutoThreadMessage({ ...baseInput, moduleEnabled: false })).toBe(false);
    expect(
      shouldAutoThreadMessage({ ...baseInput, settings: { ...baseSettings, enabled: false } }),
    ).toBe(false);
  });

  it('ignores DMs, existing threads, bots, webhooks, and non-reply messages', () => {
    expect(shouldAutoThreadMessage({ ...baseInput, hasGuild: false })).toBe(false);
    expect(shouldAutoThreadMessage({ ...baseInput, channelType: ChannelType.PublicThread })).toBe(false);
    expect(shouldAutoThreadMessage({ ...baseInput, channelType: ChannelType.DM })).toBe(false);
    expect(shouldAutoThreadMessage({ ...baseInput, isBot: true })).toBe(false);
    expect(shouldAutoThreadMessage({ ...baseInput, isWebhook: true })).toBe(false);
    expect(shouldAutoThreadMessage({ ...baseInput, isReply: false })).toBe(false);
  });

  it('enforces allowedChannelIds whitelist when non-empty', () => {
    const settings = { ...baseSettings, allowedChannelIds: ['222222222222222222'] };
    expect(shouldAutoThreadMessage({ ...baseInput, settings, channelId: '111111111111111111' })).toBe(false);
    expect(shouldAutoThreadMessage({ ...baseInput, settings, channelId: '222222222222222222' })).toBe(true);
  });

  it('enforces ignoredChannelIds even if channel is in allowedChannelIds', () => {
    const settings = {
      ...baseSettings,
      allowedChannelIds: ['111111111111111111'],
      ignoredChannelIds: ['111111111111111111'],
    };
    expect(shouldAutoThreadMessage({ ...baseInput, settings })).toBe(false);
  });

  it('ignores messages from members holding any ignoredRoleId', () => {
    const settings = { ...baseSettings, ignoredRoleIds: ['333333333333333333'] };
    expect(
      shouldAutoThreadMessage({ ...baseInput, settings, memberRoleIds: ['444444444444444444'] }),
    ).toBe(true);
    expect(
      shouldAutoThreadMessage({ ...baseInput, settings, memberRoleIds: ['333333333333333333'] }),
    ).toBe(false);
  });
});
