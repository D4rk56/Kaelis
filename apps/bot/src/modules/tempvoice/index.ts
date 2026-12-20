import { parseModuleSettings, prisma } from '@bot/database';
import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type GuildMember,
  type VoiceChannel,
  type VoiceState,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig } from '../../utils/guild.js';

async function resolveOwnedTempVoice(
  guildId: string,
  member: GuildMember,
): Promise<{ ok: true; channel: VoiceChannel; recordId: string } | { ok: false; error: string }> {
  const voiceChannel = member.voice.channel;
  if (!voiceChannel || voiceChannel.type !== ChannelType.GuildVoice) {
    return { ok: false, error: 'Vous devez être connecté dans votre salon vocal temporaire.' };
  }
  const temp = await prisma.tempVoiceChannel.findUnique({ where: { channelId: voiceChannel.id } });
  if (!temp || temp.guildId !== guildId) {
    return { ok: false, error: 'Ce salon n’est pas un salon vocal temporaire.' };
  }
  if (temp.ownerId !== member.id && !member.permissions.has(PermissionFlagsBits.ManageChannels)) {
    return { ok: false, error: 'Seul le propriétaire de ce salon vocal peut effectuer cette action.' };
  }
  return { ok: true, channel: voiceChannel, recordId: temp.channelId };
}

