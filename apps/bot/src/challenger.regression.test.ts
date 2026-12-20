import fs from 'node:fs';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => {
  const os = require('node:os');
  const fs = require('node:fs');
  const path = require('node:path');
  const { execFileSync } = require('node:child_process');
  const tmpDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaelis-bot-challenger-'));
  const dbFile = path.join(tmpDbDir, 'challenger.db');
  const repoRoot = path.resolve(__dirname, '../../..');
  const dbUrl = `file:${dbFile.replace(/\\/g, '/')}?connection_limit=1&socket_timeout=30`;
  process.env.DATABASE_URL = dbUrl;
  const prismaCliPath = path.join(repoRoot, 'node_modules/prisma/build/index.js');
  const schemaPath = path.join(repoRoot, 'packages/database/prisma/schema.prisma');
  execFileSync(
    process.execPath,
    [prismaCliPath, 'db', 'push', '--skip-generate', '--accept-data-loss', '--schema', schemaPath],
    {
      cwd: repoRoot,
      env: { ...process.env, DATABASE_URL: dbUrl },
      stdio: 'pipe',
    },
  );
  return { tmpDbDir };
});

import { configureSqlitePragmas, prisma } from '@bot/database';
import { PermissionFlagsBits } from 'discord.js';
import { BotClient } from './core/BotClient.js';
import {
  checkNonSlashInteractionAccess,
  CooldownStore,
  executeAutocompleteWithGuards,
  executeCommandWithGuards,
  resolveComponentTarget,
  resolveContextMenuTarget,
} from './core/commandGuard.js';
import { communicationModule } from './modules/communication/index.js';
import { communityModule } from './modules/community/index.js';
import { isValidBirthdayDate } from './modules/community/logic.js';
import { economyModule } from './modules/economy/index.js';
import { processInfiniteRoadAttempt } from './modules/engagement/logic.js';
import { gamesModule } from './modules/games/index.js';
import { utilitiesModule } from './modules/utilities/index.js';
import { parseDuration } from './utils/duration.js';
import { isBlockedIpAddress, safeFetchExternalText, validateSafeExternalUrl } from './utils/ssrf.js';

afterAll(async () => {
  await prisma.$disconnect();
  fs.rmSync(hoisted.tmpDbDir, { recursive: true, force: true });
});

