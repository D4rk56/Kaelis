import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  COMMAND_BY_NAME,
  COMMAND_CATALOG,
  CONTEXT_MENU_CATALOG,
  DEFAULT_AUTOMOD_CONFIG,
  DEFAULT_LOG_ENABLED_EVENTS,
  DEFAULT_MODULE_SETTINGS,
  MODULE_BY_KEY,
  MODULE_DEFINITIONS,
  mergeCommandParams,
  parseAutomodConfig,
  parseEmbedTemplate,
  parseJsonArray,
  parseLogEnabledEvents,
  parseModuleSettings,
  resolveTemplateVariables,
  validateCommandConfigPatch,
  validateEmbedTemplate,
} from './catalog.js';
import {
  canManageGuild,
  DISCORD_ADMINISTRATOR_BIT,
  hasDiscordAdminPermission,
} from './permissions.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const LEGACY_34_COMMANDS = [
  'aide',
  'ban',
  'deban',
  'expulser',
  'exclure',
  'avertir',
  'avertissements',
  'effacer',
  'verrouiller',
  'deverrouiller',
  'mode-lent',
  'deplacer',
  'deplacer-messages',
  'automod',
  'niveau',
  'classement',
  'recompense-niveau',
  'solde',
  'journalier',
  'travailler',
  'payer',
  'boutique',
  'acheter',
  'inventaire',
  'admin-economie',
  'ticket',
  'concours',
  'suggestion',
  'anniversaire',
  'info',
  'embed',
  'roles-boutons',
  'vocal-temp',
  'jeu',
];

