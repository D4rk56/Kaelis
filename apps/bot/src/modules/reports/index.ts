import { parseJsonArray, prisma } from '@bot/database';
import {
  MessageFlags,
  ActionRowBuilder,
  ApplicationCommandType,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ContextMenuCommandBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type Guild,
  type GuildMember,
  type TextChannel,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, COLORS, errorEmbed, infoEmbed, modEmbed, successEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig } from '../../utils/guild.js';
import { logModerationAction } from '../../utils/logger.js';

const SNOWFLAKE_RE = /^\d{17,20}$/;

function isReportStaff(member: GuildMember | null, staffRoleIds: string[]): boolean {
  if (!member) return false;
  if (
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    member.permissions.has(PermissionFlagsBits.ManageGuild) ||
    member.permissions.has(PermissionFlagsBits.ModerateMembers) ||
    member.permissions.has(PermissionFlagsBits.ManageMessages)
  ) {
    return true;
  }
  return staffRoleIds.some((rid) => member.roles.cache.has(rid));
}

function buildReportEmbed(report: {
  id: string;
  reporterId: string;
  reporterTag: string;
  targetType: string;
  targetUserId: string;
  targetUserTag: string;
  targetMessageId: string | null;
  channelId: string | null;
  source: string | null;
  reason: string;
  evidenceUrl: string | null;
  status: string;
  claimedById: string | null;
}) {
  const statusMap: Record<string, { label: string; color: number }> = {
    OPEN: { label: '🔴 Ouvert', color: COLORS.ERROR as number },
    CLAIMED: { label: '🟡 Pris en charge', color: COLORS.WARNING as number },
    RESOLVED: { label: '🟢 Traité', color: COLORS.SUCCESS as number },
    DISMISSED: { label: '⚪ Rejeté', color: COLORS.DARK as number },
  };
  const st = statusMap[report.status] ?? statusMap.OPEN;

  const embed = baseEmbed(st.color)
    .setTitle(`🚨 Signalement #${report.id.slice(-6).toUpperCase()} (${report.targetType === 'MESSAGE' ? 'Message' : 'Utilisateur'})`)
    .setDescription(`**Raison :** ${report.reason}`)
    .addFields(
      { name: 'Signalé par', value: `<@${report.reporterId}> (\`${report.reporterTag}\`)`, inline: true },
      { name: 'Cible', value: `<@${report.targetUserId}> (\`${report.targetUserTag}\`)`, inline: true },
      { name: 'Statut', value: st.label, inline: true },
      ...(report.channelId ? [{ name: 'Salon', value: `<#${report.channelId}>`, inline: true }] : []),
      ...(report.targetMessageId ? [{ name: 'Message ID', value: `\`${report.targetMessageId}\``, inline: true }] : []),
      ...(report.source ? [{ name: 'Source', value: report.source, inline: true }] : []),
      ...(report.claimedById ? [{ name: 'Pris en charge par', value: `<@${report.claimedById}>`, inline: true }] : []),
    );

  if (report.evidenceUrl) {
    embed.setImage(report.evidenceUrl);
  }
  return embed;
}

function buildReportButtons(reportId: string, closed = false) {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`report:claim:${reportId}`)
        .setLabel('Prendre en charge')
        .setEmoji('✋')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(closed),
      new ButtonBuilder()
        .setCustomId(`report:resolve:${reportId}`)
        .setLabel('Traiter')
        .setEmoji('✅')
        .setStyle(ButtonStyle.Success)
        .setDisabled(closed),
      new ButtonBuilder()
        .setCustomId(`report:ticket:${reportId}`)
        .setLabel('Ouvrir ticket')
        .setEmoji('🎫')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(closed),
      new ButtonBuilder()
        .setCustomId(`report:sanction:${reportId}`)
        .setLabel('Sanctionner')
        .setEmoji('🔨')
        .setStyle(ButtonStyle.Danger)
        .setDisabled(closed),
      new ButtonBuilder()
        .setCustomId(`report:dismiss:${reportId}`)
        .setLabel('Rejeter')
        .setEmoji('🗑️')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(closed),
    ),
  ];
}

