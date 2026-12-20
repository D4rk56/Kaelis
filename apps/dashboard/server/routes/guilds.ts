import {
  COMMAND_BY_NAME,
  COMMAND_CATALOG,
  DEFAULT_LOG_ENABLED_EVENTS,
  MODULE_BY_KEY,
  MODULE_DEFINITIONS,
  hasDiscordAdminPermission,
  mergeCommandParams,
  parseAutomodConfig,
  parseEmbedTemplate,
  parseJsonArray,
  parseLogEnabledEvents,
  parseModuleSettings,
  validateCommandConfigPatch,
  validateEmbedTemplate,
  type CachedChannelInfo,
  type CachedRoleInfo,
  type CommandCategory,
  type CommandDefinitionMeta,
  type GuildCommandConfig,
  type GuildCommandConfigView,
  type GuildConfig,
  type LogEventKey,
  type ModuleKey,
  type PrismaClient,
} from '@bot/database';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { aggregateModeratorStats } from '../stats.js';
import type { AuthenticatedRequest, BotGuildChecker } from '../middleware.js';

const SNOWFLAKE_RE = /^\d{17,20}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const CUSTOM_COMMAND_NAME_RE = /^[a-z0-9-]{1,32}$/;
const SNIPPET_NAME_RE = /^[a-z0-9_-]{1,32}$/;

const MOD_BOOLEAN_FIELDS = [
  'modModeration',
  'modAutomod',
  'modLevels',
  'modEconomy',
  'modTickets',
  'modWelcome',
  'modGiveaways',
  'modSuggestions',
  'modBirthdays',
  'modTempVoice',
  'modGames',
  'modSecurity',
  'modReports',
  'modCommunication',
  'modRoles',
  'modLogs',
  'modUtilities',
  'modEngagement',
] as const;

const NULLABLE_SNOWFLAKE_FIELDS = [
  'logChannelId',
  'welcomeChannelId',
  'goodbyeChannelId',
  'suggestionChannelId',
  'birthdayChannelId',
  'tempVoiceCreatorId',
  'tempVoiceCategoryId',
  'ticketCategoryId',
  'ticketLogChannelId',
  'reportChannelId',
  'captchaChannelId',
  'captchaRoleId',
  'captchaUnverifiedRoleId',
  'rulesChannelId',
  'rulesRoleId',
  'levelUpChannelId',
  'starboardChannelId',
] as const;

const SNOWFLAKE_ARRAY_FIELDS = [
  'autoRoleIds',
  'staffRoleIds',
  'logIgnoredChannels',
] as const;

const INTEGER_BOUND_FIELDS: Record<string, { min: number; max: number }> = {
  xpPerMessageMin: { min: 0, max: 10_000 },
  xpPerMessageMax: { min: 0, max: 10_000 },
  xpPerVoiceMinute: { min: 0, max: 10_000 },
  xpCooldownSeconds: { min: 0, max: 86_400 },
  dailyBaseReward: { min: 0, max: 1_000_000 },
  dailyStreakBonus: { min: 0, max: 1_000_000 },
  workMinReward: { min: 0, max: 1_000_000 },
  workMaxReward: { min: 0, max: 1_000_000 },
  workCooldownSeconds: { min: 0, max: 86_400 },
  starboardThreshold: { min: 1, max: 100 },
};

const AUTOMOD_BOOLEAN_KEYS = [
  'antiSpam',
  'antiLinks',
  'antiInvites',
  'antiCaps',
  'antiMentions',
  'antiRaid',
] as const;

const LOG_EVENT_KEYS = Object.keys(DEFAULT_LOG_ENABLED_EVENTS) as LogEventKey[];

function paramString(value: string | string[] | undefined): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[0] ?? '';
  return '';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateSnowflakeArrayValue(
  field: string,
  value: unknown,
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) {
    return { ok: false, error: `Le champ "${field}" doit être un tableau d’identifiants Discord.` };
  }
  const unique: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !SNOWFLAKE_RE.test(item.trim())) {
      return { ok: false, error: `Identifiant Discord invalide dans "${field}".` };
    }
    const trimmed = item.trim();
    if (!unique.includes(trimmed)) {
      unique.push(trimmed);
    }
  }
  return { ok: true, value: unique };
}

function parseObjectOrJson(
  field: string,
  raw: unknown,
): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (!isPlainObject(parsed)) {
        return { ok: false, error: `Le champ "${field}" doit être un objet JSON valide.` };
      }
      return { ok: true, value: parsed };
    } catch {
      return { ok: false, error: `Le champ "${field}" contient du JSON invalide.` };
    }
  }
  if (isPlainObject(raw)) {
    return { ok: true, value: raw };
  }
  return { ok: false, error: `Le champ "${field}" doit être un objet.` };
}

function validateAutomodConfigPatch(
  raw: unknown,
  existingRaw?: string | null,
): { ok: true; value: string } | { ok: false; error: string } {
  const parsed = parseObjectOrJson('automodConfig', raw);
  if (!parsed.ok) return parsed;

  const merged = parseAutomodConfig(existingRaw);
  const input = parsed.value;

  for (const [key, val] of Object.entries(input)) {
    if ((AUTOMOD_BOOLEAN_KEYS as readonly string[]).includes(key)) {
      if (typeof val !== 'boolean') {
        return { ok: false, error: `automodConfig.${key} doit être un booléen.` };
      }
      (merged as unknown as Record<string, unknown>)[key] = val;
    } else if (key === 'maxMentions') {
      if (typeof val !== 'number' || !Number.isInteger(val) || val < 1 || val > 100) {
        return { ok: false, error: 'automodConfig.maxMentions doit être un entier entre 1 et 100.' };
      }
      merged.maxMentions = val;
    } else if (key === 'spamThreshold') {
      if (typeof val !== 'number' || !Number.isInteger(val) || val < 1 || val > 100) {
        return { ok: false, error: 'automodConfig.spamThreshold doit être un entier entre 1 et 100.' };
      }
      merged.spamThreshold = val;
    } else if (key === 'spamIntervalMs') {
      if (typeof val !== 'number' || !Number.isInteger(val) || val < 500 || val > 120_000) {
        return { ok: false, error: 'automodConfig.spamIntervalMs doit être un entier entre 500 et 120000.' };
      }
      merged.spamIntervalMs = val;
    } else {
      return { ok: false, error: `Clé inconnue dans automodConfig : "${key}".` };
    }
  }

  return { ok: true, value: JSON.stringify(merged) };
}

function validateLogEnabledEventsPatch(
  raw: unknown,
  existingRaw?: string | null,
): { ok: true; value: string } | { ok: false; error: string } {
  const parsed = parseObjectOrJson('logEnabledEvents', raw);
  if (!parsed.ok) return parsed;

  const merged = parseLogEnabledEvents(existingRaw);
  for (const [key, val] of Object.entries(parsed.value)) {
    if (!(LOG_EVENT_KEYS as readonly string[]).includes(key)) {
      return { ok: false, error: `Événement de log inconnu : "${key}".` };
    }
    if (typeof val !== 'boolean') {
      return { ok: false, error: `logEnabledEvents.${key} doit être un booléen.` };
    }
    merged[key as LogEventKey] = val;
  }

  return { ok: true, value: JSON.stringify(merged) };
}

function checkIntRange(field: string, value: unknown, min: number, max: number): string | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    return `${field} doit être un entier entre ${min} et ${max}.`;
  }
  return null;
}

