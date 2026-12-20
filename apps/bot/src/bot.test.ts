import {
  COMMAND_BY_NAME,
  COMMAND_CATALOG,
  CONTEXT_MENU_CATALOG,
  DEFAULT_AUTOMOD_CONFIG,
  DEFAULT_LOG_ENABLED_EVENTS,
  prisma,
} from '@bot/database';
import {
  MessageFlags,
  ApplicationCommandOptionType,
  ApplicationIntegrationType,
  ChannelType,
  Collection,
  GatewayIntentBits,
  InteractionContextType,
} from 'discord.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotClient } from './core/BotClient.js';
import { applyCommandLocalizations, t } from './core/i18n.js';
import { buildCommandsPayload } from './core/registerCommands.js';
import { allModules } from './modules/index.js';
import { evaluateMessageRules, SpamTracker } from './modules/automod/rules.js';
import { communityModule } from './modules/community/index.js';
import { applyPollVote, formatBirthdayKey, isValidBirthdayDate, parsePollOptionsInput } from './modules/community/logic.js';
import { communicationModule } from './modules/communication/index.js';
import { fetchSocialFeedPreview, validateSocialSubscription } from './modules/communication/logic.js';
import { economyModule } from './modules/economy/index.js';
import { engagementModule } from './modules/engagement/index.js';
import { parseRoadNumber, processInfiniteRoadAttempt } from './modules/engagement/logic.js';
import { checkTicTacToeWinner, resolveRps } from './modules/games/logic.js';
import { levelFromTotalXp, xpForLevel } from './modules/levels/xp.js';
import { dispatchGuildEventLog } from './modules/logs/index.js';
import { moderationModule } from './modules/moderation/index.js';
import { reportsModule } from './modules/reports/index.js';
import { rolesModule } from './modules/roles/index.js';
import { captchaChallenges, securityModule } from './modules/security/index.js';
import { generateCaptchaCode, hashPin, verifyPin } from './modules/security/logic.js';
import { ticketsModule } from './modules/tickets/index.js';
import { utilitiesModule } from './modules/utilities/index.js';
import { canUseCustomCommand, computeShipScore, filterVisibleHelpCustomCommands } from './modules/utilities/logic.js';
import { welcomeModule } from './modules/welcome/index.js';

afterEach(() => {
  vi.restoreAllMocks();
  captchaChallenges.clear();
});

function buildRegisteredClient(): BotClient {
  const client = new BotClient();
  for (const mod of allModules) {
    client.registerModule(mod);
  }
  return client;
}

describe('Système de niveaux (XP)', () => {
  it('calcule correctement le niveau 0 et la progression', () => {
    const res = levelFromTotalXp(0);
    expect(res.level).toBe(0);
    expect(res.currentLevelXp).toBe(0);
    expect(res.nextLevelXp).toBe(xpForLevel(1));
  });

  it('monte de niveau lorsque le seuil est atteint', () => {
    const threshold = xpForLevel(1);
    const res = levelFromTotalXp(threshold + 20);
    expect(res.level).toBe(1);
    expect(res.currentLevelXp).toBe(20);
  });
});

describe('Auto-modération', () => {
  it('détecte les invitations Discord', () => {
    const res = evaluateMessageRules('Rejoignez https://discord.gg/monserveur !', 0, DEFAULT_AUTOMOD_CONFIG);
    expect(res?.rule).toBe('ANTI_INVITES');
  });

  it('détecte les mentions excessives', () => {
    const res = evaluateMessageRules('Salut à tous', 8, DEFAULT_AUTOMOD_CONFIG);
    expect(res?.rule).toBe('ANTI_MENTIONS');
  });

  it('détecte les majuscules abusives', () => {
    const res = evaluateMessageRules('CECI EST UN MESSAGE EN MAJUSCULES', 0, DEFAULT_AUTOMOD_CONFIG);
    expect(res?.rule).toBe('ANTI_CAPS');
  });

  it('détecte le spam via SpamTracker', () => {
    const tracker = new SpamTracker();
    expect(tracker.check('u1', 3, 5000, 1000)).toBe(false);
    expect(tracker.check('u1', 3, 5000, 1500)).toBe(false);
    expect(tracker.check('u1', 3, 5000, 2000)).toBe(true);
  });
});

describe('Mini-jeux', () => {
  it('détecte une victoire au morpion', () => {
    expect(checkTicTacToeWinner(['X', 'X', 'X', null, 'O', null, 'O', null, null])).toBe('X');
  });

  it('détecte un match nul au morpion', () => {
    expect(checkTicTacToeWinner(['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', 'X'])).toBe('DRAW');
  });

  it('résout correctement Pierre-Feuille-Ciseaux', () => {
    expect(resolveRps('pierre', 'ciseaux')).toBe('A');
    expect(resolveRps('pierre', 'feuille')).toBe('B');
    expect(resolveRps('feuille', 'feuille')).toBe('DRAW');
  });
});

