import { parseJsonArray, prisma } from '@bot/database';
import { ChannelType, type GuildMember } from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, COLORS } from '../../utils/embeds.js';

function formatTemplate(template: string, member: GuildMember): string {
  return template
    .replaceAll('{membre}', member.user.username)
    .replaceAll('{mention}', `<@${member.id}>`)
    .replaceAll('{serveur}', member.guild.name)
    .replaceAll('{compteur}', String(member.guild.memberCount));
}

export const welcomeModule: BotModule = {
  name: 'welcome',
  events: [
    {
      name: 'guildMemberAdd',
      async execute(_client, member: GuildMember) {
        const config = await prisma.guildConfig.findUnique({ where: { id: member.guild.id } });
        if (!config || !config.modWelcome) return;

        // Auto-rôles
        const autoRoles = parseJsonArray<string>(config.autoRoleIds);
        for (const roleId of autoRoles) {
          await member.roles.add(roleId).catch(() => null);
        }

        if (!config.welcomeChannelId) return;
        const channel = await member.guild.channels.fetch(config.welcomeChannelId).catch(() => null);
        if (!channel || channel.type !== ChannelType.GuildText) return;

        const description = formatTemplate(config.welcomeMessage, member);
        await channel.send({
          content: `<@${member.id}>`,
          embeds: [
            baseEmbed(COLORS.SUCCESS)
              .setTitle(`👋 Bienvenue sur ${member.guild.name} !`)
              .setDescription(description)
              .setThumbnail(member.user.displayAvatarURL({ size: 256 })),
          ],
        });
      },
    },
    {
      name: 'guildMemberRemove',
      async execute(_client, member: GuildMember) {
        const config = await prisma.guildConfig.findUnique({ where: { id: member.guild.id } });
        if (!config || !config.modWelcome || !config.goodbyeChannelId) return;

        const channel = await member.guild.channels.fetch(config.goodbyeChannelId).catch(() => null);
        if (!channel || channel.type !== ChannelType.GuildText) return;

        const description = formatTemplate(config.goodbyeMessage, member);
        await channel.send({
          embeds: [
            baseEmbed(COLORS.DARK)
              .setTitle('🚪 Un membre nous a quittés')
              .setDescription(description)
              .setThumbnail(member.user.displayAvatarURL({ size: 256 })),
          ],
        });
      },
    },
  ],
};
