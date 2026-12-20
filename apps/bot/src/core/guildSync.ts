import {
  prisma,
  type CachedChannelInfo,
  type CachedRoleInfo,
} from '@bot/database';
import { Events, type Client, type Guild } from 'discord.js';

export function serializeGuildRoles(guild: Guild): CachedRoleInfo[] {
  return [...guild.roles.cache.values()]
    .filter((role) => role.id !== guild.id)
    .sort((a, b) => b.position - a.position)
    .map((role) => ({
      id: role.id,
      name: role.name,
      color: role.colors.primaryColor,
      position: role.position,
      managed: role.managed,
    }));
}

export function serializeGuildChannels(guild: Guild): CachedChannelInfo[] {
  return [...guild.channels.cache.values()]
    .filter((ch) => !ch.isThread())
    .sort((a, b) => {
      const posA = 'position' in a && typeof a.position === 'number' ? a.position : 0;
      const posB = 'position' in b && typeof b.position === 'number' ? b.position : 0;
      return posA - posB;
    })
    .map((ch) => ({
      id: ch.id,
      name: ch.name,
      type: ch.type,
      parentId: 'parentId' in ch ? (ch.parentId ?? null) : null,
      position: 'position' in ch && typeof ch.position === 'number' ? ch.position : 0,
    }));
}

export async function syncGuildMetadata(guild: Guild): Promise<void> {
  const rolesJson = JSON.stringify(serializeGuildRoles(guild));
  const channelsJson = JSON.stringify(serializeGuildChannels(guild));
  const icon = guild.icon ?? null;

  await prisma.guildConfig.upsert({
    where: { id: guild.id },
    update: {
      name: guild.name,
      icon,
      botInstalled: true,
      cachedRoles: rolesJson,
      cachedChannels: channelsJson,
    },
    create: {
      id: guild.id,
      name: guild.name,
      icon,
      botInstalled: true,
      cachedRoles: rolesJson,
      cachedChannels: channelsJson,
    },
  });
}

export async function markGuildUninstalled(guildId: string): Promise<void> {
  await prisma.guildConfig
    .updateMany({
      where: { id: guildId },
      data: { botInstalled: false },
    })
    .catch(() => null);
}

export async function syncGuildRolesCache(guild: Guild): Promise<void> {
  await prisma.guildConfig
    .updateMany({
      where: { id: guild.id },
      data: { cachedRoles: JSON.stringify(serializeGuildRoles(guild)) },
    })
    .catch(() => null);
}

export async function syncGuildChannelsCache(guild: Guild): Promise<void> {
  await prisma.guildConfig
    .updateMany({
      where: { id: guild.id },
      data: { cachedChannels: JSON.stringify(serializeGuildChannels(guild)) },
    })
    .catch(() => null);
}

export async function reconcileGuildsOnReady(client: Client): Promise<void> {
  const presentIds = [...client.guilds.cache.keys()];

  if (presentIds.length > 0) {
    await prisma.guildConfig.updateMany({
      where: { id: { notIn: presentIds }, botInstalled: true },
      data: { botInstalled: false },
    });
  } else {
    await prisma.guildConfig.updateMany({
      where: { botInstalled: true },
      data: { botInstalled: false },
    });
  }

  for (const guild of client.guilds.cache.values()) {
    await syncGuildMetadata(guild).catch((err) => {
      console.error(`[GuildSync] Erreur sync serveur ${guild.id}:`, err);
    });
  }
}

export function registerGuildSync(client: Client): void {
  client.on(Events.GuildCreate, (guild) => {
    void syncGuildMetadata(guild).catch((err) => {
      console.error(`[GuildSync] Erreur GuildCreate ${guild.id}:`, err);
    });
  });

  client.on(Events.GuildDelete, (guild) => {
    if (guild.available === false) return;
    void markGuildUninstalled(guild.id);
  });

  client.on(Events.GuildRoleCreate, (role) => {
    void syncGuildRolesCache(role.guild);
  });
  client.on(Events.GuildRoleUpdate, (_oldRole, newRole) => {
    void syncGuildRolesCache(newRole.guild);
  });
  client.on(Events.GuildRoleDelete, (role) => {
    void syncGuildRolesCache(role.guild);
  });

  client.on(Events.ChannelCreate, (channel) => {
    if ('guild' in channel && channel.guild) {
      void syncGuildChannelsCache(channel.guild);
    }
  });
  client.on(Events.ChannelUpdate, (_oldCh, newCh) => {
    if ('guild' in newCh && newCh.guild) {
      void syncGuildChannelsCache(newCh.guild);
    }
  });
  client.on(Events.ChannelDelete, (channel) => {
    if ('guild' in channel && channel.guild) {
      void syncGuildChannelsCache(channel.guild);
    }
  });
}