function validateModuleSettingsPatch(
  raw: unknown,
  existingRaw?: string | null,
): { ok: true; value: string } | { ok: false; error: string } {
  const parsed = parseObjectOrJson('moduleSettings', raw);
  if (!parsed.ok) return parsed;

  const merged = parseModuleSettings(existingRaw);
  const input = parsed.value;

  const allowedSections = new Set([
    'automod',
    'levels',
    'captcha',
    'rules',
    'tickets',
    'tempVoice',
    'security',
    'welcome',
    'economy',
    'starboard',
    'autoThread',
  ]);

  for (const [sectionKey, sectionVal] of Object.entries(input)) {
    if (!allowedSections.has(sectionKey)) {
      return { ok: false, error: `Section inconnue dans moduleSettings : "${sectionKey}".` };
    }
    if (!isPlainObject(sectionVal)) {
      return { ok: false, error: `moduleSettings.${sectionKey} doit être un objet.` };
    }

    if (sectionKey === 'automod') {
      for (const [k, v] of Object.entries(sectionVal)) {
        if (k === 'forbiddenWords') {
          if (!Array.isArray(v) || v.some((w) => typeof w !== 'string' || w.length > 100)) {
            return { ok: false, error: 'moduleSettings.automod.forbiddenWords doit être un tableau de chaînes (<= 100 car.).' };
          }
          merged.automod.forbiddenWords = v.map((w) => w.trim()).filter(Boolean);
        } else if (k === 'ignoredRoleIds' || k === 'ignoredChannelIds') {
          const check = validateSnowflakeArrayValue(`moduleSettings.automod.${k}`, v);
          if (!check.ok) return check;
          merged.automod[k] = check.value;
        } else if (k === 'silentMode') {
          if (typeof v !== 'boolean') return { ok: false, error: 'moduleSettings.automod.silentMode doit être un booléen.' };
          merged.automod.silentMode = v;
        } else if (k === 'action') {
          if (v !== 'DELETE' && v !== 'WARN' && v !== 'TIMEOUT') {
            return { ok: false, error: 'moduleSettings.automod.action doit être DELETE, WARN ou TIMEOUT.' };
          }
          merged.automod.action = v;
        } else if (k === 'warnEscalationThreshold') {
          const err = checkIntRange('moduleSettings.automod.warnEscalationThreshold', v, 0, 50);
          if (err) return { ok: false, error: err };
          merged.automod.warnEscalationThreshold = v as number;
        } else {
          return { ok: false, error: `Champ inconnu moduleSettings.automod.${k}.` };
        }
      }
    } else if (sectionKey === 'levels') {
      for (const [k, v] of Object.entries(sectionVal)) {
        if (k === 'ignoredRoleIds' || k === 'ignoredChannelIds') {
          const check = validateSnowflakeArrayValue(`moduleSettings.levels.${k}`, v);
          if (!check.ok) return check;
          merged.levels[k] = check.value;
        } else if (k === 'announceInCurrentChannel') {
          if (typeof v !== 'boolean') {
            return { ok: false, error: 'moduleSettings.levels.announceInCurrentChannel doit être un booléen.' };
          }
          merged.levels.announceInCurrentChannel = v;
        } else {
          return { ok: false, error: `Champ inconnu moduleSettings.levels.${k}.` };
        }
      }
    } else if (sectionKey === 'captcha') {
      for (const [k, v] of Object.entries(sectionVal)) {
        if (k === 'timeoutSeconds') {
          const err = checkIntRange('moduleSettings.captcha.timeoutSeconds', v, 30, 3600);
          if (err) return { ok: false, error: err };
          merged.captcha.timeoutSeconds = v as number;
        } else if (k === 'difficulty') {
          if (v !== 'EASY' && v !== 'MEDIUM' && v !== 'HARD') {
            return { ok: false, error: 'moduleSettings.captcha.difficulty doit être EASY, MEDIUM ou HARD.' };
          }
          merged.captcha.difficulty = v;
        } else if (k === 'maxAttempts') {
          const err = checkIntRange('moduleSettings.captcha.maxAttempts', v, 1, 10);
          if (err) return { ok: false, error: err };
          merged.captcha.maxAttempts = v as number;
        } else if (k === 'failAction') {
          if (v !== 'KICK' && v !== 'TIMEOUT') {
            return { ok: false, error: 'moduleSettings.captcha.failAction doit être KICK ou TIMEOUT.' };
          }
          merged.captcha.failAction = v;
        } else {
          return { ok: false, error: `Champ inconnu moduleSettings.captcha.${k}.` };
        }
      }
    } else if (sectionKey === 'rules') {
      for (const [k, v] of Object.entries(sectionVal)) {
        if (k === 'title' && (typeof v !== 'string' || v.trim().length < 1 || v.length > 200)) {
          return { ok: false, error: 'moduleSettings.rules.title doit contenir entre 1 et 200 caractères.' };
        }
        if (k === 'body' && (typeof v !== 'string' || v.trim().length < 1 || v.length > 4000)) {
          return { ok: false, error: 'moduleSettings.rules.body doit contenir entre 1 et 4000 caractères.' };
        }
        if (k === 'buttonLabel' && (typeof v !== 'string' || v.trim().length < 1 || v.length > 80)) {
          return { ok: false, error: 'moduleSettings.rules.buttonLabel doit contenir entre 1 et 80 caractères.' };
        }
        if (k !== 'title' && k !== 'body' && k !== 'buttonLabel') {
          return { ok: false, error: `Champ inconnu moduleSettings.rules.${k}.` };
        }
        merged.rules[k] = v as string;
      }
    } else if (sectionKey === 'tickets') {
      for (const [k, v] of Object.entries(sectionVal)) {
        if (k === 'maxOpenPerUser') {
          const err = checkIntRange('moduleSettings.tickets.maxOpenPerUser', v, 1, 25);
          if (err) return { ok: false, error: err };
          merged.tickets.maxOpenPerUser = v as number;
        } else if (k === 'autoDeleteOnClose') {
          if (typeof v !== 'boolean') return { ok: false, error: 'moduleSettings.tickets.autoDeleteOnClose doit être un booléen.' };
          merged.tickets.autoDeleteOnClose = v;
        } else if (k === 'welcomeMessage') {
          if (typeof v !== 'string' || v.length > 2000) {
            return { ok: false, error: 'moduleSettings.tickets.welcomeMessage ne doit pas dépasser 2000 caractères.' };
          }
          merged.tickets.welcomeMessage = v;
        } else {
          return { ok: false, error: `Champ inconnu moduleSettings.tickets.${k}.` };
        }
      }
    } else if (sectionKey === 'tempVoice') {
      for (const [k, v] of Object.entries(sectionVal)) {
        if (k === 'defaultName') {
          if (typeof v !== 'string' || v.trim().length < 1 || v.length > 100) {
            return { ok: false, error: 'moduleSettings.tempVoice.defaultName doit contenir entre 1 et 100 caractères.' };
          }
          merged.tempVoice.defaultName = v;
        } else if (k === 'defaultLimit') {
          const err = checkIntRange('moduleSettings.tempVoice.defaultLimit', v, 0, 99);
          if (err) return { ok: false, error: err };
          merged.tempVoice.defaultLimit = v as number;
        } else if (k === 'blockedUserIds') {
          const check = validateSnowflakeArrayValue('moduleSettings.tempVoice.blockedUserIds', v);
          if (!check.ok) return check;
          merged.tempVoice.blockedUserIds = check.value;
        } else {
          return { ok: false, error: `Champ inconnu moduleSettings.tempVoice.${k}.` };
        }
      }
    } else if (sectionKey === 'security') {
      for (const [k, v] of Object.entries(sectionVal)) {
        if (k === 'antiRaidThreshold') {
          const err = checkIntRange('moduleSettings.security.antiRaidThreshold', v, 2, 200);
          if (err) return { ok: false, error: err };
          merged.security.antiRaidThreshold = v as number;
        } else if (k === 'antiRaidWindowSeconds') {
          const err = checkIntRange('moduleSettings.security.antiRaidWindowSeconds', v, 5, 300);
          if (err) return { ok: false, error: err };
          merged.security.antiRaidWindowSeconds = v as number;
        } else if (k === 'emergencyRoleIds') {
          const check = validateSnowflakeArrayValue('moduleSettings.security.emergencyRoleIds', v);
          if (!check.ok) return check;
          merged.security.emergencyRoleIds = check.value;
        } else if (k === 'secureRoleTimeoutMinutes') {
          const err = checkIntRange('moduleSettings.security.secureRoleTimeoutMinutes', v, 1, 1440);
          if (err) return { ok: false, error: err };
          merged.security.secureRoleTimeoutMinutes = v as number;
        } else {
          return { ok: false, error: `Champ inconnu moduleSettings.security.${k}.` };
        }
      }
    } else if (sectionKey === 'welcome') {
      for (const [k, v] of Object.entries(sectionVal)) {
        if (k === 'embedEnabled' || k === 'dmEnabled' || k === 'goodbyeEmbedEnabled') {
          if (typeof v !== 'boolean') return { ok: false, error: `moduleSettings.welcome.${k} doit être un booléen.` };
          merged.welcome[k] = v;
        } else if (k === 'dmMessage') {
          if (typeof v !== 'string' || v.length > 2000) {
            return { ok: false, error: 'moduleSettings.welcome.dmMessage ne doit pas dépasser 2000 caractères.' };
          }
          merged.welcome.dmMessage = v;
        } else if (k === 'welcomeEmbed' || k === 'goodbyeEmbed') {
          if (v === null) {
            merged.welcome[k] = null;
          } else {
            const check = validateEmbedTemplate(v);
            if (!check.ok) return check;
            merged.welcome[k] = check.value;
          }
        } else {
          return { ok: false, error: `Champ inconnu moduleSettings.welcome.${k}.` };
        }
      }
    } else if (sectionKey === 'economy') {
      for (const [k, v] of Object.entries(sectionVal)) {
        if (k === 'dropAmount') {
          const err = checkIntRange('moduleSettings.economy.dropAmount', v, 1, 1_000_000);
          if (err) return { ok: false, error: err };
          merged.economy.dropAmount = v as number;
        } else if (k === 'workCooldownSeconds') {
          const err = checkIntRange('moduleSettings.economy.workCooldownSeconds', v, 0, 86_400);
          if (err) return { ok: false, error: err };
          merged.economy.workCooldownSeconds = v as number;
        } else {
          return { ok: false, error: `Champ inconnu moduleSettings.economy.${k}.` };
        }
      }
    } else if (sectionKey === 'starboard') {
      for (const [k, v] of Object.entries(sectionVal)) {
        if (k === 'autoStar' || k === 'selfStar') {
          if (typeof v !== 'boolean') return { ok: false, error: `moduleSettings.starboard.${k} doit être un booléen.` };
          merged.starboard[k] = v;
        } else {
          return { ok: false, error: `Champ inconnu moduleSettings.starboard.${k}.` };
        }
      }
    } else if (sectionKey === 'autoThread') {
      for (const [k, v] of Object.entries(sectionVal)) {
        if (k === 'enabled' || k === 'deleteOriginal' || k === 'useWebhook') {
          if (typeof v !== 'boolean') {
            return { ok: false, error: `moduleSettings.autoThread.${k} doit être un booléen.` };
          }
          merged.autoThread[k] = v;
        } else if (k === 'allowedChannelIds' || k === 'ignoredChannelIds' || k === 'ignoredRoleIds') {
          const check = validateSnowflakeArrayValue(`moduleSettings.autoThread.${k}`, v);
          if (!check.ok) return check;
          merged.autoThread[k] = check.value;
        } else if (k === 'autoArchiveDuration') {
          if (v !== 60 && v !== 1440 && v !== 4320 && v !== 10080) {
            return {
              ok: false,
              error: 'moduleSettings.autoThread.autoArchiveDuration doit valoir 60, 1440, 4320 ou 10080.',
            };
          }
          merged.autoThread.autoArchiveDuration = v;
        } else if (k === 'threadNamePrefix') {
          if (typeof v !== 'string' || v.trim().length > 20) {
            return {
              ok: false,
              error: 'moduleSettings.autoThread.threadNamePrefix doit contenir au maximum 20 caractères.',
            };
          }
          merged.autoThread.threadNamePrefix = v.trim();
        } else {
          return { ok: false, error: `Champ inconnu moduleSettings.autoThread.${k}.` };
        }
      }
    }
  }

  return { ok: true, value: JSON.stringify(merged) };
}

