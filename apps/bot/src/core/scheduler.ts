import { parseJsonArray, prisma } from '@bot/database';
import { ChannelType, type Client } from 'discord.js';
import { baseEmbed, COLORS, infoEmbed, successEmbed } from '../utils/embeds.js';
import { safeFetchExternalText, validateSafeExternalUrl } from '../utils/ssrf.js';

export { safeFetchExternalText, validateSafeExternalUrl };

export const SCHEDULER_INTERVAL_MS = 15_000;
const SOCIAL_POLL_INTERVAL_MS = 60_000;

// Discord API permanent error codes: Unknown Channel, Unknown Guild, Unknown Member, Unknown User, Unknown Ban, Missing Access
const PERMANENT_DISCORD_ERROR_CODES = new Set([10003, 10004, 10007, 10013, 10026, 50001]);

export function isPermanentDiscordError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'number' && PERMANENT_DISCORD_ERROR_CODES.has(code);
}

let lastSocialPollAt = 0;
let announcedBirthdaysDateKey = '';
const announcedBirthdayGuilds = new Set<string>();

let twitchTokenCache: { token: string; expiresAt: number } | null = null;

async function getTwitchAppToken(): Promise<string | null> {
  const clientId = process.env.TWITCH_CLIENT_ID?.trim();
  const clientSecret = process.env.TWITCH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;

  if (twitchTokenCache && twitchTokenCache.expiresAt > Date.now() + 60_000) {
    return twitchTokenCache.token;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'client_credentials',
    });
    const res = await fetch(`https://id.twitch.tv/oauth2/token?${params.toString()}`, {
      method: 'POST',
      redirect: 'manual',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) return null;
    twitchTokenCache = {
      token: data.access_token,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    };
    return twitchTokenCache.token;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface FeedItem {
  id: string;
  title: string;
  link: string;
}

export function extractLatestFeedItem(xml: string): FeedItem | null {
  // Support RSS <item> and Atom <entry>
  const itemMatch = /<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/i.exec(xml);
  if (!itemMatch) return null;
  const block = itemMatch[1];

  const titleMatch = /<title[^>]*>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([\s\S]*?))<\/title>/i.exec(block);
  const title = (titleMatch?.[1] ?? titleMatch?.[2] ?? 'Nouvelle publication').trim();

  const linkHrefMatch = /<link[^>]+href=["']([^"']+)["'][^>]*\/?>/i.exec(block);
  const linkTextMatch = /<link[^>]*>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([\s\S]*?))<\/link>/i.exec(block);
  const link = (linkHrefMatch?.[1] ?? linkTextMatch?.[1] ?? linkTextMatch?.[2] ?? '').trim();

  const guidMatch = /<(?:guid|id|yt:videoId)[^>]*>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([\s\S]*?))<\/(?:guid|id|yt:videoId)>/i.exec(block);
  const id = (guidMatch?.[1] ?? guidMatch?.[2] ?? link ?? title).trim();

  if (!id) return null;
  return { id, title, link };
}

export async function processDueGiveaways(client: Client, now = new Date()): Promise<void> {
  const due = await prisma.giveaway.findMany({
    where: { ended: false, endsAt: { lte: now } },
    take: 25,
  });

  for (const gw of due) {
    const claimed = await prisma.giveaway.updateMany({
      where: { id: gw.id, ended: false },
      data: { ended: true },
    });
    if (claimed.count !== 1) continue;

    try {
      const channel = await client.channels.fetch(gw.channelId);
      if (!channel || channel.type !== ChannelType.GuildText) continue;

      const participants = parseJsonArray<string>(gw.participants);
      if (participants.length === 0) {
        await channel.send({
          embeds: [infoEmbed(`Concours terminé : ${gw.prize}`, 'Personne n’a participé 😔')],
        });
        continue;
      }

      const shuffled = [...participants].sort(() => Math.random() - 0.5);
      const winners = shuffled.slice(0, Math.min(gw.winnerCount, shuffled.length));
      await channel.send({
        content: winners.map((w) => `<@${w}>`).join(', '),
        embeds: [
          successEmbed(
            `Concours terminé : ${gw.prize}`,
            `🎉 Félicitations à ${winners.map((w) => `<@${w}>`).join(', ')} !\nMerci aux **${participants.length}** participants.`,
          ),
        ],
      });
    } catch (err) {
      if (isPermanentDiscordError(err)) {
        console.warn(`[Scheduler] Giveaway ${gw.id} salon/serveur inaccessible:`, (err as Error).message);
      } else {
        console.error(`[Scheduler] Erreur Giveaway ${gw.id}:`, err);
      }
    }
  }
}

