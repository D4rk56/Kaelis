import { prisma } from '@bot/database';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type VoiceState,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig } from '../../utils/guild.js';

export const tempVoiceModule: BotModule = {
  name: 'tempvoice',
  commands: [
    {
      category: 'Vocaux Temp.',
      data: new SlashCommandBuilder()
        .setName('vocal-temp')
        .setDescription('Configurer le créateur de salons vocaux temporaires')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
        .addChannelOption((opt) =>
          opt
            .setName('salon_createur')
            .setDescription('Salon vocal que les membres rejoignent pour créer leur salon')
            .addChannelTypes(ChannelType.GuildVoice)
            .setRequired(true),
        )
        .addChannelOption((opt) =>
          opt
            .setName('categorie')
            .setDescription('Catégorie où créer les salons temporaires')
            .addChannelTypes(ChannelType.GuildCategory),
        ),
      async execute(interaction) {
        if (!interaction.guild) return;
        const creator = interaction.options.getChannel('salon_createur', true);
        const category = interaction.options.getChannel('categorie');

        await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        await prisma.guildConfig.update({
          where: { id: interaction.guild.id },
          data: {
            tempVoiceCreatorId: creator.id,
            tempVoiceCategoryId: category?.id ?? null,
          },
        });

        await interaction.reply({
          embeds: [
            successEmbed(
              'Vocaux temporaires configurés',
              `Rejoindre <#${creator.id}> créera désormais un salon privé avec panneau de contrôle.`,
            ),
          ],
          ephemeral: true,
        });
      },
    },
  ],
  events: [
    {
      name: 'voiceStateUpdate',
      async execute(_client, oldState: VoiceState, newState: VoiceState) {
        const guild = newState.guild ?? oldState.guild;
        if (!guild) return;

        // 1. Suppression d'un salon temporaire vide
        if (oldState.channelId && oldState.channelId !== newState.channelId) {
          const temp = await prisma.tempVoiceChannel.findUnique({ where: { channelId: oldState.channelId } });
          if (temp && oldState.channel && oldState.channel.members.size === 0) {
            await prisma.tempVoiceChannel.delete({ where: { channelId: oldState.channelId } }).catch(() => null);
            await oldState.channel.delete('Salon temporaire vide').catch(() => null);
          }
        }

        // 2. Création lors de la connexion au salon créateur
        if (!newState.channelId || !newState.member) return;
        const config = await prisma.guildConfig.findUnique({ where: { id: guild.id } });
        if (!config?.modTempVoice || config.tempVoiceCreatorId !== newState.channelId) return;

        const created = await guild.channels.create({
          name: `🔊・${newState.member.displayName}`,
          type: ChannelType.GuildVoice,
          parent: config.tempVoiceCategoryId ?? newState.channel?.parentId ?? undefined,
          permissionOverwrites: [
            {
              id: newState.member.id,
              allow: [PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers, PermissionFlagsBits.Connect],
            },
          ],
        });

        await prisma.tempVoiceChannel.create({
          data: { channelId: created.id, guildId: guild.id, ownerId: newState.member.id },
        });

        await newState.setChannel(created.id).catch(() => null);

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId(`tv:rename:${created.id}`).setLabel('Renommer').setEmoji('✏️').setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId(`tv:limit:${created.id}`).setLabel('Limite').setEmoji('👥').setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId(`tv:lock:${created.id}`).setLabel('Verrouiller').setEmoji('🔒').setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId(`tv:unlock:${created.id}`).setLabel('Déverrouiller').setEmoji('🔓').setStyle(ButtonStyle.Success),
        );

        await created
          .send({
            content: `<@${newState.member.id}>`,
            embeds: [infoEmbed('Votre salon vocal privé', 'Utilisez les boutons ci-dessous pour gérer votre salon.')],
            components: [row],
          })
          .catch(() => null);
      },
    },
  ],
  buttons: [
    {
      customIdPrefix: 'tv:',
      async execute(interaction) {
        if (!interaction.guild) return;
        const [, action, channelId] = interaction.customId.split(':');
        const temp = await prisma.tempVoiceChannel.findUnique({ where: { channelId } });
        if (!temp) {
          await interaction.reply({ embeds: [errorEmbed('Salon introuvable', 'Ce salon temporaire n’existe plus.')], ephemeral: true });
          return;
        }
        if (temp.ownerId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
          await interaction.reply({ embeds: [errorEmbed('Accès refusé', 'Seul le propriétaire du salon peut utiliser ce bouton.')], ephemeral: true });
          return;
        }

        const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
        if (!channel || channel.type !== ChannelType.GuildVoice) return;

        if (action === 'lock') {
          await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { Connect: false });
          await interaction.reply({ embeds: [successEmbed('Salon verrouillé', 'Plus personne ne peut rejoindre votre salon.')], ephemeral: true });
        } else if (action === 'unlock') {
          await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { Connect: null });
          await interaction.reply({ embeds: [successEmbed('Salon déverrouillé', 'Votre salon est de nouveau ouvert.')], ephemeral: true });
        } else if (action === 'rename') {
          const modal = new ModalBuilder().setCustomId(`tvmodal:rename:${channelId}`).setTitle('Renommer votre salon');
          modal.addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder().setCustomId('name').setLabel('Nouveau nom').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(50),
            ),
          );
          await interaction.showModal(modal);
        } else if (action === 'limit') {
          const modal = new ModalBuilder().setCustomId(`tvmodal:limit:${channelId}`).setTitle('Limite de membres');
          modal.addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder().setCustomId('limit').setLabel('Nombre (0 = illimité, max 99)').setStyle(TextInputStyle.Short).setRequired(true),
            ),
          );
          await interaction.showModal(modal);
        }
      },
    },
  ],
  modals: [
    {
      customIdPrefix: 'tvmodal:',
      async execute(interaction) {
        if (!interaction.guild) return;
        const [, action, channelId] = interaction.customId.split(':');
        const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
        if (!channel || channel.type !== ChannelType.GuildVoice) return;

        if (action === 'rename') {
          const name = interaction.fields.getTextInputValue('name');
          await channel.setName(name);
          await interaction.reply({ embeds: [successEmbed('Salon renommé', `Nouveau nom : **${name}**.`)], ephemeral: true });
        } else if (action === 'limit') {
          const num = Math.min(99, Math.max(0, parseInt(interaction.fields.getTextInputValue('limit'), 10) || 0));
          await channel.setUserLimit(num);
          await interaction.reply({
            embeds: [successEmbed('Limite mise à jour', num === 0 ? 'Limite désactivée.' : `Limite fixée à **${num}** membre(s).`)],
            ephemeral: true,
          });
        }
      },
    },
  ],
};