export function serializeGuildConfig(config: GuildConfig) {
  return {
    ...config,
    automodConfigParsed: parseAutomodConfig(config.automodConfig),
    cachedRolesParsed: parseJsonArray<CachedRoleInfo>(config.cachedRoles),
    cachedChannelsParsed: parseJsonArray<CachedChannelInfo>(config.cachedChannels),
    moduleSettingsParsed: parseModuleSettings(config.moduleSettings),
    logIgnoredChannelsParsed: parseJsonArray<string>(config.logIgnoredChannels),
    logEnabledEventsParsed: parseLogEnabledEvents(config.logEnabledEvents),
    autoRoleIdsParsed: parseJsonArray<string>(config.autoRoleIds),
    staffRoleIdsParsed: parseJsonArray<string>(config.staffRoleIds),
  };
}

function buildCommandView(meta: CommandDefinitionMeta, row?: GuildCommandConfig): GuildCommandConfigView {
  return {
    commandName: meta.name,
    enabled: row ? row.enabled : meta.defaultEnabled,
    allowedRoleIds: row ? parseJsonArray<string>(row.allowedRoleIds) : [],
    blockedRoleIds: row ? parseJsonArray<string>(row.blockedRoleIds) : [],
    allowedChannelIds: row ? parseJsonArray<string>(row.allowedChannelIds) : [],
    blockedChannelIds: row ? parseJsonArray<string>(row.blockedChannelIds) : [],
    cooldownSeconds: row ? row.cooldownSeconds : meta.defaultCooldownSeconds,
    customParams: mergeCommandParams(meta.name, row?.customParams),
    customEmbed: parseEmbedTemplate(row?.customEmbed),
    meta,
  };
}

export interface GuildsRouterDeps {
  prisma: PrismaClient;
  botGuildChecker: BotGuildChecker;
  requireAuth: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void> | void;
  requireGuildAdmin: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void> | void;
  demoMode?: boolean;
}

