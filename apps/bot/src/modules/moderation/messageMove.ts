import {
  MessageFlags,
  ActionRowBuilder,
  ApplicationCommandType,
  ChannelSelectMenuBuilder,
  ChannelType,
  ContextMenuCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Message,
  type TextChannel,
} from 'discord.js';
import type { ContextMenuCommand, SelectMenuHandler, SlashCommand } from '../../core/BotClient.js';
import { COLORS, errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import { logModerationAction } from '../../utils/logger.js';

async function resendMessageToChannel(targetChannel: TextChannel, msg: Message): Promise<void> {
  const files = [...msg.attachments.values()].map((a) => a.url);
  const content = msg.content || undefined;
  const embeds = msg.embeds.length > 0 ? msg.embeds : undefined;

  try {
    const webhooks = await targetChannel.fetchWebhooks();
    let webhook = webhooks.find((w) => w.name === 'Kaelis Move');
    if (!webhook) {
      webhook = await targetChannel.createWebhook({ name: 'Kaelis Move' });
    }

    await webhook.send({
      content,
      username: msg.member?.displayName ?? msg.author.username,
      avatarURL: msg.author.displayAvatarURL(),
      files,
      embeds,
      allowedMentions: { parse: [] },
    });
    return;
  } catch {
    const embed = new EmbedBuilder()
      .setColor(COLORS.INFO)
      .setAuthor({
        name: msg.member?.displayName ?? msg.author.tag,
        iconURL: msg.author.displayAvatarURL(),
      })
      .setDescription(content ?? '*[Message sans texte]*')
      .setTimestamp(msg.createdAt)
      .setFooter({ text: `Message déplacé depuis #${(msg.channel as TextChannel).name ?? 'salon'}` });

    await targetChannel.send({ embeds: [embed], files, allowedMentions: { parse: [] } });
  }
}

export const messageMoveCommands: SlashCommand[] = [
  {
    category: 'Déplacement',
    data: new SlashCommandBuilder()
      .setName('deplacer-messages')
      .setDescription('Déplacer facilement des messages de ce salon vers un autre')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addChannelOption((opt) =>
        opt
          .setName('salon_cible')
          .setDescription('Salon de destination')
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true),
      )
      .addIntegerOption((opt) =>
        opt
          .setName('nombre')
          .setDescription('Nombre de derniers messages à déplacer (1-50)')
          .setMinValue(1)
          .setMaxValue(50)
          .setRequired(true),
      )
      .addBooleanOption((opt) =>
        opt
          .setName('supprimer_originaux')
          .setDescription('Supprimer les messages du salon d’origine (défaut : Oui)'),
      )
      .addUserOption((opt) =>
        opt.setName('filtre_membre').setDescription('Déplacer uniquement les messages de ce membre'),
      ),
    async execute(interaction, _client, ctx) {
      if (!interaction.guild || !interaction.channel || interaction.channel.type !== ChannelType.GuildText) {
        await interaction.reply({ embeds: [errorEmbed('Salon invalide', 'Utilisez cette commande dans un salon textuel.')], flags: MessageFlags.Ephemeral });
        return;
      }

      const targetChannel = interaction.options.getChannel('salon_cible', true) as TextChannel;
      const requested = interaction.options.getInteger('nombre', true);
      const maxMessages = Math.min(50, Math.max(1, Number(ctx?.customParams.maxMessages ?? 25)));
      const count = Math.min(requested, maxMessages);

      const deleteOriginals = interaction.options.getBoolean('supprimer_originaux') ?? true;
      const filterUser = interaction.options.getUser('filtre_membre');

      if (targetChannel.id === interaction.channelId) {
        await interaction.reply({ embeds: [errorEmbed('Salon identique', 'Choisissez un salon différent du salon actuel.')], flags: MessageFlags.Ephemeral });
        return;
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const fetched = await (interaction.channel as TextChannel).messages.fetch({ limit: filterUser ? 100 : count });
      const filtered = [...fetched.values()]
        .filter((m) => (!filterUser ? true : m.author.id === filterUser.id))
        .slice(0, count)
        .reverse();

      let moved = 0;
      for (const msg of filtered) {
        try {
          await resendMessageToChannel(targetChannel, msg);
          if (deleteOriginals && msg.deletable) {
            await msg.delete().catch(() => null);
          }
          moved++;
        } catch {
          // ignore single message errors
        }
      }

      await logModerationAction({
        guild: interaction.guild,
        action: 'MESSAGE_MOVE',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        channelId: targetChannel.id,
        reason: `${moved} message(s) déplacé(s) depuis #${interaction.channel.name} vers #${targetChannel.name}`,
        metadata: { count: moved, fromChannelId: interaction.channelId, toChannelId: targetChannel.id, deleted: deleteOriginals },
      });

      await interaction.editReply({
        embeds: [
          successEmbed(
            'Messages déplacés',
            `**${moved}** message(s) déplacé(s) vers <#${targetChannel.id}>${deleteOriginals ? ' et supprimés ici' : ''}.`,
          ),
        ],
      });
    },
  },
];

export const messageMoveContextMenus: ContextMenuCommand[] = [
  {
    data: new ContextMenuCommandBuilder()
      .setName('Déplacer ce message')
      .setType(ApplicationCommandType.Message)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
    async execute(interaction) {
      if (!interaction.isMessageContextMenuCommand() || !interaction.guild) return;

      const select = new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
        new ChannelSelectMenuBuilder()
          .setCustomId(`msgmove:${interaction.channelId}:${interaction.targetMessage.id}`)
          .setPlaceholder('Choisissez le salon de destination')
          .setChannelTypes(ChannelType.GuildText),
      );

      await interaction.reply({
        embeds: [
          infoEmbed(
            'Déplacer ce message',
            'Sélectionnez le salon où déplacer ce message (il sera recopié avec le pseudo et l’avatar d’origine, puis supprimé ici).',
          ),
        ],
        components: [select],
        flags: MessageFlags.Ephemeral,
      });
    },
  },
];