describe('Parité 1:1 Catalogue <-> Modules & Limites API Discord', () => {
  it('assure une parité bidirectionnelle exacte (0 manquant, 0 doublon) avec COMMAND_CATALOG et CONTEXT_MENU_CATALOG', () => {
    const rawCommands = allModules.flatMap((m) => m.commands ?? []);
    const rawContexts = allModules.flatMap((m) => m.contextMenus ?? []);

    const registeredCommandNames = new Set(rawCommands.map((c) => c.data.name));
    const catalogCommandNames = new Set(COMMAND_CATALOG.map((c) => c.name));

    // Zero duplicate commands across modules
    expect(rawCommands.length).toBe(registeredCommandNames.size);

    const missingInBot = [...catalogCommandNames].filter((n) => !registeredCommandNames.has(n));
    const undocumentedInCatalog = [...registeredCommandNames].filter((n) => !catalogCommandNames.has(n));
    expect(missingInBot).toEqual([]);
    expect(undocumentedInCatalog).toEqual([]);
    expect(registeredCommandNames).toEqual(catalogCommandNames);

    // Context menus parity
    const registeredContextNames = new Set(rawContexts.map((c) => c.data.name));
    const catalogContextNames = new Set(CONTEXT_MENU_CATALOG.map((c) => c.name));
    expect(rawContexts.length).toBe(registeredContextNames.size);
    expect(registeredContextNames).toEqual(catalogContextNames);

    // Categories & subcommands match catalog
    for (const cmd of rawCommands) {
      const meta = COMMAND_BY_NAME.get(cmd.data.name)!;
      expect(cmd.category, `Category mismatch on /${cmd.data.name}`).toBe(meta.category);

      const json = cmd.data.toJSON();
      const subOptions = (json.options ?? []).filter(
        (o) =>
          o.type === ApplicationCommandOptionType.Subcommand ||
          o.type === ApplicationCommandOptionType.SubcommandGroup,
      );
      const registeredSubNames = new Set(subOptions.map((s) => s.name));
      const catalogSubNames = new Set(meta.subcommands.map((s) => s.name));
      expect(registeredSubNames, `Subcommands mismatch on /${cmd.data.name}`).toEqual(catalogSubNames);
    }
  });

  it('respecte toutes les limites API Discord dans buildCommandsPayload(client)', () => {
    const client = buildRegisteredClient();
    const payload = buildCommandsPayload(client);

    const slashCommands = payload.filter((c) => !c.type || c.type === 1);
    const userContexts = payload.filter((c) => c.type === 2);
    const messageContexts = payload.filter((c) => c.type === 3);

    expect(slashCommands.length).toBe(66);
    expect(slashCommands.length).toBeLessThanOrEqual(100);
    expect(userContexts.length).toBe(2);
    expect(userContexts.length).toBeLessThanOrEqual(5);
    expect(messageContexts.length).toBe(2);
    expect(messageContexts.length).toBeLessThanOrEqual(5);

    const slashNameRe = /^[a-z0-9-]{1,32}$/;
    const optNameRe = /^[a-z0-9_-]{1,32}$/;

    for (const cmd of slashCommands) {
      expect(cmd.name).toMatch(slashNameRe);
      expect(cmd.description.length).toBeGreaterThanOrEqual(1);
      expect(cmd.description.length).toBeLessThanOrEqual(100);

      const options = cmd.options ?? [];
      expect(options.length).toBeLessThanOrEqual(25);

      const hasSubcommand = options.some(
        (o) =>
          o.type === ApplicationCommandOptionType.Subcommand ||
          o.type === ApplicationCommandOptionType.SubcommandGroup,
      );
      const hasRegularOption = options.some(
        (o) =>
          o.type !== ApplicationCommandOptionType.Subcommand &&
          o.type !== ApplicationCommandOptionType.SubcommandGroup,
      );
      expect(hasSubcommand && hasRegularOption, `Mixed options & subcommands on /${cmd.name}`).toBe(false);

      for (const opt of options) {
        expect(opt.name).toMatch(optNameRe);
        expect(opt.description.length).toBeGreaterThanOrEqual(1);
        expect(opt.description.length).toBeLessThanOrEqual(100);

        if (
          opt.type === ApplicationCommandOptionType.Subcommand &&
          'options' in opt &&
          Array.isArray(opt.options)
        ) {
          expect(opt.options.length).toBeLessThanOrEqual(25);
          for (const subOpt of opt.options) {
            expect(subOpt.name).toMatch(optNameRe);
            expect(subOpt.description.length).toBeGreaterThanOrEqual(1);
            expect(subOpt.description.length).toBeLessThanOrEqual(100);
          }
        }
      }
    }
  });
});

describe('Module Communauté (/anniversaire, /sondage, /concours)', () => {
  it('valide strictement les dates DD-MM et rejette 31-02 / 31-04', async () => {
    expect(isValidBirthdayDate(31, 2)).toBe(false);
    expect(isValidBirthdayDate(30, 2)).toBe(false);
    expect(isValidBirthdayDate(31, 4)).toBe(false);
    expect(isValidBirthdayDate(29, 2)).toBe(true);
    expect(formatBirthdayKey(5, 8)).toBe('05-08');

    const cmd = communityModule.commands!.find((c) => c.data.name === 'anniversaire')!;
    const reply = vi.fn().mockResolvedValue(undefined);
    await cmd.execute(
      {
        guild: { id: 'g1', name: 'Test' },
        user: { id: 'u1', tag: 'User#1' },
        options: {
          getSubcommand: () => 'definir',
          getInteger: (name: string) => (name === 'jour' ? 31 : 2),
        },
        reply,
      } as never,
      new BotClient(),
    );
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ flags: MessageFlags.Ephemeral }));
    expect(JSON.stringify(reply.mock.calls[0][0])).toContain('Date invalide');
  });

  it('gère les votes de sondage (unique & multiple) et exécute poll: en transaction', async () => {
    expect(parsePollOptionsInput('Oui | Non | Peut-être')).toEqual(['Oui', 'Non', 'Peut-être']);

    const single1 = applyPollVote({}, '0', 'u1', false);
    expect(single1.votes).toEqual({ '0': ['u1'] });
    const single2 = applyPollVote(single1.votes, '1', 'u1', false);
    expect(single2.votes).toEqual({ '0': [], '1': ['u1'] });

    const multi = applyPollVote({ '0': ['u1'] }, '1', 'u1', true);
    expect(multi.votes).toEqual({ '0': ['u1'], '1': ['u1'] });

    const pollBtn = communityModule.buttons!.find((b) => b.customIdPrefix === 'poll:')!;
    const update = vi.fn().mockResolvedValue(undefined);
    const pollRecord = {
      id: 'p1',
      guildId: 'g1',
      channelId: 'c1',
      messageId: 'm1',
      question: 'Café ou Thé ?',
      options: JSON.stringify([
        { id: '0', label: 'Café' },
        { id: '1', label: 'Thé' },
      ]),
      votes: '{}',
      allowMultiple: false,
      anonymous: true,
      endsAt: null,
      ended: false,
      authorId: 'u0',
      createdAt: new Date(),
    };

    const txMock = {
      poll: {
        findUnique: vi.fn().mockResolvedValue(pollRecord),
        update: vi.fn().mockImplementation(async ({ data }: { data: { votes: string } }) => ({
          ...pollRecord,
          votes: data.votes,
        })),
      },
    };
    vi.spyOn(prisma, '$transaction').mockImplementation(async (fn: any) => fn(txMock));

    await pollBtn.execute(
      {
        guild: { id: 'g1' },
        customId: 'poll:0',
        user: { id: 'u1' },
        message: { id: 'm1' },
        update,
        reply: vi.fn(),
      } as never,
      new BotClient(),
    );

    expect(txMock.poll.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { votes: JSON.stringify({ '0': ['u1'] }) },
    });
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('applique defaultWinners et contrôle rôle/niveau transactionnel dans /concours', async () => {
    const cmd = communityModule.commands!.find((c) => c.data.name === 'concours')!;
    const send = vi.fn().mockResolvedValue({ id: 'gw-msg-1' });
    const reply = vi.fn().mockResolvedValue(undefined);
    const createSpy = vi.spyOn(prisma.giveaway, 'create').mockResolvedValue({ id: 'gw-1' } as never);

    await cmd.execute(
      {
        guild: { id: 'g1', name: 'Test' },
        channelId: 'c1',
        channel: { type: ChannelType.GuildText, send },
        user: { id: 'u1' },
        options: {
          getSubcommand: () => 'creer',
          getString: (name: string) => (name === 'lot' ? 'Nitro 1 mois' : 'NITRO'),
          getInteger: (name: string) => (name === 'minutes' ? 60 : null),
          getRole: () => null,
        },
        reply,
      } as never,
      new BotClient(),
      {
        guildConfig: null,
        commandConfig: null,
        customParams: { defaultWinners: 3, dmWinners: false },
        moduleSettings: {} as never,
      },
    );

    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ winnerCount: 3, prizeType: 'NITRO' }),
      }),
    );

    // Transactional giveaway join rejects missing requiredLevel
    const joinBtn = communityModule.buttons!.find((b) => b.customIdPrefix === 'giveaway:join')!;
    const btnReply = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(prisma, '$transaction').mockImplementation(async (fn: any) =>
      fn({
        giveaway: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'gw-1',
            guildId: 'g1',
            ended: false,
            endsAt: new Date(Date.now() + 60_000),
            requiredRoleId: null,
            requiredLevel: 5,
            participants: '[]',
          }),
          update: vi.fn(),
        },
        userProfile: {
          findUnique: vi.fn().mockResolvedValue({ level: 2 }),
        },
      }),
    );

    await joinBtn.execute(
      {
        guild: { id: 'g1' },
        message: { id: 'gw-msg-1' },
        user: { id: 'u2' },
        member: { roles: { cache: new Map() } },
        reply: btnReply,
        update: vi.fn(),
      } as never,
      new BotClient(),
    );
    expect(JSON.stringify(btnReply.mock.calls[0][0])).toContain('niveau 5');
  });
});