export async function processDueTempSanctions(client: Client, now = new Date()): Promise<void> {
  const due = await prisma.tempSanction.findMany({
    where: { completed: false, expiresAt: { lte: now } },
    take: 25,
  });

  for (const sanction of due) {
    const claimed = await prisma.tempSanction.updateMany({
      where: { id: sanction.id, completed: false },
      data: { completed: true },
    });
    if (claimed.count !== 1) continue;

    try {
      const guild = await client.guilds.fetch(sanction.guildId);
      if (sanction.type === 'BAN') {
        await guild.members.unban(sanction.userId, 'Fin du bannissement temporaire');
      } else if (sanction.type === 'ROLE' && sanction.roleId) {
        const member = await guild.members.fetch(sanction.userId);
        await member.roles.remove(sanction.roleId, 'Fin du rôle temporaire');
      }
    } catch (err) {
      if (isPermanentDiscordError(err)) {
        console.warn(`[Scheduler] TempSanction ${sanction.id} ignorée (cible/serveur absent):`, (err as Error).message);
      } else {
        console.error(`[Scheduler] Erreur TempSanction ${sanction.id}:`, err);
      }
    }
  }
}

export async function processDueReminders(client: Client, now = new Date()): Promise<void> {
  const due = await prisma.reminder.findMany({
    where: { completed: false, triggerAt: { lte: now } },
    take: 25,
  });

  for (const rem of due) {
    const claimed = await prisma.reminder.updateMany({
      where: { id: rem.id, completed: false },
      data: { completed: true },
    });
    if (claimed.count !== 1) continue;

    const embed = baseEmbed(COLORS.PRIMARY)
      .setTitle('⏰ Rappel programmé')
      .setDescription(rem.message);

    try {
      if (rem.deliverInDm || !rem.channelId) {
        const user = await client.users.fetch(rem.userId);
        await user.send({ embeds: [embed] });
      } else {
        const channel = await client.channels.fetch(rem.channelId);
        if (channel && 'send' in channel && typeof channel.send === 'function') {
          await channel.send({ content: `<@${rem.userId}>`, embeds: [embed] });
        }
      }
    } catch (err) {
      if (isPermanentDiscordError(err)) {
        console.warn(`[Scheduler] Reminder ${rem.id} impossible à livrer:`, (err as Error).message);
      } else if (!rem.deliverInDm && rem.channelId) {
        // Fallback DM if channel failed non-permanently
        try {
          const user = await client.users.fetch(rem.userId);
          await user.send({ embeds: [embed] });
        } catch {
          console.warn(`[Scheduler] Reminder ${rem.id} échec fallback DM.`);
        }
      } else {
        console.error(`[Scheduler] Erreur Reminder ${rem.id}:`, err);
      }
    }
  }
}

export async function processDuePolls(client: Client, now = new Date()): Promise<void> {
  const due = await prisma.poll.findMany({
    where: { ended: false, endsAt: { not: null, lte: now } },
    take: 25,
  });

  for (const poll of due) {
    const claimed = await prisma.poll.updateMany({
      where: { id: poll.id, ended: false },
      data: { ended: true },
    });
    if (claimed.count !== 1) continue;

    try {
      const channel = await client.channels.fetch(poll.channelId);
      if (!channel || channel.type !== ChannelType.GuildText) continue;

      const options = parseJsonArray<{ id: string; label: string }>(poll.options);
      let votes: Record<string, string[]> = {};
      try {
        votes = JSON.parse(poll.votes) as Record<string, string[]>;
      } catch {
        votes = {};
      }
      const totalVotes = Object.values(votes).reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0);
      const summary = options
        .map((opt, idx) => {
          const count = Array.isArray(votes[opt.id]) ? votes[opt.id].length : 0;
          const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
          return `**${idx + 1}.** ${opt.label} — **${count}** vote(s) (${pct}%)`;
        })
        .join('\n');

      const msg = await channel.messages.fetch(poll.messageId).catch(() => null);
      const resultEmbed = baseEmbed(COLORS.SUCCESS)
        .setTitle(`📊 Sondage terminé : ${poll.question}`)
        .setDescription(summary || 'Aucun vote enregistré.')
        .setFooter({ text: `Total : ${totalVotes} vote(s)` });

      if (msg) {
        await msg.edit({ embeds: [resultEmbed], components: [] }).catch(() => null);
      } else {
        await channel.send({ embeds: [resultEmbed] });
      }
    } catch (err) {
      if (isPermanentDiscordError(err)) {
        console.warn(`[Scheduler] Poll ${poll.id} inaccessible:`, (err as Error).message);
      } else {
        console.error(`[Scheduler] Erreur Poll ${poll.id}:`, err);
      }
    }
  }
}