export function createGuildsRouter(deps: GuildsRouterDeps): Router {
  const { prisma, botGuildChecker, requireAuth, requireGuildAdmin } = deps;
  const router = Router();

  // Liste des serveurs où l'utilisateur est Admin Discord ET le bot est installé
  router.get('/guilds', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userGuilds = req.userGuilds ?? [];
    const adminGuilds = userGuilds.filter((g) => hasDiscordAdminPermission(g.permissions, g.owner));

    const checks = await Promise.all(
      adminGuilds.map(async (g) => ({
        guild: g,
        installed: await botGuildChecker.isBotInGuild(g.id),
      })),
    );

    const eligible = checks.filter((c) => c.installed).map((c) => c.guild);
    const eligibleIds = eligible.map((g) => g.id);

    const dbConfigs = eligibleIds.length > 0
      ? await prisma.guildConfig.findMany({
          where: { id: { in: eligibleIds } },
          select: {
            id: true,
            name: true,
            icon: true,
            botInstalled: true,
            modModeration: true,
            modAutomod: true,
            modLevels: true,
            modEconomy: true,
            modTickets: true,
          },
        })
      : [];

    const configMap = new Map(dbConfigs.map((c) => [c.id, c]));

    const guilds = eligible.map((g) => {
      const db = configMap.get(g.id);
      return {
        id: g.id,
        name: db?.name ?? g.name,
        icon: db?.icon ?? g.icon ?? null,
        owner: Boolean(g.owner),
        permissions: g.permissions,
        botInstalled: true,
        modModeration: db?.modModeration ?? true,
        modAutomod: db?.modAutomod ?? true,
        modLevels: db?.modLevels ?? true,
        modEconomy: db?.modEconomy ?? true,
        modTickets: db?.modTickets ?? true,
      };
    });

    res.status(200).json({ guilds, demoMode: Boolean(deps.demoMode) });
  });

  // Configuration complète d'un serveur
  router.get('/guilds/:id/config', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    const userGuild = (req.userGuilds ?? []).find((g) => g.id === guildId);

    const config = await prisma.guildConfig.upsert({
      where: { id: guildId },
      update: {},
      create: {
        id: guildId,
        name: userGuild?.name ?? `Serveur ${guildId}`,
        icon: userGuild?.icon ?? null,
        botInstalled: true,
      },
    });

    res.status(200).json({
      config: serializeGuildConfig(config),
      modules: MODULE_DEFINITIONS,
      catalog: COMMAND_CATALOG,
    });
  });

  router.patch('/guilds/:id/config', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Corps de requête JSON invalide.' });
      return;
    }

    const body = req.body;
    const existing = await prisma.guildConfig.findUnique({ where: { id: guildId } });
    const data: Record<string, unknown> = {};

    if (body.name !== undefined) {
      if (body.name !== null && (typeof body.name !== 'string' || body.name.length > 100)) {
        res.status(400).json({ error: 'Le nom du serveur doit contenir au maximum 100 caractères.' });
        return;
      }
      data.name = body.name;
    }

    if (body.icon !== undefined) {
      if (body.icon !== null && (typeof body.icon !== 'string' || body.icon.length > 256)) {
        res.status(400).json({ error: 'Icône invalide.' });
        return;
      }
      data.icon = body.icon;
    }

    for (const field of MOD_BOOLEAN_FIELDS) {
      if (body[field] !== undefined) {
        if (typeof body[field] !== 'boolean') {
          res.status(400).json({ error: `Le champ "${field}" doit être un booléen.` });
          return;
        }
        data[field] = body[field];
      }
    }

    for (const field of NULLABLE_SNOWFLAKE_FIELDS) {
      if (body[field] !== undefined) {
        const val = body[field];
        if (val !== null) {
          if (typeof val !== 'string' || !SNOWFLAKE_RE.test(val.trim())) {
            res.status(400).json({ error: `Identifiant Discord invalide pour "${field}".` });
            return;
          }
          data[field] = val.trim();
        } else {
          data[field] = null;
        }
      }
    }

    for (const field of SNOWFLAKE_ARRAY_FIELDS) {
      if (body[field] !== undefined) {
        const check = validateSnowflakeArrayValue(field, body[field]);
        if (!check.ok) {
          res.status(400).json({ error: check.error });
          return;
        }
        data[field] = JSON.stringify(check.value);
      }
    }

    for (const [field, bounds] of Object.entries(INTEGER_BOUND_FIELDS)) {
      if (body[field] !== undefined) {
        const val = body[field];
        if (typeof val !== 'number' || !Number.isInteger(val) || val < bounds.min || val > bounds.max) {
          res.status(400).json({
            error: `Le champ "${field}" doit être un entier entre ${bounds.min} et ${bounds.max}.`,
          });
          return;
        }
        data[field] = val;
      }
    }

    if (body.levelMultiplier !== undefined) {
      const val = body.levelMultiplier;
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0.1 || val > 20) {
        res.status(400).json({ error: 'Le champ "levelMultiplier" doit être un nombre entre 0.1 et 20.' });
        return;
      }
      data.levelMultiplier = val;
    }

    if (body.welcomeMessage !== undefined) {
      if (typeof body.welcomeMessage !== 'string' || body.welcomeMessage.length > 2000) {
        res.status(400).json({ error: 'Le message de bienvenue ne doit pas dépasser 2000 caractères.' });
        return;
      }
      data.welcomeMessage = body.welcomeMessage;
    }

    if (body.goodbyeMessage !== undefined) {
      if (typeof body.goodbyeMessage !== 'string' || body.goodbyeMessage.length > 2000) {
        res.status(400).json({ error: 'Le message de départ ne doit pas dépasser 2000 caractères.' });
        return;
      }
      data.goodbyeMessage = body.goodbyeMessage;
    }

    if (body.currencySymbol !== undefined) {
      if (typeof body.currencySymbol !== 'string' || body.currencySymbol.trim().length < 1 || body.currencySymbol.length > 16) {
        res.status(400).json({ error: 'Le symbole de monnaie doit contenir entre 1 et 16 caractères.' });
        return;
      }
      data.currencySymbol = body.currencySymbol.trim();
    }

    if (body.currencyName !== undefined) {
      if (typeof body.currencyName !== 'string' || body.currencyName.trim().length < 1 || body.currencyName.length > 32) {
        res.status(400).json({ error: 'Le nom de monnaie doit contenir entre 1 et 32 caractères.' });
        return;
      }
      data.currencyName = body.currencyName.trim();
    }

    if (body.starboardEmoji !== undefined) {
      if (typeof body.starboardEmoji !== 'string' || body.starboardEmoji.trim().length < 1 || body.starboardEmoji.length > 64) {
        res.status(400).json({ error: 'L’emoji du starboard doit contenir entre 1 et 64 caractères.' });
        return;
      }
      data.starboardEmoji = body.starboardEmoji.trim();
    }

    if (body.logColor !== undefined) {
      if (typeof body.logColor !== 'string' || !HEX_COLOR_RE.test(body.logColor.trim())) {
        res.status(400).json({ error: 'La couleur des logs doit être au format hexadécimal (#RRGGBB).' });
        return;
      }
      data.logColor = body.logColor.trim();
    }

    if (body.automodConfig !== undefined) {
      const check = validateAutomodConfigPatch(body.automodConfig, existing?.automodConfig);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      data.automodConfig = check.value;
    }

    if (body.logEnabledEvents !== undefined) {
      const check = validateLogEnabledEventsPatch(body.logEnabledEvents, existing?.logEnabledEvents);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      data.logEnabledEvents = check.value;
    }

    if (body.moduleSettings !== undefined) {
      const check = validateModuleSettingsPatch(body.moduleSettings, existing?.moduleSettings);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      data.moduleSettings = check.value;
    }

    // Cohérence min <= max (en tenant compte des valeurs existantes)
    const effectiveXpMin = (data.xpPerMessageMin as number | undefined) ?? existing?.xpPerMessageMin ?? 15;
    const effectiveXpMax = (data.xpPerMessageMax as number | undefined) ?? existing?.xpPerMessageMax ?? 25;
    if (effectiveXpMin > effectiveXpMax) {
      res.status(400).json({ error: 'xpPerMessageMin doit être inférieur ou égal à xpPerMessageMax.' });
      return;
    }

    const effectiveWorkMin = (data.workMinReward as number | undefined) ?? existing?.workMinReward ?? 60;
    const effectiveWorkMax = (data.workMaxReward as number | undefined) ?? existing?.workMaxReward ?? 180;
    if (effectiveWorkMin > effectiveWorkMax) {
      res.status(400).json({ error: 'workMinReward doit être inférieur ou égal à workMaxReward.' });
      return;
    }

    const userGuild = (req.userGuilds ?? []).find((g) => g.id === guildId);
    const updated = await prisma.guildConfig.upsert({
      where: { id: guildId },
      update: data,
      create: {
        id: guildId,
        name: userGuild?.name ?? `Serveur ${guildId}`,
        icon: userGuild?.icon ?? null,
        botInstalled: true,
        ...data,
      },
    });

    res.status(200).json({
      config: serializeGuildConfig(updated),
      modules: MODULE_DEFINITIONS,
      catalog: COMMAND_CATALOG,
    });
  });

  // Configuration par commande
  router.get('/guilds/:id/commands', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    const rows = await prisma.guildCommandConfig.findMany({ where: { guildId } });
    const rowMap = new Map(rows.map((r) => [r.commandName, r]));

    const commands = COMMAND_CATALOG.map((meta) => buildCommandView(meta, rowMap.get(meta.name)));
    res.status(200).json({ commands });
  });

  router.patch('/guilds/:id/commands/bulk', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Corps de requête invalide.' });
      return;
    }

    const action = req.body.action;
    if (action !== 'enable' && action !== 'disable' && action !== 'reset') {
      res.status(400).json({ error: 'L’action doit être "enable", "disable" ou "reset".' });
      return;
    }

    const { commandNames, category, moduleKey } = req.body as {
      commandNames?: unknown;
      category?: unknown;
      moduleKey?: unknown;
    };

    let targets: CommandDefinitionMeta[] = [...COMMAND_CATALOG];

    if (commandNames !== undefined) {
      if (!Array.isArray(commandNames) || commandNames.some((n) => typeof n !== 'string')) {
        res.status(400).json({ error: 'commandNames doit être un tableau de noms de commandes.' });
        return;
      }
      for (const name of commandNames) {
        if (!COMMAND_BY_NAME.has(name)) {
          res.status(404).json({ error: `Commande "${name}" introuvable dans le catalogue.` });
          return;
        }
      }
      const nameSet = new Set(commandNames);
      targets = targets.filter((c) => nameSet.has(c.name));
    }

    if (category !== undefined) {
      if (typeof category !== 'string') {
        res.status(400).json({ error: 'Catégorie invalide.' });
        return;
      }
      targets = targets.filter((c) => c.category === (category as CommandCategory));
    }

    if (moduleKey !== undefined) {
      if (typeof moduleKey !== 'string' || !MODULE_BY_KEY.has(moduleKey as ModuleKey)) {
        res.status(400).json({ error: 'ModuleKey invalide.' });
        return;
      }
      targets = targets.filter((c) => c.moduleKey === (moduleKey as ModuleKey));
    }

    const targetNames = targets.map((c) => c.name);
    if (targetNames.length > 0) {
      if (action === 'reset') {
        await prisma.guildCommandConfig.deleteMany({
          where: { guildId, commandName: { in: targetNames } },
        });
      } else {
        const enabled = action === 'enable';
        await prisma.$transaction(
          targetNames.map((commandName) =>
            prisma.guildCommandConfig.upsert({
              where: { guildId_commandName: { guildId, commandName } },
              update: { enabled },
              create: { guildId, commandName, enabled },
            }),
          ),
        );
      }
    }

    const rows = await prisma.guildCommandConfig.findMany({ where: { guildId } });
    const rowMap = new Map(rows.map((r) => [r.commandName, r]));
    const commands = COMMAND_CATALOG.map((meta) => buildCommandView(meta, rowMap.get(meta.name)));

    res.status(200).json({ commands });
  });

  router.put('/guilds/:id/commands/:commandName', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    const commandName = paramString(req.params.commandName);

    const meta = COMMAND_BY_NAME.get(commandName);
    if (!meta) {
      res.status(404).json({ error: `Commande "${commandName}" introuvable dans le catalogue.` });
      return;
    }

    const validation = validateCommandConfigPatch(commandName, req.body);
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const patch = validation.data;
    const existing = await prisma.guildCommandConfig.findUnique({
      where: { guildId_commandName: { guildId, commandName } },
    });

    const mergedCustomParams = patch.customParams !== undefined
      ? {
          ...mergeCommandParams(commandName, existing?.customParams),
          ...patch.customParams,
        }
      : mergeCommandParams(commandName, existing?.customParams);

    const updateData: Record<string, unknown> = {};
    if (patch.enabled !== undefined) updateData.enabled = patch.enabled;
    if (patch.allowedRoleIds !== undefined) updateData.allowedRoleIds = JSON.stringify(patch.allowedRoleIds);
    if (patch.blockedRoleIds !== undefined) updateData.blockedRoleIds = JSON.stringify(patch.blockedRoleIds);
    if (patch.allowedChannelIds !== undefined) updateData.allowedChannelIds = JSON.stringify(patch.allowedChannelIds);
    if (patch.blockedChannelIds !== undefined) updateData.blockedChannelIds = JSON.stringify(patch.blockedChannelIds);
    if (patch.cooldownSeconds !== undefined) updateData.cooldownSeconds = patch.cooldownSeconds;
    if (patch.customParams !== undefined) updateData.customParams = JSON.stringify(mergedCustomParams);
    if (patch.customEmbed !== undefined) {
      updateData.customEmbed = patch.customEmbed ? JSON.stringify(patch.customEmbed) : '{}';
    }

    const upserted = await prisma.guildCommandConfig.upsert({
      where: { guildId_commandName: { guildId, commandName } },
      update: updateData,
      create: {
        guildId,
        commandName,
        enabled: patch.enabled ?? meta.defaultEnabled,
        allowedRoleIds: JSON.stringify(patch.allowedRoleIds ?? []),
        blockedRoleIds: JSON.stringify(patch.blockedRoleIds ?? []),
        allowedChannelIds: JSON.stringify(patch.allowedChannelIds ?? []),
        blockedChannelIds: JSON.stringify(patch.blockedChannelIds ?? []),
        cooldownSeconds: patch.cooldownSeconds ?? meta.defaultCooldownSeconds,
        customParams: JSON.stringify(mergedCustomParams),
        customEmbed: patch.customEmbed ? JSON.stringify(patch.customEmbed) : '{}',
      },
    });

    res.status(200).json({ command: buildCommandView(meta, upserted) });
  });

  router.delete('/guilds/:id/commands/:commandName', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    const commandName = paramString(req.params.commandName);

    const meta = COMMAND_BY_NAME.get(commandName);
    if (!meta) {
      res.status(404).json({ error: `Commande "${commandName}" introuvable dans le catalogue.` });
      return;
    }

    await prisma.guildCommandConfig.deleteMany({
      where: { guildId, commandName },
    });

    res.status(200).json({ command: buildCommandView(meta, undefined) });
  });

  // =========================================================================
  // Commandes personnalisées (CustomCommand CRUD)
  // =========================================================================
  router.get('/guilds/:id/custom-commands', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    const rows = await prisma.customCommand.findMany({
      where: { guildId },
      orderBy: { name: 'asc' },
    });
    const customCommands = rows.map((r) => ({
      ...r,
      allowedRoleIdsParsed: parseJsonArray<string>(r.allowedRoleIds),
      allowedChannelIdsParsed: parseJsonArray<string>(r.allowedChannelIds),
    }));
    res.status(200).json({ customCommands });
  });

  router.post('/guilds/:id/custom-commands', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Corps de requête invalide.' });
      return;
    }

    const name = typeof req.body.name === 'string' ? req.body.name.trim().toLowerCase() : '';
    const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
    const response = typeof req.body.response === 'string' ? req.body.response : '';

    if (!CUSTOM_COMMAND_NAME_RE.test(name)) {
      res.status(400).json({ error: 'Nom invalide (1 à 32 caractères alphanumériques minuscules ou tirets).' });
      return;
    }
    if (!description || description.length > 100) {
      res.status(400).json({ error: 'La description doit contenir entre 1 et 100 caractères.' });
      return;
    }
    if (!response.trim() || response.length > 2000) {
      res.status(400).json({ error: 'La réponse doit contenir entre 1 et 2000 caractères.' });
      return;
    }

    const embedTitle = req.body.embedTitle ?? null;
    if (embedTitle !== null && (typeof embedTitle !== 'string' || embedTitle.length > 256)) {
      res.status(400).json({ error: 'embedTitle ne doit pas dépasser 256 caractères.' });
      return;
    }

    const embedColor = req.body.embedColor ?? null;
    if (embedColor !== null && (typeof embedColor !== 'string' || !HEX_COLOR_RE.test(embedColor.trim()))) {
      res.status(400).json({ error: 'embedColor doit être au format hexadécimal (#RRGGBB).' });
      return;
    }

    let allowedRoleIds: string[] = [];
    if (req.body.allowedRoleIds !== undefined) {
      const check = validateSnowflakeArrayValue('allowedRoleIds', req.body.allowedRoleIds);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      allowedRoleIds = check.value;
    }

    let allowedChannelIds: string[] = [];
    if (req.body.allowedChannelIds !== undefined) {
      const check = validateSnowflakeArrayValue('allowedChannelIds', req.body.allowedChannelIds);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      allowedChannelIds = check.value;
    }

    const hiddenFromHelp = req.body.hiddenFromHelp === true;
    const ephemeral = req.body.ephemeral === true;

    const duplicate = await prisma.customCommand.findUnique({
      where: { guildId_name: { guildId, name } },
    });
    if (duplicate) {
      res.status(409).json({ error: `Une commande personnalisée "${name}" existe déjà.` });
      return;
    }

    const created = await prisma.customCommand.create({
      data: {
        guildId,
        name,
        description,
        response,
        embedTitle,
        embedColor: typeof embedColor === 'string' ? embedColor.trim() : null,
        allowedRoleIds: JSON.stringify(allowedRoleIds),
        allowedChannelIds: JSON.stringify(allowedChannelIds),
        hiddenFromHelp,
        ephemeral,
      },
    });

    res.status(201).json({
      customCommand: {
        ...created,
        allowedRoleIdsParsed: allowedRoleIds,
        allowedChannelIdsParsed: allowedChannelIds,
      },
    });
  });

  async function handlePatchCustomCommand(req: AuthenticatedRequest, res: Response): Promise<void> {
    const guildId = paramString(req.params.id);
    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Corps de requête invalide.' });
      return;
    }

    const commandId = paramString(req.params.itemId) || (typeof req.body.id === 'string' ? req.body.id : '');
    if (!commandId) {
      res.status(400).json({ error: 'Identifiant de commande personnalisée requis.' });
      return;
    }

    const existing = await prisma.customCommand.findFirst({ where: { id: commandId, guildId } });
    if (!existing) {
      res.status(404).json({ error: 'Commande personnalisée introuvable.' });
      return;
    }

    const data: Record<string, unknown> = {};
    if (req.body.name !== undefined) {
      const name = typeof req.body.name === 'string' ? req.body.name.trim().toLowerCase() : '';
      if (!CUSTOM_COMMAND_NAME_RE.test(name)) {
        res.status(400).json({ error: 'Nom invalide.' });
        return;
      }
      const duplicate = await prisma.customCommand.findFirst({
        where: { guildId, name, id: { not: existing.id } },
      });
      if (duplicate) {
        res.status(409).json({ error: 'Une commande personnalisée avec ce nom existe déjà.' });
        return;
      }
      data.name = name;
    }
    if (req.body.description !== undefined) {
      if (typeof req.body.description !== 'string' || !req.body.description.trim() || req.body.description.length > 100) {
        res.status(400).json({ error: 'Description invalide (1 à 100 caractères).' });
        return;
      }
      data.description = req.body.description.trim();
    }
    if (req.body.response !== undefined) {
      if (typeof req.body.response !== 'string' || !req.body.response.trim() || req.body.response.length > 2000) {
        res.status(400).json({ error: 'Réponse invalide (1 à 2000 caractères).' });
        return;
      }
      data.response = req.body.response;
    }
    if (req.body.embedTitle !== undefined) {
      if (req.body.embedTitle !== null && (typeof req.body.embedTitle !== 'string' || req.body.embedTitle.length > 256)) {
        res.status(400).json({ error: 'embedTitle invalide.' });
        return;
      }
      data.embedTitle = req.body.embedTitle;
    }
    if (req.body.embedColor !== undefined) {
      if (req.body.embedColor !== null && (typeof req.body.embedColor !== 'string' || !HEX_COLOR_RE.test(req.body.embedColor.trim()))) {
        res.status(400).json({ error: 'embedColor invalide (#RRGGBB).' });
        return;
      }
      data.embedColor = typeof req.body.embedColor === 'string' ? req.body.embedColor.trim() : null;
    }
    if (req.body.allowedRoleIds !== undefined) {
      const check = validateSnowflakeArrayValue('allowedRoleIds', req.body.allowedRoleIds);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      data.allowedRoleIds = JSON.stringify(check.value);
    }
    if (req.body.allowedChannelIds !== undefined) {
      const check = validateSnowflakeArrayValue('allowedChannelIds', req.body.allowedChannelIds);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      data.allowedChannelIds = JSON.stringify(check.value);
    }
    if (req.body.hiddenFromHelp !== undefined) {
      if (typeof req.body.hiddenFromHelp !== 'boolean') {
        res.status(400).json({ error: 'hiddenFromHelp doit être un booléen.' });
        return;
      }
      data.hiddenFromHelp = req.body.hiddenFromHelp;
    }
    if (req.body.ephemeral !== undefined) {
      if (typeof req.body.ephemeral !== 'boolean') {
        res.status(400).json({ error: 'ephemeral doit être un booléen.' });
        return;
      }
      data.ephemeral = req.body.ephemeral;
    }

    let updated;
    try {
      updated = await prisma.customCommand.update({
        where: { id: existing.id },
        data,
      });
    } catch (err) {
      if (err && typeof err === 'object' && (err as { code?: string }).code === 'P2002') {
        res.status(409).json({ error: 'Une commande personnalisée avec ce nom existe déjà.' });
        return;
      }
      throw err;
    }

    res.status(200).json({
      customCommand: {
        ...updated,
        allowedRoleIdsParsed: parseJsonArray<string>(updated.allowedRoleIds),
        allowedChannelIdsParsed: parseJsonArray<string>(updated.allowedChannelIds),
      },
    });
  }

  async function handleDeleteCustomCommand(req: AuthenticatedRequest, res: Response): Promise<void> {
    const guildId = paramString(req.params.id);
    const commandId = paramString(req.params.itemId)
      || (isPlainObject(req.body) && typeof req.body.id === 'string' ? req.body.id : '')
      || (typeof req.query.id === 'string' ? req.query.id : '');

    if (!commandId) {
      res.status(400).json({ error: 'Identifiant de commande personnalisée requis.' });
      return;
    }

    const existing = await prisma.customCommand.findFirst({ where: { id: commandId, guildId } });
    if (!existing) {
      res.status(404).json({ error: 'Commande personnalisée introuvable.' });
      return;
    }

    await prisma.customCommand.delete({ where: { id: existing.id } });
    res.status(200).json({ customCommand: existing });
  }

  router.patch('/guilds/:id/custom-commands/:itemId', requireAuth, requireGuildAdmin, handlePatchCustomCommand);
  router.patch('/guilds/:id/custom-commands', requireAuth, requireGuildAdmin, handlePatchCustomCommand);
  router.delete('/guilds/:id/custom-commands/:itemId', requireAuth, requireGuildAdmin, handleDeleteCustomCommand);
  router.delete('/guilds/:id/custom-commands', requireAuth, requireGuildAdmin, handleDeleteCustomCommand);

  // =========================================================================
  // Snippets CRUD
  // =========================================================================
  router.get('/guilds/:id/snippets', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    const snippets = await prisma.snippet.findMany({
      where: { guildId },
      orderBy: { name: 'asc' },
    });
    res.status(200).json({ snippets });
  });

  router.post('/guilds/:id/snippets', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Corps de requête invalide.' });
      return;
    }

    const name = typeof req.body.name === 'string' ? req.body.name.trim().toLowerCase() : '';
    const content = typeof req.body.content === 'string' ? req.body.content : '';
    const title = req.body.title ?? null;
    const embedColor = req.body.embedColor ?? null;

    if (!SNIPPET_NAME_RE.test(name)) {
      res.status(400).json({ error: 'Nom de snippet invalide (1 à 32 caractères a-z, 0-9, _ ou -).' });
      return;
    }
    if (!content.trim() || content.length > 2000) {
      res.status(400).json({ error: 'Le contenu du snippet doit contenir entre 1 et 2000 caractères.' });
      return;
    }
    if (title !== null && (typeof title !== 'string' || title.length > 256)) {
      res.status(400).json({ error: 'Le titre ne doit pas dépasser 256 caractères.' });
      return;
    }
    if (embedColor !== null && (typeof embedColor !== 'string' || !HEX_COLOR_RE.test(embedColor.trim()))) {
      res.status(400).json({ error: 'embedColor doit être au format hexadécimal (#RRGGBB).' });
      return;
    }

    const existing = await prisma.snippet.findUnique({ where: { guildId_name: { guildId, name } } });
    if (existing) {
      res.status(409).json({ error: `Un snippet nommé "${name}" existe déjà.` });
      return;
    }

    const snippet = await prisma.snippet.create({
      data: {
        guildId,
        name,
        title,
        content,
        embedColor: typeof embedColor === 'string' ? embedColor.trim() : null,
        authorId: req.authUser?.id ?? 'dashboard',
      },
    });

    res.status(201).json({ snippet });
  });

  async function handleDeleteSnippet(req: AuthenticatedRequest, res: Response): Promise<void> {
    const guildId = paramString(req.params.id);
    const snippetId = paramString(req.params.itemId)
      || (isPlainObject(req.body) && typeof req.body.id === 'string' ? req.body.id : '')
      || (typeof req.query.id === 'string' ? req.query.id : '');

    if (!snippetId) {
      res.status(400).json({ error: 'Identifiant du snippet requis.' });
      return;
    }

    const existing = await prisma.snippet.findFirst({ where: { id: snippetId, guildId } });
    if (!existing) {
      res.status(404).json({ error: 'Snippet introuvable.' });
      return;
    }

    await prisma.snippet.delete({ where: { id: existing.id } });
    res.status(200).json({ snippet: existing });
  }

  router.delete('/guilds/:id/snippets/:itemId', requireAuth, requireGuildAdmin, handleDeleteSnippet);
  router.delete('/guilds/:id/snippets', requireAuth, requireGuildAdmin, handleDeleteSnippet);

  // =========================================================================
  // Boutique Économie (ShopItem CRUD)
  // =========================================================================
  router.get('/guilds/:id/shop-items', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    const shopItems = await prisma.shopItem.findMany({
      where: { guildId },
      orderBy: { price: 'asc' },
    });
    res.status(200).json({ shopItems });
  });

  router.post('/guilds/:id/shop-items', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Corps de requête invalide.' });
      return;
    }

    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
    const price = req.body.price;
    const roleId = req.body.roleId ?? null;
    const stock = req.body.stock ?? -1;

    if (!name || name.length > 100) {
      res.status(400).json({ error: 'Le nom de l’article doit contenir entre 1 et 100 caractères.' });
      return;
    }
    if (description.length > 500) {
      res.status(400).json({ error: 'La description ne doit pas dépasser 500 caractères.' });
      return;
    }
    if (typeof price !== 'number' || !Number.isInteger(price) || price < 1 || price > 100_000_000) {
      res.status(400).json({ error: 'Le prix doit être un entier positif.' });
      return;
    }
    if (roleId !== null && (typeof roleId !== 'string' || !SNOWFLAKE_RE.test(roleId.trim()))) {
      res.status(400).json({ error: 'roleId invalide.' });
      return;
    }
    if (typeof stock !== 'number' || !Number.isInteger(stock) || stock < -1 || stock > 1_000_000) {
      res.status(400).json({ error: 'Le stock doit être -1 (illimité) ou un entier >= 0.' });
      return;
    }

    const shopItem = await prisma.shopItem.create({
      data: {
        guildId,
        name,
        description,
        price,
        roleId: typeof roleId === 'string' ? roleId.trim() : null,
        stock,
      },
    });

    res.status(201).json({ shopItem });
  });

  async function handleDeleteShopItem(req: AuthenticatedRequest, res: Response): Promise<void> {
    const guildId = paramString(req.params.id);
    const itemId = paramString(req.params.itemId)
      || (isPlainObject(req.body) && typeof req.body.id === 'string' ? req.body.id : '')
      || (typeof req.query.id === 'string' ? req.query.id : '');

    if (!itemId) {
      res.status(400).json({ error: 'Identifiant de l’article requis.' });
      return;
    }

    const existing = await prisma.shopItem.findFirst({ where: { id: itemId, guildId } });
    if (!existing) {
      res.status(404).json({ error: 'Article introuvable.' });
      return;
    }

    await prisma.shopItem.delete({ where: { id: existing.id } });
    res.status(200).json({ shopItem: existing });
  }

  router.delete('/guilds/:id/shop-items/:itemId', requireAuth, requireGuildAdmin, handleDeleteShopItem);
  router.delete('/guilds/:id/shop-items', requireAuth, requireGuildAdmin, handleDeleteShopItem);

  // =========================================================================
  // Récompenses de niveau (LevelRoleReward CRUD)
  // =========================================================================
  router.get('/guilds/:id/level-rewards', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    const levelRewards = await prisma.levelRoleReward.findMany({
      where: { guildId },
      orderBy: { level: 'asc' },
    });
    res.status(200).json({ levelRewards });
  });

  router.post('/guilds/:id/level-rewards', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Corps de requête invalide.' });
      return;
    }

    const level = req.body.level;
    const roleId = typeof req.body.roleId === 'string' ? req.body.roleId.trim() : '';

    if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 1000) {
      res.status(400).json({ error: 'Le niveau doit être un entier entre 1 et 1000.' });
      return;
    }
    if (!SNOWFLAKE_RE.test(roleId)) {
      res.status(400).json({ error: 'Identifiant de rôle Discord invalide.' });
      return;
    }

    const levelReward = await prisma.levelRoleReward.upsert({
      where: { guildId_level: { guildId, level } },
      update: { roleId },
      create: { guildId, level, roleId },
    });

    res.status(201).json({ levelReward });
  });

  async function handleDeleteLevelReward(req: AuthenticatedRequest, res: Response): Promise<void> {
    const guildId = paramString(req.params.id);
    const rewardId = paramString(req.params.itemId)
      || (isPlainObject(req.body) && typeof req.body.id === 'string' ? req.body.id : '')
      || (typeof req.query.id === 'string' ? req.query.id : '');

    if (!rewardId) {
      res.status(400).json({ error: 'Identifiant de récompense requis.' });
      return;
    }

    const existing = await prisma.levelRoleReward.findFirst({ where: { id: rewardId, guildId } });
    if (!existing) {
      res.status(404).json({ error: 'Récompense de niveau introuvable.' });
      return;
    }

    await prisma.levelRoleReward.delete({ where: { id: existing.id } });
    res.status(200).json({ levelReward: existing });
  }

  router.delete('/guilds/:id/level-rewards/:itemId', requireAuth, requireGuildAdmin, handleDeleteLevelReward);
  router.delete('/guilds/:id/level-rewards', requireAuth, requireGuildAdmin, handleDeleteLevelReward);

  // =========================================================================
  // Signalements (Report queue & status)
  // =========================================================================
  router.get('/guilds/:id/reports', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    const statusFilter = typeof req.query.status === 'string' && req.query.status !== 'ALL' ? req.query.status : undefined;

    const reports = await prisma.report.findMany({
      where: {
        guildId,
        ...(statusFilter ? { status: statusFilter } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    res.status(200).json({ reports });
  });

  async function handlePatchReport(req: AuthenticatedRequest, res: Response): Promise<void> {
    const guildId = paramString(req.params.id);
    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Corps de requête invalide.' });
      return;
    }

    const reportId = paramString(req.params.itemId) || (typeof req.body.id === 'string' ? req.body.id : '');
    if (!reportId) {
      res.status(400).json({ error: 'Identifiant de signalement requis.' });
      return;
    }

    const status = req.body.status;
    if (status !== 'OPEN' && status !== 'CLAIMED' && status !== 'RESOLVED' && status !== 'DISMISSED') {
      res.status(400).json({ error: 'Statut de signalement invalide (OPEN, CLAIMED, RESOLVED, DISMISSED).' });
      return;
    }

    const existing = await prisma.report.findFirst({ where: { id: reportId, guildId } });
    if (!existing) {
      res.status(404).json({ error: 'Signalement introuvable.' });
      return;
    }

    const updateData: Record<string, unknown> = { status };
    if (status === 'CLAIMED') {
      updateData.claimedById = req.authUser?.id ?? null;
      updateData.claimedByTag = req.authUser?.globalName ?? req.authUser?.username ?? null;
      updateData.resolvedAt = null;
    } else if (status === 'RESOLVED' || status === 'DISMISSED') {
      updateData.resolvedAt = new Date();
      if (!existing.claimedById && req.authUser) {
        updateData.claimedById = req.authUser.id;
        updateData.claimedByTag = req.authUser.globalName ?? req.authUser.username;
      }
    } else if (status === 'OPEN') {
      updateData.claimedById = null;
      updateData.claimedByTag = null;
      updateData.resolvedAt = null;
    }

    const report = await prisma.report.update({
      where: { id: existing.id },
      data: updateData,
    });

    res.status(200).json({ report });
  }

  router.patch('/guilds/:id/reports/:itemId', requireAuth, requireGuildAdmin, handlePatchReport);
  router.patch('/guilds/:id/reports', requireAuth, requireGuildAdmin, handlePatchReport);

  // =========================================================================
  // Logs, Statistiques modérateurs & Tickets
  // =========================================================================
  router.get('/guilds/:id/logs', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    const action = typeof req.query.action === 'string' && req.query.action !== 'ALL' ? req.query.action : undefined;
    const moderatorId = typeof req.query.moderatorId === 'string' && req.query.moderatorId ? req.query.moderatorId : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const rawLimit = Number(req.query.limit ?? 50);
    const rawPage = Number(req.query.page ?? 1);
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.trunc(rawLimit))) : 50;
    const page = Number.isFinite(rawPage) ? Math.max(1, Math.trunc(rawPage)) : 1;

    const where: Record<string, unknown> = { guildId };
    if (action) where.action = action;
    if (moderatorId) where.moderatorId = moderatorId;
    if (search) {
      where.OR = [
        { reason: { contains: search } },
        { moderatorTag: { contains: search } },
        { targetTag: { contains: search } },
      ];
    }

    const [logs, total] = await Promise.all([
      prisma.moderationLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.moderationLog.count({ where }),
    ]);

    res.status(200).json({
      logs,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  });

  router.get('/guilds/:id/stats/moderators', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    const range = typeof req.query.range === 'string' ? req.query.range : '30d';

    const where: Record<string, unknown> = { guildId };
    if (range === '7d') {
      where.createdAt = { gte: new Date(Date.now() - 7 * 86400_000) };
    } else if (range === '30d') {
      where.createdAt = { gte: new Date(Date.now() - 30 * 86400_000) };
    }

    const logs = await prisma.moderationLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    const stats = aggregateModeratorStats(logs);
    res.status(200).json({
      days: stats.dailySeries,
      summary: {
        range,
        totalActions: logs.length,
        totalsByAction: stats.totalsByAction,
        activeModerators: stats.moderators.length,
      },
      moderators: stats.moderators,
      range,
      totalActions: logs.length,
      totalsByAction: stats.totalsByAction,
      dailySeries: stats.dailySeries,
    });
  });

  router.get('/guilds/:id/tickets', requireAuth, requireGuildAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const guildId = paramString(req.params.id);
    const tickets = await prisma.ticket.findMany({
      where: { guildId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.status(200).json({ tickets });
  });

  return router;
}