export const tempVoiceModule: BotModule = {
  name: 'tempvoice',
  commands: [
    {
      category: 'Vocaux Temp.',
      data: new SlashCommandBuilder()
        .setName('vocal-temp')
        .setDescription('Configurer les vocaux temporaires ou gérer votre salon vocal privé')
        .addSubcommand((sub) =>
          sub
            .setName('configurer')
            .setDescription('Définir le salon créateur et la catégorie (Staff)')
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
            )
            .addStringOption((opt) =>
              opt.setName('nom_defaut').setDescription('Modèle de nom par défaut (ex: Salon de {membre})').setMaxLength(50),
            )
            .addIntegerOption((opt) =>
              opt.setName('limite_defaut').setDescription('Limite de places par défaut (0 = illimité)').setMinValue(0).setMaxValue(99),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('bloquer')
            .setDescription('Bloquer un membre dans votre vocal temporaire')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre à bloquer').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('debloquer')
            .setDescription('Débloquer un membre dans votre vocal temporaire')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre à débloquer').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('limite')
            .setDescription('Définir la limite de places du salon')
            .addIntegerOption((opt) =>
              opt.setName('nombre').setDescription('Nombre de places (0 = illimité, max 99)').setRequired(true).setMinValue(0).setMaxValue(99),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('nom')
            .setDescription('Renommer votre salon vocal temporaire')
            .addStringOption((opt) => opt.setName('texte').setDescription('Nouveau nom du salon').setRequired(true).setMaxLength(50)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('transferer')
            .setDescription('Transférer la propriété du salon vocal')
            .addUserOption((opt) => opt.setName('membre').setDescription('Nouveau propriétaire').setRequired(true)),
        ),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();

        if (sub === 'configurer') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
            await interaction.reply({
              embeds: [errorEmbed('Permission refusée', 'La permission **Gérer les salons** est requise pour configurer les vocaux temporaires.')],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const creator = interaction.options.getChannel('salon_createur', true);
          const category = interaction.options.getChannel('categorie');
          const defaultName = interaction.options.getString('nom_defaut');
          const defaultLimit = interaction.options.getInteger('limite_defaut');

          const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
          const settings = parseModuleSettings(config.moduleSettings);
          if (defaultName) settings.tempVoice.defaultName = defaultName;
          if (defaultLimit !== null) settings.tempVoice.defaultLimit = defaultLimit;

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: {
              tempVoiceCreatorId: creator.id,
              tempVoiceCategoryId: category?.id ?? null,
              moduleSettings: JSON.stringify(settings),
            },
          });

          await interaction.reply({
            embeds: [
              successEmbed(
                'Vocaux temporaires configurés',
                `Rejoindre <#${creator.id}> créera désormais un salon privé avec panneau de contrôle.`,
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const member = interaction.member as GuildMember;
        const owned = await resolveOwnedTempVoice(interaction.guild.id, member);
        if (!owned.ok) {
          await interaction.reply({ embeds: [errorEmbed('Salon introuvable', owned.error)], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'bloquer') {
          const target = interaction.options.getUser('membre', true);
          if (target.id === interaction.user.id) {
            await interaction.reply({ embeds: [errorEmbed('Impossible', 'Vous ne pouvez pas vous bloquer vous-même.')], flags: MessageFlags.Ephemeral });
            return;
          }
          await owned.channel.permissionOverwrites.edit(target.id, { Connect: false });
          const targetMember = await interaction.guild.members.fetch(target.id).catch(() => null);
          if (targetMember?.voice.channelId === owned.channel.id) {
            await targetMember.voice.disconnect('Bloqué du salon vocal temporaire').catch(() => null);
          }
          await interaction.reply({
            embeds: [successEmbed('Membre bloqué', `<@${target.id}> ne peut plus rejoindre ce salon vocal.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'debloquer') {
          const target = interaction.options.getUser('membre', true);
          await owned.channel.permissionOverwrites.delete(target.id).catch(() => null);
          await interaction.reply({
            embeds: [successEmbed('Membre débloqué', `<@${target.id}> peut de nouveau rejoindre ce salon.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'limite') {
          const limit = interaction.options.getInteger('nombre', true);
          await owned.channel.setUserLimit(limit);
          await interaction.reply({
            embeds: [successEmbed('Limite mise à jour', limit === 0 ? 'Limite désactivée.' : `Limite fixée à **${limit}** place(s).`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'nom') {
          const name = interaction.options.getString('texte', true).trim();
          await owned.channel.setName(name);
          await interaction.reply({
            embeds: [successEmbed('Salon renommé', `Nouveau nom : **${name}**.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'transferer') {
          const target = interaction.options.getUser('membre', true);
          if (target.bot || target.id === interaction.user.id) {
            await interaction.reply({ embeds: [errorEmbed('Cible invalide', 'Choisissez un autre membre.')], flags: MessageFlags.Ephemeral });
            return;
          }
          await prisma.tempVoiceChannel.update({
            where: { channelId: owned.recordId },
            data: { ownerId: target.id },
          });
          await owned.channel.permissionOverwrites.edit(target.id, {
            ManageChannels: true,
            MoveMembers: true,
            Connect: true,
          });
          await interaction.reply({
            embeds: [successEmbed('Propriété transférée', `<@${target.id}> est maintenant propriétaire de <#${owned.channel.id}>.`)],
          });
        }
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

        const settings = parseModuleSettings(config.moduleSettings).tempVoice;
        if (settings.blockedUserIds.includes(newState.member.id)) {
          await newState.disconnect('Accès aux vocaux temporaires restreint').catch(() => null);
          return;
        }

        const channelName = (settings.defaultName || '🔊・{membre}')
          .replaceAll('{membre}', newState.member.displayName)
          .slice(0, 95);

        const created = await guild.channels.create({
          name: channelName,
          type: ChannelType.GuildVoice,
          parent: config.tempVoiceCategoryId ?? newState.channel?.parentId ?? undefined,
          userLimit: Math.min(99, Math.max(0, settings.defaultLimit || 0)),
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
            embeds: [infoEmbed('Votre salon vocal privé', 'Utilisez les boutons ci-dessous ou `/vocal-temp` pour gérer votre salon.')],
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
          await interaction.reply({ embeds: [errorEmbed('Salon introuvable', 'Ce salon temporaire n’existe plus.')], flags: MessageFlags.Ephemeral });
          return;
        }
        if (temp.ownerId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
          await interaction.reply({ embeds: [errorEmbed('Accès refusé', 'Seul le propriétaire du salon peut utiliser ce bouton.')], flags: MessageFlags.Ephemeral });
          return;
        }

        const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
        if (!channel || channel.type !== ChannelType.GuildVoice) return;

        if (action === 'lock') {
          await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { Connect: false });
          await interaction.reply({ embeds: [successEmbed('Salon verrouillé', 'Plus personne ne peut rejoindre votre salon.')], flags: MessageFlags.Ephemeral });
        } else if (action === 'unlock') {
          await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { Connect: null });
          await interaction.reply({ embeds: [successEmbed('Salon déverrouillé', 'Votre salon est de nouveau ouvert.')], flags: MessageFlags.Ephemeral });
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
          await interaction.reply({ embeds: [successEmbed('Salon renommé', `Nouveau nom : **${name}**.`)], flags: MessageFlags.Ephemeral });
        } else if (action === 'limit') {
          const num = Math.min(99, Math.max(0, parseInt(interaction.fields.getTextInputValue('limit'), 10) || 0));
          await channel.setUserLimit(num);
          await interaction.reply({
            embeds: [successEmbed('Limite mise à jour', num === 0 ? 'Limite désactivée.' : `Limite fixée à **${num}** membre(s).`)],
            flags: MessageFlags.Ephemeral,
          });
        }
      },
    },
  ],
};