describe('Module Communication (SSRF, /notifications-sociales, /snippet, /interserveur)', () => {
  it('rejette les URLs SSRF et vérifie la config Twitch dans /notifications-sociales', async () => {
    const publicLookup = async () => [{ address: '93.184.216.34' }];
    const privateLookup = async () => [{ address: '127.0.0.1' }];

    expect((await validateSocialSubscription('RSS', 'http://example.com/feed.xml', { lookupFn: publicLookup })).ok).toBe(false);
    expect((await validateSocialSubscription('RSS', 'https://127.0.0.1/feed.xml')).ok).toBe(false);
    expect((await validateSocialSubscription('RSS', 'https://169.254.169.254/latest/meta-data')).ok).toBe(false);
    expect((await validateSocialSubscription('RSS', 'https://10.0.0.5/rss')).ok).toBe(false);
    expect((await validateSocialSubscription('RSS', 'https://evil.example/rss', { lookupFn: privateLookup })).ok).toBe(false);

    const validRss = await validateSocialSubscription('RSS', 'https://example.com/rss.xml', { lookupFn: publicLookup });
    expect(validRss.ok).toBe(true);

    // Twitch missing env returns clear French error
    const twitchErr = await validateSocialSubscription('TWITCH', 'gotaga', { env: {} });
    expect(twitchErr.ok).toBe(false);
    if (!twitchErr.ok) {
      expect(twitchErr.error).toContain('TWITCH_CLIENT_ID');
    }

    const previewErr = await fetchSocialFeedPreview('TWITCH', 'gotaga', { env: {} });
    expect(previewErr.ok).toBe(false);
  });

  it('gère /snippet creer et envoyer', async () => {
    const cmd = communicationModule.commands!.find((c) => c.data.name === 'snippet')!;
    const upsertSpy = vi.spyOn(prisma.snippet, 'upsert').mockResolvedValue({} as never);
    const reply = vi.fn().mockResolvedValue(undefined);

    await cmd.execute(
      {
        guild: { id: 'g1' },
        user: { id: 'u1' },
        options: {
          getSubcommand: () => 'creer',
          getString: (n: string) => (n === 'nom' ? 'regles' : n === 'contenu' ? 'Soyez respectueux.' : null),
        },
        reply,
      } as never,
      new BotClient(),
    );
    expect(upsertSpy).toHaveBeenCalledTimes(1);

    vi.spyOn(prisma.snippet, 'findUnique').mockResolvedValue(null);
    const replyMissing = vi.fn().mockResolvedValue(undefined);
    await cmd.execute(
      {
        guild: { id: 'g1' },
        user: { id: 'u1' },
        channel: { type: ChannelType.GuildText, send: vi.fn() },
        options: {
          getSubcommand: () => 'envoyer',
          getString: () => 'inexistant',
          getChannel: () => null,
        },
        reply: replyMissing,
      } as never,
      new BotClient(),
    );
    expect(JSON.stringify(replyMissing.mock.calls[0][0])).toContain('Introuvable');
  });

  it('relaie les messages /interserveur en ignorant bots/webhooks et respectant modCommunication', async () => {
    const evt = communicationModule.events!.find((e) => e.name === 'messageCreate')!;
    const peerSend = vi.fn().mockResolvedValue(undefined);
    const fakeClient = {
      channels: { fetch: vi.fn().mockResolvedValue({ type: ChannelType.GuildText, send: peerSend }) },
    };

    // Bot message ignored without hitting DB
    const linkSpy = vi.spyOn(prisma.interserverLink, 'findUnique');
    await evt.execute(fakeClient as never, { guild: { id: 'g1' }, author: { bot: true }, content: 'hi' });
    expect(linkSpy).not.toHaveBeenCalled();

    // Valid user message relays to peer
    linkSpy.mockResolvedValue({ frequencyCode: 'KAELIS-123', guildId: 'g1', channelId: 'c1' } as never);
    vi.spyOn(prisma.guildConfig, 'findUnique').mockResolvedValue({ modCommunication: true } as never);
    vi.spyOn(prisma.interserverLink, 'findMany').mockResolvedValue([
      { frequencyCode: 'KAELIS-123', guildId: 'g2', channelId: 'c2' },
    ] as never);

    await evt.execute(fakeClient as never, {
      guild: { id: 'g1', name: 'Serveur A' },
      channelId: 'c1',
      author: { bot: false, tag: 'Alice#0001', displayAvatarURL: () => 'https://cdn.example/a.png' },
      webhookId: null,
      content: 'Bonjour le réseau !',
    });

    expect(peerSend).toHaveBeenCalledTimes(1);
  });
});

