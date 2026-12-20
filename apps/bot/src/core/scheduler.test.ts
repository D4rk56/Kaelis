import fs from 'node:fs';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => {
  const os = require('node:os');
  const fs = require('node:fs');
  const path = require('node:path');
  const { execFileSync } = require('node:child_process');
  const tmpDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaelis-bot-scheduler-'));
  const dbFile = path.join(tmpDbDir, 'scheduler.db');
  const repoRoot = path.resolve(__dirname, '../../../..');
  const dbUrl = `file:${dbFile.replace(/\\/g, '/')}`;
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
import { ChannelType } from 'discord.js';
import {
  extractLatestFeedItem,
  isPermanentDiscordError,
  processDueGiveaways,
  processDueRecurringMessages,
  processDueReminders,
  processDueTempSanctions,
  runSchedulerTick,
} from './scheduler.js';

afterAll(async () => {
  await prisma.$disconnect();
  fs.rmSync(hoisted.tmpDbDir, { recursive: true, force: true });
});

describe('core/scheduler helpers', () => {
  it('identifies permanent Discord API error codes', () => {
    expect(isPermanentDiscordError({ code: 10003 })).toBe(true); // Unknown Channel
    expect(isPermanentDiscordError({ code: 10004 })).toBe(true); // Unknown Guild
    expect(isPermanentDiscordError({ code: 10013 })).toBe(true); // Unknown User
    expect(isPermanentDiscordError({ code: 50001 })).toBe(true); // Missing Access
    expect(isPermanentDiscordError({ code: 50013 })).toBe(false);
    expect(isPermanentDiscordError(new Error('network timeout'))).toBe(false);
  });

  it('extracts latest RSS <item> and Atom <entry> items safely', () => {
    const rss = `
      <rss><channel>
        <item>
          <title><![CDATA[Mise à jour Kaelis]]></title>
          <link>https://example.com/post-1</link>
          <guid>post-1</guid>
        </item>
      </channel></rss>
    `;
    expect(extractLatestFeedItem(rss)).toEqual({
      id: 'post-1',
      title: 'Mise à jour Kaelis',
      link: 'https://example.com/post-1',
    });

    const atom = `
      <feed>
        <entry>
          <yt:videoId>vid123</yt:videoId>
          <title>Nouvelle vidéo</title>
          <link rel="alternate" href="https://www.youtube.com/watch?v=vid123"/>
        </entry>
      </feed>
    `;
    expect(extractLatestFeedItem(atom)).toEqual({
      id: 'vid123',
      title: 'Nouvelle vidéo',
      link: 'https://www.youtube.com/watch?v=vid123',
    });
  });
});

describe('core/scheduler catch-up, atomic claims & permanent error disabling', () => {
  beforeEach(async () => {
    await configureSqlitePragmas(prisma);
    await prisma.reminder.deleteMany();
    await prisma.tempSanction.deleteMany();
    await prisma.giveaway.deleteMany();
    await prisma.poll.deleteMany();
    await prisma.recurringMessage.deleteMany();
    await prisma.secureRoleSession.deleteMany();
    await prisma.guildConfig.deleteMany();
  });

  it('executes overdue jobs on catch-up tick (Reminder, TempSanction, Giveaway, RecurringMessage, SecureRoleSession)', async () => {
    const past = new Date(Date.now() - 60_000);
    await prisma.guildConfig.create({
      data: { id: 'g-sched', name: 'SchedGuild', botInstalled: true, modCommunication: true },
    });

    const rem = await prisma.reminder.create({
      data: { guildId: 'g-sched', userId: 'u-rem', channelId: 'c-rem', message: 'Ping overdue', triggerAt: past },
    });
    const banSanction = await prisma.tempSanction.create({
      data: { guildId: 'g-sched', userId: 'u-ban', type: 'BAN', expiresAt: past },
    });
    const gw = await prisma.giveaway.create({
      data: {
        guildId: 'g-sched',
        channelId: 'c-gw',
        messageId: 'm-gw',
        prize: 'Nitro',
        winnerCount: 1,
        hostId: 'u-host',
        endsAt: past,
        participants: JSON.stringify(['u1']),
      },
    });
    const rec = await prisma.recurringMessage.create({
      data: {
        guildId: 'g-sched',
        channelId: 'c-rec',
        name: 'Annonce',
        content: 'Bonjour tout le monde',
        intervalMinutes: 30,
        nextRunAt: past,
      },
    });
    const sec = await prisma.secureRoleSession.create({
      data: {
        guildId: 'g-sched',
        userId: 'u-sec',
        elevatedRoleId: 'r-admin',
        visualRoleId: 'r-vis',
        active: true,
        expiresAt: past,
      },
    });

    const channelSends: Array<{ channelId: string; payload: unknown }> = [];
    const unbans: string[] = [];
    const roleAdds: string[] = [];
    const roleRemoves: string[] = [];

    const mockClient = {
      channels: {
        fetch: vi.fn(async (channelId: string) => ({
          id: channelId,
          type: ChannelType.GuildText,
          send: vi.fn(async (payload: unknown) => {
            channelSends.push({ channelId, payload });
          }),
          messages: { fetch: vi.fn().mockResolvedValue(null) },
        })),
      },
      guilds: {
        fetch: vi.fn(async () => ({
          members: {
            unban: vi.fn(async (uid: string) => {
              unbans.push(uid);
            }),
            fetch: vi.fn(async () => ({
              roles: {
                remove: vi.fn(async (rid: string) => {
                  roleRemoves.push(rid);
                }),
                add: vi.fn(async (rid: string) => {
                  roleAdds.push(rid);
                }),
              },
            })),
          },
        })),
      },
      users: { fetch: vi.fn() },
    };

    await runSchedulerTick(mockClient as never, { forceSocial: false });

    expect(channelSends.some((s) => s.channelId === 'c-rem')).toBe(true);
    expect(channelSends.some((s) => s.channelId === 'c-gw')).toBe(true);
    expect(channelSends.some((s) => s.channelId === 'c-rec')).toBe(true);
    expect(unbans).toEqual(['u-ban']);
    expect(roleRemoves).toEqual(['r-admin']);
    expect(roleAdds).toEqual(['r-vis']);

    expect((await prisma.reminder.findUnique({ where: { id: rem.id } }))?.completed).toBe(true);
    expect((await prisma.tempSanction.findUnique({ where: { id: banSanction.id } }))?.completed).toBe(true);
    expect((await prisma.giveaway.findUnique({ where: { id: gw.id } }))?.ended).toBe(true);
    expect((await prisma.secureRoleSession.findUnique({ where: { id: sec.id } }))?.active).toBe(false);

    const updatedRec = await prisma.recurringMessage.findUnique({ where: { id: rec.id } });
    expect(updatedRec?.enabled).toBe(true);
    expect(updatedRec!.nextRunAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('guarantees atomic claim idempotency across concurrent ticks', async () => {
    const past = new Date(Date.now() - 10_000);
    await prisma.reminder.create({
      data: { userId: 'u-atomic', deliverInDm: true, message: 'Unique', triggerAt: past },
    });
    await prisma.tempSanction.create({
      data: { guildId: 'g-atomic', userId: 'u-ban-atomic', type: 'BAN', expiresAt: past },
    });
    await prisma.giveaway.create({
      data: {
        guildId: 'g-atomic',
        channelId: 'c-gw-atomic',
        messageId: 'm-gw-atomic',
        prize: 'Prize',
        winnerCount: 1,
        hostId: 'u0',
        endsAt: past,
        participants: JSON.stringify(['u1']),
      },
    });

    const dmSend = vi.fn().mockResolvedValue(undefined);
    const unbanFn = vi.fn().mockResolvedValue(undefined);
    const gwSend = vi.fn().mockResolvedValue(undefined);

    const mockClient = {
      users: { fetch: vi.fn(async () => ({ send: dmSend })) },
      guilds: { fetch: vi.fn(async () => ({ members: { unban: unbanFn } })) },
      channels: {
        fetch: vi.fn(async () => ({ type: ChannelType.GuildText, send: gwSend })),
      },
    };

    // Run 4 concurrent calls of each processor
    await Promise.all([
      processDueReminders(mockClient as never),
      processDueReminders(mockClient as never),
      processDueReminders(mockClient as never),
      processDueReminders(mockClient as never),
      processDueTempSanctions(mockClient as never),
      processDueTempSanctions(mockClient as never),
      processDueTempSanctions(mockClient as never),
      processDueTempSanctions(mockClient as never),
      processDueGiveaways(mockClient as never),
      processDueGiveaways(mockClient as never),
      processDueGiveaways(mockClient as never),
      processDueGiveaways(mockClient as never),
    ]);

    expect(dmSend).toHaveBeenCalledTimes(1);
    expect(unbanFn).toHaveBeenCalledTimes(1);
    expect(gwSend).toHaveBeenCalledTimes(1);
  });

  it('disables recurring jobs and leaves one-shot jobs completed on permanent Discord errors (10003/50001)', async () => {
    const past = new Date(Date.now() - 10_000);
    await prisma.guildConfig.create({
      data: { id: 'g-err', name: 'ErrGuild', botInstalled: true, modCommunication: true },
    });

    const rec = await prisma.recurringMessage.create({
      data: {
        guildId: 'g-err',
        channelId: 'c-missing',
        name: 'DeadChannel',
        content: 'Test',
        intervalMinutes: 15,
        nextRunAt: past,
      },
    });
    const rem = await prisma.reminder.create({
      data: { guildId: 'g-err', userId: 'u-missing', channelId: 'c-missing', message: 'Test', triggerAt: past },
    });

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const mockClient = {
      channels: {
        fetch: vi.fn(async () => {
          throw Object.assign(new Error('Unknown Channel'), { code: 10003 });
        }),
      },
      users: {
        fetch: vi.fn(async () => {
          throw Object.assign(new Error('Missing Access'), { code: 50001 });
        }),
      },
    };

    await processDueRecurringMessages(mockClient as never);
    await processDueReminders(mockClient as never);

    const updatedRec = await prisma.recurringMessage.findUnique({ where: { id: rec.id } });
    const updatedRem = await prisma.reminder.findUnique({ where: { id: rem.id } });
    expect(updatedRec?.enabled).toBe(false);
    expect(updatedRem?.completed).toBe(true);

    // Subsequent tick does not retry disabled/completed jobs
    vi.mocked(mockClient.channels.fetch).mockClear();
    await processDueRecurringMessages(mockClient as never);
    await processDueReminders(mockClient as never);
    expect(mockClient.channels.fetch).not.toHaveBeenCalled();

    warnSpy.mockRestore();
  });
});
