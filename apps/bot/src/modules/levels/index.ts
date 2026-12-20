import { prisma } from '@bot/database';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Message,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, COLORS, progressBar, successEmbed } from '../../utils/embeds.js';
import { getOrCreateProfile } from '../../utils/guild.js';
import { levelFromTotalXp } from './xp.js';

const xpCooldowns = new Map<string, number>();

export const levelsModule: BotModule = {
  name: 'levels',
  commands: [
    {
      category: 'Niveaux',
      data: new SlashCommandBuilder()
        .setName('niveau')
        .setDescription('Afficher votre carte de niveau et votre XP')
        .addUserOption((opt) => opt.setName('membre').setDescription('Membre à consulter')),
      async execute(interaction) {
        if (!interaction.guild) return;
        const target = interaction.options.getUser('membre') ?? interaction.user;
        const profile = await getOrCreateProfile(interaction.guild.id, target.id, target.tag);
        const { level, currentLevelXp, nextLevelXp } = levelFromTotalXp(profile.xp);

        const rank =
          (await prisma.userProfile.count({
            where: { guildId: interaction.guild.id, xp: { gt: profile.xp } },
          })) + 1;

        const bar = progressBar(currentLevelXp, nextLevelXp, 16);
        const percent = Math.round((currentLevelXp / Math.max(1, nextLevelXp)) * 100);

        const embed = baseEmbed(COLORS.LEVEL)
          .setAuthor({ name: `Carte de Niveau — ${target.username}`, iconURL: target.displayAvatarURL() })
          .setThumbnail(target.displayAvatarURL({ size: 256 }))
          .addFields(
            { name: '🏆 Rang', value: `**#${rank}**`, inline: true },
            { name: '⭐ Niveau', value: `**${level}**`, inline: true },
            { name: '✨ XP Total', value: `**${profile.xp.toLocaleString('fr-FR')}**`, inline: true },
            {
              name: `Progression vers le niveau ${level + 1} (${percent}%)`,
              value: `\`${bar}\`\n${currentLevelXp.toLocaleString('fr-FR')} / ${nextLevelXp.toLocaleString('fr-FR')} XP`,
              inline: false,
            },
          );

        await interaction.reply({ embeds: [embed] });
      },
    },
    {
      category: 'Niveaux',
      data: new SlashCommandBuilder()
        .setName('classement')
        .setDescription('Afficher le classement XP du serveur')
        .addIntegerOption((opt) => opt.setName('page').setDescription('Numéro de page').setMinValue(1)),
      async execute(interaction) {
        if (!interaction.guild) return;
        const page = interaction.options.getInteger('page') ?? 1;
        await sendLeaderboard(interaction, page, false);
      },
    },
    {
      category: 'Niveaux',
      data: new SlashCommandBuilder()
        .setName('recompense-niveau')
        .setDescription('Configurer un rôle automatique à un certain niveau')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
        .addIntegerOption((opt) => opt.setName('niveau').setDescription('Palier de niveau').setRequired(true).setMinValue(1))
        .addRoleOption((opt) => opt.setName('role').setDescription('Rôle à attribuer').setRequired(true)),
      async execute(interaction) {
        if (!interaction.guild) return;
        const level = interaction.options.getInteger('niveau', true);
        const role = interaction.options.getRole('role', true);

        await prisma.levelRoleReward.upsert({
          where: { guildId_level: { guildId: interaction.guild.id, level } },
          update: { roleId: role.id },
          create: { guildId: interaction.guild.id, level, roleId: role.id },
        });

        await interaction.reply({
          embeds: [
            successEmbed('Récompense enregistrée', `Les membres atteignant le **niveau ${level}** recevront le rôle <@&${role.id}>.`),
          ],
          ephemeral: true,
        });
      },
    },
  ],
  buttons: [
    {
      customIdPrefix: 'leaderboard:',
      async execute(interaction) {
        if (!interaction.guild) return;
        const page = Number(interaction.customId.split(':')[1] ?? '1');
        await sendLeaderboard(interaction, page, true);
      },
    },
  ],
  events: [
    {
      name: 'messageCreate',
      async execute(_client, message: Message) {
        if (!message.guild || message.author.bot) return;
        const key = `${message.guild.id}:${message.author.id}`;
        const now = Date.now();
        if ((xpCooldowns.get(key) ?? 0) > now) return;
        xpCooldowns.set(key, now + 60_000);

        const config = await prisma.guildConfig.findUnique({ where: { id: message.guild.id } });
        if (config && !config.modLevels) return;

        const min = config?.xpPerMessageMin ?? 15;
        const max = config?.xpPerMessageMax ?? 25;
        const gain = Math.floor(Math.random() * (max - min + 1)) + min;

        const profile = await getOrCreateProfile(message.guild.id, message.author.id, message.author.tag);
        const newXp = profile.xp + gain;
        const { level: newLevel } = levelFromTotalXp(newXp);

        await prisma.userProfile.update({
          where: { id: profile.id },
          data: { xp: newXp, level: newLevel, username: message.author.tag },
        });

        if (newLevel > profile.level) {
          const reward = await prisma.levelRoleReward.findUnique({
            where: { guildId_level: { guildId: message.guild.id, level: newLevel } },
          });
          if (reward && message.member) {
            await message.member.roles.add(reward.roleId).catch(() => null);
          }

          if ('send' in message.channel) {
            await message.channel
              .send({
                embeds: [
                  baseEmbed(COLORS.LEVEL)
                    .setTitle('🎉 Niveau supérieur !')
                    .setDescription(
                      `Bravo <@${message.author.id}>, tu passes au **niveau ${newLevel}** !${
                        reward ? `\nTu débloques le rôle <@&${reward.roleId}> !` : ''
                      }`,
                    ),
                ],
              })
              .catch(() => null);
          }
        }
      },
    },
  ],
};

async function sendLeaderboard(interaction: any, page: number, isUpdate: boolean) {
  const perPage = 10;
  const total = await prisma.userProfile.count({ where: { guildId: interaction.guild.id } });
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const safePage = Math.min(Math.max(1, page), totalPages);

  const profiles = await prisma.userProfile.findMany({
    where: { guildId: interaction.guild.id },
    orderBy: { xp: 'desc' },
    skip: (safePage - 1) * perPage,
    take: perPage,
  });

  const medals = ['🥇', '🥈', '🥉'];
  const lines = profiles.map((p, idx) => {
    const rank = (safePage - 1) * perPage + idx + 1;
    const prefix = medals[rank - 1] ?? `**#${rank}**`;
    const lvl = levelFromTotalXp(p.xp).level;
    return `${prefix} <@${p.userId}> — Niveau **${lvl}** (\`${p.xp.toLocaleString('fr-FR')} XP\`)`;
  });

  const embed = baseEmbed(COLORS.LEVEL)
    .setTitle(`🏆 Classement XP — ${interaction.guild.name}`)
    .setDescription(lines.length ? lines.join('\n') : 'Aucun membre classé pour le moment.')
    .setFooter({ text: `Page ${safePage} / ${totalPages} • ${total} membre(s)` });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`leaderboard:${safePage - 1}`)
      .setLabel('◀ Précédent')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(safePage <= 1),
    new ButtonBuilder()
      .setCustomId(`leaderboard:${safePage + 1}`)
      .setLabel('Suivant ▶')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(safePage >= totalPages),
  );

  if (isUpdate) {
    await interaction.update({ embeds: [embed], components: [row] });
  } else {
    await interaction.reply({ embeds: [embed], components: [row] });
  }
}