describe('Module Utilitaires (/perso autocomplete, /aide, /rappel, /fun, /emotion)', () => {
  it('filtre /perso autocomplete par rôle/salon et masque hiddenFromHelp dans /aide', async () => {
    const cmds = [
      { name: 'public-cmd', hiddenFromHelp: false, allowedRoleIds: '[]', allowedChannelIds: '[]' },
      { name: 'secret-cmd', hiddenFromHelp: true, allowedRoleIds: '["r-vip"]', allowedChannelIds: '[]' },
    ];
    expect(filterVisibleHelpCustomCommands(cmds).map((c) => c.name)).toEqual(['public-cmd']);
    expect(canUseCustomCommand(cmds[1], ['r-member'], 'c1')).toBe(false);
    expect(canUseCustomCommand(cmds[1], ['r-vip'], 'c1')).toBe(true);

    const persoCmd = utilitiesModule.commands!.find((c) => c.data.name === 'perso')!;
    vi.spyOn(prisma.customCommand, 'findMany').mockResolvedValue([
      {
        name: 'vip-info',
        description: 'Info VIP',
        allowedRoleIds: JSON.stringify(['r-vip']),
        allowedChannelIds: '[]',
      },
      {
        name: 'bienvenue-faq',
        description: 'FAQ',
        allowedRoleIds: '[]',
        allowedChannelIds: '[]',
      },
    ] as never);

    const respond = vi.fn().mockResolvedValue(undefined);
    await persoCmd.autocomplete!(
      {
        guildId: 'g1',
        channelId: 'c1',
        member: { roles: ['r-member'] },
        options: { getFocused: () => '' },
        respond,
      } as never,
      new BotClient(),
    );
    expect(respond).toHaveBeenCalledWith([{ name: 'bienvenue-faq — FAQ', value: 'bienvenue-faq' }]);
  });

  it('applique la limite 90 jours, allowDm et maxReminders dans /rappel creer', async () => {
    const rappelCmd = utilitiesModule.commands!.find((c) => c.data.name === 'rappel')!;

    // > 90 days rejected
    const replyTooLong = vi.fn().mockResolvedValue(undefined);
    await rappelCmd.execute(
      {
        guildId: 'g1',
        channelId: 'c1',
        user: { id: 'u1' },
        options: {
          getSubcommand: () => 'creer',
          getString: (n: string) => (n === 'duree' ? '95d' : 'Test'),
          getBoolean: () => false,
        },
        reply: replyTooLong,
      } as never,
      new BotClient(),
      { guildConfig: null, commandConfig: null, customParams: { maxReminders: 15, allowDm: true }, moduleSettings: {} as never },
    );
    expect(JSON.stringify(replyTooLong.mock.calls[0][0])).toContain('Durée invalide');

    // maxReminders enforced
    vi.spyOn(prisma.reminder, 'count').mockResolvedValue(2);
    const replyLimit = vi.fn().mockResolvedValue(undefined);
    await rappelCmd.execute(
      {
        guildId: 'g1',
        channelId: 'c1',
        user: { id: 'u1' },
        options: {
          getSubcommand: () => 'creer',
          getString: (n: string) => (n === 'duree' ? '10m' : 'Test'),
          getBoolean: () => false,
        },
        reply: replyLimit,
      } as never,
      new BotClient(),
      { guildConfig: null, commandConfig: null, customParams: { maxReminders: 2, allowDm: true }, moduleSettings: {} as never },
    );
    expect(JSON.stringify(replyLimit.mock.calls[0][0])).toContain('Limite atteinte');
  });

  it('exécute /fun et /emotion correctement', async () => {
    expect(computeShipScore('123', '456')).toBe(computeShipScore('456', '123'));

    const funCmd = utilitiesModule.commands!.find((c) => c.data.name === 'fun')!;
    const funReply = vi.fn().mockResolvedValue(undefined);
    await funCmd.execute(
      {
        user: { id: 'u1' },
        options: {
          getSubcommand: () => 'de',
          getInteger: () => 20,
        },
        reply: funReply,
      } as never,
      new BotClient(),
    );
    expect(JSON.stringify(funReply.mock.calls[0][0])).toContain('D20');

    const emoCmd = utilitiesModule.commands!.find((c) => c.data.name === 'emotion')!;
    const emoReply = vi.fn().mockResolvedValue(undefined);
    await emoCmd.execute(
      {
        user: { id: 'u1' },
        options: {
          getSubcommand: () => 'calin',
          getUser: () => ({ id: 'u2' }),
        },
        reply: emoReply,
      } as never,
      new BotClient(),
    );
    expect(JSON.stringify(emoReply.mock.calls[0][0])).toContain('câlin');
  });
});