export async function processDueRecurringMessages(client: Client, now = new Date()): Promise<void> {
  const due = await prisma.recurringMessage.findMany({
    where: { enabled: true, nextRunAt: { lte: now } },
    take: 25,
  });

  for (const rec of due) {
    const nextRun = new Date(now.getTime() + Math.max(1, rec.intervalMinutes) * 60_000);
    const claimed = await prisma.recurringMessage.updateMany({
      where: { id: rec.id, enabled: true, nextRunAt: rec.nextRunAt },
      data: { lastSentAt: now, nextRunAt: nextRun },
    });
    if (claimed.count !== 1) continue;

    try {
      const cfg = await prisma.guildConfig.findUnique({ where: { id: rec.guildId } });
      if (cfg && !cfg.modCommunication) continue;

      const channel = await client.channels.fetch(rec.channelId);
      if (!channel || !('send' in channel) || typeof channel.send !== 'function') continue;

      if (rec.embedTitle) {
        const color =
          rec.embedColor && /^#?[0-9a-fA-F]{6}$/.test(rec.embedColor)
            ? parseInt(rec.embedColor.replace('#', ''), 16)
            : COLORS.PRIMARY;
        await channel.send({
          embeds: [baseEmbed(color).setTitle(rec.embedTitle).setDescription(rec.content)],
        });
      } else {
        await channel.send({ content: rec.content });
      }
    } catch (err) {
      if (isPermanentDiscordError(err)) {
        console.warn(`[Scheduler] RecurringMessage ${rec.id} désactivé (erreur permanente):`, (err as Error).message);
        await prisma.recurringMessage.update({ where: { id: rec.id }, data: { enabled: false } }).catch(() => null);
      } else {
        console.error(`[Scheduler] Erreur RecurringMessage ${rec.id}:`, err);
      }
    }
  }
}

export async function processDueSecureRoleSessions(client: Client, now = new Date()): Promise<void> {
  const due = await prisma.secureRoleSession.findMany({
    where: { active: true, expiresAt: { not: null, lte: now } },
    take: 25,
  });

  for (const session of due) {
    const claimed = await prisma.secureRoleSession.updateMany({
      where: { id: session.id, active: true },
      data: { active: false, expiresAt: null },
    });
    if (claimed.count !== 1) continue;

    try {
      const guild = await client.guilds.fetch(session.guildId);
      const member = await guild.members.fetch(session.userId);
      await member.roles.remove(session.elevatedRoleId, 'Expiration du rôle sécurisé').catch(() => null);
      if (session.visualRoleId) {
        await member.roles.add(session.visualRoleId, 'Restauration rôle visuel').catch(() => null);
      }
    } catch (err) {
      if (isPermanentDiscordError(err)) {
        console.warn(`[Scheduler] SecureRoleSession ${session.id} membre/serveur absent.`);
      } else {
        console.error(`[Scheduler] Erreur SecureRoleSession ${session.id}:`, err);
      }
    }
  }
}

