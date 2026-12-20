import type { GuildCommandConfig, GuildConfig } from '@bot/database';
import { MessageFlags, ChannelType, PermissionFlagsBits } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { BotClient, type SlashCommand } from './BotClient.js';
import {
  checkModuleAndCommandAccess,
  CooldownStore,
  executeAutocompleteWithGuards,
  executeCommandWithGuards,
  resolveComponentTarget,
  resolveContextMenuTarget,
} from './commandGuard.js';

function makeGuildConfig(overrides: Partial<GuildConfig> = {}): GuildConfig {
  return {
    id: '111111111111111111',
    name: 'Test Guild',
    icon: null,
    botInstalled: true,
    cachedRoles: '[]',
    cachedChannels: '[]',
    modModeration: true,
    modAutomod: true,
    modLevels: true,
    modEconomy: true,
    modTickets: true,
    modWelcome: true,
    modGiveaways: true,
    modSuggestions: true,
    modBirthdays: true,
    modTempVoice: true,
    modGames: true,
    modSecurity: true,
    modReports: true,
    modCommunication: true,
    modRoles: true,
    modLogs: true,
    modUtilities: true,
    modEngagement: true,
    logChannelId: null,
    welcomeChannelId: null,
    goodbyeChannelId: null,
    suggestionChannelId: null,
    birthdayChannelId: null,
    tempVoiceCreatorId: null,
    tempVoiceCategoryId: null,
    ticketCategoryId: null,
    ticketLogChannelId: null,
    reportChannelId: null,
    captchaChannelId: null,
    captchaRoleId: null,
    captchaUnverifiedRoleId: null,
    rulesChannelId: null,
    rulesRoleId: null,
    levelUpChannelId: null,
    starboardChannelId: null,
    welcomeMessage: 'Bienvenue',
    goodbyeMessage: 'Au revoir',
    autoRoleIds: '[]',
    staffRoleIds: '[]',
    automodConfig: '{}',
    currencySymbol: '🪙',
    currencyName: 'crédits',
    xpPerMessageMin: 15,
    xpPerMessageMax: 25,
    xpPerVoiceMinute: 5,
    levelMultiplier: 1.0,
    xpCooldownSeconds: 60,
    dailyBaseReward: 150,
    dailyStreakBonus: 25,
    workMinReward: 60,
    workMaxReward: 180,
    workCooldownSeconds: 3600,
    starboardThreshold: 3,
    starboardEmoji: '⭐',
    logColor: '#5865F2',
    logIgnoredChannels: '[]',
    logEnabledEvents: '{}',
    moduleSettings: '{}',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeCommandConfig(overrides: Partial<GuildCommandConfig> = {}): GuildCommandConfig {
  return {
    id: 'cmd-cfg-1',
    guildId: '111111111111111111',
    commandName: 'solde',
    enabled: true,
    allowedRoleIds: '[]',
    blockedRoleIds: '[]',
    allowedChannelIds: '[]',
    blockedChannelIds: '[]',
    cooldownSeconds: 0,
    customParams: '{}',
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeMockChatInteraction(opts: {
  guildId?: string | null;
  channelId?: string;
  parentId?: string | null;
  userId?: string;
  roleIds?: string[];
  isAdmin?: boolean;
} = {}) {
  const reply = vi.fn().mockResolvedValue(undefined);
  const followUp = vi.fn().mockResolvedValue(undefined);
  const roleKeys = opts.roleIds ?? ['role-member'];
  return {
    guildId: opts.guildId === undefined ? '111111111111111111' : opts.guildId,
    channelId: opts.channelId ?? '222222222222222222',
    channel: {
      id: opts.channelId ?? '222222222222222222',
      type: ChannelType.GuildText,
      parentId: opts.parentId ?? null,
    },
    user: { id: opts.userId ?? '333333333333333333', tag: 'Tester#0001' },
    member: {
      roles: {
        cache: new Map(roleKeys.map((r) => [r, { id: r }])),
      },
    },
    memberPermissions: {
      has: (bit: bigint) => Boolean(opts.isAdmin) && bit === PermissionFlagsBits.Administrator,
    },
    replied: false,
    deferred: false,
    reply,
    followUp,
  };
}

function makeMockAutocompleteInteraction(opts: {
  guildId?: string | null;
  channelId?: string;
  parentId?: string | null;
  roleIds?: string[];
} = {}) {
  const respond = vi.fn().mockResolvedValue(undefined);
  const roleKeys = opts.roleIds ?? ['role-member'];
  return {
    guildId: opts.guildId === undefined ? '111111111111111111' : opts.guildId,
    channelId: opts.channelId ?? '222222222222222222',
    channel: {
      id: opts.channelId ?? '222222222222222222',
      parentId: opts.parentId ?? null,
    },
    user: { id: '333333333333333333', tag: 'Tester#0001' },
    member: {
      roles: roleKeys,
    },
    memberPermissions: { has: () => false },
    respond,
  };
}

function makeFakeCommand(name: string, category: SlashCommand['category']): SlashCommand {
  return {
    category,
    data: { name } as SlashCommand['data'],
    execute: vi.fn().mockResolvedValue(undefined),
    autocomplete: vi.fn().mockResolvedValue(undefined),
  };
}

describe('commandGuard — Slash commands, Autocomplete, Components & Context Menus', () => {
  it('blocks command when its module is disabled, while exempting /config and /aide', async () => {
    const client = new BotClient();
    const guildCfg = makeGuildConfig({ modEconomy: false, modUtilities: false });

    const soldeCmd = makeFakeCommand('solde', 'Économie');
    const soldeInteraction = makeMockChatInteraction();
    const allowedSolde = await executeCommandWithGuards(soldeInteraction as never, soldeCmd, client, {
      getGuildConfig: async () => guildCfg,
      getCommandConfig: async () => null,
    });
    expect(allowedSolde).toBe(false);
    expect(soldeCmd.execute).not.toHaveBeenCalled();
    expect(soldeInteraction.reply).toHaveBeenCalledWith(expect.objectContaining({ flags: MessageFlags.Ephemeral }));

    // /config and /aide remain accessible even when modUtilities is disabled
    const configCmd = makeFakeCommand('config', 'Utilitaires');
    const configInteraction = makeMockChatInteraction({ isAdmin: true });
    const allowedConfig = await executeCommandWithGuards(configInteraction as never, configCmd, client, {
      getGuildConfig: async () => guildCfg,
      getCommandConfig: async () => null,
    });
    expect(allowedConfig).toBe(true);
    expect(configCmd.execute).toHaveBeenCalledTimes(1);

    const aideCmd = makeFakeCommand('aide', 'Utilitaires');
    const aideInteraction = makeMockChatInteraction();
    const allowedAide = await executeCommandWithGuards(aideInteraction as never, aideCmd, client, {
      getGuildConfig: async () => guildCfg,
      getCommandConfig: async () => null,
    });
    expect(allowedAide).toBe(true);
    expect(aideCmd.execute).toHaveBeenCalledTimes(1);
  });

  it('blocks command when GuildCommandConfig.enabled is false (except /config)', async () => {
    const client = new BotClient();
    const guildCfg = makeGuildConfig();

    const banCmd = makeFakeCommand('ban', 'Modération');
    const banInteraction = makeMockChatInteraction();
    const allowed = await executeCommandWithGuards(banInteraction as never, banCmd, client, {
      getGuildConfig: async () => guildCfg,
      getCommandConfig: async () => makeCommandConfig({ commandName: 'ban', enabled: false }),
    });
    expect(allowed).toBe(false);
    expect(banCmd.execute).not.toHaveBeenCalled();
    expect(banInteraction.reply).toHaveBeenCalledWith(expect.objectContaining({ flags: MessageFlags.Ephemeral }));
  });

  it('enforces blockedChannelIds and allowedChannelIds including parent thread channels', async () => {
    const client = new BotClient();
    const guildCfg = makeGuildConfig();
    const cmdCfg = makeCommandConfig({
      commandName: 'solde',
      allowedChannelIds: JSON.stringify(['chan-allowed']),
      blockedChannelIds: JSON.stringify(['chan-blocked']),
    });
    const soldeCmd = makeFakeCommand('solde', 'Économie');

    // Blocked channel directly
    const blockedInt = makeMockChatInteraction({ channelId: 'chan-blocked' });
    expect(
      await executeCommandWithGuards(blockedInt as never, soldeCmd, client, {
        getGuildConfig: async () => guildCfg,
        getCommandConfig: async () => cmdCfg,
      }),
    ).toBe(false);

    // Thread inside blocked parent channel
    const blockedThreadInt = makeMockChatInteraction({ channelId: 'thread-1', parentId: 'chan-blocked' });
    expect(
      await executeCommandWithGuards(blockedThreadInt as never, soldeCmd, client, {
        getGuildConfig: async () => guildCfg,
        getCommandConfig: async () => cmdCfg,
      }),
    ).toBe(false);

    // Unlisted channel when allowedChannelIds is non-empty
    const otherInt = makeMockChatInteraction({ channelId: 'chan-other' });
    expect(
      await executeCommandWithGuards(otherInt as never, soldeCmd, client, {
        getGuildConfig: async () => guildCfg,
        getCommandConfig: async () => cmdCfg,
      }),
    ).toBe(false);

    // Thread inside allowed parent channel passes
    const allowedThreadInt = makeMockChatInteraction({ channelId: 'thread-2', parentId: 'chan-allowed' });
    expect(
      await executeCommandWithGuards(allowedThreadInt as never, soldeCmd, client, {
        getGuildConfig: async () => guildCfg,
        getCommandConfig: async () => cmdCfg,
      }),
    ).toBe(true);
    expect(soldeCmd.execute).toHaveBeenCalledTimes(1);
  });

  it('enforces blockedRoleIds and allowedRoleIds, keeping commands and /config accessible to Administrator', async () => {
    const client = new BotClient();
    const guildCfg = makeGuildConfig();
    const soldeCmd = makeFakeCommand('solde', 'Économie');

    const cmdCfg = makeCommandConfig({
      commandName: 'solde',
      allowedRoleIds: JSON.stringify(['role-vip']),
      blockedRoleIds: JSON.stringify(['role-muted']),
    });

    // Missing allowed role
    const missingRoleInt = makeMockChatInteraction({ roleIds: ['role-member'] });
    expect(
      await executeCommandWithGuards(missingRoleInt as never, soldeCmd, client, {
        getGuildConfig: async () => guildCfg,
        getCommandConfig: async () => cmdCfg,
      }),
    ).toBe(false);

    // Has allowed role AND blocked role -> blocked wins
    const bothRolesInt = makeMockChatInteraction({ roleIds: ['role-vip', 'role-muted'] });
    expect(
      await executeCommandWithGuards(bothRolesInt as never, soldeCmd, client, {
        getGuildConfig: async () => guildCfg,
        getCommandConfig: async () => cmdCfg,
      }),
    ).toBe(false);

    // Has allowed role only -> passes
    const okRoleInt = makeMockChatInteraction({ roleIds: ['role-vip'] });
    expect(
      await executeCommandWithGuards(okRoleInt as never, soldeCmd, client, {
        getGuildConfig: async () => guildCfg,
        getCommandConfig: async () => cmdCfg,
      }),
    ).toBe(true);

    // Administrator bypasses allowedRoleIds and blockedRoleIds on regular commands by default
    const adminSoldeInt = makeMockChatInteraction({ roleIds: ['role-muted'], isAdmin: true });
    expect(
      await executeCommandWithGuards(adminSoldeInt as never, soldeCmd, client, {
        getGuildConfig: async () => guildCfg,
        getCommandConfig: async () => cmdCfg,
      }),
    ).toBe(true);

    // Administrator still retains /config even if role restrictions would block it
    const configCmd = makeFakeCommand('config', 'Utilitaires');
    const adminConfigInt = makeMockChatInteraction({ roleIds: ['role-muted'], isAdmin: true });
    expect(
      await executeCommandWithGuards(adminConfigInt as never, configCmd, client, {
        getGuildConfig: async () => guildCfg,
        getCommandConfig: async () =>
          makeCommandConfig({
            commandName: 'config',
            allowedRoleIds: JSON.stringify(['role-other']),
            blockedRoleIds: JSON.stringify(['role-muted']),
          }),
      }),
    ).toBe(true);
  });

  it('enforces per-user cooldowns and resets after expiry', async () => {
    const client = new BotClient();
    const store = new CooldownStore();
    let fakeNow = 100_000;
    const guildCfg = makeGuildConfig();
    const cmdCfg = makeCommandConfig({ commandName: 'travailler', cooldownSeconds: 15 });
    const cmd = makeFakeCommand('travailler', 'Économie');

    const deps = {
      getGuildConfig: async () => guildCfg,
      getCommandConfig: async () => cmdCfg,
      cooldownStore: store,
      now: () => fakeNow,
    };

    // First call passes
    const int1 = makeMockChatInteraction({ userId: 'u1' });
    expect(await executeCommandWithGuards(int1 as never, cmd, client, deps)).toBe(true);
    expect(cmd.execute).toHaveBeenCalledTimes(1);

    // Immediate second call blocked
    fakeNow += 5_000;
    const int2 = makeMockChatInteraction({ userId: 'u1' });
    expect(await executeCommandWithGuards(int2 as never, cmd, client, deps)).toBe(false);
    expect(cmd.execute).toHaveBeenCalledTimes(1);
    expect(int2.reply).toHaveBeenCalledWith(expect.objectContaining({ flags: MessageFlags.Ephemeral }));

    // Different user is not blocked
    const intOther = makeMockChatInteraction({ userId: 'u2' });
    expect(await executeCommandWithGuards(intOther as never, cmd, client, deps)).toBe(true);
    expect(cmd.execute).toHaveBeenCalledTimes(2);

    // After cooldown expires for u1 -> passes again
    fakeNow += 11_000;
    const int3 = makeMockChatInteraction({ userId: 'u1' });
    expect(await executeCommandWithGuards(int3 as never, cmd, client, deps)).toBe(true);
    expect(cmd.execute).toHaveBeenCalledTimes(3);
  });

  it('merges customParams and moduleSettings into CommandExecutionContext passed to cmd.execute', async () => {
    const client = new BotClient();
    const guildCfg = makeGuildConfig({
      moduleSettings: JSON.stringify({ tickets: { maxOpenPerUser: 5 } }),
    });
    const cmdCfg = makeCommandConfig({
      commandName: 'effacer',
      customParams: JSON.stringify({ maxMessages: 30 }),
    });
    const cmd = makeFakeCommand('effacer', 'Modération');
    const interaction = makeMockChatInteraction();

    const ok = await executeCommandWithGuards(interaction as never, cmd, client, {
      getGuildConfig: async () => guildCfg,
      getCommandConfig: async () => cmdCfg,
    });

    expect(ok).toBe(true);
    expect(cmd.execute).toHaveBeenCalledTimes(1);
    const passedCtx = vi.mocked(cmd.execute).mock.calls[0][2];
    expect(passedCtx?.customParams).toEqual({ maxMessages: 30 });
    expect(passedCtx?.moduleSettings.tickets.maxOpenPerUser).toBe(5);
  });

  it('guards autocomplete interactions and returns [] when blocked', async () => {
    const client = new BotClient();
    const cmd = makeFakeCommand('perso', 'Utilitaires');

    // Blocked by disabled module
    const blockedInt = makeMockAutocompleteInteraction();
    const resBlocked = await executeAutocompleteWithGuards(blockedInt as never, cmd, client, {
      getGuildConfig: async () => makeGuildConfig({ modUtilities: false }),
      getCommandConfig: async () => null,
    });
    expect(resBlocked).toBe(false);
    expect(blockedInt.respond).toHaveBeenCalledWith([]);
    expect(cmd.autocomplete).not.toHaveBeenCalled();

    // Blocked by role restriction
    const blockedRoleInt = makeMockAutocompleteInteraction({ roleIds: ['role-basic'] });
    const resRoleBlocked = await executeAutocompleteWithGuards(blockedRoleInt as never, cmd, client, {
      getGuildConfig: async () => makeGuildConfig(),
      getCommandConfig: async () =>
        makeCommandConfig({
          commandName: 'perso',
          allowedRoleIds: JSON.stringify(['role-staff']),
        }),
    });
    expect(resRoleBlocked).toBe(false);
    expect(blockedRoleInt.respond).toHaveBeenCalledWith([]);

    // Allowed
    const okInt = makeMockAutocompleteInteraction({ roleIds: ['role-staff'] });
    const resOk = await executeAutocompleteWithGuards(okInt as never, cmd, client, {
      getGuildConfig: async () => makeGuildConfig(),
      getCommandConfig: async () =>
        makeCommandConfig({
          commandName: 'perso',
          allowedRoleIds: JSON.stringify(['role-staff']),
        }),
    });
    expect(resOk).toBe(true);
    expect(cmd.autocomplete).toHaveBeenCalledTimes(1);
  });

  it('resolves and guards component interactions and context menus by moduleKey', async () => {
    expect(resolveComponentTarget('rrole:123')?.moduleKey).toBe('modRoles');
    expect(resolveComponentTarget('giveaway:join')?.moduleKey).toBe('modGiveaways');
    expect(resolveComponentTarget('suggestion:up')?.moduleKey).toBe('modSuggestions');
    expect(resolveComponentTarget('ticket:open:Support')?.moduleKey).toBe('modTickets');
    expect(resolveComponentTarget('captcha:verify')?.moduleKey).toBe('modSecurity');
    expect(resolveComponentTarget('reglement:accept')?.moduleKey).toBe('modSecurity');
    expect(resolveComponentTarget('poll:1:0')?.moduleKey).toBe('modEngagement');
    expect(resolveComponentTarget('report:claim:1')?.moduleKey).toBe('modReports');
    expect(resolveComponentTarget('tv:lock:1')?.moduleKey).toBe('modTempVoice');
    expect(resolveComponentTarget('tvmodal:rename:1')?.moduleKey).toBe('modTempVoice');
    expect(resolveComponentTarget('ttt:1:0')?.moduleKey).toBe('modGames');
    expect(resolveComponentTarget('pfc:pierre')?.moduleKey).toBe('modGames');
    expect(resolveComponentTarget('quiz:1:0')?.moduleKey).toBe('modGames');
    expect(resolveComponentTarget('leaderboard:2')?.moduleKey).toBe('modLevels');

    expect(resolveContextMenuTarget('Déplacer ce message')?.moduleKey).toBe('modModeration');
    expect(resolveContextMenuTarget('Signaler ce message')?.moduleKey).toBe('modReports');

    const denied = await checkModuleAndCommandAccess(
      {
        guildId: '111111111111111111',
        moduleKey: 'modTickets',
        checkCommandRestrictions: false,
      },
      {
        getGuildConfig: async () => makeGuildConfig({ modTickets: false }),
      },
    );
    expect(denied.allowed).toBe(false);

    const allowed = await checkModuleAndCommandAccess(
      {
        guildId: '111111111111111111',
        moduleKey: 'modTickets',
        checkCommandRestrictions: false,
      },
      {
        getGuildConfig: async () => makeGuildConfig({ modTickets: true }),
      },
    );
    expect(allowed.allowed).toBe(true);
  });
});
