import {
  CONTEXT_MENU_CATALOG,
  getCommandMeta,
  hasDiscordAdminPermission,
  mergeCommandParams,
  MODULE_BY_KEY,
  parseEmbedTemplate,
  parseJsonArray,
  parseModuleSettings,
  prisma,
  resolveTemplateVariables,
  type CommandCategory,
  type EmbedTemplateConfig,
  type GuildCommandConfig,
  type GuildConfig,
  type ModuleKey,
  type ModuleSettings,
  type TemplateVariableContext,
} from '@bot/database';
import {
  MessageFlags,
  EmbedBuilder,
  PermissionFlagsBits,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type Interaction,
} from 'discord.js';
import { applyCustomEmbedOverride, errorEmbed } from '../utils/embeds.js';
import type { BotClient, SlashCommand } from './BotClient.js';

export interface CommandExecutionContext {
  guildConfig: GuildConfig | null;
  commandConfig: GuildCommandConfig | null;
  customParams: Record<string, number | boolean | string>;
  customEmbed: EmbedTemplateConfig | null;
  moduleSettings: ModuleSettings;
}

export class CooldownStore {
  private readonly entries = new Map<string, number>();

  public getRemainingMs(key: string, now = Date.now()): number {
    const expiresAt = this.entries.get(key);
    if (!expiresAt) return 0;
    const remaining = expiresAt - now;
    if (remaining <= 0) {
      this.entries.delete(key);
      return 0;
    }
    return remaining;
  }

  public set(key: string, durationSeconds: number, now = Date.now()): void {
    if (durationSeconds <= 0) return;
    if (this.entries.size > 5000) {
      this.prune(now);
    }
    this.entries.set(key, now + durationSeconds * 1000);
  }

  /**
   * Checks whether `key` is currently cooling down.
   * If not cooling down, records the new cooldown and returns 0.
   * Otherwise returns the remaining time in milliseconds without extending the cooldown.
   */
  public checkAndConsume(key: string, durationSeconds: number, now = Date.now()): number {
    if (durationSeconds <= 0) return 0;
    const remaining = this.getRemainingMs(key, now);
    if (remaining > 0) return remaining;
    this.set(key, durationSeconds, now);
    return 0;
  }

  public prune(now = Date.now()): void {
    for (const [k, exp] of this.entries.entries()) {
      if (exp <= now) {
        this.entries.delete(k);
      }
    }
  }

  public clear(key?: string): void {
    if (key) {
      this.entries.delete(key);
    } else {
      this.entries.clear();
    }
  }
}

export interface GuardDeps {
  getGuildConfig?: (guildId: string) => Promise<GuildConfig | null>;
  getCommandConfig?: (guildId: string, commandName: string) => Promise<GuildCommandConfig | null>;
  cooldownStore?: CooldownStore;
  now?: () => number;
}

const CATEGORY_TO_MODULE_KEY: Record<CommandCategory, ModuleKey> = {
  Utilitaires: 'modUtilities',
  Modération: 'modModeration',
  Déplacement: 'modModeration',
  'Auto-Mod': 'modAutomod',
  Sécurité: 'modSecurity',
  Signalements: 'modReports',
  Communication: 'modCommunication',
  Rôles: 'modRoles',
  Bienvenue: 'modWelcome',
  Niveaux: 'modLevels',
  Économie: 'modEconomy',
  Tickets: 'modTickets',
  Communauté: 'modEngagement',
  'Vocaux Temp.': 'modTempVoice',
  'Mini-Jeux': 'modGames',
  Logs: 'modLogs',
};

export interface ComponentRouteTarget {
  prefix: string;
  moduleKey: ModuleKey;
  commandName?: string;
}

