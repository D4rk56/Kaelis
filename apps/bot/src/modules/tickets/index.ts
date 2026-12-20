import { parseJsonArray, parseModuleSettings, prisma } from '@bot/database';
import {
  MessageFlags,
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Guild,
  type TextChannel,
  type User,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, COLORS, errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig } from '../../utils/guild.js';
import { logModerationAction } from '../../utils/logger.js';

async function createTicketChannel(options: {
  guild: Guild;
  creator: User;
  category: string;
  subject?: string | null;
  maxOpenPerUser: number;
  clientUserId: string;
}): Promise<{ ok: true; channel: TextChannel } | { ok: false; error: string }> {
  const { guild, creator, category, subject, maxOpenPerUser, clientUserId } = options;
  const config = await getOrCreateGuildConfig(guild.id, guild.name);
  const settings = parseModuleSettings(config.moduleSettings).tickets;
  const staffRoles = parseJsonArray<string>(config.staffRoleIds);

  const openCount = await prisma.ticket.count({
    where: { guildId: guild.id, creatorId: creator.id, status: 'OPEN' },
  });

  if (openCount >= maxOpenPerUser) {
    return {
      ok: false,
      error: `Vous avez déjà atteint la limite de **${maxOpenPerUser}** ticket(s) ouvert(s) simultanément.`,
    };
  }

  const safeName = creator.username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'membre';
  const channel = await guild.channels.create({
    name: `ticket-${safeName}`,
    type: ChannelType.GuildText,
    parent: config.ticketCategoryId ?? undefined,
    permissionOverwrites: [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: creator.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
      },
      {
        id: clientUserId,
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
      guildId: guild.id,
      channelId: channel.id,
      creatorId: creator.id,
      creatorTag: creator.tag,
      category,
      status: 'OPEN',
    },
  });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('ticket:claim').setLabel('Réclamer').setEmoji('✋').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('ticket:close').setLabel('Fermer & Archiver').setEmoji('🔒').setStyle(ButtonStyle.Danger),
  );

  await channel.send({
    content: `<@${creator.id}> ${staffRoles.map((r) => `<@&${r}>`).join(' ')}`.trim(),
    embeds: [
      infoEmbed(
        `Ticket ouvert — ${category}`,
        `${subject ? `**Sujet :** ${subject}\n\n` : ''}${settings.welcomeMessage}`,
      ),
    ],
    components: [row],
  });

  return { ok: true, channel };
}

async function archiveAndCloseTicket(options: {
  guild: Guild;
  channel: TextChannel;
  actor: User;
  reason?: string | null;
}): Promise<{ ok: true; autoDeleted: boolean; messageCount: number } | { ok: false; error: string }> {
  const { guild, channel, actor, reason } = options;
  const ticket = await prisma.ticket.findUnique({ where: { channelId: channel.id } });
  if (!ticket) {
    return { ok: false, error: 'Ce salon n’est pas un ticket enregistré.' };
  }
  if (ticket.status === 'CLOSED') {
    return { ok: false, error: 'Ce ticket est déjà fermé.' };
  }

  const config = await getOrCreateGuildConfig(guild.id, guild.name);
  const settings = parseModuleSettings(config.moduleSettings).tickets;

  const messages = await channel.messages.fetch({ limit: 100 });
  const ordered = [...messages.values()].reverse();
  const transcript = ordered.map((m) => ({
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
      claimedById: ticket.claimedById ?? actor.id,
      claimedTag: ticket.claimedTag ?? actor.tag,
    },
  });

  await logModerationAction({
    guild,
    action: 'TICKET_CLOSE',
    moderatorId: actor.id,
    moderatorTag: actor.tag,
    targetId: ticket.creatorId,
    targetTag: ticket.creatorTag,
    channelId: ticket.channelId,
    reason: reason ?? `Ticket ${ticket.category} fermé (${transcript.length} messages archivés)`,
    metadata: { ticketId: ticket.id, category: ticket.category, messageCount: transcript.length },
  });

  if (config.ticketLogChannelId) {
    const logCh = await guild.channels.fetch(config.ticketLogChannelId).catch(() => null);
    if (logCh && logCh.type === ChannelType.GuildText) {
      const txt = ordered.map((m) => `[${m.createdAt.toISOString()}] ${m.author.tag}: ${m.content}`).join('\n');
      const file = new AttachmentBuilder(Buffer.from(txt || 'Aucun message', 'utf8'), {
        name: `transcript-${ticket.id}.txt`,
      });
      await logCh
        .send({
          embeds: [
            infoEmbed(
              `Transcript — ${ticket.category}`,
              `**Créateur :** <@${ticket.creatorId}> (\`${ticket.creatorTag}\`)\n**Fermé par :** <@${actor.id}>\n**Messages :** ${transcript.length}${reason ? `\n**Raison :** ${reason}` : ''}`,
            ),
          ],
          files: [file],
        })
        .catch(() => null);
    }
  }

  if (settings.autoDeleteOnClose) {
    setTimeout(() => {
      void channel.delete('Ticket fermé et archivé').catch(() => null);
    }, 3000);
  } else {
    await channel.permissionOverwrites.edit(ticket.creatorId, { SendMessages: false }).catch(() => null);
  }

  return { ok: true, autoDeleted: settings.autoDeleteOnClose, messageCount: transcript.length };
}

