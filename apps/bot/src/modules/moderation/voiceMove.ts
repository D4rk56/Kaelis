import {
  MessageFlags,
  ActionRowBuilder,
  ApplicationCommandType,
  ChannelSelectMenuBuilder,
  ChannelType,
  ContextMenuCommandBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  UserSelectMenuBuilder,
  type GuildMember,
  type VoiceBasedChannel,
} from 'discord.js';
import type { ContextMenuCommand, SelectMenuHandler, SlashCommand } from '../../core/BotClient.js';
import { errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import { logModerationAction } from '../../utils/logger.js';

// Stockage temporaire pour le panneau de move vocal (userId -> memberIds sélectionnés)
const pendingVoiceMoveUsers = new Map<string, string[]>();

export const voiceMoveCommands: SlashCommand[] = [
  {
    category: 'Déplacement',
    data: new SlashCommandBuilder()
      .setName('deplacer')
      .setDescription('Système de déplacement vocal simplifié')
      .setDefaultMemberPermissions(PermissionFlagsBits.MoveMembers)
      .addSubcommand((sub) =>
        sub
          .setName('membre')
          .setDescription('Déplacer un membre vers un autre salon vocal')
          .addUserOption((opt) => opt.setName('utilisateur').setDescription('Membre à déplacer').setRequired(true))
          .addChannelOption((opt) =>
            opt
              .setName('salon_cible')
              .setDescription('Salon vocal de destination')
              .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
              .setRequired(true),
          )
          .addStringOption((opt) => opt.setName('raison').setDescription('Raison du déplacement')),
      )
      .addSubcommand((sub) =>
        sub
          .setName('tous')
          .setDescription('Déplacer tous les membres d’un salon vocal vers un autre')
          .addChannelOption((opt) =>
            opt
              .setName('salon_cible')
              .setDescription('Salon vocal de destination')
              .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
              .setRequired(true),
          )
          .addChannelOption((opt) =>
            opt
              .setName('salon_source')
              .setDescription('Salon vocal source (par défaut : le vôtre)')
              .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice),
          )
          .addStringOption((opt) => opt.setName('raison').setDescription('Raison du déplacement')),
      )
      .addSubcommand((sub) =>
        sub
          .setName('role')
          .setDescription('Déplacer tous les membres en vocal ayant un rôle précis')
          .addRoleOption((opt) => opt.setName('role').setDescription('Rôle ciblé').setRequired(true))
          .addChannelOption((opt) =>
            opt
              .setName('salon_cible')
              .setDescription('Salon vocal de destination')
              .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
              .setRequired(true),
          )
          .addStringOption((opt) => opt.setName('raison').setDescription('Raison du déplacement')),
      )
      .addSubcommand((sub) =>
        sub.setName('panneau').setDescription('Ouvrir un panneau interactif pour déplacer plusieurs membres'),
      ),
    async execute(interaction) {
      if (!interaction.guild) return;
      const sub = interaction.options.getSubcommand();

      if (sub === 'membre') {
        const user = interaction.options.getUser('utilisateur', true);
        const targetChannel = interaction.options.getChannel('salon_cible', true) as VoiceBasedChannel;
        const customReason = interaction.options.getString('raison');
        const member = await interaction.guild.members.fetch(user.id).catch(() => null);

        if (!member?.voice.channel) {
          await interaction.reply({ embeds: [errorEmbed('Membre hors vocal', `**${user.tag}** n'est pas connecté dans un salon vocal.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        const fromName = member.voice.channel.name;
        await member.voice.setChannel(targetChannel.id, `Déplacé par ${interaction.user.tag}${customReason ? ` : ${customReason}` : ''}`);

        await logModerationAction({
          guild: interaction.guild,
          action: 'VOICE_MOVE',
          moderatorId: interaction.user.id,
          moderatorTag: interaction.user.tag,
          targetId: user.id,
          targetTag: user.tag,
          channelId: targetChannel.id,
          reason: customReason ?? `Déplacé de ${fromName} vers ${targetChannel.name}`,
          metadata: { count: 1, from: fromName, to: targetChannel.name },
        });

        await interaction.reply({
          embeds: [successEmbed('Membre déplacé', `**${user.tag}** a été déplacé vers <#${targetChannel.id}>.`)],
        });
        return;
      }

      if (sub === 'tous') {
        const targetChannel = interaction.options.getChannel('salon_cible', true) as VoiceBasedChannel;
        const customReason = interaction.options.getString('raison');
        const caller = interaction.member as GuildMember;
        const sourceChannel =
          (interaction.options.getChannel('salon_source') as VoiceBasedChannel | null) ?? caller.voice.channel;

        if (!sourceChannel) {
          await interaction.reply({
            embeds: [errorEmbed('Salon source introuvable', 'Rejoignez un salon vocal ou précisez `salon_source`.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const membersToMove = [...sourceChannel.members.values()].filter((m) => m.voice.channelId !== targetChannel.id);
        let moved = 0;
        for (const m of membersToMove) {
          try {
            await m.voice.setChannel(targetChannel.id, `Move groupé par ${interaction.user.tag}`);
            moved++;
          } catch {
            // Ignorer les membres non déplaçables
          }
        }

        await logModerationAction({
          guild: interaction.guild,
          action: 'VOICE_MOVE',
          moderatorId: interaction.user.id,
          moderatorTag: interaction.user.tag,
          channelId: targetChannel.id,
          reason: customReason ?? `Move groupé : ${moved} membre(s) de ${sourceChannel.name} vers ${targetChannel.name}`,
          metadata: { count: moved, from: sourceChannel.name, to: targetChannel.name },
        });

        await interaction.reply({
          embeds: [successEmbed('Déplacement groupé terminé', `**${moved}** membre(s) déplacé(s) de <#${sourceChannel.id}> vers <#${targetChannel.id}>.`)],
        });
        return;
      }

      if (sub === 'role') {
        const role = interaction.options.getRole('role', true);
        const targetChannel = interaction.options.getChannel('salon_cible', true) as VoiceBasedChannel;
        const customReason = interaction.options.getString('raison');
        await interaction.guild.members.fetch();

        const members = interaction.guild.members.cache.filter(
          (m) => m.roles.cache.has(role.id) && m.voice.channel && m.voice.channelId !== targetChannel.id,
        );

        let moved = 0;
        for (const m of members.values()) {
          try {
            await m.voice.setChannel(targetChannel.id, `Move rôle ${role.name} par ${interaction.user.tag}`);
            moved++;
          } catch {
            // ignore
          }
        }

        await logModerationAction({
          guild: interaction.guild,
          action: 'VOICE_MOVE',
          moderatorId: interaction.user.id,
          moderatorTag: interaction.user.tag,
          channelId: targetChannel.id,
          reason: customReason ?? `Move par rôle @${role.name} : ${moved} membre(s) vers ${targetChannel.name}`,
          metadata: { count: moved, role: role.name, to: targetChannel.name },
        });

        await interaction.reply({
          embeds: [successEmbed('Déplacement par rôle terminé', `**${moved}** membre(s) avec le rôle <@&${role.id}> déplacé(s) vers <#${targetChannel.id}>.`)],
        });
        return;
      }

      if (sub === 'panneau') {
        const userSelect = new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
          new UserSelectMenuBuilder()
            .setCustomId('voicemove:users')
            .setPlaceholder('1. Sélectionnez les membres à déplacer')
            .setMinValues(1)
            .setMaxValues(10),
        );
        const channelSelect = new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
          new ChannelSelectMenuBuilder()
            .setCustomId('voicemove:channel')
            .setPlaceholder('2. Choisissez le salon vocal de destination')
            .setChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice),
        );

        await interaction.reply({
          embeds: [
            infoEmbed(
              'Panneau de déplacement vocal rapide',
              '1. Sélectionnez un ou plusieurs membres ci-dessous.\n2. Choisissez ensuite le salon vocal de destination pour les déplacer instantanément.',
            ),
          ],
          components: [userSelect, channelSelect],
          flags: MessageFlags.Ephemeral,
        });
      }
    },
  },
];

export const voiceMoveContextMenus: ContextMenuCommand[] = [
  {
    data: new ContextMenuCommandBuilder()
      .setName('Déplacer vers mon vocal')
      .setType(ApplicationCommandType.User)
      .setDefaultMemberPermissions(PermissionFlagsBits.MoveMembers),
    async execute(interaction) {
      if (!interaction.isUserContextMenuCommand() || !interaction.guild) return;
      const caller = interaction.member as GuildMember;
      if (!caller.voice.channel) {
        await interaction.reply({ embeds: [errorEmbed('Vous n’êtes pas en vocal', 'Rejoignez d’abord un salon vocal.')], flags: MessageFlags.Ephemeral });
        return;
      }

      const targetMember = await interaction.guild.members.fetch(interaction.targetUser.id).catch(() => null);
      if (!targetMember?.voice.channel) {
        await interaction.reply({ embeds: [errorEmbed('Membre hors vocal', `**${interaction.targetUser.tag}** n'est pas dans un salon vocal.`)], flags: MessageFlags.Ephemeral });
        return;
      }

      const fromName = targetMember.voice.channel.name;
      await targetMember.voice.setChannel(caller.voice.channel.id, `Déplacé par ${interaction.user.tag}`);

      await logModerationAction({
        guild: interaction.guild,
        action: 'VOICE_MOVE',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        targetId: interaction.targetUser.id,
        targetTag: interaction.targetUser.tag,
        channelId: caller.voice.channel.id,
        reason: `Déplacement rapide (clic droit) de ${fromName} vers ${caller.voice.channel.name}`,
      });

      await interaction.reply({
        embeds: [successEmbed('Membre déplacé', `**${interaction.targetUser.tag}** a rejoint <#${caller.voice.channel.id}>.`)],
        flags: MessageFlags.Ephemeral,
      });
    },
  },
];

export const voiceMoveSelectMenus: SelectMenuHandler[] = [
  {
    customIdPrefix: 'voicemove:users',
    async execute(interaction) {
      if (!interaction.isUserSelectMenu()) return;
      pendingVoiceMoveUsers.set(interaction.user.id, interaction.values);
      await interaction.reply({
        embeds: [successEmbed('Membres mémorisés', `**${interaction.values.length}** membre(s) sélectionné(s). Choisissez maintenant le salon vocal de destination.`)],
        flags: MessageFlags.Ephemeral,
      });
    },
  },
  {
    customIdPrefix: 'voicemove:channel',
    async execute(interaction) {
      if (!interaction.isChannelSelectMenu() || !interaction.guild) return;
      const targetChannelId = interaction.values[0];
      const userIds = pendingVoiceMoveUsers.get(interaction.user.id) ?? [];

      if (userIds.length === 0) {
        await interaction.reply({ embeds: [errorEmbed('Aucun membre sélectionné', 'Sélectionnez d’abord les membres dans le menu du haut.')], flags: MessageFlags.Ephemeral });
        return;
      }

      let moved = 0;
      for (const uid of userIds) {
        const m = await interaction.guild.members.fetch(uid).catch(() => null);
        if (m?.voice.channel) {
          try {
            await m.voice.setChannel(targetChannelId, `Panneau move par ${interaction.user.tag}`);
            moved++;
          } catch {
            // ignore
          }
        }
      }

      pendingVoiceMoveUsers.delete(interaction.user.id);

      await logModerationAction({
        guild: interaction.guild,
        action: 'VOICE_MOVE',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        channelId: targetChannelId,
        reason: `Panneau move : ${moved} membre(s) déplacé(s)`,
        metadata: { count: moved },
      });

      await interaction.reply({
        embeds: [successEmbed('Déplacement terminé', `**${moved}** membre(s) déplacé(s) vers <#${targetChannelId}>.`)],
        flags: MessageFlags.Ephemeral,
      });
    },
  },
];