export const messageMoveSelectMenus: SelectMenuHandler[] = [
  {
    customIdPrefix: 'msgmove:',
    async execute(interaction) {
      if (!interaction.isChannelSelectMenu() || !interaction.guild) return;
      const [, sourceChannelId, messageId] = interaction.customId.split(':');
      const targetChannelId = interaction.values[0];

      if (sourceChannelId === targetChannelId) {
        await interaction.reply({ embeds: [errorEmbed('Salon identique', 'Le message est déjà dans ce salon.')], flags: MessageFlags.Ephemeral });
        return;
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const sourceChannel = await interaction.guild.channels.fetch(sourceChannelId).catch(() => null);
      const targetChannel = await interaction.guild.channels.fetch(targetChannelId).catch(() => null);

      if (!sourceChannel || sourceChannel.type !== ChannelType.GuildText || !targetChannel || targetChannel.type !== ChannelType.GuildText) {
        await interaction.editReply({ embeds: [errorEmbed('Salon introuvable', 'Impossible d’accéder aux salons demandés.')] });
        return;
      }

      const msg = await sourceChannel.messages.fetch(messageId).catch(() => null);
      if (!msg) {
        await interaction.editReply({ embeds: [errorEmbed('Message introuvable', 'Ce message a peut-être déjà été supprimé.')] });
        return;
      }

      await resendMessageToChannel(targetChannel, msg);
      if (msg.deletable) {
        await msg.delete().catch(() => null);
      }

      await logModerationAction({
        guild: interaction.guild,
        action: 'MESSAGE_MOVE',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        targetId: msg.author.id,
        targetTag: msg.author.tag,
        channelId: targetChannel.id,
        reason: `Message déplacé (clic droit) depuis #${sourceChannel.name} vers #${targetChannel.name}`,
        metadata: { count: 1, fromChannelId: sourceChannel.id, toChannelId: targetChannel.id },
      });

      await interaction.editReply({
        embeds: [successEmbed('Message déplacé', `Le message de **${msg.author.tag}** a été déplacé vers <#${targetChannel.id}>.`)],
      });
    },
  },
];