describe('Modules Sécurité (/captcha, /reglement), Signalements (/signaler) & Engagement (/route-infini, /starboard, /logs)', () => {
  it('valide le code PIN rôle sécurisé, le captcha (échec maxAttempts -> kick) et /reglement', async () => {
    const hash = hashPin('4242');
    expect(verifyPin('4242', hash)).toBe(true);
    expect(verifyPin('0000', hash)).toBe(false);
    expect(generateCaptchaCode('HARD')).toHaveLength(8);

    captchaChallenges.set('g1:u1', {
      code: 'ABCD',
      attempts: 0,
      maxAttempts: 1,
      failAction: 'KICK',
      expiresAt: Date.now() + 60_000,
    });

    const kick = vi.fn().mockResolvedValue(undefined);
    const modal = securityModule.modals!.find((m) => m.customIdPrefix === 'captcha:verify')!;
    const reply = vi.fn().mockResolvedValue(undefined);

    await modal.execute(
      {
        guild: {
          id: 'g1',
          members: { fetch: vi.fn().mockResolvedValue({ kickable: true, kick }) },
        },
        user: { id: 'u1' },
        fields: { getTextInputValue: () => 'WRONG' },
        reply,
      } as never,
      new BotClient(),
    );
    expect(kick).toHaveBeenCalledTimes(1);

    // /reglement accept button grants rulesRoleId
    const regBtn = securityModule.buttons!.find((b) => b.customIdPrefix === 'reglement:accept')!;
    vi.spyOn(prisma.guildConfig, 'findUnique').mockResolvedValue({ rulesRoleId: 'role-rules' } as never);
    const roleAdd = vi.fn().mockResolvedValue(undefined);
    const regReply = vi.fn().mockResolvedValue(undefined);

    await regBtn.execute(
      {
        guild: {
          id: 'g1',
          members: { fetch: vi.fn().mockResolvedValue({ roles: { cache: new Map(), add: roleAdd } }) },
        },
        user: { id: 'u1' },
        reply: regReply,
      } as never,
      new BotClient(),
    );
    expect(roleAdd).toHaveBeenCalledWith('role-rules', 'Acceptation du règlement');
  });

  it('rejette auto-signalement et applique les permissions staff sur report:', async () => {
    const sigCmd = reportsModule.commands!.find((c) => c.data.name === 'signaler')!;
    const selfReply = vi.fn().mockResolvedValue(undefined);
    await sigCmd.execute(
      {
        guild: { id: 'g1' },
        user: { id: 'u1', tag: 'U1#0001' },
        options: {
          getSubcommand: () => 'utilisateur',
          getUser: () => ({ id: 'u1', tag: 'U1#0001' }),
          getString: () => 'spam',
          getAttachment: () => null,
        },
        reply: selfReply,
      } as never,
      new BotClient(),
    );
    expect(JSON.stringify(selfReply.mock.calls[0][0])).toContain('Action impossible');

    // Non-staff button click denied
    const reportBtn = reportsModule.buttons!.find((b) => b.customIdPrefix === 'report:')!;
    vi.spyOn(prisma.guildConfig, 'findUnique').mockResolvedValue({ staffRoleIds: '["r-staff"]' } as never);
    const deniedReply = vi.fn().mockResolvedValue(undefined);
    await reportBtn.execute(
      {
        guild: {
          id: 'g1',
          name: 'G',
          members: {
            fetch: vi.fn().mockResolvedValue({
              permissions: { has: () => false },
              roles: { cache: new Map() },
            }),
          },
        },
        customId: 'report:claim:rep-1',
        user: { id: 'u2' },
        reply: deniedReply,
      } as never,
      new BotClient(),
    );
    expect(JSON.stringify(deniedReply.mock.calls[0][0])).toContain('Permission refusée');
  });

  it('compte transactionnellement dans /route-infini et réinitialise sur erreur', async () => {
    expect(parseRoadNumber('42', false)).toBe(42);
    expect(parseRoadNumber('42 hello', false)).toBeNull();
    expect(parseRoadNumber('42 hello', true)).toBe(42);

    vi.spyOn(prisma.guildConfig, 'findUnique').mockResolvedValue({ modEngagement: true } as never);
    const state = {
      guildId: 'g1',
      channelId: 'c-road',
      currentNumber: 5,
      lastUserId: 'u1',
      highestNumber: 5,
      allowConsecutive: false,
      allowTextAfterNumber: false,
      contributors: '{"u1":5}',
    };
    vi.spyOn(prisma.infiniteRoadState, 'findUnique').mockResolvedValue(state as never);

    const updateSpy = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(prisma, '$transaction').mockImplementation(async (fn: any) =>
      fn({
        infiniteRoadState: {
          findUnique: vi.fn().mockResolvedValue(state),
          update: updateSpy,
        },
      }),
    );

    const validRes = await processInfiniteRoadAttempt({
      guildId: 'g1',
      channelId: 'c-road',
      userId: 'u2',
      content: '6',
    });
    expect(validRes).toEqual({ kind: 'VALID', number: 6, highest: 6, isMilestone: false });

    const brokenRes = await processInfiniteRoadAttempt({
      guildId: 'g1',
      channelId: 'c-road',
      userId: 'u1', // same user consecutively
      content: '6',
    });
    expect(brokenRes).toEqual({ kind: 'BROKEN', reason: 'CONSECUTIVE', expected: 6, previousNumber: 5 });
  });

  it('publie au starboard quand le seuil est atteint et filtre les logs ignorés', async () => {
    const reactEvt = engagementModule.events!.find((e) => e.name === 'messageReactionAdd')!;
    const sbSend = vi.fn().mockResolvedValue({ id: 'sb-msg-1' });
    vi.spyOn(prisma.guildConfig, 'findUnique').mockResolvedValue({
      modEngagement: true,
      starboardChannelId: 'c-sb',
      starboardThreshold: 3,
      starboardEmoji: '⭐',
      moduleSettings: JSON.stringify({ starboard: { selfStar: false } }),
    } as never);
    vi.spyOn(prisma.starboardEntry, 'findUnique').mockResolvedValue(null);
    const upsertSb = vi.spyOn(prisma.starboardEntry, 'upsert').mockResolvedValue({} as never);

    await reactEvt.execute(
      { channels: { fetch: vi.fn().mockResolvedValue({ type: ChannelType.GuildText, send: sbSend }) } } as never,
      {
        partial: false,
        emoji: { name: '⭐', toString: () => '⭐' },
        count: 3,
        message: {
          partial: false,
          id: 'm-src',
          channelId: 'c-gen',
          content: 'Super message',
          url: 'https://discord.com/channels/g1/c-gen/m-src',
          guild: { id: 'g1' },
          author: { id: 'author-1', tag: 'Author#1', displayAvatarURL: () => 'https://cdn.example/a.png' },
          attachments: new Collection(),
        },
      },
      { bot: false, id: 'voter-1' },
    );
    expect(sbSend).toHaveBeenCalledTimes(1);
    expect(upsertSb).toHaveBeenCalledTimes(1);

    // Logs filtering: ignored channel returns false
    vi.spyOn(prisma.guildConfig, 'findUnique').mockResolvedValue({
      modLogs: true,
      logChannelId: 'c-logs',
      logColor: '#5865F2',
      logIgnoredChannels: JSON.stringify(['c-secret']),
      logEnabledEvents: JSON.stringify(DEFAULT_LOG_ENABLED_EVENTS),
    } as never);
    const logSend = vi.fn().mockResolvedValue(undefined);
    const fakeGuild = {
      id: 'g1',
      channels: { fetch: vi.fn().mockResolvedValue({ type: ChannelType.GuildText, send: logSend }) },
    } as never;

    const ignoredRes = await dispatchGuildEventLog({
      guild: fakeGuild,
      eventKey: 'messageDelete',
      sourceChannelId: 'c-secret',
      buildEmbed: (c) => ({ color: c } as never),
    });
    expect(ignoredRes).toBe(false);
    expect(logSend).not.toHaveBeenCalled();

    const allowedRes = await dispatchGuildEventLog({
      guild: fakeGuild,
      eventKey: 'messageDelete',
      sourceChannelId: 'c-public',
      buildEmbed: (c) => ({ color: c } as never),
    });
    expect(allowedRes).toBe(true);
    expect(logSend).toHaveBeenCalledTimes(1);
  });

  it('utilise deferReply/editReply dans /notifications-sociales tester et gère Missing Permissions dans rrole:', async () => {
    const notifCmd = communicationModule.commands!.find((c) => c.data.name === 'notifications-sociales')!;
    const deferReply = vi.fn().mockResolvedValue(undefined);
    const editReply = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(prisma.socialNotification, 'findFirst').mockResolvedValue(null);

    await notifCmd.execute(
      {
        guild: { id: 'g1' },
        options: {
          getSubcommand: () => 'tester',
          getString: () => 'notif-missing',
        },
        deferReply,
        editReply,
        reply: vi.fn(),
      } as never,
      new BotClient(),
    );
    expect(deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(editReply).toHaveBeenCalledTimes(1);

    const rroleBtn = rolesModule.buttons!.find((b) => b.customIdPrefix === 'rrole:')!;
    vi.spyOn(prisma.reactionRolePanel, 'findUnique').mockResolvedValue(null);
    const rroleReply = vi.fn().mockResolvedValue(undefined);
    await rroleBtn.execute(
      {
        guild: {
          id: 'g1',
          members: {
            fetch: vi.fn().mockResolvedValue({
              roles: {
                cache: new Map(),
                add: vi.fn().mockRejectedValue(new Error('Missing Permissions')),
              },
            }),
          },
        },
        customId: 'rrole:role-1',
        message: { id: 'msg-1' },
        user: { id: 'u1' },
        reply: rroleReply,
      } as never,
      new BotClient(),
    );
    expect(rroleReply).toHaveBeenCalledWith(expect.objectContaining({ flags: MessageFlags.Ephemeral }));
    expect(JSON.stringify(rroleReply.mock.calls[0][0])).toContain('Modification du rôle impossible');
  });
});

describe('Modules M2 — Économie, Modération, Tickets & Bienvenue (Transactions, Validation, Gating)', () => {
  it('/acheter vérifie atomiquement le stock (= 0 rejeté) et le solde, et décrémente stock/solde en transaction', async () => {
    const acheterCmd = economyModule.commands!.find((c) => c.data.name === 'acheter')!;
    vi.spyOn(prisma.guildConfig, 'upsert').mockResolvedValue({ currencyName: 'crédits' } as never);
    vi.spyOn(prisma.userProfile, 'upsert').mockResolvedValue({ id: 'prof-1', balance: 500 } as never);

    // 1. Out of stock (stock = 0) rejected cleanly
    vi.spyOn(prisma.shopItem, 'findFirst').mockResolvedValue({
      id: 'item-1',
      name: 'Pass VIP',
      price: 100,
      stock: 0,
      roleId: null,
    } as never);
    vi.spyOn(prisma, '$transaction').mockImplementation(async (fn: any) =>
      fn({
        shopItem: {
          findUnique: vi.fn().mockResolvedValue({ id: 'item-1', name: 'Pass VIP', price: 100, stock: 0, roleId: null }),
          updateMany: vi.fn(),
        },
        userProfile: { updateMany: vi.fn() },
        userInventory: { upsert: vi.fn() },
      }),
    );

    const outOfStockReply = vi.fn().mockResolvedValue(undefined);
    await acheterCmd.execute(
      {
        guild: { id: 'g1', name: 'G', members: { fetch: vi.fn() } },
        user: { id: 'u1', tag: 'U1#1' },
        options: { getString: () => 'Pass VIP' },
        reply: outOfStockReply,
      } as never,
      new BotClient(),
    );
    expect(JSON.stringify(outOfStockReply.mock.calls[0][0])).toContain('Rupture de stock');

    // 2. Insufficient balance rejected cleanly
    vi.spyOn(prisma.shopItem, 'findFirst').mockResolvedValue({
      id: 'item-2',
      name: 'Couronne',
      price: 1000,
      stock: 5,
      roleId: null,
    } as never);
    vi.spyOn(prisma, '$transaction').mockImplementation(async (fn: any) =>
      fn({
        shopItem: {
          findUnique: vi.fn().mockResolvedValue({ id: 'item-2', name: 'Couronne', price: 1000, stock: 5, roleId: null }),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        userProfile: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
        userInventory: { upsert: vi.fn() },
      }),
    );

    const poorReply = vi.fn().mockResolvedValue(undefined);
    await acheterCmd.execute(
      {
        guild: { id: 'g1', name: 'G', members: { fetch: vi.fn() } },
        user: { id: 'u1', tag: 'U1#1' },
        options: { getString: () => 'Couronne' },
        reply: poorReply,
      } as never,
      new BotClient(),
    );
    expect(JSON.stringify(poorReply.mock.calls[0][0])).toContain('Solde insuffisant');

    // 3. Valid purchase decrements stock, debits balance, upserts inventory
    const stockDecMock = vi.fn().mockResolvedValue({ count: 1 });
    const balDecMock = vi.fn().mockResolvedValue({ count: 1 });
    const invUpsertMock = vi.fn().mockResolvedValue({});
    vi.spyOn(prisma, '$transaction').mockImplementation(async (fn: any) =>
      fn({
        shopItem: {
          findUnique: vi.fn().mockResolvedValue({ id: 'item-2', name: 'Couronne', price: 200, stock: 5, roleId: null }),
          updateMany: stockDecMock,
        },
        userProfile: { updateMany: balDecMock },
        userInventory: { upsert: invUpsertMock },
      }),
    );

    const okReply = vi.fn().mockResolvedValue(undefined);
    await acheterCmd.execute(
      {
        guild: { id: 'g1', name: 'G', members: { fetch: vi.fn() } },
        user: { id: 'u1', tag: 'U1#1' },
        options: { getString: () => 'Couronne' },
        reply: okReply,
      } as never,
      new BotClient(),
    );
    expect(stockDecMock).toHaveBeenCalledTimes(1);
    expect(balDecMock).toHaveBeenCalledTimes(1);
    expect(invUpsertMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(okReply.mock.calls[0][0])).toContain('Achat effectué');
  });

  it('/payer rejette auto-transfert et solde insuffisant, et /utiliser consomme un objet', async () => {
    const payerCmd = economyModule.commands!.find((c) => c.data.name === 'payer')!;

    // Self-pay rejected
    const selfReply = vi.fn().mockResolvedValue(undefined);
    await payerCmd.execute(
      {
        guild: { id: 'g1', name: 'G' },
        user: { id: 'u1', tag: 'U1#1' },
        options: {
          getUser: () => ({ id: 'u1', tag: 'U1#1', bot: false }),
          getInteger: () => 50,
        },
        reply: selfReply,
      } as never,
      new BotClient(),
    );
    expect(JSON.stringify(selfReply.mock.calls[0][0])).toContain('Transfert impossible');

    // Insufficient balance rejected
    vi.spyOn(prisma.guildConfig, 'upsert').mockResolvedValue({ currencyName: 'crédits' } as never);
    vi.spyOn(prisma.userProfile, 'upsert')
      .mockResolvedValueOnce({ id: 'p1', balance: 10 } as never)
      .mockResolvedValueOnce({ id: 'p2', balance: 0 } as never);
    vi.spyOn(prisma, '$transaction').mockImplementation(async (fn: any) =>
      fn({
        userProfile: {
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
          update: vi.fn(),
        },
      }),
    );

    const insufficientReply = vi.fn().mockResolvedValue(undefined);
    await payerCmd.execute(
      {
        guild: { id: 'g1', name: 'G' },
        user: { id: 'u1', tag: 'U1#1' },
        options: {
          getUser: () => ({ id: 'u2', tag: 'U2#2', bot: false }),
          getInteger: () => 500,
        },
        reply: insufficientReply,
      } as never,
      new BotClient(),
    );
    expect(JSON.stringify(insufficientReply.mock.calls[0][0])).toContain('Solde insuffisant');

    // /utiliser consumes item atomically and assigns role if configured
    const utiliserCmd = economyModule.commands!.find((c) => c.data.name === 'utiliser')!;
    vi.spyOn(prisma.shopItem, 'findFirst').mockResolvedValue({
      id: 'item-potion',
      name: 'Ticket Boost',
      roleId: 'role-boost',
    } as never);
    const decInv = vi.fn().mockResolvedValue({ count: 1 });
    const delEmpty = vi.fn().mockResolvedValue({ count: 1 });
    vi.spyOn(prisma, '$transaction').mockImplementation(async (fn: any) =>
      fn({
        userInventory: { updateMany: decInv, deleteMany: delEmpty },
      }),
    );
    const roleAdd = vi.fn().mockResolvedValue(undefined);
    const useReply = vi.fn().mockResolvedValue(undefined);

    await utiliserCmd.execute(
      {
        guild: {
          id: 'g1',
          members: { fetch: vi.fn().mockResolvedValue({ roles: { add: roleAdd } }) },
        },
        user: { id: 'u1' },
        options: { getString: () => 'Ticket Boost' },
        reply: useReply,
      } as never,
      new BotClient(),
    );
    expect(decInv).toHaveBeenCalledTimes(1);
    expect(delEmpty).toHaveBeenCalledTimes(1);
    expect(roleAdd).toHaveBeenCalledWith('role-boost');
    expect(JSON.stringify(useReply.mock.calls[0][0])).toContain('Objet utilisé');
  });

  it('/ban, /exclure et /effacer valident les durées et respectent customParams (defaultMinutes, maxMessages)', async () => {
    const banCmd = moderationModule.commands!.find((c) => c.data.name === 'ban')!;
    const banReply = vi.fn().mockResolvedValue(undefined);
    await banCmd.execute(
      {
        guild: { id: 'g1', name: 'G', members: { fetch: vi.fn(), ban: vi.fn() } },
        user: { id: 'mod1', tag: 'Mod#1' },
        options: {
          getUser: () => ({ id: 'u2', tag: 'U2#2' }),
          getString: (n: string) => (n === 'temps' ? 'invalid-duration' : null),
          getInteger: () => null,
          getAttachment: () => null,
        },
        reply: banReply,
      } as never,
      new BotClient(),
    );
    expect(JSON.stringify(banReply.mock.calls[0][0])).toContain('Durée invalide');

    // /exclure rejects >28d duration and uses customParams.defaultMinutes when omitted
    const exclureCmd = moderationModule.commands!.find((c) => c.data.name === 'exclure')!;
    const exclBadReply = vi.fn().mockResolvedValue(undefined);
    await exclureCmd.execute(
      {
        guild: { id: 'g1', name: 'G', members: { fetch: vi.fn() } },
        user: { id: 'mod1', tag: 'Mod#1' },
        options: {
          getUser: () => ({ id: 'u2', tag: 'U2#2' }),
          getString: (n: string) => (n === 'duree' ? '99d' : null),
          getInteger: () => null,
          getAttachment: () => null,
        },
        reply: exclBadReply,
      } as never,
      new BotClient(),
    );
    expect(JSON.stringify(exclBadReply.mock.calls[0][0])).toContain('Durée invalide');

    const timeoutMock = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(prisma.moderationLog, 'create').mockResolvedValue({} as never);
    vi.spyOn(prisma.guildConfig, 'findUnique').mockResolvedValue(null);
    const exclOkReply = vi.fn().mockResolvedValue(undefined);
    await exclureCmd.execute(
      {
        guild: {
          id: 'g1',
          name: 'G',
          members: {
            fetch: vi.fn().mockResolvedValue({ moderatable: true, timeout: timeoutMock }),
          },
        },
        channelId: 'c1',
        user: { id: 'mod1', tag: 'Mod#1' },
        options: {
          getUser: () => ({ id: 'u2', tag: 'U2#2', send: vi.fn().mockResolvedValue(undefined) }),
          getString: () => null,
          getInteger: () => null,
          getAttachment: () => null,
        },
        reply: exclOkReply,
      } as never,
      new BotClient(),
      { guildConfig: null, commandConfig: null, customParams: { defaultMinutes: 45, dmTarget: false }, moduleSettings: {} as never },
    );
    expect(timeoutMock).toHaveBeenCalledWith(45 * 60_000, expect.any(String));

    // /effacer caps deleted messages to customParams.maxMessages
    const effacerCmd = moderationModule.commands!.find((c) => c.data.name === 'effacer')!;
    const now = Date.now();
    const fakeMessages = new Collection(
      Array.from({ length: 50 }, (_, i) => [
        `m${i}`,
        { id: `m${i}`, createdTimestamp: now - 1000, author: { id: 'u1', bot: false }, content: 'msg' },
      ]),
    );
    const bulkDelete = vi.fn().mockImplementation(async (msgs: unknown[]) => new Collection(msgs.map((_, i) => [`${i}`, {}])));
    const effacerReply = vi.fn().mockResolvedValue(undefined);

    await effacerCmd.execute(
      {
        guild: { id: 'g1' },
        channelId: 'c1',
        channel: {
          type: ChannelType.GuildText,
          messages: { fetch: vi.fn().mockResolvedValue(fakeMessages) },
          bulkDelete,
        },
        user: { id: 'mod1', tag: 'Mod#1' },
        options: {
          getInteger: () => 50,
          getUser: () => null,
          getString: () => null,
          getBoolean: () => null,
        },
        reply: effacerReply,
      } as never,
      new BotClient(),
      { guildConfig: null, commandConfig: null, customParams: { maxMessages: 15 }, moduleSettings: {} as never },
    );
    expect(bulkDelete).toHaveBeenCalledTimes(1);
    expect(bulkDelete.mock.calls[0][0]).toHaveLength(15);
  });

  it('/ticket ouvrir applique maxOpenPerUser et welcomeModule conditionne autoRoleIds à modRoles', async () => {
    const ticketCmd = ticketsModule.commands!.find((c) => c.data.name === 'ticket')!;
    vi.spyOn(prisma.guildConfig, 'upsert').mockResolvedValue({
      staffRoleIds: '[]',
      moduleSettings: '{}',
    } as never);
    vi.spyOn(prisma.ticket, 'count').mockResolvedValue(2);

    const createChannelSpy = vi.fn();
    const ticketReply = vi.fn().mockResolvedValue(undefined);
    await ticketCmd.execute(
      {
        guild: { id: 'g1', name: 'G', channels: { create: createChannelSpy } },
        channel: { type: ChannelType.GuildText },
        client: { user: { id: 'bot-1' } },
        user: { id: 'u1', tag: 'U1#1', username: 'u1' },
        options: {
          getSubcommand: () => 'ouvrir',
          getString: () => null,
        },
        reply: ticketReply,
      } as never,
      new BotClient(),
      { guildConfig: null, commandConfig: null, customParams: { maxOpenPerUser: 2 }, customEmbed: null, moduleSettings: {} as never },
    );
    expect(createChannelSpy).not.toHaveBeenCalled();
    expect(JSON.stringify(ticketReply.mock.calls[0][0])).toContain('limite de **2**');

    // welcomeModule guildMemberAdd gates autoRoleIds by modRoles
    const joinEvt = welcomeModule.events!.find((e) => e.name === 'guildMemberAdd')!;
    const roleAddDenied = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(prisma.guildConfig, 'findUnique').mockResolvedValue({
      modRoles: false,
      modWelcome: false,
      autoRoleIds: JSON.stringify(['role-auto-1']),
      moduleSettings: '{}',
    } as never);

    await joinEvt.execute(new BotClient(), {
      id: 'u1',
      guild: { id: 'g1', name: 'G', memberCount: 10 },
      user: { username: 'u1', tag: 'u1#1', displayAvatarURL: () => '' },
      roles: { add: roleAddDenied },
    });
    expect(roleAddDenied).not.toHaveBeenCalled();

    const roleAddAllowed = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(prisma.guildConfig, 'findUnique').mockResolvedValue({
      modRoles: true,
      modWelcome: false,
      autoRoleIds: JSON.stringify(['role-auto-1']),
      moduleSettings: '{}',
    } as never);

    await joinEvt.execute(new BotClient(), {
      id: 'u1',
      guild: { id: 'g1', name: 'G', memberCount: 10 },
      user: { username: 'u1', tag: 'u1#1', displayAvatarURL: () => '' },
      roles: { add: roleAddAllowed },
    });
    expect(roleAddAllowed).toHaveBeenCalledWith('role-auto-1');
  });

  it('résout {avatar} et {serveur_icone} dans les embeds de bienvenue et overrides de commande', async () => {
    const { buildEmbedFromTemplate, applyCustomEmbedOverride, baseEmbed } = await import('./utils/embeds.js');
    const { formatWelcomeTemplate } = await import('./modules/welcome/index.js');

    const fakeMember = {
      id: 'u99',
      user: {
        username: 'Luna',
        tag: 'luna#0',
        displayAvatarURL: () => 'https://cdn.discordapp.com/avatars/u99/logo.png',
      },
      guild: {
        name: 'Kaelis Guild',
        memberCount: 77,
        iconURL: () => 'https://cdn.discordapp.com/icons/g1/icon.png',
      },
    } as never;

    expect(formatWelcomeTemplate('Bienvenue {mention} ! Avatar: {avatar}', fakeMember)).toBe(
      'Bienvenue <@u99> ! Avatar: https://cdn.discordapp.com/avatars/u99/logo.png',
    );

    const ctx = {
      username: 'Luna',
      mention: '<@u99>',
      tag: 'luna#0',
      userId: 'u99',
      avatarUrl: 'https://cdn.discordapp.com/avatars/u99/logo.png',
      serverName: 'Kaelis Guild',
      serverIconUrl: 'https://cdn.discordapp.com/icons/g1/icon.png',
      memberCount: 77,
    };

    const built = buildEmbedFromTemplate(
      {
        enabled: true,
        color: '#22c55e',
        title: 'Bienvenue {membre}',
        description: 'Salut {mention} sur {serveur}',
        thumbnailUrl: '{avatar}',
        footerText: '{serveur}',
        footerIconUrl: '{serveur_icone}',
      },
      ctx,
    );
    const json = built.toJSON();
    expect(json.title).toBe('Bienvenue Luna');
    expect(json.description).toBe('Salut <@u99> sur Kaelis Guild');
    expect(json.thumbnail?.url).toBe('https://cdn.discordapp.com/avatars/u99/logo.png');
    expect(json.footer?.icon_url).toBe('https://cdn.discordapp.com/icons/g1/icon.png');

    const overridden = applyCustomEmbedOverride(
      baseEmbed().setTitle('Original'),
      { enabled: true, title: 'Modifié {membre}', thumbnailUrl: '{avatar}' },
      ctx,
    ).toJSON();
    expect(overridden.title).toBe('Modifié Luna');
    expect(overridden.thumbnail?.url).toBe('https://cdn.discordapp.com/avatars/u99/logo.png');
  });
});

describe('Conformité Discord Bot Guides (v10 / discord.js v14.18+)', () => {
  it('configure allowedMentions sans @everyone/@here et les intents AutoMod sur BotClient', () => {
    const client = new BotClient();
    expect(client.options.allowedMentions).toEqual({
      parse: ['users', 'roles'],
      repliedUser: false,
    });
    expect(client.options.intents.has(GatewayIntentBits.AutoModerationConfiguration)).toBe(true);
    expect(client.options.intents.has(GatewayIntentBits.AutoModerationExecution)).toBe(true);
  });

  it('injecte contexts Guild, integration_types GuildInstall et description_localizations via buildCommandsPayload', () => {
    const client = buildRegisteredClient();
    const payload = buildCommandsPayload(client);
    expect(payload.length).toBeGreaterThan(0);

    for (const cmd of payload) {
      expect(cmd.contexts).toEqual([InteractionContextType.Guild]);
      expect(cmd.integration_types).toEqual([ApplicationIntegrationType.GuildInstall]);
    }

    const aide = payload.find((c) => c.name === 'aide');
    expect(aide).toBeDefined();
    if (aide && 'description_localizations' in aide) {
      expect(aide.description_localizations?.['en-US']).toBeTruthy();
      expect(aide.description_localizations?.['en-GB']).toBeTruthy();
    }
    expect(aide?.name_localizations?.['en-US']).toBe('help');
  });

  it('sélectionne la langue via t() et applique les localisations via applyCommandLocalizations()', () => {
    expect(t('fr', 'Bonjour', 'Hello')).toBe('Bonjour');
    expect(t('en-US', 'Bonjour', 'Hello')).toBe('Hello');
    expect(t('en-GB', 'Bonjour', 'Hello')).toBe('Hello');
    expect(t(undefined, 'Bonjour', 'Hello')).toBe('Bonjour');

    const localized = applyCommandLocalizations({
      name: 'sondage',
      description: 'Créer un sondage',
    });
    expect(localized.name_localizations?.['en-US']).toBe('poll');
    if ('description_localizations' in localized) {
      expect(localized.description_localizations?.['en-US']).toBeTruthy();
    }
  });
});
