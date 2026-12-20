import { parseModuleSettings, prisma } from '@bot/database';
import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Events,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Message,
  type VoiceState,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, COLORS, errorEmbed, infoEmbed, progressBar, successEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig, getOrCreateProfile } from '../../utils/guild.js';
import { levelFromTotalXp, xpForLevel } from './xp.js';

const xpCooldowns = new Map<string, number>();
const voiceSessions = new Map<string, number>();

function totalXpForLevel(targetLevel: number): number {
  let total = 0;
  for (let i = 1; i <= targetLevel; i++) {
    total += xpForLevel(i);
  }
  return total;
}

export const levelsModule: BotModule = {
  name: 'levels',
  commands: [
    {
      category: 'Niveaux',
      data: new SlashCommandBuilder()
        .setName('niveau')
        .setDescription('Afficher votre carte de niveau, XP et temps vocal')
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
        const hours = Math.floor(profile.voiceMinutes / 60);
        const mins = profile.voiceMinutes % 60;
        const vocalLabel = hours > 0 ? `${hours}h ${mins}m` : `${mins} min`;

        const embed = baseEmbed(COLORS.LEVEL)
          .setAuthor({ name: `Carte de Niveau — ${target.username}`, iconURL: target.displayAvatarURL() })
          .setThumbnail(target.displayAvatarURL({ size: 256 }))
          .addFields(
            { name: '🏆 Rang', value: `**#${rank}**`, inline: true },
            { name: '⭐ Niveau', value: `**${level}**`, inline: true },
            { name: '✨ XP Total', value: `**${profile.xp.toLocaleString('fr-FR')}**`, inline: true },
            { name: '🎙️ Temps vocal', value: `**${vocalLabel}**`, inline: true },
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
        .setDescription('Afficher le classement XP ou vocal du serveur')
        .addIntegerOption((opt) => opt.setName('page').setDescription('Numéro de page').setMinValue(1))
        .addStringOption((opt) =>
          opt
            .setName('tri')
            .setDescription('Critère de classement')
            .addChoices({ name: 'Expérience (XP)', value: 'xp' }, { name: 'Temps vocal', value: 'vocal' }),
        ),
      async execute(interaction) {
        if (!interaction.guild) return;
        const page = interaction.options.getInteger('page') ?? 1;
        const tri = (interaction.options.getString('tri') as 'xp' | 'vocal' | null) ?? 'xp';
        await sendLeaderboard(interaction, page, tri, false);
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
          flags: MessageFlags.Ephemeral,
        });
      },
    },
    {
      category: 'Niveaux',
      data: new SlashCommandBuilder()
        .setName('admin-niveaux')
        .setDescription('Administrer l’XP, les niveaux, les récompenses et le multiplicateur')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand((sub) =>
          sub
            .setName('ajouter-xp')
            .setDescription('Ajouter de l’XP à un membre')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre').setRequired(true))
            .addIntegerOption((opt) => opt.setName('montant').setDescription('XP à ajouter').setRequired(true).setMinValue(1).setMaxValue(1_000_000)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('retirer-xp')
            .setDescription('Retirer de l’XP à un membre')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre').setRequired(true))
            .addIntegerOption((opt) => opt.setName('montant').setDescription('XP à retirer').setRequired(true).setMinValue(1).setMaxValue(1_000_000)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('definir-niveau')
            .setDescription('Définir le niveau d’un membre')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre').setRequired(true))
            .addIntegerOption((opt) => opt.setName('niveau').setDescription('Niveau cible (0-500)').setRequired(true).setMinValue(0).setMaxValue(500)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('reinitialiser')
            .setDescription('Réinitialiser l’XP d’un membre ou de tout le serveur')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre (laisser vide pour tout le serveur)')),
        )
        .addSubcommand((sub) => sub.setName('recompenses').setDescription('Lister les récompenses de niveaux'))
        .addSubcommand((sub) =>
          sub
            .setName('supprimer-recompense')
            .setDescription('Supprimer un palier de récompense')
            .addIntegerOption((opt) => opt.setName('niveau').setDescription('Palier à supprimer').setRequired(true).setMinValue(1)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('salon-annonce')
            .setDescription('Définir le salon d’annonce de montée de niveau')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon d’annonce (laisser vide pour le salon du message)').addChannelTypes(ChannelType.GuildText),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('multiplicateur')
            .setDescription('Modifier le multiplicateur global d’XP')
            .addNumberOption((opt) =>
              opt.setName('valeur').setDescription('Multiplicateur (0.1 à 10.0)').setRequired(true).setMinValue(0.1).setMaxValue(10),
            ),
        ),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();
        await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);

        if (sub === 'ajouter-xp' || sub === 'retirer-xp') {
          const target = interaction.options.getUser('membre', true);
          const amount = interaction.options.getInteger('montant', true);
          const profile = await getOrCreateProfile(interaction.guild.id, target.id, target.tag);
          const newXp = sub === 'ajouter-xp' ? profile.xp + amount : Math.max(0, profile.xp - amount);
          const { level } = levelFromTotalXp(newXp);
          await prisma.userProfile.update({
            where: { id: profile.id },
            data: { xp: newXp, level },
          });
          await interaction.reply({
            embeds: [successEmbed('XP mis à jour', `**${target.tag}** possède désormais **${newXp.toLocaleString('fr-FR')} XP** (Niveau **${level}**).`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'definir-niveau') {
          const target = interaction.options.getUser('membre', true);
          const targetLevel = interaction.options.getInteger('niveau', true);
          const profile = await getOrCreateProfile(interaction.guild.id, target.id, target.tag);
          const newXp = totalXpForLevel(targetLevel);
          await prisma.userProfile.update({
            where: { id: profile.id },
            data: { xp: newXp, level: targetLevel },
          });
          await interaction.reply({
            embeds: [successEmbed('Niveau défini', `**${target.tag}** est maintenant au **niveau ${targetLevel}** (${newXp.toLocaleString('fr-FR')} XP).`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'reinitialiser') {
          const target = interaction.options.getUser('membre');
          if (target) {
            await prisma.userProfile.updateMany({
              where: { guildId: interaction.guild.id, userId: target.id },
              data: { xp: 0, level: 0, voiceMinutes: 0 },
            });
            await interaction.reply({ embeds: [successEmbed('XP réinitialisé', `L’XP de **${target.tag}** a été remis à zéro.`)], flags: MessageFlags.Ephemeral });
          } else {
            await prisma.userProfile.updateMany({
              where: { guildId: interaction.guild.id },
              data: { xp: 0, level: 0, voiceMinutes: 0 },
            });
            await interaction.reply({ embeds: [successEmbed('Classement réinitialisé', 'L’XP de tous les membres du serveur a été remis à zéro.')], flags: MessageFlags.Ephemeral });
          }
          return;
        }

        if (sub === 'recompenses') {
          const rewards = await prisma.levelRoleReward.findMany({
            where: { guildId: interaction.guild.id },
            orderBy: { level: 'asc' },
          });
          if (rewards.length === 0) {
            await interaction.reply({ embeds: [infoEmbed('Aucune récompense', 'Utilisez `/recompense-niveau` pour configurer un palier.')], flags: MessageFlags.Ephemeral });
            return;
          }
          const desc = rewards.map((r) => `• Niveau **${r.level}** → <@&${r.roleId}>`).join('\n');
          await interaction.reply({ embeds: [infoEmbed('Récompenses de niveaux', desc)], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'supprimer-recompense') {
          const level = interaction.options.getInteger('niveau', true);
          const res = await prisma.levelRoleReward.deleteMany({
            where: { guildId: interaction.guild.id, level },
          });
          if (res.count === 0) {
            await interaction.reply({ embeds: [errorEmbed('Introuvable', `Aucune récompense pour le niveau ${level}.`)], flags: MessageFlags.Ephemeral });
            return;
          }
          await interaction.reply({ embeds: [successEmbed('Récompense supprimée', `Le palier niveau **${level}** a été retiré.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'salon-annonce') {
          const channel = interaction.options.getChannel('salon');
          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: { levelUpChannelId: channel?.id ?? null },
          });
          await interaction.reply({
            embeds: [
              successEmbed(
                'Salon d’annonce mis à jour',
                channel ? `Les montées de niveau seront annoncées dans <#${channel.id}>.` : 'Les montées de niveau seront annoncées dans le salon du message.',
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'multiplicateur') {
          const val = interaction.options.getNumber('valeur', true);
          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: { levelMultiplier: val },
          });
          await interaction.reply({
            embeds: [successEmbed('Multiplicateur mis à jour', `Le multiplicateur d’XP est désormais de **×${val}**.`)],
            flags: MessageFlags.Ephemeral,
          });
        }
      },
    },
  ],
  buttons: [
    {
      customIdPrefix: 'leaderboard:',
      async execute(interaction) {
        if (!interaction.guild) return;
        const parts = interaction.customId.split(':');
        const page = Number(parts[1] ?? '1');
        const tri = (parts[2] as 'xp' | 'vocal' | undefined) ?? 'xp';
        await sendLeaderboard(interaction, page, tri, true);
      },
    },
  ],
  events: [
    {
      name: Events.MessageCreate,
      async execute(_client, message: Message) {
        if (!message.guild || message.author.bot) return;

        const config = await prisma.guildConfig.findUnique({ where: { id: message.guild.id } });
        if (config && !config.modLevels) return;

        const settings = parseModuleSettings(config?.moduleSettings).levels;
        const parentId = 'parentId' in message.channel ? message.channel.parentId : null;
        if (
          settings.ignoredChannelIds.includes(message.channelId) ||
          (parentId && settings.ignoredChannelIds.includes(parentId))
        ) {
          return;
        }
        if (message.member && settings.ignoredRoleIds.some((rid) => message.member!.roles.cache.has(rid))) {
          return;
        }

        const key = `${message.guild.id}:${message.author.id}`;
        const now = Date.now();
        if (xpCooldowns.size > 5000) {
          for (const [k, exp] of xpCooldowns.entries()) {
            if (exp <= now) xpCooldowns.delete(k);
          }
        }
        if ((xpCooldowns.get(key) ?? 0) > now) return;
        const cooldownSec = Math.max(5, config?.xpCooldownSeconds ?? 60);
        xpCooldowns.set(key, now + cooldownSec * 1000);

        const min = config?.xpPerMessageMin ?? 15;
        const max = Math.max(min, config?.xpPerMessageMax ?? 25);
        const rawGain = Math.floor(Math.random() * (max - min + 1)) + min;
        const multiplier = Math.max(0.1, config?.levelMultiplier ?? 1.0);
        const gain = Math.max(1, Math.round(rawGain * multiplier));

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

          const embed = baseEmbed(COLORS.LEVEL)
            .setTitle('🎉 Niveau supérieur !')
            .setDescription(
              `Bravo <@${message.author.id}>, tu passes au **niveau ${newLevel}** !${
                reward ? `\nTu débloques le rôle <@&${reward.roleId}> !` : ''
              }`,
            );

          if (config?.levelUpChannelId) {
            const targetCh = await message.guild.channels.fetch(config.levelUpChannelId).catch(() => null);
            if (targetCh && 'send' in targetCh && typeof targetCh.send === 'function') {
              await targetCh.send({ content: `<@${message.author.id}>`, embeds: [embed] }).catch(() => null);
              return;
            }
          }

          if (settings.announceInCurrentChannel && 'send' in message.channel) {
            await message.channel.send({ embeds: [embed] }).catch(() => null);
          }
        }
      },
    },
    {
      name: 'voiceStateUpdate',
      async execute(_client, oldState: VoiceState, newState: VoiceState) {
        const member = newState.member ?? oldState.member;
        const guild = newState.guild ?? oldState.guild;
        if (!member || !guild || member.user.bot) return;

        const key = `${guild.id}:${member.id}`;
        const joinedAt = voiceSessions.get(key);

        // Award elapsed vocal minutes if leaving or switching channels
        if (oldState.channelId && oldState.channelId !== newState.channelId && joinedAt) {
          voiceSessions.delete(key);
          const minutes = Math.floor((Date.now() - joinedAt) / 60_000);
          if (minutes > 0) {
            const config = await prisma.guildConfig.findUnique({ where: { id: guild.id } });
            if (config?.modLevels) {
              const settings = parseModuleSettings(config.moduleSettings).levels;
              const isIgnoredRole = settings.ignoredRoleIds.some((rid) => member.roles.cache.has(rid));
              const isIgnoredCh = settings.ignoredChannelIds.includes(oldState.channelId);
              if (!isIgnoredRole && !isIgnoredCh) {
                const multiplier = Math.max(0.1, config.levelMultiplier ?? 1.0);
                const xpGain = Math.max(0, Math.round(minutes * config.xpPerVoiceMinute * multiplier));
                const profile = await getOrCreateProfile(guild.id, member.id, member.user.tag);
                const newXp = profile.xp + xpGain;
                const { level: newLevel } = levelFromTotalXp(newXp);
                await prisma.userProfile.update({
                  where: { id: profile.id },
                  data: {
                    xp: newXp,
                    level: newLevel,
                    voiceMinutes: { increment: minutes },
                    username: member.user.tag,
                  },
                });
              }
            }
          }
        }

        // Start session when entering a non-AFK voice channel
        if (newState.channelId && newState.channelId !== guild.afkChannelId) {
          if (!voiceSessions.has(key) || oldState.channelId !== newState.channelId) {
            voiceSessions.set(key, Date.now());
          }
        } else if (!newState.channelId) {
          voiceSessions.delete(key);
        }
      },
    },
  ],
};

async function sendLeaderboard(interaction: any, page: number, tri: 'xp' | 'vocal', isUpdate: boolean) {
  const perPage = 10;
  const total = await prisma.userProfile.count({ where: { guildId: interaction.guild.id } });
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const safePage = Math.min(Math.max(1, page), totalPages);

  const profiles = await prisma.userProfile.findMany({
    where: { guildId: interaction.guild.id },
    orderBy: tri === 'vocal' ? { voiceMinutes: 'desc' } : { xp: 'desc' },
    skip: (safePage - 1) * perPage,
    take: perPage,
  });

  const medals = ['🥇', '🥈', '🥉'];
  const lines = profiles.map((p, idx) => {
    const rank = (safePage - 1) * perPage + idx + 1;
    const prefix = medals[rank - 1] ?? `**#${rank}**`;
    if (tri === 'vocal') {
      const h = Math.floor(p.voiceMinutes / 60);
      const m = p.voiceMinutes % 60;
      const label = h > 0 ? `${h}h ${m}m` : `${m} min`;
      return `${prefix} <@${p.userId}> — 🎙️ **${label}**`;
    }
    const lvl = levelFromTotalXp(p.xp).level;
    return `${prefix} <@${p.userId}> — Niveau **${lvl}** (\`${p.xp.toLocaleString('fr-FR')} XP\`)`;
  });

  const embed = baseEmbed(COLORS.LEVEL)
    .setTitle(`🏆 Classement ${tri === 'vocal' ? 'Vocal' : 'XP'} — ${interaction.guild.name}`)
    .setDescription(lines.length ? lines.join('\n') : 'Aucun membre classé pour le moment.')
    .setFooter({ text: `Page ${safePage} / ${totalPages} • ${total} membre(s)` });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`leaderboard:${safePage - 1}:${tri}`)
      .setLabel('◀ Précédent')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(safePage <= 1),
    new ButtonBuilder()
      .setCustomId(`leaderboard:${safePage + 1}:${tri}`)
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
