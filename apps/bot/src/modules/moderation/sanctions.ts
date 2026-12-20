import { prisma } from '@bot/database';
import {
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type TextChannel,
} from 'discord.js';
import type { SlashCommand } from '../../core/BotClient.js';
import { errorEmbed, modEmbed, successEmbed, warningEmbed } from '../../utils/embeds.js';
import { logModerationAction } from '../../utils/logger.js';

export const moderationCommands: SlashCommand[] = [
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('ban')
      .setDescription('Bannir un membre du serveur')
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
      .addUserOption((opt) => opt.setName('membre').setDescription('Membre à bannir').setRequired(true))
      .addStringOption((opt) => opt.setName('raison').setDescription('Raison du bannissement'))
      .addIntegerOption((opt) =>
        opt
          .setName('jours_messages')
          .setDescription('Jours de messages à supprimer (0-7)')
          .setMinValue(0)
          .setMaxValue(7),
      ),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('membre', true);
      const reason = interaction.options.getString('raison') ?? 'Aucune raison fournie';
      const deleteDays = interaction.options.getInteger('jours_messages') ?? 0;

      const member = await interaction.guild.members.fetch(target.id).catch(() => null);
      if (member && !member.bannable) {
        await interaction.reply({ embeds: [errorEmbed('Action impossible', 'Je ne peux pas bannir ce membre (rôle trop élevé).')], ephemeral: true });
        return;
      }

      await interaction.guild.members.ban(target.id, {
        reason: `${interaction.user.tag} : ${reason}`,
        deleteMessageSeconds: deleteDays * 86400,
      });

      await logModerationAction({
        guild: interaction.guild,
        action: 'BAN',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        targetId: target.id,
        targetTag: target.tag,
        channelId: interaction.channelId,
        reason,
      });

      await interaction.reply({
        embeds: [modEmbed('Membre banni', `**${target.tag}** a été banni.\n**Raison :** ${reason}`)],
      });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('deban')
      .setDescription('Débannir un utilisateur via son identifiant Discord')
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
      .addStringOption((opt) => opt.setName('utilisateur_id').setDescription('ID Discord de l’utilisateur').setRequired(true))
      .addStringOption((opt) => opt.setName('raison').setDescription('Raison du débannissement')),
    async execute(interaction) {
      if (!interaction.guild) return;
      const userId = interaction.options.getString('utilisateur_id', true).trim();
      const reason = interaction.options.getString('raison') ?? 'Aucune raison fournie';

      try {
        const user = await interaction.guild.members.unban(userId, `${interaction.user.tag} : ${reason}`);
        await logModerationAction({
          guild: interaction.guild,
          action: 'UNBAN',
          moderatorId: interaction.user.id,
          moderatorTag: interaction.user.tag,
          targetId: userId,
          targetTag: user?.tag ?? userId,
          channelId: interaction.channelId,
          reason,
        });
        await interaction.reply({
          embeds: [successEmbed('Utilisateur débanni', `L'utilisateur \`${user?.tag ?? userId}\` a été débanni.\n**Raison :** ${reason}`)],
        });
      } catch {
        await interaction.reply({
          embeds: [errorEmbed('Débannissement impossible', 'Cet identifiant est introuvable dans la liste des bans.')],
          ephemeral: true,
        });
      }
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('expulser')
      .setDescription('Expulser un membre du serveur')
      .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
      .addUserOption((opt) => opt.setName('membre').setDescription('Membre à expulser').setRequired(true))
      .addStringOption((opt) => opt.setName('raison').setDescription('Raison de l’expulsion')),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('membre', true);
      const reason = interaction.options.getString('raison') ?? 'Aucune raison fournie';
      const member = await interaction.guild.members.fetch(target.id).catch(() => null);

      if (!member || !member.kickable) {
        await interaction.reply({ embeds: [errorEmbed('Action impossible', 'Je ne peux pas expulser ce membre.')], ephemeral: true });
        return;
      }

      await member.kick(`${interaction.user.tag} : ${reason}`);
      await logModerationAction({
        guild: interaction.guild,
        action: 'KICK',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        targetId: target.id,
        targetTag: target.tag,
        channelId: interaction.channelId,
        reason,
      });

      await interaction.reply({
        embeds: [modEmbed('Membre expulsé', `**${target.tag}** a été expulsé.\n**Raison :** ${reason}`)],
      });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('exclure')
      .setDescription('Exclure temporairement un membre (timeout)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) => opt.setName('membre').setDescription('Membre à exclure').setRequired(true))
      .addIntegerOption((opt) =>
        opt
          .setName('minutes')
          .setDescription('Durée en minutes (0 pour lever l’exclusion)')
          .setRequired(true)
          .setMinValue(0)
          .setMaxValue(40320),
      )
      .addStringOption((opt) => opt.setName('raison').setDescription('Raison de l’exclusion')),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('membre', true);
      const minutes = interaction.options.getInteger('minutes', true);
      const reason = interaction.options.getString('raison') ?? 'Aucune raison fournie';
      const member = await interaction.guild.members.fetch(target.id).catch(() => null);

      if (!member || !member.moderatable) {
        await interaction.reply({ embeds: [errorEmbed('Action impossible', 'Je ne peux pas exclure ce membre.')], ephemeral: true });
        return;
      }

      await member.timeout(minutes === 0 ? null : minutes * 60_000, `${interaction.user.tag} : ${reason}`);
      await logModerationAction({
        guild: interaction.guild,
        action: 'TIMEOUT',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        targetId: target.id,
        targetTag: target.tag,
        channelId: interaction.channelId,
        reason,
        metadata: { durationMinutes: minutes },
      });

      const msg =
        minutes === 0
          ? `L'exclusion de **${target.tag}** a été levée.`
          : `**${target.tag}** est exclu pendant **${minutes} minute(s)**.\n**Raison :** ${reason}`;
      await interaction.reply({ embeds: [modEmbed('Exclusion temporaire', msg)] });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('avertir')
      .setDescription('Donner un avertissement à un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) => opt.setName('membre').setDescription('Membre à avertir').setRequired(true))
      .addStringOption((opt) => opt.setName('raison').setDescription('Raison de l’avertissement').setRequired(true)),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('membre', true);
      const reason = interaction.options.getString('raison', true);

      await prisma.warning.create({
        data: {
          guildId: interaction.guild.id,
          userId: target.id,
          moderatorId: interaction.user.id,
          moderatorTag: interaction.user.tag,
          reason,
        },
      });

      const count = await prisma.warning.count({
        where: { guildId: interaction.guild.id, userId: target.id },
      });

      await logModerationAction({
        guild: interaction.guild,
        action: 'WARN',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        targetId: target.id,
        targetTag: target.tag,
        channelId: interaction.channelId,
        reason,
        metadata: { totalWarnings: count },
      });

      await interaction.reply({
        embeds: [
          warningEmbed(
            'Membre averti',
            `**${target.tag}** a reçu un avertissement.\n**Raison :** ${reason}\n**Total :** ${count} avertissement(s).`,
          ),
        ],
      });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('avertissements')
      .setDescription('Voir ou effacer les avertissements d’un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) => opt.setName('membre').setDescription('Membre concerné').setRequired(true))
      .addBooleanOption((opt) => opt.setName('reinitialiser').setDescription('Supprimer tous les avertissements')),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('membre', true);
      const reset = interaction.options.getBoolean('reinitialiser') ?? false;

      if (reset) {
        await prisma.warning.deleteMany({ where: { guildId: interaction.guild.id, userId: target.id } });
        await interaction.reply({ embeds: [successEmbed('Avertissements effacés', `Tous les avertissements de **${target.tag}** ont été supprimés.`)] });
        return;
      }

      const warns = await prisma.warning.findMany({
        where: { guildId: interaction.guild.id, userId: target.id },
        orderBy: { createdAt: 'desc' },
        take: 15,
      });

      if (warns.length === 0) {
        await interaction.reply({ embeds: [successEmbed('Casier vierge', `**${target.tag}** n'a aucun avertissement.`)] });
        return;
      }

      const list = warns
        .map(
          (w, i) =>
            `**${i + 1}.** ${w.reason}\n   └ Par <@${w.moderatorId}> • <t:${Math.floor(w.createdAt.getTime() / 1000)}:R>`,
        )
        .join('\n\n');

      await interaction.reply({ embeds: [modEmbed(`Avertissements de ${target.tag} (${warns.length})`, list)] });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('effacer')
      .setDescription('Supprimer rapidement des messages dans ce salon')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addIntegerOption((opt) =>
        opt.setName('nombre').setDescription('Nombre de messages (1 à 100)').setRequired(true).setMinValue(1).setMaxValue(100),
      ),
    async execute(interaction) {
      if (!interaction.guild || !interaction.channel || interaction.channel.type !== ChannelType.GuildText) {
        await interaction.reply({ embeds: [errorEmbed('Salon invalide', 'Utilisez cette commande dans un salon textuel.')], ephemeral: true });
        return;
      }
      const amount = interaction.options.getInteger('nombre', true);
      const deleted = await (interaction.channel as TextChannel).bulkDelete(amount, true);

      await logModerationAction({
        guild: interaction.guild,
        action: 'CLEAR',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        channelId: interaction.channelId,
        reason: `${deleted.size} message(s) supprimé(s)`,
        metadata: { count: deleted.size },
      });

      await interaction.reply({
        embeds: [successEmbed('Messages supprimés', `**${deleted.size}** message(s) ont été effacés.`)],
        ephemeral: true,
      });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('verrouiller')
      .setDescription('Verrouiller le salon actuel pour les membres')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addStringOption((opt) => opt.setName('raison').setDescription('Raison du verrouillage')),
    async execute(interaction) {
      if (!interaction.guild || !interaction.channel || interaction.channel.type !== ChannelType.GuildText) return;
      const reason = interaction.options.getString('raison') ?? 'Salon verrouillé par la modération';
      await interaction.channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
        SendMessages: false,
      });
      await logModerationAction({
        guild: interaction.guild,
        action: 'LOCK',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        channelId: interaction.channelId,
        reason,
      });
      await interaction.reply({ embeds: [modEmbed('Salon verrouillé', `Ce salon est désormais verrouillé.\n**Raison :** ${reason}`)] });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('deverrouiller')
      .setDescription('Déverrouiller le salon actuel')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
    async execute(interaction) {
      if (!interaction.guild || !interaction.channel || interaction.channel.type !== ChannelType.GuildText) return;
      await interaction.channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
        SendMessages: null,
      });
      await logModerationAction({
        guild: interaction.guild,
        action: 'UNLOCK',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        channelId: interaction.channelId,
        reason: 'Salon déverrouillé',
      });
      await interaction.reply({ embeds: [successEmbed('Salon déverrouillé', 'Les membres peuvent à nouveau écrire ici.')] });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('mode-lent')
      .setDescription('Configurer le délai entre deux messages dans ce salon')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addIntegerOption((opt) =>
        opt.setName('secondes').setDescription('Délai en secondes (0 pour désactiver)').setRequired(true).setMinValue(0).setMaxValue(21600),
      ),
    async execute(interaction) {
      if (!interaction.guild || !interaction.channel || interaction.channel.type !== ChannelType.GuildText) return;
      const seconds = interaction.options.getInteger('secondes', true);
      await interaction.channel.setRateLimitPerUser(seconds);
      await logModerationAction({
        guild: interaction.guild,
        action: 'SLOWMODE',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        channelId: interaction.channelId,
        reason: seconds === 0 ? 'Mode lent désactivé' : `Mode lent fixé à ${seconds}s`,
        metadata: { seconds },
      });
      await interaction.reply({
        embeds: [
          successEmbed(
            'Mode lent mis à jour',
            seconds === 0 ? 'Le mode lent est maintenant désactivé.' : `Les membres devront attendre **${seconds}s** entre chaque message.`,
          ),
        ],
      });
    },
  },
];
