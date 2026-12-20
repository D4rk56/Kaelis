import type { RESTPostAPIApplicationCommandsJSONBody } from 'discord.js';

export interface CommandLocalizationEntry {
  nameEn?: string;
  descriptionEn: string;
}

const VALID_COMMAND_NAME_REGEX = /^[-_\p{L}\p{N}\p{sc=Deva}\p{sc=Thai}]{1,32}$/u;

export const COMMAND_LOCALIZATIONS: Record<string, CommandLocalizationEntry> = {
  aide: { nameEn: 'help', descriptionEn: 'Display the list of available commands and modules' },
  ping: { nameEn: 'ping', descriptionEn: 'Check bot latency and Discord API status' },
  automod: { nameEn: 'automod', descriptionEn: 'Configure auto-moderation rules, forbidden words, and native Discord rules' },
  concours: { nameEn: 'giveaway', descriptionEn: 'Create, end, reroll, and list giveaways' },
  sondage: { nameEn: 'poll', descriptionEn: 'Create interactive or native Discord polls with duration and multiple choices' },
  ban: { nameEn: 'ban', descriptionEn: 'Ban a member from the server' },
  kick: { nameEn: 'kick', descriptionEn: 'Kick a member from the server' },
  mute: { nameEn: 'mute', descriptionEn: 'Temporarily timeout a member' },
  unmute: { nameEn: 'unmute', descriptionEn: 'Remove a member timeout' },
  warn: { nameEn: 'warn', descriptionEn: 'Warn a member' },
  clear: { nameEn: 'clear', descriptionEn: 'Bulk delete messages in the current channel' },
  niveau: { nameEn: 'level', descriptionEn: 'View your level and XP progress' },
  classement: { nameEn: 'leaderboard', descriptionEn: 'Display the server XP or economy leaderboard' },
  solde: { nameEn: 'balance', descriptionEn: 'Check your coin balance' },
  rappel: { nameEn: 'reminder', descriptionEn: 'Schedule a reminder in this channel or via DM' },
  ticket: { nameEn: 'ticket', descriptionEn: 'Manage the server support ticket system' },
  report: { nameEn: 'report', descriptionEn: 'Report a member or message to moderators' },
  serveur: { nameEn: 'server', descriptionEn: 'Display server information and statistics' },
  utilisateur: { nameEn: 'user', descriptionEn: 'Display information about a user' },
  bienvenue: { nameEn: 'welcome', descriptionEn: 'Configure welcome and goodbye messages' },
  logs: { nameEn: 'logs', descriptionEn: 'Configure server audit and moderation logs' },
  roles: { nameEn: 'roles', descriptionEn: 'Manage reaction roles and self-assignable roles' },
  vocal: { nameEn: 'voice', descriptionEn: 'Manage temporary voice channels' },
  securite: { nameEn: 'security', descriptionEn: 'Configure verification captcha and security settings' },
};

/**
 * Helper to select localized text based on a Discord interaction locale.
 * Falls back to French for non-English locales.
 */
export function t(locale: string | undefined | null, fr: string, en: string): string {
  if (locale && locale.toLowerCase().startsWith('en')) {
    return en;
  }
  return fr;
}

/**
 * Enriches an application command JSON payload with English localizations
 * (en-US / en-GB) when available in COMMAND_LOCALIZATIONS.
 */
export function applyCommandLocalizations(
  payload: RESTPostAPIApplicationCommandsJSONBody,
): RESTPostAPIApplicationCommandsJSONBody {
  const entry = COMMAND_LOCALIZATIONS[payload.name];
  if (!entry) {
    return payload;
  }

  const localized: RESTPostAPIApplicationCommandsJSONBody = { ...payload };

  // Context menus do not have a description field in Discord API
  if ('description' in localized) {
    localized.description_localizations = {
      'en-US': entry.descriptionEn,
      'en-GB': entry.descriptionEn,
      ...(localized.description_localizations ?? {}),
    };
  }

  if (entry.nameEn && VALID_COMMAND_NAME_REGEX.test(entry.nameEn)) {
    localized.name_localizations = {
      'en-US': entry.nameEn,
      'en-GB': entry.nameEn,
      ...(localized.name_localizations ?? {}),
    };
  }

  return localized;
}