export async function createAndDispatchReport(params: {
  guild: Guild;
  reporterId: string;
  reporterTag: string;
  targetType: 'USER' | 'MESSAGE';
  targetUserId: string;
  targetUserTag: string;
  targetMessageId?: string | null;
  channelId?: string | null;
  source?: string | null;
  reason: string;
  evidenceUrl?: string | null;
}) {
  const config = await getOrCreateGuildConfig(params.guild.id, params.guild.name);
  const report = await prisma.report.create({
    data: {
      guildId: params.guild.id,
      reporterId: params.reporterId,
      reporterTag: params.reporterTag,
      targetType: params.targetType,
      targetUserId: params.targetUserId,
      targetUserTag: params.targetUserTag,
      targetMessageId: params.targetMessageId ?? null,
      channelId: params.channelId ?? null,
      source: params.source ?? null,
      reason: params.reason,
      evidenceUrl: params.evidenceUrl ?? null,
      status: 'OPEN',
    },
  });

  const destChannelId = config.reportChannelId ?? config.logChannelId;
  if (destChannelId) {
    const ch = await params.guild.channels.fetch(destChannelId).catch(() => null);
    if (ch && ch.type === ChannelType.GuildText) {
      const staffRoles = parseJsonArray<string>(config.staffRoleIds);
      const sent = await ch
        .send({
          content: staffRoles.length ? staffRoles.map((r) => `<@&${r}>`).join(' ') : undefined,
          embeds: [buildReportEmbed(report)],
          components: buildReportButtons(report.id, false),
        })
        .catch(() => null);
      if (sent) {
        await prisma.report.update({
          where: { id: report.id },
          data: { reportMessageId: sent.id },
        });
      }
    }
  }

  return report;
}