describe('@bot/database COMMAND_CATALOG & MODULE_DEFINITIONS', () => {
  it('respects Discord global application command and context menu limits', () => {
    expect(COMMAND_CATALOG.length).toBe(66);
    expect(COMMAND_CATALOG.length).toBeLessThanOrEqual(100);

    const userMenus = CONTEXT_MENU_CATALOG.filter((m) => m.type === 'USER');
    const messageMenus = CONTEXT_MENU_CATALOG.filter((m) => m.type === 'MESSAGE');
    expect(userMenus.length).toBe(2);
    expect(userMenus.length).toBeLessThanOrEqual(5);
    expect(messageMenus.length).toBe(2);
    expect(messageMenus.length).toBeLessThanOrEqual(5);
  });

  it('preserves all 34 existing legacy slash command names', () => {
    for (const legacyName of LEGACY_34_COMMANDS) {
      expect(COMMAND_BY_NAME.has(legacyName), `Missing legacy command: ${legacyName}`).toBe(true);
    }
  });

  it('has unique valid names, valid descriptions, and valid subcommands', () => {
    const seen = new Set<string>();
    const nameRegex = /^[a-z0-9-]{1,32}$/;

    for (const cmd of COMMAND_CATALOG) {
      expect(seen.has(cmd.name), `Duplicate command name: ${cmd.name}`).toBe(false);
      seen.add(cmd.name);

      expect(cmd.name).toMatch(nameRegex);
      expect(cmd.description.length).toBeGreaterThanOrEqual(1);
      expect(cmd.description.length).toBeLessThanOrEqual(100);
      expect(cmd.subcommands.length).toBeLessThanOrEqual(25);

      const subSeen = new Set<string>();
      for (const sub of cmd.subcommands) {
        expect(subSeen.has(sub.name), `Duplicate subcommand ${cmd.name}.${sub.name}`).toBe(false);
        subSeen.add(sub.name);
        expect(sub.name).toMatch(nameRegex);
        expect(sub.description.length).toBeGreaterThanOrEqual(1);
        expect(sub.description.length).toBeLessThanOrEqual(100);
      }

      // Every param key appears in defaultParams with matching default
      for (const param of cmd.params) {
        expect(cmd.defaultParams[param.key]).toBe(param.default);
      }
    }
  });

  it('maps every command and module definition to a real GuildConfig mod* boolean field', () => {
    const schemaSrc = readFileSync(resolve(__dirname, '../prisma/schema.prisma'), 'utf8');
    const modelMatch = schemaSrc.match(/model\s+GuildConfig\s*\{([\s\S]*?)\n\}/);
    expect(modelMatch).not.toBeNull();

    const guildModBooleanFields = new Set<string>();
    const fieldRegex = /^\s*(mod[A-Za-z0-9_]*)\s+Boolean\b/gm;
    let match: RegExpExecArray | null;
    while ((match = fieldRegex.exec(modelMatch![1])) !== null) {
      guildModBooleanFields.add(match[1]);
    }
    expect(guildModBooleanFields.size).toBeGreaterThan(0);

    const moduleKeys = new Set(MODULE_DEFINITIONS.map((m) => m.key));
    expect(moduleKeys.size).toBe(MODULE_DEFINITIONS.length);

    for (const field of guildModBooleanFields) {
      expect(moduleKeys.has(field as never), `GuildConfig field ${field} missing in MODULE_DEFINITIONS`).toBe(true);
    }

    for (const cmd of COMMAND_CATALOG) {
      expect(MODULE_BY_KEY.has(cmd.moduleKey), `Unknown moduleKey ${cmd.moduleKey} on ${cmd.name}`).toBe(true);
      expect(guildModBooleanFields.has(cmd.moduleKey), `ModuleKey ${cmd.moduleKey} missing on GuildConfig`).toBe(true);
    }

    for (const ctx of CONTEXT_MENU_CATALOG) {
      expect(MODULE_BY_KEY.has(ctx.moduleKey)).toBe(true);
      expect(guildModBooleanFields.has(ctx.moduleKey)).toBe(true);
    }
  });

  it('keeps catalog.ts and permissions.ts browser-safe with zero Node or Prisma imports', () => {
    const catalogSrc = readFileSync(resolve(__dirname, 'catalog.ts'), 'utf8');
    const permissionsSrc = readFileSync(resolve(__dirname, 'permissions.ts'), 'utf8');

    for (const src of [catalogSrc, permissionsSrc]) {
      expect(src).not.toMatch(/from\s+['"]@prisma\//);
      expect(src).not.toMatch(/from\s+['"]\.\/generated/);
      expect(src).not.toMatch(/from\s+['"]node:/);
      expect(src).not.toMatch(/require\(['"]/);
    }
  });
});

describe('@bot/database mergeCommandParams & validateCommandConfigPatch', () => {
  it('merges valid customParams over defaults and ignores invalid persisted values', () => {
    const merged = mergeCommandParams('effacer', JSON.stringify({ maxMessages: 42 }));
    expect(merged).toEqual({ maxMessages: 42 });

    const invalidFallback = mergeCommandParams(
      'effacer',
      JSON.stringify({ maxMessages: 999, unknownField: 'ignored' }),
    );
    expect(invalidFallback).toEqual({ maxMessages: 100 });

    const malformed = mergeCommandParams('ban', '{not valid json');
    expect(malformed).toEqual({
      defaultReason: 'Aucune raison fournie',
      dmTarget: true,
      defaultDeleteDays: 0,
    });

    expect(mergeCommandParams('commande-inexistante', { foo: 'bar' })).toEqual({});
  });

  it('validates valid command config patches and normalizes snowflake arrays', () => {
    const res = validateCommandConfigPatch('avertir', {
      enabled: false,
      allowedRoleIds: ['123456789012345678', '123456789012345678'],
      blockedChannelIds: ['987654321098765432'],
      cooldownSeconds: 30,
      customParams: {
        autoEscalateThreshold: 5,
        escalationAction: 'KICK',
      },
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toEqual({
        enabled: false,
        allowedRoleIds: ['123456789012345678'],
        blockedChannelIds: ['987654321098765432'],
        cooldownSeconds: 30,
        customParams: {
          autoEscalateThreshold: 5,
          escalationAction: 'KICK',
        },
      });
    }
  });

  it('rejects unknown commands, invalid snowflakes, out-of-range cooldowns, and invalid params', () => {
    expect(validateCommandConfigPatch('inconnue', { enabled: true }).ok).toBe(false);
    expect(validateCommandConfigPatch('ban', { cooldownSeconds: -1 }).ok).toBe(false);
    expect(validateCommandConfigPatch('ban', { cooldownSeconds: 86401 }).ok).toBe(false);
    expect(validateCommandConfigPatch('ban', { allowedRoleIds: ['not-a-snowflake'] }).ok).toBe(false);
    expect(
      validateCommandConfigPatch('avertir', { customParams: { escalationAction: 'INVALID' } }).ok,
    ).toBe(false);
    expect(
      validateCommandConfigPatch('effacer', { customParams: { maxMessages: 500 } }).ok,
    ).toBe(false);
    expect(
      validateCommandConfigPatch('ping', { customParams: { unexpected: true } }).ok,
    ).toBe(false);
  });
});

describe('@bot/database Discord Administrator permissions & helpers', () => {
  it('verifies 64-bit BigInt Administrator bit (0x8) and owner bypass', () => {
    expect(DISCORD_ADMINISTRATOR_BIT).toBe(0x8n);

    // Owner always has admin access even with "0" permissions
    expect(hasDiscordAdminPermission('0', true)).toBe(true);
    expect(hasDiscordAdminPermission(undefined, true)).toBe(true);

    // 0x8 bit set in 32-bit and 64-bit Discord bitfields
    expect(hasDiscordAdminPermission('8')).toBe(true);
    expect(hasDiscordAdminPermission(8n)).toBe(true);
    expect(hasDiscordAdminPermission('2147483647')).toBe(true);
    expect(hasDiscordAdminPermission('2147483656')).toBe(true);
    expect(hasDiscordAdminPermission('1099511627784')).toBe(true); // (1n << 40n) | 0x8n

    // Non-admin permissions (including high bits > 32 without 0x8)
    expect(hasDiscordAdminPermission('0')).toBe(false);
    expect(hasDiscordAdminPermission('104324673')).toBe(false);
    expect(hasDiscordAdminPermission('1099511627776')).toBe(false); // 1n << 40n without 0x8
    expect(hasDiscordAdminPermission('')).toBe(false);
    expect(hasDiscordAdminPermission('abc')).toBe(false);
    expect(hasDiscordAdminPermission('-8')).toBe(false);
    expect(hasDiscordAdminPermission(null)).toBe(false);
  });

  it('requires both botInstalled=true and admin/owner permission in canManageGuild', () => {
    expect(canManageGuild({ botInstalled: false, permissions: '8', isOwner: true })).toBe(false);
    expect(canManageGuild({ botInstalled: true, permissions: '0', isOwner: false })).toBe(false);
    expect(canManageGuild({ botInstalled: true, permissions: '104324673', isOwner: false })).toBe(false);
    expect(canManageGuild({ botInstalled: true, permissions: '8', isOwner: false })).toBe(true);
    expect(canManageGuild({ botInstalled: true, permissions: '0', isOwner: true })).toBe(true);
  });

  it('parses moduleSettings, logEnabledEvents, automodConfig, and json arrays safely', () => {
    expect(parseAutomodConfig(null)).toEqual(DEFAULT_AUTOMOD_CONFIG);
    expect(parseLogEnabledEvents(null)).toEqual(DEFAULT_LOG_ENABLED_EVENTS);
    expect(parseLogEnabledEvents(JSON.stringify({ messageDelete: false }))).toEqual({
      ...DEFAULT_LOG_ENABLED_EVENTS,
      messageDelete: false,
    });
    expect(parseModuleSettings(null)).toEqual(DEFAULT_MODULE_SETTINGS);
    expect(parseModuleSettings(JSON.stringify({ captcha: { maxAttempts: 5 } })).captcha.maxAttempts).toBe(5);
    expect(parseJsonArray('["a","b"]')).toEqual(['a', 'b']);
    expect(parseJsonArray('invalid')).toEqual([]);
  });
});

describe('@bot/database embed templates & variable resolution', () => {
  it('resolves text and image template variables safely', () => {
    const out = resolveTemplateVariables('Bienvenue {mention} ({membre}) sur {serveur} [{compteur}] {avatar} {serveur_icone}', {
      username: 'Alex',
      mention: '<@123>',
      tag: 'alex#0',
      userId: '123',
      avatarUrl: 'https://cdn.discordapp.com/avatars/123/abc.png',
      serverName: 'Kaelis',
      serverIconUrl: 'https://cdn.discordapp.com/icons/456/def.png',
      memberCount: 42,
    });
    expect(out).toBe(
      'Bienvenue <@123> (Alex) sur Kaelis [42] https://cdn.discordapp.com/avatars/123/abc.png https://cdn.discordapp.com/icons/456/def.png',
    );
  });

  it('validates embed templates and rejects invalid colors or URLs', () => {
    const valid = validateEmbedTemplate({
      enabled: true,
      color: '#22c55e',
      title: 'Bienvenue {membre}',
      description: 'Salut {mention} !',
      thumbnailUrl: '{avatar}',
      footerIconUrl: '{serveur_icone}',
      fields: [{ name: 'Rôle', value: 'Nouveau', inline: true }],
    });
    expect(valid.ok).toBe(true);

    expect(validateEmbedTemplate({ enabled: true, color: 'not-a-color' }).ok).toBe(false);
    expect(validateEmbedTemplate({ enabled: true, thumbnailUrl: 'javascript:alert(1)' }).ok).toBe(false);
    expect(parseEmbedTemplate('{}')).toBeNull();
    expect(parseEmbedTemplate('not-json')).toBeNull();

    const patch = validateCommandConfigPatch('bienvenue', {
      customEmbed: {
        enabled: true,
        color: '#5865f2',
        thumbnailUrl: '{avatar}',
        description: 'Bienvenue {mention} !',
      },
    });
    expect(patch.ok).toBe(true);
    if (patch.ok) {
      expect(patch.data.customEmbed?.thumbnailUrl).toBe('{avatar}');
    }
  });
});