export async function processSocialNotifications(client: Client): Promise<void> {
  const subs = await prisma.socialNotification.findMany({
    where: { enabled: true },
    take: 30,
  });

  for (const sub of subs) {
    try {
      const cfg = await prisma.guildConfig.findUnique({ where: { id: sub.guildId } });
      if (cfg && !cfg.modCommunication) continue;

      let latest: FeedItem | null = null;

      if (sub.platform === 'RSS') {
        const res = await safeFetchExternalText(sub.handle);
        if (res.ok) latest = extractLatestFeedItem(res.text);
      } else if (sub.platform === 'YOUTUBE') {
        const feedUrl = sub.handle.startsWith('https://')
          ? sub.handle
          : `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(sub.handle)}`;
        const res = await safeFetchExternalText(feedUrl);
        if (res.ok) latest = extractLatestFeedItem(res.text);
      } else if (sub.platform === 'TWITCH') {
        const token = await getTwitchAppToken();
        const clientId = process.env.TWITCH_CLIENT_ID?.trim();
        if (token && clientId) {
          const url = `https://api.twitch.tv/helix/streams?user_login=${encodeURIComponent(sub.handle.toLowerCase())}`;
          const res = await safeFetchExternalText(url, {
            headers: {
              'Client-ID': clientId,
              Authorization: `Bearer ${token}`,
            },
          });
          if (res.ok) {
            const parsed = JSON.parse(res.text) as {
              data?: Array<{ id: string; user_name: string; title: string; game_name: string }>;
            };
            const stream = parsed.data?.[0];
            if (stream) {
              latest = {
                id: stream.id,
                title: `${stream.user_name} est en live : ${stream.title}`,
                link: `https://www.twitch.tv/${encodeURIComponent(sub.handle.toLowerCase())}`,
              };
            }
          }
        }
      }

      if (!latest || latest.id === sub.lastItemId) continue;

      await prisma.socialNotification.update({
        where: { id: sub.id },
        data: { lastItemId: latest.id },
      });

      // Avoid spamming old items on very first seed if lastItemId was null
      if (!sub.lastItemId) continue;

      const channel = await client.channels.fetch(sub.channelId);
      if (!channel || !('send' in channel) || typeof channel.send !== 'function') continue;

      const content = sub.messageTemplate
        .replaceAll('{titre}', latest.title)
        .replaceAll('{lien}', latest.link)
        .replaceAll('{handle}', sub.handle);
      const ping = sub.pingRoleId ? `<@&${sub.pingRoleId}> ` : '';

      await channel.send({
        content: `${ping}${content}`.trim(),
      });
    } catch (err) {
      if (isPermanentDiscordError(err)) {
        console.warn(`[Scheduler] SocialNotification ${sub.id} désactivée (erreur permanente):`, (err as Error).message);
        await prisma.socialNotification.update({ where: { id: sub.id }, data: { enabled: false } }).catch(() => null);
      } else {
        console.error(`[Scheduler] Erreur SocialNotification ${sub.id}:`, err);
      }
    }
  }
}

export async function processDailyBirthdays(client: Client, now = new Date()): Promise<void> {
  const day = String(now.getDate()).padStart(2, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const yearDayKey = `${now.getFullYear()}-${month}-${day}`;
  const birthdayKey = `${day}-${month}`;

  if (announcedBirthdaysDateKey !== yearDayKey) {
    announcedBirthdaysDateKey = yearDayKey;
    announcedBirthdayGuilds.clear();
  }

  const guilds = await prisma.guildConfig.findMany({
    where: {
      botInstalled: true,
      modBirthdays: true,
      birthdayChannelId: { not: null },
    },
  });

  for (const cfg of guilds) {
    if (!cfg.birthdayChannelId || announcedBirthdayGuilds.has(cfg.id)) continue;
    announcedBirthdayGuilds.add(cfg.id);

    const profiles = await prisma.userProfile.findMany({
      where: { guildId: cfg.id, birthday: birthdayKey },
    });
    if (profiles.length === 0) continue;

    try {
      const channel = await client.channels.fetch(cfg.birthdayChannelId);
      if (!channel || !('send' in channel) || typeof channel.send !== 'function') continue;

      const mentions = profiles.map((p) => `<@${p.userId}>`).join(', ');
      await channel.send({
        content: mentions,
        embeds: [
          baseEmbed(COLORS.PRIMARY)
            .setTitle('🎂 Joyeux anniversaire !')
            .setDescription(`Toute la communauté souhaite un merveilleux anniversaire à ${mentions} ! 🎉`),
        ],
      });
    } catch (err) {
      if (isPermanentDiscordError(err)) {
        console.warn(`[Scheduler] Anniversaires salon inaccessible pour ${cfg.id}:`, (err as Error).message);
      } else {
        console.error(`[Scheduler] Erreur anniversaires ${cfg.id}:`, err);
      }
    }
  }
}

export async function runSchedulerTick(client: Client, options?: { forceSocial?: boolean }): Promise<void> {
  const now = new Date();
  await processDueGiveaways(client, now);
  await processDueTempSanctions(client, now);
  await processDueReminders(client, now);
  await processDuePolls(client, now);
  await processDueRecurringMessages(client, now);
  await processDueSecureRoleSessions(client, now);
  await processDailyBirthdays(client, now);

  if (options?.forceSocial || Date.now() - lastSocialPollAt >= SOCIAL_POLL_INTERVAL_MS) {
    lastSocialPollAt = Date.now();
    await processSocialNotifications(client);
  }
}

export function startScheduler(client: Client): NodeJS.Timeout {
  let running = false;

  const executeTick = async (forceSocial = false) => {
    if (running) return;
    running = true;
    try {
      await runSchedulerTick(client, { forceSocial });
    } catch (err) {
      console.error('[Scheduler] Erreur tick:', err);
    } finally {
      running = false;
    }
  };

  // Immediate catch-up tick on startup
  void executeTick(true);

  const timer = setInterval(() => {
    void executeTick(false);
  }, SCHEDULER_INTERVAL_MS);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }
  return timer;
}