export const reportsModule: BotModule = {
  name: 'reports',
  commands: [
    {
      category: 'Signalements',
      data: new SlashCommandBuilder()
        .setName('signaler')
        .setDescription('Signaler un comportement ou un message à l’équipe de modération')
        .addSubcommand((sub) =>
          sub
            .setName('utilisateur')
            .setDescription('Signaler un utilisateur au staff')
            .addUserOption((opt) => opt.setName('membre').setDescription('Utilisateur à signaler').setRequired(true))
            .addStringOption((opt) => opt.setName('raison').setDescription('Motif du signalement').setRequired(true).setMaxLength(1000))
            .addStringOption((opt) => opt.setName('source').setDescription('Salon ou contexte (optionnel)').setMaxLength(200))
            .addAttachmentOption((opt) => opt.setName('image').setDescription('Capture d’écran / preuve')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('message')
            .setDescription('Signaler un message précis au staff')
            .addStringOption((opt) => opt.setName('message_id').setDescription('ID du message dans ce salon').setRequired(true))
            .addStringOption((opt) => opt.setName('raison').setDescription('Motif du signalement').setRequired(true).setMaxLength(1000))
            .addAttachmentOption((opt) => opt.setName('image').setDescription('Capture d’écran / preuve')),
        ),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();

        if (sub === 'utilisateur') {
          const target = interaction.options.getUser('membre', true);
          const reason = interaction.options.getString('raison', true);
          const source = interaction.options.getString('source');
          const image = interaction.options.getAttachment('image');

          if (target.id === interaction.user.id) {
            await interaction.reply({ embeds: [errorEmbed('Action impossible', 'Vous ne pouvez pas vous signaler vous-même.')], flags: MessageFlags.Ephemeral });
            return;
          }

          const report = await createAndDispatchReport({
            guild: interaction.guild,
            reporterId: interaction.user.id,
            reporterTag: interaction.user.tag,
            targetType: 'USER',
            targetUserId: target.id,
            targetUserTag: target.tag,
            channelId: interaction.channelId,
            source,
            reason,
            evidenceUrl: image?.url ?? null,
          });

          await interaction.reply({
            embeds: [
              successEmbed(
                'Signalement transmis',
                `Votre signalement (#${report.id.slice(-6).toUpperCase()}) concernant **${target.tag}** a été transmis à la modération.`,
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const msgId = interaction.options.getString('message_id', true).trim();
        const reason = interaction.options.getString('raison', true);
        const image = interaction.options.getAttachment('image');

        if (!SNOWFLAKE_RE.test(msgId)) {
          await interaction.reply({
            embeds: [errorEmbed('Identifiant invalide', 'Veuillez fournir un ID de message Discord valide.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const textCh = interaction.channel as TextChannel | null;
        const msg = textCh ? await textCh.messages.fetch(msgId).catch(() => null) : null;
        if (!msg) {
          await interaction.reply({
            embeds: [errorEmbed('Message introuvable', 'Aucun message avec cet ID dans ce salon.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const report = await createAndDispatchReport({
          guild: interaction.guild,
          reporterId: interaction.user.id,
          reporterTag: interaction.user.tag,
          targetType: 'MESSAGE',
          targetUserId: msg.author.id,
          targetUserTag: msg.author.tag,
          targetMessageId: msg.id,
          channelId: msg.channelId,
          source: msg.content ? msg.content.slice(0, 180) : null,
          reason,
          evidenceUrl: image?.url ?? null,
        });

        await interaction.reply({
          embeds: [
            successEmbed(
              'Message signalé',
              `Votre signalement (#${report.id.slice(-6).toUpperCase()}) a été transmis à la modération.`,
            ),
          ],
          flags: MessageFlags.Ephemeral,
        });
      },
    },
  ],
  contextMenus: [
    {
      data: new ContextMenuCommandBuilder().setName('Signaler ce message').setType(ApplicationCommandType.Message),
      async execute(interaction) {
        if (!interaction.guild || !interaction.isMessageContextMenuCommand()) return;
        const targetMsg = interaction.targetMessage;
        const modal = new ModalBuilder()
          .setCustomId(`report:msgmodal:${targetMsg.id}:${targetMsg.author.id}:${targetMsg.channelId}`)
          .setTitle('Signaler ce message');
        modal.addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
              .setCustomId('raison')
              .setLabel('Raison du signalement')
              .setStyle(TextInputStyle.Paragraph)
              .setRequired(true)
              .setMaxLength(1000),
          ),
        );
        await interaction.showModal(modal);
      },
    },
    {
      data: new ContextMenuCommandBuilder().setName('Signaler cet utilisateur').setType(ApplicationCommandType.User),
      async execute(interaction) {
        if (!interaction.guild || !interaction.isUserContextMenuCommand()) return;
        const targetUser = interaction.targetUser;
        if (targetUser.id === interaction.user.id) {
          await interaction.reply({ embeds: [errorEmbed('Action impossible', 'Vous ne pouvez pas vous signaler vous-même.')], flags: MessageFlags.Ephemeral });
          return;
        }
        const modal = new ModalBuilder()
          .setCustomId(`report:usermodal:${targetUser.id}`)
          .setTitle(`Signaler ${targetUser.username}`.slice(0, 45));
        modal.addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
              .setCustomId('raison')
              .setLabel('Raison du signalement')
              .setStyle(TextInputStyle.Paragraph)
              .setRequired(true)
              .setMaxLength(1000),
          ),
        );
        await interaction.showModal(modal);
      },
    },
  ],
  modals: [
    {
      customIdPrefix: 'report:msgmodal:',
      async execute(interaction) {
        if (!interaction.guild) return;
        const [, , msgId, authorId, channelId] = interaction.customId.split(':');
        const reason = interaction.fields.getTextInputValue('raison').trim();
        const user = await interaction.client.users.fetch(authorId).catch(() => null);

        const report = await createAndDispatchReport({
          guild: interaction.guild,
          reporterId: interaction.user.id,
          reporterTag: interaction.user.tag,
          targetType: 'MESSAGE',
          targetUserId: authorId,
          targetUserTag: user?.tag ?? authorId,
          targetMessageId: msgId,
          channelId,
          reason,
        });

        await interaction.reply({
          embeds: [successEmbed('Message signalé', `Signalement #${report.id.slice(-6).toUpperCase()} transmis au staff.`)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },
    {
      customIdPrefix: 'report:usermodal:',
      async execute(interaction) {
        if (!interaction.guild) return;
        const targetUserId = interaction.customId.split(':')[2];
        const reason = interaction.fields.getTextInputValue('raison').trim();
        const user = await interaction.client.users.fetch(targetUserId).catch(() => null);

        const report = await createAndDispatchReport({
          guild: interaction.guild,
          reporterId: interaction.user.id,
          reporterTag: interaction.user.tag,
          targetType: 'USER',
          targetUserId,
          targetUserTag: user?.tag ?? targetUserId,
          channelId: interaction.channelId,
          reason,
        });

        await interaction.reply({
          embeds: [successEmbed('Utilisateur signalé', `Signalement #${report.id.slice(-6).toUpperCase()} transmis au staff.`)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },
  ],
  buttons: [
    {
      customIdPrefix: 'report:',
      async execute(interaction) {
        if (!interaction.guild) return;
        const [, action, reportId] = interaction.customId.split(':');
        if (!action || !reportId) return;

        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const staffRoles = parseJsonArray<string>(config.staffRoleIds);
        const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);

        if (!isReportStaff(member, staffRoles)) {
          await interaction.reply({
            embeds: [errorEmbed('Permission refusée', 'Seuls les membres du staff peuvent traiter les signalements.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const report = await prisma.report.findUnique({ where: { id: reportId } });
        if (!report || report.guildId !== interaction.guild.id) {
          await interaction.reply({ embeds: [errorEmbed('Introuvable', 'Ce signalement n’existe plus.')], flags: MessageFlags.Ephemeral });
          return;
        }

        if (action === 'claim') {
          const updated = await prisma.report.update({
            where: { id: report.id },
            data: { status: 'CLAIMED', claimedById: interaction.user.id, claimedByTag: interaction.user.tag },
          });
          await interaction.update({
            embeds: [buildReportEmbed(updated)],
            components: buildReportButtons(updated.id, false),
          });
          return;
        }

        if (action === 'resolve' || action === 'dismiss') {
          const nextStatus = action === 'resolve' ? 'RESOLVED' : 'DISMISSED';
          const updated = await prisma.report.update({
            where: { id: report.id },
            data: {
              status: nextStatus,
              claimedById: report.claimedById ?? interaction.user.id,
              claimedByTag: report.claimedByTag ?? interaction.user.tag,
              resolvedAt: new Date(),
            },
          });
          await interaction.update({
            embeds: [buildReportEmbed(updated)],
            components: buildReportButtons(updated.id, true),
          });
          return;
        }

        if (action === 'sanction') {
          const targetMember = await interaction.guild.members.fetch(report.targetUserId).catch(() => null);
          if (targetMember && targetMember.moderatable) {
            await targetMember.timeout(3_600_000, `Signalement #${report.id.slice(-6)} : ${report.reason}`).catch(() => null);
          }

          await prisma.warning.create({
            data: {
              guildId: interaction.guild.id,
              userId: report.targetUserId,
              moderatorId: interaction.user.id,
              moderatorTag: interaction.user.tag,
              reason: `[Signalement] ${report.reason}`,
            },
          });

          await logModerationAction({
            guild: interaction.guild,
            action: 'TIMEOUT',
            moderatorId: interaction.user.id,
            moderatorTag: interaction.user.tag,
            targetId: report.targetUserId,
            targetTag: report.targetUserTag,
            reason: `Sanction suite au signalement : ${report.reason}`,
          });

          const updated = await prisma.report.update({
            where: { id: report.id },
            data: {
              status: 'RESOLVED',
              claimedById: interaction.user.id,
              claimedByTag: interaction.user.tag,
              resolvedAt: new Date(),
            },
          });

          await interaction.update({
            embeds: [buildReportEmbed(updated)],
            components: buildReportButtons(updated.id, true),
          });
          await interaction.followUp({
            embeds: [modEmbed('Sanction appliquée', `<@${report.targetUserId}> a reçu un avertissement et une exclusion de 1h.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (action === 'ticket') {
          if (!config.modTickets) {
            await interaction.reply({ embeds: [errorEmbed('Tickets désactivés', 'Le module Tickets est désactivé.')], flags: MessageFlags.Ephemeral });
            return;
          }

          const channel = await interaction.guild.channels.create({
            name: `report-${report.id.slice(-5).toLowerCase()}`,
            type: ChannelType.GuildText,
            parent: config.ticketCategoryId ?? undefined,
            permissionOverwrites: [
              { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
              {
                id: report.reporterId,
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
              creatorId: report.reporterId,
              creatorTag: report.reporterTag,
              claimedById: interaction.user.id,
              claimedTag: interaction.user.tag,
              category: 'Signalement',
              status: 'OPEN',
            },
          });

          await channel.send({
            content: `<@${report.reporterId}> <@${interaction.user.id}>`,
            embeds: [
              infoEmbed(
                `Ticket ouvert depuis le signalement #${report.id.slice(-6).toUpperCase()}`,
                `**Cible :** <@${report.targetUserId}>\n**Raison :** ${report.reason}`,
              ),
            ],
          });

          await interaction.reply({
            embeds: [successEmbed('Ticket ouvert', `Salon créé : <#${channel.id}>`)],
            flags: MessageFlags.Ephemeral,
          });
        }
      },
    },
  ],
};