export const COMPONENT_MODULE_ROUTES: ComponentRouteTarget[] = [
  { prefix: 'rrole:', moduleKey: 'modRoles' },
  { prefix: 'giveaway:', moduleKey: 'modGiveaways' },
  { prefix: 'suggestion:', moduleKey: 'modSuggestions' },
  { prefix: 'ticket:', moduleKey: 'modTickets' },
  { prefix: 'captcha:', moduleKey: 'modSecurity' },
  { prefix: 'reglement:', moduleKey: 'modSecurity' },
  { prefix: 'poll:', moduleKey: 'modEngagement' },
  { prefix: 'report:', moduleKey: 'modReports' },
  { prefix: 'tv:', moduleKey: 'modTempVoice' },
  { prefix: 'tvmodal:', moduleKey: 'modTempVoice' },
  { prefix: 'ttt:', moduleKey: 'modGames' },
  { prefix: 'pfc:', moduleKey: 'modGames' },
  { prefix: 'quiz:', moduleKey: 'modGames' },
  { prefix: 'pendu:', moduleKey: 'modGames' },
  { prefix: 'bingo:', moduleKey: 'modGames' },
  { prefix: 'leaderboard:', moduleKey: 'modLevels' },
  { prefix: 'drop:', moduleKey: 'modEconomy' },
  { prefix: 'voicemove:', moduleKey: 'modModeration', commandName: 'deplacer' },
  { prefix: 'msgmove:', moduleKey: 'modModeration', commandName: 'deplacer-messages' },
  { prefix: 'embed:', moduleKey: 'modCommunication', commandName: 'embed' },
  { prefix: 'help:', moduleKey: 'modUtilities', commandName: 'aide' },
];

export const CONTEXT_MENU_GUARD_MAP: Record<string, { moduleKey: ModuleKey; commandName: string }> = {
  'Déplacer ce message': { moduleKey: 'modModeration', commandName: 'deplacer-messages' },
  'Déplacer vers mon vocal': { moduleKey: 'modModeration', commandName: 'deplacer' },
  'Signaler ce message': { moduleKey: 'modReports', commandName: 'signaler' },
  'Signaler cet utilisateur': { moduleKey: 'modReports', commandName: 'signaler' },
};

export function resolveComponentTarget(customId: string): ComponentRouteTarget | null {
  return COMPONENT_MODULE_ROUTES.find((entry) => customId.startsWith(entry.prefix)) ?? null;
}

export function resolveContextMenuTarget(
  name: string,
): { moduleKey: ModuleKey; commandName?: string } | null {
  const mapped = CONTEXT_MENU_GUARD_MAP[name];
  if (mapped) return mapped;
  const fromCatalog = CONTEXT_MENU_CATALOG.find((c) => c.name === name);
  if (fromCatalog) {
    return { moduleKey: fromCatalog.moduleKey };
  }
  return null;
}

function extractMemberRoleIds(interaction: { member?: unknown }): string[] {
  const member = interaction.member as
    | { roles?: { cache?: Map<string, unknown> } | string[] }
    | null
    | undefined;
  if (!member?.roles) return [];
  if (Array.isArray(member.roles)) {
    return member.roles.filter((r): r is string => typeof r === 'string');
  }
  if (member.roles.cache && typeof member.roles.cache.keys === 'function') {
    return [...member.roles.cache.keys()];
  }
  return [];
}

function extractIsAdministrator(interaction: {
  memberPermissions?: { has?: (bit: bigint) => boolean } | null;
  member?: unknown;
  guild?: { ownerId?: string } | null;
  user?: { id?: string } | null;
}): boolean {
  if (interaction.guild?.ownerId && interaction.user?.id && interaction.guild.ownerId === interaction.user.id) {
    return true;
  }
  if (interaction.memberPermissions && typeof interaction.memberPermissions.has === 'function') {
    if (interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
      return true;
    }
  }
  const member = interaction.member as { permissions?: string | bigint | number } | null | undefined;
  if (member?.permissions !== undefined) {
    return hasDiscordAdminPermission(member.permissions, false);
  }
  return false;
}

function extractParentChannelId(interaction: { channel?: unknown }): string | null {
  const channel = interaction.channel as { parentId?: string | null } | null | undefined;
  return channel?.parentId ?? null;
}

async function defaultGetGuildConfig(guildId: string): Promise<GuildConfig | null> {
  return prisma.guildConfig.findUnique({ where: { id: guildId } });
}

async function defaultGetCommandConfig(
  guildId: string,
  commandName: string,
): Promise<GuildCommandConfig | null> {
  return prisma.guildCommandConfig.findUnique({
    where: { guildId_commandName: { guildId, commandName } },
  });
}