export const ticketsModule: BotModule = {
  name: 'tickets',
  commands: [
    {
      category: 'Tickets',
      data: new SlashCommandBuilder()
        .setName('ticket')
        .setDescription('Ouvrir un ticket ou envoyer le panneau interactif d’ouverture')
        .addSubcommand((sub) =>
          sub.setName('panneau').setDescription('Envoyer le panneau interactif d’ouverture de ticket (Staff)'),
        )
        .addSubcommand((sub) =>
          sub
            .setName('ouvrir')
            .setDescription('Ouvrir directement un ticket de support')
            .addStringOption((opt) =>
              opt
                .setName('categorie')
                .setDescription('Catégorie du ticket')
                .addChoices(
                  { name: 'Support général', value: 'Support' },
                  { name: 'Signalement', value: 'Plainte' },
                  { name: 'Partenariat', value: 'Partenariat' },
                  { name: 'Autre', value: 'Autre' },
                ),
            )
            .addStringOption((opt) => opt.setName('sujet').setDescription('Résumé bref de votre demande').setMaxLength(200)),
        ),
      async execute(interaction, _client, ctx) {
        if (!interaction.guild || !interaction.channel || interaction.channel.type !== ChannelType.GuildText) return;
        const sub = interaction.options.getSubcommand();

        if (sub === 'panneau') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            await interaction.reply({
              embeds: [errorEmbed('Permission refusée', 'La permission **Gérer le serveur** est requise pour envoyer le panneau.')],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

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
          await interaction.reply({ embeds: [successEmbed('Panneau envoyé', 'Le panneau de tickets est prêt.')], flags: MessageFlags.Ephemeral });
          return;
        }

        const category = interaction.options.getString('categorie') ?? 'Support';
        const subject = interaction.options.getString('sujet');
        const maxOpen = Math.max(
          1,
          Number(ctx?.customParams.maxOpenPerUser ?? ctx?.moduleSettings.tickets.maxOpenPerUser ?? 3),
        );

        const res = await createTicketChannel({
          guild: interaction.guild,
          creator: interaction.user,
          category,
          subject,
          maxOpenPerUser: maxOpen,
          clientUserId: interaction.client.user.id,
        });

        if (!res.ok) {
          await interaction.reply({ embeds: [errorEmbed('Limite atteinte', res.error)], flags: MessageFlags.Ephemeral });
          return;
        }

        await interaction.reply({
          embeds: [successEmbed('Ticket créé', `Votre ticket a été ouvert dans <#${res.channel.id}>.`)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },
    {
      category: 'Tickets',
      data: new SlashCommandBuilder()
        .setName('ticketmod')
        .setDescription('Outils staff pour gérer les tickets')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .addSubcommand((sub) =>
          sub
            .setName('ouvrir')
            .setDescription('Ouvrir un ticket pour un membre')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre concerné').setRequired(true))
            .addStringOption((opt) => opt.setName('categorie').setDescription('Catégorie'))
            .addStringOption((opt) => opt.setName('sujet').setDescription('Sujet du ticket')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('ajouter')
            .setDescription('Ajouter un membre ou un rôle au ticket actuel')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre à ajouter'))
            .addRoleOption((opt) => opt.setName('role').setDescription('Rôle à ajouter')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('retirer')
            .setDescription('Retirer un membre du ticket actuel')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre à retirer').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('renommer')
            .setDescription('Renommer le salon du ticket actuel')
            .addStringOption((opt) => opt.setName('nom').setDescription('Nouveau nom du salon').setRequired(true).setMaxLength(50)),
        )
        .addSubcommand((sub) => sub.setName('reclamer').setDescription('Prendre en charge le ticket actuel'))
        .addSubcommand((sub) =>
          sub
            .setName('fermer')
            .setDescription('Fermer et archiver le ticket actuel')
            .addStringOption((opt) => opt.setName('raison').setDescription('Raison de la fermeture')),
        )
        .addSubcommand((sub) => sub.setName('transcript').setDescription('Générer la transcription du ticket actuel'))
        .addSubcommand((sub) =>
          sub
            .setName('configurer')
            .setDescription('Configurer la catégorie, les logs, les rôles staff et les limites')
            .addChannelOption((opt) =>
              opt.setName('categorie').setDescription('Catégorie Discord des tickets').addChannelTypes(ChannelType.GuildCategory),
            )
            .addChannelOption((opt) =>
              opt.setName('salon_logs').setDescription('Salon des transcripts').addChannelTypes(ChannelType.GuildText),
            )
            .addRoleOption((opt) => opt.setName('role_staff').setDescription('Rôle staff ayant accès aux tickets'))
            .addIntegerOption((opt) =>
              opt.setName('max_ouverts').setDescription('Tickets ouverts max par utilisateur (1-10)').setMinValue(1).setMaxValue(10),
            )
            .addBooleanOption((opt) =>
              opt.setName('suppression_auto').setDescription('Supprimer automatiquement le salon à la fermeture'),
            ),
        ),
      async execute(interaction) {
        if (!interaction.guild || !interaction.channel) return;
        const sub = interaction.options.getSubcommand();

        if (sub === 'configurer') {
          const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
          const settings = parseModuleSettings(config.moduleSettings);
          const category = interaction.options.getChannel('categorie');
          const logCh = interaction.options.getChannel('salon_logs');
          const staffRole = interaction.options.getRole('role_staff');
          const maxOpen = interaction.options.getInteger('max_ouverts');
          const autoDelete = interaction.options.getBoolean('suppression_auto');

          const staffRoles = parseJsonArray<string>(config.staffRoleIds);
          if (staffRole && !staffRoles.includes(staffRole.id)) {
            staffRoles.push(staffRole.id);
          }
          if (maxOpen !== null) settings.tickets.maxOpenPerUser = maxOpen;
          if (autoDelete !== null) settings.tickets.autoDeleteOnClose = autoDelete;

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: {
              ...(category ? { ticketCategoryId: category.id } : {}),
              ...(logCh ? { ticketLogChannelId: logCh.id } : {}),
              staffRoleIds: JSON.stringify(staffRoles),
              moduleSettings: JSON.stringify(settings),
            },
          });

          await interaction.reply({
            embeds: [successEmbed('Configuration tickets mise à jour', 'Les paramètres des tickets ont été enregistrés.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'ouvrir') {
          const target = interaction.options.getUser('membre', true);
          const category = interaction.options.getString('categorie') ?? 'Support';
          const subject = interaction.options.getString('sujet');
          const res = await createTicketChannel({
            guild: interaction.guild,
            creator: target,
            category,
            subject,
            maxOpenPerUser: 10,
            clientUserId: interaction.client.user.id,
          });
          if (!res.ok) {
            await interaction.reply({ embeds: [errorEmbed('Impossible', res.error)], flags: MessageFlags.Ephemeral });
            return;
          }
          await interaction.reply({
            embeds: [successEmbed('Ticket créé', `Ticket ouvert pour **${target.tag}** : <#${res.channel.id}>.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const ticket = await prisma.ticket.findUnique({ where: { channelId: interaction.channelId } });
        if (!ticket) {
          await interaction.reply({ embeds: [errorEmbed('Erreur', 'Cette commande doit être utilisée dans un salon de ticket.')], flags: MessageFlags.Ephemeral });
          return;
        }

        const textCh = interaction.channel as TextChannel;

        if (sub === 'ajouter') {
          const user = interaction.options.getUser('membre');
          const role = interaction.options.getRole('role');
          if (!user && !role) {
            await interaction.reply({ embeds: [errorEmbed('Cible manquante', 'Précisez un `membre` ou un `role`.')], flags: MessageFlags.Ephemeral });
            return;
          }
          if (user) {
            await textCh.permissionOverwrites.edit(user.id, {
              ViewChannel: true,
              SendMessages: true,
              ReadMessageHistory: true,
            });
          }
          if (role) {
            await textCh.permissionOverwrites.edit(role.id, {
              ViewChannel: true,
              SendMessages: true,
              ReadMessageHistory: true,
            });
          }
          await interaction.reply({
            embeds: [
              successEmbed(
                'Accès ajouté',
                `${user ? `<@${user.id}> ` : ''}${role ? `<@&${role.id}>` : ''} a été ajouté(e) au ticket.`.trim(),
              ),
            ],
          });
          return;
        }

        if (sub === 'retirer') {
          const user = interaction.options.getUser('membre', true);
          await textCh.permissionOverwrites.delete(user.id).catch(() => null);
          await interaction.reply({ embeds: [successEmbed('Accès retiré', `<@${user.id}> a été retiré du ticket.`)] });
          return;
        }

        if (sub === 'renommer') {
          const newName = interaction.options.getString('nom', true).trim();
          await textCh.setName(newName);
          await interaction.reply({ embeds: [successEmbed('Ticket renommé', `Salon renommé en **${newName}**.`)] });
          return;
        }

        if (sub === 'reclamer') {
          await prisma.ticket.update({
            where: { id: ticket.id },
            data: { claimedById: interaction.user.id, claimedTag: interaction.user.tag },
          });
          await interaction.reply({ embeds: [successEmbed('Ticket réclamé', `<@${interaction.user.id}> prend en charge ce ticket.`)] });
          return;
        }

        if (sub === 'transcript') {
          const messages = await textCh.messages.fetch({ limit: 100 });
          const txt = [...messages.values()]
            .reverse()
            .map((m) => `[${m.createdAt.toISOString()}] ${m.author.tag}: ${m.content}`)
            .join('\n');
          const file = new AttachmentBuilder(Buffer.from(txt || 'Aucun message', 'utf8'), {
            name: `transcript-${ticket.id}.txt`,
          });
          await interaction.reply({
            embeds: [successEmbed('Transcription générée', `${messages.size} message(s) exporté(s).`)],
            files: [file],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'fermer') {
          const reason = interaction.options.getString('raison');
          await interaction.reply({ embeds: [infoEmbed('Fermeture en cours', 'Sauvegarde du transcript...')] });
          const result = await archiveAndCloseTicket({
            guild: interaction.guild,
            channel: textCh,
            actor: interaction.user,
            reason,
          });
          if (!result.ok) {
            await interaction.followUp({ embeds: [errorEmbed('Erreur', result.error)], flags: MessageFlags.Ephemeral });
            return;
          }
          if (!result.autoDeleted) {
            const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder().setCustomId('ticket:delete').setLabel('Supprimer le salon').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
            );
            await interaction.editReply({
              embeds: [successEmbed('Ticket fermé', `Archive enregistrée (${result.messageCount} message(s)).`)],
              components: [row],
            });
          }
        }
      },
    },
  ],
  buttons: [
    {
      customIdPrefix: 'ticket:open:',
      async execute(interaction, _client, ctx) {
        if (!interaction.guild) return;
        const category = interaction.customId.split(':')[2] ?? 'Support';
        const maxOpen = Math.max(1, Number(ctx?.moduleSettings.tickets.maxOpenPerUser ?? 3));

        const res = await createTicketChannel({
          guild: interaction.guild,
          creator: interaction.user,
          category,
          maxOpenPerUser: maxOpen,
          clientUserId: interaction.client.user.id,
        });

        if (!res.ok) {
          await interaction.reply({ embeds: [errorEmbed('Ticket impossible', res.error)], flags: MessageFlags.Ephemeral });
          return;
        }

        await interaction.reply({
          embeds: [successEmbed('Ticket créé', `Votre ticket a été ouvert dans <#${res.channel.id}>.`)],
          flags: MessageFlags.Ephemeral,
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
        await interaction.reply({ embeds: [infoEmbed('Fermeture en cours', 'Sauvegarde du transcript...')] });

        const result = await archiveAndCloseTicket({
          guild: interaction.guild,
          channel: interaction.channel as TextChannel,
          actor: interaction.user,
        });

        if (!result.ok) {
          await interaction.editReply({ embeds: [errorEmbed('Erreur', result.error)] });
          return;
        }

        if (!result.autoDeleted) {
          const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId('ticket:delete').setLabel('Supprimer le salon').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
          );
          await interaction.editReply({
            embeds: [successEmbed('Ticket fermé', `Archive enregistrée (${result.messageCount} message(s)).`)],
            components: [row],
          });
        }
      },
    },
    {
      customIdPrefix: 'ticket:delete',
      async execute(interaction) {
        if (!interaction.guild || !interaction.channel) return;
        await interaction.reply({ embeds: [infoEmbed('Suppression', 'Ce salon va être supprimé dans 2 secondes...')], flags: MessageFlags.Ephemeral });
        setTimeout(() => {
          void interaction.channel?.delete('Suppression manuelle du ticket fermé').catch(() => null);
        }, 2000);
      },
    },
  ],
};
