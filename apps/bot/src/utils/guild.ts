import { prisma } from '@bot/database';

export async function getOrCreateGuildConfig(guildId: string, name?: string | null, icon?: string | null) {
  return prisma.guildConfig.upsert({
    where: { id: guildId },
    update: {
      ...(name ? { name } : {}),
      ...(icon !== undefined ? { icon } : {}),
    },
    create: {
      id: guildId,
      name: name ?? null,
      icon: icon ?? null,
    },
  });
}

export async function getOrCreateProfile(guildId: string, userId: string, username?: string | null) {
  return prisma.userProfile.upsert({
    where: { guildId_userId: { guildId, userId } },
    update: username ? { username } : {},
    create: {
      guildId,
      userId,
      username: username ?? null,
    },
  });
}