export interface AccessCheckInput {
  guildId: string | null;
  moduleKey: ModuleKey;
  commandName?: string;
  defaultEnabled?: boolean;
  channelId?: string | null;
  parentChannelId?: string | null;
  memberRoleIds?: string[];
  isAdministrator?: boolean;
  checkCommandRestrictions?: boolean;
}

export type AccessCheckResult =
  | {
      allowed: true;
      ctx: CommandExecutionContext;
    }
  | {
      allowed: false;
      title: string;
      reason: string;
      ctx: CommandExecutionContext;
    };

export async function checkModuleAndCommandAccess(
  input: AccessCheckInput,
  deps: GuardDeps = {},
): Promise<AccessCheckResult> {
  const getGuildConfig = deps.getGuildConfig ?? defaultGetGuildConfig;
  const getCommandConfig = deps.getCommandConfig ?? defaultGetCommandConfig;

  const commandName = input.commandName;
  const meta = commandName ? getCommandMeta(commandName) : undefined;

  if (!input.guildId) {
    const ctx: CommandExecutionContext = {
      guildConfig: null,
      commandConfig: null,
      customParams: commandName ? mergeCommandParams(commandName, null) : {},
      customEmbed: null,
      moduleSettings: parseModuleSettings(null),
    };
    return { allowed: true, ctx };
  }

  const [guildConfig, commandConfig] = await Promise.all([
    getGuildConfig(input.guildId),
    commandName && input.checkCommandRestrictions !== false
      ? getCommandConfig(input.guildId, commandName)
      : Promise.resolve(null),
  ]);

  const ctx: CommandExecutionContext = {
    guildConfig,
    commandConfig,
    customParams: commandName ? mergeCommandParams(commandName, commandConfig?.customParams) : {},
    customEmbed: parseEmbedTemplate(commandConfig?.customEmbed),
    moduleSettings: parseModuleSettings(guildConfig?.moduleSettings),
  };

  // 1. Module Toggle Check (config & aide are exempt so admins cannot lock themselves out)
  const isExemptFromModuleToggle = commandName === 'config' || commandName === 'aide';
  if (guildConfig && guildConfig[input.moduleKey] === false && !isExemptFromModuleToggle) {
    const modDef = MODULE_BY_KEY.get(input.moduleKey);
    const modLabel = modDef ? modDef.name : input.moduleKey;
    return {
      allowed: false,
      title: 'Module désactivé',
      reason: `Le module **${modLabel}** est actuellement désactivé sur ce serveur.`,
      ctx,
    };
  }

  // 2. Command-level restrictions (when enabled for slash commands, autocomplete, or context menus)
  if (input.checkCommandRestrictions !== false && commandName) {
    const isConfigCommand = commandName === 'config';
    const enabled = commandConfig?.enabled ?? input.defaultEnabled ?? meta?.defaultEnabled ?? true;

    if (!enabled && !isConfigCommand) {
      return {
        allowed: false,
        title: 'Commande désactivée',
        reason: `La commande \`/${commandName}\` est désactivée sur ce serveur.`,
        ctx,
      };
    }

    // Channel allow/block (including parent channel for threads)
    if (!isConfigCommand) {
      const channelIds = [input.channelId, input.parentChannelId].filter(
        (id): id is string => Boolean(id),
      );
      const blockedChannels = parseJsonArray<string>(commandConfig?.blockedChannelIds);
      if (blockedChannels.length > 0 && channelIds.some((id) => blockedChannels.includes(id))) {
        return {
          allowed: false,
          title: 'Salon bloqué',
          reason: `La commande \`/${commandName}\` est bloquée dans ce salon.`,
          ctx,
        };
      }

      const allowedChannels = parseJsonArray<string>(commandConfig?.allowedChannelIds);
      if (allowedChannels.length > 0 && !channelIds.some((id) => allowedChannels.includes(id))) {
        return {
          allowed: false,
          title: 'Salon non autorisé',
          reason: `La commande \`/${commandName}\` n’est pas autorisée dans ce salon.`,
          ctx,
        };
      }
    }

    // Role allow/block (Discord Administrator bypasses role restrictions by default)
    const canBypassRoles = Boolean(input.isAdministrator);
    if (!canBypassRoles) {
      const memberRoles = input.memberRoleIds ?? [];
      const blockedRoles = parseJsonArray<string>(commandConfig?.blockedRoleIds);
      if (blockedRoles.length > 0 && memberRoles.some((id) => blockedRoles.includes(id))) {
        return {
          allowed: false,
          title: 'Rôle bloqué',
          reason: `Un de vos rôles ne vous permet pas d’utiliser \`/${commandName}\`.`,
          ctx,
        };
      }

      const allowedRoles = parseJsonArray<string>(commandConfig?.allowedRoleIds);
      if (allowedRoles.length > 0 && !memberRoles.some((id) => allowedRoles.includes(id))) {
        return {
          allowed: false,
          title: 'Rôle requis manquant',
          reason: `Vous ne possédez aucun des rôles autorisés pour utiliser \`/${commandName}\`.`,
          ctx,
        };
      }
    }
  }

  return { allowed: true, ctx };
}

