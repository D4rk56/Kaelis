import { parseJsonArray, prisma } from '@bot/database';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type TextChannel,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, COLORS, errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig } from '../../utils/guild.js';
import { logModerationAction } from '../../utils/logger.js';

export const ticketsModule: BotModule = {
  name: 'tickets',
  commands: [
    {
      category: 'Tickets',
      data: new SlashCommandBuilder()
        .setName('ticket')
        .setDescription('Gérer le système de tickets de support')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) =>
          sub.setName('panneau').setDescription('Envoyer le panneau interactif d’ouverture de ticket'),
        ),
      async execute(interaction) {
        if (!interaction.guild || !interaction.channel || interaction.channel.type !== ChannelType.GuildText) return;

        const embed = baseEmbed(COLORS.PRIMARY)
          .setTitle('🎫 Centre de Support — Tickets')
          .setDescription(
            'Besoin d’aide, d’un signalement ou d’un partenariat ?\nCliquez sur la catégorie souhaitée ci-dessous pour ouvrir un salon privé avec le staff.',
          );

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId('ticket:open:Support').setLabel('Support général').setEmoji('🛠️').setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId('ticket:open:Plainte').setLabel('Signalement').setEmoji('🚨').setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId('ticket:open:Partenariat').setLabel('Partenariat').setEmoji('🤝').setStyle(ButtonStyle.Success),
        );

        await interaction.channel.send({ embeds: [embed], components: [row] });
        await interaction.reply({ embeds: [successEmbed('Panneau envoyé', 'Le panneau de tickets est prêt.')], ephemeral: true });
      },
    },
  ],
  buttons: [
    {
      customIdPrefix: 'ticket:open:',
      async execute(interaction) {
        if (!interaction.guild) return;
        const category = interaction.customId.split(':')[2] ?? 'Support';
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const staffRoles = parseJsonArray<string>(config.staffRoleIds);

        const existing = await prisma.ticket.findFirst({
          where: { guildId: interaction.guild.id, creatorId: interaction.user.id, status: 'OPEN' },
        });
        if (existing) {
          await interaction.reply({
            embeds: [errorEmbed('Ticket déjà ouvert', `Vous avez déjà un ticket ouvert : <#${existing.channelId}>.`)],
            ephemeral: true,
          });
          return;
        }

        const safeName = interaction.user.username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'membre';
        const channel = await interaction.guild.channels.create({
          name: `ticket-${safeName}`,
          type: ChannelType.GuildText,
          parent: config.ticketCategoryId ?? undefined,
          permissionOverwrites: [
            { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
            {
              id: interaction.user.id,
              allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
            },
            {
              id: interaction.client.user.id,
              allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels],
            },
            ...staffRoles.map((rid) => ({
              id: rid,
              allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
            })),
          ],
        });

        await prisma.ticket.create({
          data: {
            guildId: interaction.guild.id,
            channelId: channel.id,
            creatorId: interaction.user.id,
            creatorTag: interaction.user.tag,
            category,
            status: 'OPEN',
          },
        });

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId('ticket:claim').setLabel('Réclamer').setEmoji('✋').setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId('ticket:close').setLabel('Fermer & Archiver').setEmoji('🔒').setStyle(ButtonStyle.Danger),
        );

        await channel.send({
          content: `<@${interaction.user.id}> ${staffRoles.map((r) => `<@&${r}>`).join(' ')}`.trim(),
          embeds: [
            infoEmbed(
              `Ticket ouvert — ${category}`,
              `Bonjour <@${interaction.user.id}>, décrivez votre demande en détail. Un membre du staff va vous répondre rapidement.`,
            ),
          ],
          components: [row],
        });

        await interaction.reply({
          embeds: [successEmbed('Ticket créé', `Votre ticket a été ouvert dans <#${channel.id}>.`)],
          ephemeral: true,
        });
      },
    },
    {
      customIdPrefix: 'ticket:claim',
      async execute(interaction) {
        if (!interaction.guild) return;
        const ticket = await prisma.ticket.findUnique({ where: { channelId: interaction.channelId } });
        if (!ticket || ticket.status !== 'OPEN') return;

        await prisma.ticket.update({
          where: { id: ticket.id },
          data: { claimedById: interaction.user.id, claimedTag: interaction.user.tag },
        });

        await interaction.reply({
          embeds: [successEmbed('Ticket réclamé', `<@${interaction.user.id}> prend en charge ce ticket.`)],
        });
      },
    },
    {
      customIdPrefix: 'ticket:close',
      async execute(interaction) {
        if (!interaction.guild || !interaction.channel || interaction.channel.type !== ChannelType.GuildText) return;
        const ticket = await prisma.ticket.findUnique({ where: { channelId: interaction.channelId } });
        if (!ticket) {
          await interaction.reply({ embeds: [errorEmbed('Erreur', 'Ce salon n’est pas un ticket enregistré.')], ephemeral: true });
          return;
        }

        await interaction.reply({ embeds: [infoEmbed('Fermeture en cours', 'Sauvegarde du transcript et fermeture dans 3 secondes...')] });

        const messages = await (interaction.channel as TextChannel).messages.fetch({ limit: 100 });
        const transcript = [...messages.values()].reverse().map((m) => ({
          authorId: m.author.id,
          authorTag: m.author.tag,
          content: m.content,
          createdAt: m.createdAt.toISOString(),
        }));

        await prisma.ticket.update({
          where: { id: ticket.id },
          data: {
            status: 'CLOSED',
            closedAt: new Date(),
            transcript: JSON.stringify(transcript),
            claimedById: ticket.claimedById ?? interaction.user.id,
            claimedTag: ticket.claimedTag ?? interaction.user.tag,
          },
        });

        await logModerationAction({
          guild: interaction.guild,
          action: 'TICKET_CLOSE',
          moderatorId: ticket.claimedById ?? interaction.user.id,
          moderatorTag: ticket.claimedTag ?? interaction.user.tag,
          targetId: ticket.creatorId,
          targetTag: ticket.creatorTag,
          channelId: ticket.channelId,
          reason: `Ticket ${ticket.category} fermé (${transcript.length} messages archivés)`,
          metadata: { ticketId: ticket.id, category: ticket.category, messageCount: transcript.length },
        });

        setTimeout(() => {
          void interaction.channel?.delete('Ticket fermé et archivé').catch(() => null);
        }, 3000);
      },
    },
  ],
};