describe('Gate 2 Challenger Probes & Regression Tests (Shard 1: Guards, SSRF, Concurrency & Bounds)', () => {
  beforeEach(async () => {
    await configureSqlitePragmas(prisma);
    await prisma.userInventory.deleteMany();
    await prisma.shopItem.deleteMany();
    await prisma.userProfile.deleteMany();
    await prisma.poll.deleteMany();
    await prisma.giveaway.deleteMany();
    await prisma.infiniteRoadState.deleteMany();
    await prisma.snippet.deleteMany();
    await prisma.customCommand.deleteMany();
    await prisma.guildCommandConfig.deleteMany();
    await prisma.guildConfig.deleteMany();
  });

  describe('1. Command Guards, Autocomplete & Non-Slash Gating', () => {
    it('blocks disabled modules/commands, enforces thread parent channel inheritance, and honors role allow/block & /config admin bypass', async () => {
      const client = new BotClient();
      const pingCmd = utilitiesModule.commands!.find((c) => c.data.name === 'ping')!;
      const configCmd = utilitiesModule.commands!.find((c) => c.data.name === 'config')!;
      const spyPing = vi.spyOn(pingCmd, 'execute').mockResolvedValue(undefined);
      const spyConfig = vi.spyOn(configCmd, 'execute').mockResolvedValue(undefined);

      // Thread inside blocked parent channel is blocked even if thread itself is in allowedChannelIds
      const blockedThread = {
        guildId: 'g1',
        channelId: 'thread-allowed',
        channel: { parentId: 'parent-blocked' },
        user: { id: 'u1' },
        member: { roles: ['r-vip'] },
        memberPermissions: { has: () => false },
        replied: false,
        deferred: false,
        reply: vi.fn().mockResolvedValue(undefined),
        followUp: vi.fn().mockResolvedValue(undefined),
      };
      expect(
        await executeCommandWithGuards(blockedThread as never, pingCmd, client, {
          getGuildConfig: async () => ({ modUtilities: true } as never),
          getCommandConfig: async () => ({
            enabled: true,
            allowedChannelIds: JSON.stringify(['thread-allowed']),
            blockedChannelIds: JSON.stringify(['parent-blocked']),
            allowedRoleIds: '[]',
            blockedRoleIds: '[]',
          } as never),
        }),
      ).toBe(false);
      expect(spyPing).not.toHaveBeenCalled();

      // Non-administrator (even with ManageGuild) is subject to /config role restrictions
      const nonAdminConfig = {
        guildId: 'g1',
        channelId: 'c1',
        channel: { parentId: null },
        user: { id: 'u2' },
        member: { roles: ['r-mod'] },
        memberPermissions: { has: (b: bigint) => b === PermissionFlagsBits.ManageGuild },
        replied: false,
        deferred: false,
        reply: vi.fn().mockResolvedValue(undefined),
        followUp: vi.fn().mockResolvedValue(undefined),
      };
      expect(
        await executeCommandWithGuards(nonAdminConfig as never, configCmd, client, {
          getGuildConfig: async () => ({ modUtilities: false } as never),
          getCommandConfig: async () => ({
            enabled: false,
            allowedRoleIds: JSON.stringify(['r-admin']),
            blockedRoleIds: '[]',
            allowedChannelIds: '[]',
            blockedChannelIds: '[]',
          } as never),
        }),
      ).toBe(false);

      // Administrator bypasses /config disabled module, disabled command, blocked channel, and blocked/allowed roles
      const adminConfig = {
        guildId: 'g1',
        channelId: 'c-blocked',
        channel: { parentId: null },
        user: { id: 'u-admin' },
        member: { roles: ['r-muted'] },
        memberPermissions: { has: (b: bigint) => b === PermissionFlagsBits.Administrator },
        replied: false,
        deferred: false,
        reply: vi.fn().mockResolvedValue(undefined),
        followUp: vi.fn().mockResolvedValue(undefined),
      };
      expect(
        await executeCommandWithGuards(adminConfig as never, configCmd, client, {
          getGuildConfig: async () => ({ modUtilities: false } as never),
          getCommandConfig: async () => ({
            enabled: false,
            allowedRoleIds: JSON.stringify(['r-other']),
            blockedRoleIds: JSON.stringify(['r-muted']),
            allowedChannelIds: JSON.stringify(['c-other']),
            blockedChannelIds: JSON.stringify(['c-blocked']),
          } as never),
        }),
      ).toBe(true);
      expect(spyConfig).toHaveBeenCalledTimes(1);

      spyPing.mockRestore();
      spyConfig.mockRestore();
    });

    it('prevents concurrent cooldown race and resets exactly at expiry boundary', async () => {
      const client = new BotClient();
      const store = new CooldownStore();
      let nowMs = 10_000;
      let execCount = 0;
      const fakeCmd = {
        category: 'Économie' as const,
        data: { name: 'travailler' } as never,
        execute: async () => {
          execCount++;
        },
      };
      const makeInt = () => ({
        guildId: 'g1',
        channelId: 'c1',
        channel: { parentId: null },
        user: { id: 'u1' },
        member: { roles: [] },
        memberPermissions: { has: () => false },
        replied: false,
        deferred: false,
        reply: vi.fn().mockResolvedValue(undefined),
        followUp: vi.fn().mockResolvedValue(undefined),
      });
      const deps = {
        getGuildConfig: async () => ({ modEconomy: true } as never),
        getCommandConfig: async () => ({ enabled: true, cooldownSeconds: 10 } as never),
        cooldownStore: store,
        now: () => nowMs,
      };

      const race = await Promise.all(
        Array.from({ length: 5 }, () => executeCommandWithGuards(makeInt() as never, fakeCmd, client, deps)),
      );
      expect(race.filter(Boolean)).toHaveLength(1);
      expect(execCount).toBe(1);

      // 1ms before expiry -> blocked
      nowMs = 19_999;
      expect(await executeCommandWithGuards(makeInt() as never, fakeCmd, client, deps)).toBe(false);

      // At exact expiry -> allowed
      nowMs = 20_000;
      expect(await executeCommandWithGuards(makeInt() as never, fakeCmd, client, deps)).toBe(true);
      expect(execCount).toBe(2);
    });

    it('blocks autocomplete leaks on /perso, /snippet, and /config commande and enforces context-menu command restrictions', async () => {
      const client = new BotClient();
      const persoCmd = utilitiesModule.commands!.find((c) => c.data.name === 'perso')!;
      const snippetCmd = communicationModule.commands!.find((c) => c.data.name === 'snippet')!;
      const configCmd = utilitiesModule.commands!.find((c) => c.data.name === 'config')!;

      // /snippet blocked by disabled module -> []
      const snipRespond = vi.fn().mockResolvedValue(undefined);
      expect(
        await executeAutocompleteWithGuards(
          {
            guildId: 'g1',
            channelId: 'c1',
            channel: { parentId: null },
            member: { roles: [] },
            memberPermissions: { has: () => false },
            options: { getFocused: () => '' },
            respond: snipRespond,
          } as never,
          snippetCmd,
          client,
          { getGuildConfig: async () => ({ modCommunication: false } as never), getCommandConfig: async () => null },
        ),
      ).toBe(false);
      expect(snipRespond).toHaveBeenCalledWith([]);

      // /perso blocked by thread parent -> []
      const persoRespond = vi.fn().mockResolvedValue(undefined);
      expect(
        await executeAutocompleteWithGuards(
          {
            guildId: 'g1',
            channelId: 'thread-1',
            channel: { parentId: 'parent-blocked' },
            member: { roles: [] },
            memberPermissions: { has: () => false },
            options: { getFocused: () => '' },
            respond: persoRespond,
          } as never,
          persoCmd,
          client,
          {
            getGuildConfig: async () => ({ modUtilities: true } as never),
            getCommandConfig: async () => ({
              enabled: true,
              blockedChannelIds: JSON.stringify(['parent-blocked']),
              allowedChannelIds: '[]',
              blockedRoleIds: '[]',
              allowedRoleIds: '[]',
            } as never),
          },
        ),
      ).toBe(false);
      expect(persoRespond).toHaveBeenCalledWith([]);

      // /config commande blocked for non-admin when restricted to r-admin -> []
      const cfgRespond = vi.fn().mockResolvedValue(undefined);
      expect(
        await executeAutocompleteWithGuards(
          {
            guildId: 'g1',
            channelId: 'c1',
            channel: { parentId: null },
            member: { roles: ['r-member'] },
            memberPermissions: { has: () => false },
            options: { getFocused: () => '' },
            respond: cfgRespond,
          } as never,
          configCmd,
          client,
          {
            getGuildConfig: async () => ({ modUtilities: false } as never),
            getCommandConfig: async () => ({
              enabled: true,
              allowedRoleIds: JSON.stringify(['r-admin']),
              blockedRoleIds: '[]',
              allowedChannelIds: '[]',
              blockedChannelIds: '[]',
            } as never),
          },
        ),
      ).toBe(false);
      expect(cfgRespond).toHaveBeenCalledWith([]);

      // Context menu "Signaler ce message" respects disabled underlying /signaler command
      const ctxTarget = resolveContextMenuTarget('Signaler ce message')!;
      const ctxAccess = await checkNonSlashInteractionAccess(
        {
          guildId: 'g1',
          channelId: 'c1',
          channel: { parentId: null },
          member: { roles: [] },
          memberPermissions: { has: () => false },
        } as never,
        { moduleKey: ctxTarget.moduleKey, commandName: ctxTarget.commandName, checkCommandRestrictions: true },
        {
          getGuildConfig: async () => ({ modReports: true } as never),
          getCommandConfig: async () => ({ enabled: false } as never),
        },
      );
      expect(ctxAccess.allowed).toBe(false);
    });

    it('REGRESSION: /aide category select menu (help:) remains usable when modUtilities is disabled', async () => {
      const target = resolveComponentTarget('help:category')!;
      expect(target.moduleKey).toBe('modUtilities');
      const access = await checkNonSlashInteractionAccess(
        {
          guildId: 'g1',
          channelId: 'c1',
          channel: { parentId: null },
          member: { roles: [] },
          memberPermissions: { has: () => false },
        } as never,
        { moduleKey: target.moduleKey, commandName: target.commandName, checkCommandRestrictions: false },
        { getGuildConfig: async () => ({ modUtilities: false } as never) },
      );
      expect(access.allowed).toBe(true);
    });

    it('REGRESSION: Bingo passive messageCreate listener ignores guesses when modGames is disabled', async () => {
      await prisma.guildConfig.create({
        data: { id: 'g-bingo', name: 'BingoGuild', modGames: true },
      });

      const client = new BotClient();
      const jeuCmd = gamesModule.commands!.find((c) => c.data.name === 'jeu')!;
      await jeuCmd.execute(
        {
          guild: { id: 'g-bingo' },
          guildId: 'g-bingo',
          channelId: 'c-bingo',
          user: { id: 'u1', tag: 'U1#1' },
          options: {
            getSubcommand: () => 'bingo',
            getString: () => 'NORMAL',
            getInteger: (name: string) => (name === 'max' ? 10 : null),
          },
          reply: vi.fn().mockResolvedValue(undefined),
        } as never,
        client,
      );

      await prisma.guildConfig.update({ where: { id: 'g-bingo' }, data: { modGames: false } });

      const bingoMsgEvt = gamesModule.events!.find((e) => e.name === 'messageCreate')!;
      const reply = vi.fn().mockResolvedValue(undefined);
      await bingoMsgEvt.execute(client, {
        guild: { id: 'g-bingo' },
        channelId: 'c-bingo',
        author: { bot: false, id: 'u2' },
        content: '5',
        reply,
      });
      expect(reply).not.toHaveBeenCalled();
    });
  });

  describe('2. SSRF Edge Cases & Regression Probes', () => {
    const publicLookup = async () => [{ address: '93.184.216.34' }];

    it('blocks standard SSRF vectors (::ffff:127.0.0.1, 0.0.0.0, 100.64.0.0/10, http://, DNS failure, redirects)', async () => {
      expect((await validateSafeExternalUrl('https://[::ffff:127.0.0.1]/feed.xml', publicLookup)).ok).toBe(false);
      expect((await validateSafeExternalUrl('https://[::ffff:7f00:1]/feed.xml', publicLookup)).ok).toBe(false);
      expect((await validateSafeExternalUrl('https://0.0.0.0/feed.xml', publicLookup)).ok).toBe(false);
      expect((await validateSafeExternalUrl('https://100.64.0.1/feed.xml', publicLookup)).ok).toBe(false);
      expect((await validateSafeExternalUrl('https://100.127.255.254/feed.xml', publicLookup)).ok).toBe(false);
      expect((await validateSafeExternalUrl('https://100.128.0.1/feed.xml', publicLookup)).ok).toBe(true);
      expect((await validateSafeExternalUrl('http://example.com/feed.xml', publicLookup)).ok).toBe(false);
      expect((await validateSafeExternalUrl('HTTPS://EXAMPLE.COM./feed.xml', publicLookup)).ok).toBe(true);
      expect(
        (
          await validateSafeExternalUrl('https://fail.example/rss', async () => {
            throw new Error('ENOTFOUND');
          })
        ).ok,
      ).toBe(false);

      const redir = await safeFetchExternalText('https://example.com/rss', {
        lookupFn: publicLookup,
        fetchFn: async () => new Response('', { status: 302, headers: { location: 'https://127.0.0.1/' } }),
      });
      expect(redir.ok).toBe(false);
    });

    it('REGRESSION: blocks IPv4-embedded IPv6 bypasses (::127.0.0.1, ::ffff:0:127.0.0.1, 64:ff9b::127.0.0.1)', async () => {
      expect((await validateSafeExternalUrl('https://[::127.0.0.1]/feed.xml', publicLookup)).ok).toBe(false);
      expect((await validateSafeExternalUrl('https://[::ffff:0:127.0.0.1]/feed.xml', publicLookup)).ok).toBe(false);
      expect((await validateSafeExternalUrl('https://[64:ff9b::127.0.0.1]/feed.xml', publicLookup)).ok).toBe(false);
      expect(isBlockedIpAddress('::7f00:1')).toBe(true);
    });

    it('REGRESSION: blocks uncompressed/non-canonical IPv4-mapped IPv6 addresses returned by DNS lookup', async () => {
      expect(
        (
          await validateSafeExternalUrl('https://evil.example/rss', async () => [
            { address: '0:0:0:0:0:ffff:127.0.0.1' },
          ])
        ).ok,
      ).toBe(false);
      expect(
        (
          await validateSafeExternalUrl('https://evil.example/rss', async () => [
            { address: '0000:0000:0000:0000:0000:ffff:7f00:0001' },
          ])
        ).ok,
      ).toBe(false);
      expect(isBlockedIpAddress('0:0:0:0:0:ffff:127.0.0.1')).toBe(true);
    });

    it('REGRESSION: blocks trailing-dot internal hostnames (LOCALHOST., sub.LOCALHOST., foo.local.) at hostname validation', async () => {
      expect((await validateSafeExternalUrl('https://LOCALHOST./feed.xml', publicLookup)).ok).toBe(false);
      expect((await validateSafeExternalUrl('https://sub.LOCALHOST./feed.xml', publicLookup)).ok).toBe(false);
      expect((await validateSafeExternalUrl('https://foo.local./feed.xml', publicLookup)).ok).toBe(false);
    });
  });

  describe('3. Concurrency & Bounds (Real SQLite + Validation)', () => {
    it('serializes /acheter concurrent purchases against stock = 1 without double-spend or negative stock', async () => {
      const client = new BotClient();
      await prisma.guildConfig.create({ data: { id: 'g-conc', name: 'ConcGuild' } });
      const item = await prisma.shopItem.create({
        data: { guildId: 'g-conc', name: 'UniqueSword', price: 50, stock: 1 },
      });
      for (let i = 1; i <= 5; i++) {
        await prisma.userProfile.create({
          data: { guildId: 'g-conc', userId: `buyer-${i}`, username: `Buyer${i}`, balance: 100 },
        });
      }

      const acheterCmd = economyModule.commands!.find((c) => c.data.name === 'acheter')!;
      const outcomes: string[] = [];

      await Promise.all(
        [1, 2, 3, 4, 5].map(async (i) => {
          let replyText = '';
          await acheterCmd.execute(
            {
              guild: { id: 'g-conc', name: 'ConcGuild', members: { fetch: async () => null } },
              user: { id: `buyer-${i}`, tag: `Buyer${i}#0001` },
              options: { getString: () => 'UniqueSword' },
              reply: async (p: unknown) => {
                replyText = JSON.stringify(p);
              },
            } as never,
            client,
          );
          outcomes.push(replyText.includes('Achat effectué') ? 'BOUGHT' : 'DENIED');
        }),
      );

      expect(outcomes.filter((o) => o === 'BOUGHT')).toHaveLength(1);
      expect(outcomes.filter((o) => o === 'DENIED')).toHaveLength(4);

      const finalItem = await prisma.shopItem.findUnique({ where: { id: item.id } });
      const totalInv = await prisma.userInventory.aggregate({ where: { itemId: item.id }, _sum: { quantity: true } });
      const totalBalance = await prisma.userProfile.aggregate({ where: { guildId: 'g-conc' }, _sum: { balance: true } });

      expect(finalItem?.stock).toBe(0);
      expect(totalInv._sum.quantity).toBe(1);
      expect(totalBalance._sum.balance).toBe(450);
    }, 15_000);

    it('maintains atomic consistency on concurrent InfiniteRoadState counts, Poll votes, and Giveaway joins', async () => {
      const client = new BotClient();
      await prisma.guildConfig.create({ data: { id: 'g-conc2', name: 'ConcGuild2' } });

      // InfiniteRoadState
      await prisma.infiniteRoadState.create({
        data: { guildId: 'g-conc2', channelId: 'c-road', currentNumber: 0, highestNumber: 0 },
      });
      const roadOutcomes = await Promise.all(
        [1, 2, 3, 4, 5].map((i) =>
          processInfiniteRoadAttempt({
            guildId: 'g-conc2',
            channelId: 'c-road',
            userId: `runner-${i}`,
            content: '1',
          }),
        ),
      );
      expect(roadOutcomes.every((r) => r.kind === 'VALID' || r.kind === 'BROKEN')).toBe(true);
      const roadState = await prisma.infiniteRoadState.findUnique({ where: { guildId: 'g-conc2' } });
      expect(roadState!.highestNumber).toBe(1);

      // Poll concurrent votes
      const poll = await prisma.poll.create({
        data: {
          guildId: 'g-conc2',
          channelId: 'c-poll',
          messageId: 'm-poll',
          question: 'Q?',
          options: JSON.stringify([
            { id: '0', label: 'A' },
            { id: '1', label: 'B' },
          ]),
          votes: '{}',
          allowMultiple: false,
          anonymous: true,
          authorId: 'u0',
        },
      });
      const pollBtn = communityModule.buttons!.find((b) => b.customIdPrefix === 'poll:')!;
      await Promise.all(
        [1, 2, 3, 4, 5].map((i) =>
          pollBtn.execute(
            {
              guild: { id: 'g-conc2' },
              customId: `poll:${i % 2}`,
              user: { id: `voter-${i}` },
              message: { id: 'm-poll' },
              update: async () => undefined,
              reply: async () => undefined,
            } as never,
            client,
          ),
        ),
      );
      const finalPoll = await prisma.poll.findUnique({ where: { id: poll.id } });
      const votes = JSON.parse(finalPoll!.votes) as Record<string, string[]>;
      expect((votes['0']?.length ?? 0) + (votes['1']?.length ?? 0)).toBe(5);

      // Giveaway concurrent joins
      const gw = await prisma.giveaway.create({
        data: {
          guildId: 'g-conc2',
          channelId: 'c1',
          messageId: 'gw-m1',
          prize: 'Nitro',
          winnerCount: 1,
          hostId: 'u0',
          endsAt: new Date(Date.now() + 60_000),
          participants: '[]',
        },
      });
      const joinBtn = communityModule.buttons!.find((b) => b.customIdPrefix === 'giveaway:join')!;
      await Promise.all(
        ['u1', 'u2', 'u3', 'u4', 'u5'].map((uid) =>
          joinBtn.execute(
            {
              guild: { id: 'g-conc2' },
              message: { id: 'gw-m1' },
              user: { id: uid },
              member: { roles: { cache: new Map() } },
              reply: async () => undefined,
              update: async () => undefined,
            } as never,
            client,
          ),
        ),
      );
      const finalGw = await prisma.giveaway.findUnique({ where: { id: gw.id } });
      expect(JSON.parse(finalGw!.participants)).toHaveLength(5);
    }, 15_000);

    it('enforces /anniversaire date bounds (29-02, 31-02, 00-01, 32-12) and duration bounds (0s, 99999w)', () => {
      expect(isValidBirthdayDate(29, 2)).toBe(true);
      expect(isValidBirthdayDate(31, 2)).toBe(false);
      expect(isValidBirthdayDate(0, 1)).toBe(false);
      expect(isValidBirthdayDate(32, 12)).toBe(false);

      expect(parseDuration('0s')).toBeNull();
      expect(parseDuration('99999w')).toBeNull();
      expect(parseDuration('53w')).toBeNull();
      expect(parseDuration('52w')).toBe(52 * 604_800_000);
    });
  });
});