async function replyEphemeralError(
  interaction: ChatInputCommandInteraction,
  title: string,
  reason: string,
): Promise<void> {
  const embed = errorEmbed(title, reason);
  if (interaction.replied || interaction.deferred) {
    await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral }).catch(() => null);
  } else {
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral }).catch(() => null);
  }
}

export async function executeCommandWithGuards(
  interaction: ChatInputCommandInteraction,
  cmd: SlashCommand,
  client: BotClient,
  deps: GuardDeps = {},
): Promise<boolean> {
  const commandName = cmd.data.name;
  const meta = getCommandMeta(commandName);
  const moduleKey: ModuleKey =
    meta?.moduleKey ?? CATEGORY_TO_MODULE_KEY[cmd.category] ?? 'modUtilities';

  const check = await checkModuleAndCommandAccess(
    {
      guildId: interaction.guildId,
      moduleKey,
      commandName,
      defaultEnabled: meta?.defaultEnabled ?? true,
      channelId: interaction.channelId,
      parentChannelId: extractParentChannelId(interaction),
      memberRoleIds: extractMemberRoleIds(interaction),
      isAdministrator: extractIsAdministrator(interaction),
      checkCommandRestrictions: true,
    },
    deps,
  );

  if (!check.allowed) {
    await replyEphemeralError(interaction, check.title, check.reason);
    return false;
  }

  // Cooldown check (guild-scoped)
  const cooldownSeconds =
    check.ctx.commandConfig?.cooldownSeconds && check.ctx.commandConfig.cooldownSeconds > 0
      ? check.ctx.commandConfig.cooldownSeconds
      : (meta?.defaultCooldownSeconds ?? 0);

  if (interaction.guildId && cooldownSeconds > 0) {
    const store = deps.cooldownStore ?? client.cooldowns;
    const nowFn = deps.now ?? Date.now;
    const key = `${interaction.guildId}:${commandName}:${interaction.user.id}`;
    const remainingMs = store.checkAndConsume(key, cooldownSeconds, nowFn());
    if (remainingMs > 0) {
      const remainingSec = Math.ceil(remainingMs / 1000);
      await replyEphemeralError(
        interaction,
        'Temps de recharge',
        `Veuillez patienter **${remainingSec}s** avant de réutiliser \`/${commandName}\`.`,
      );
      return false;
    }
  }

  const customEmbed = check.ctx.customEmbed;
  if (customEmbed?.enabled) {
    const channelObj = interaction.channel as { name?: string } | null | undefined;
    const avatarUrl =
      typeof interaction.user?.displayAvatarURL === 'function'
        ? interaction.user.displayAvatarURL({ size: 512, extension: 'png' })
        : '';
    const serverIconUrl =
      typeof interaction.guild?.iconURL === 'function'
        ? (interaction.guild.iconURL({ size: 256, extension: 'png' }) ?? undefined)
        : undefined;
    const templateCtx: TemplateVariableContext = {
      username: interaction.user?.username ?? 'Membre',
      mention: interaction.user?.id ? `<@${interaction.user.id}>` : '@Membre',
      tag: interaction.user?.tag ?? interaction.user?.username ?? 'Membre',
      userId: interaction.user?.id ?? '',
      avatarUrl,
      serverName: interaction.guild?.name ?? '',
      serverIconUrl,
      memberCount: interaction.guild?.memberCount ?? 0,
      channelName: channelObj?.name ? `#${channelObj.name}` : undefined,
      commandName,
    };

    const transformPayload = (options: unknown): unknown => {
      if (!options || typeof options !== 'object') return options;
      const obj = options as Record<string, unknown>;
      const next: Record<string, unknown> = { ...obj };
      if (Array.isArray(obj.embeds) && obj.embeds.length > 0) {
        const first = obj.embeds[0];
        if (first instanceof EmbedBuilder) {
          next.embeds = [applyCustomEmbedOverride(first, customEmbed, templateCtx), ...obj.embeds.slice(1)];
        }
      }
      if (customEmbed.content?.trim() && next.content === undefined) {
        next.content = resolveTemplateVariables(customEmbed.content, templateCtx);
      }
      return next;
    };

    const origReply = interaction.reply?.bind(interaction);
    const origEditReply = interaction.editReply?.bind(interaction);
    const origFollowUp = interaction.followUp?.bind(interaction);

    const proxied = new Proxy(interaction, {
      get(target, prop, receiver) {
        if (prop === 'reply' && origReply) {
          return (opts: unknown) => origReply(transformPayload(opts) as never);
        }
        if (prop === 'editReply' && origEditReply) {
          return (opts: unknown) => origEditReply(transformPayload(opts) as never);
        }
        if (prop === 'followUp' && origFollowUp) {
          return (opts: unknown) => origFollowUp(transformPayload(opts) as never);
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    await cmd.execute(proxied, client, check.ctx);
    return true;
  }

  await cmd.execute(interaction, client, check.ctx);
  return true;
}

export async function executeAutocompleteWithGuards(
  interaction: AutocompleteInteraction,
  cmd: SlashCommand,
  client: BotClient,
  deps: GuardDeps = {},
): Promise<boolean> {
  if (!cmd.autocomplete) {
    await interaction.respond([]).catch(() => null);
    return false;
  }

  const commandName = cmd.data.name;
  const meta = getCommandMeta(commandName);
  const moduleKey: ModuleKey =
    meta?.moduleKey ?? CATEGORY_TO_MODULE_KEY[cmd.category] ?? 'modUtilities';

  const check = await checkModuleAndCommandAccess(
    {
      guildId: interaction.guildId,
      moduleKey,
      commandName,
      defaultEnabled: meta?.defaultEnabled ?? true,
      channelId: interaction.channelId,
      parentChannelId: extractParentChannelId(interaction),
      memberRoleIds: extractMemberRoleIds(interaction),
      isAdministrator: extractIsAdministrator(interaction),
      checkCommandRestrictions: true,
    },
    deps,
  );

  if (!check.allowed) {
    await interaction.respond([]).catch(() => null);
    return false;
  }

  await cmd.autocomplete(interaction, client, check.ctx);
  return true;
}

export async function checkNonSlashInteractionAccess(
  interaction: Interaction,
  target: { moduleKey: ModuleKey; commandName?: string; checkCommandRestrictions?: boolean },
  deps: GuardDeps = {},
): Promise<AccessCheckResult> {
  return checkModuleAndCommandAccess(
    {
      guildId: interaction.guildId,
      moduleKey: target.moduleKey,
      commandName: target.commandName,
      channelId: interaction.channelId,
      parentChannelId: extractParentChannelId(interaction as { channel?: unknown }),
      memberRoleIds: extractMemberRoleIds(interaction as { member?: unknown }),
      isAdministrator: extractIsAdministrator(
        interaction as {
          memberPermissions?: { has?: (bit: bigint) => boolean } | null;
          member?: unknown;
          guild?: { ownerId?: string } | null;
          user?: { id?: string } | null;
        },
      ),
      checkCommandRestrictions: target.checkCommandRestrictions ?? false,
    },
    deps,
  );
}
