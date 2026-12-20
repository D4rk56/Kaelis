import { prisma } from '@bot/database';
import {
  MessageFlags,
  AttachmentBuilder,
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Role,
  type TextChannel,
} from 'discord.js';
import type { SlashCommand } from '../../core/BotClient.js';
import { formatDuration, parseDuration } from '../../utils/duration.js';
import { errorEmbed, infoEmbed, modEmbed, successEmbed, warningEmbed } from '../../utils/embeds.js';
import { logModerationAction } from '../../utils/logger.js';

const SNOWFLAKE_RE = /^\d{17,20}$/;
const FOURTEEN_DAYS_MS = 14 * 86_400_000;

export const moderationCommands: SlashCommand[] = [
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('ban')
      .setDescription('Bannir un membre définitivement ou temporairement')
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
      .addUserOption((opt) => opt.setName('membre').setDescription('Membre à bannir').setRequired(true))
      .addStringOption((opt) => opt.setName('raison').setDescription('Raison du bannissement'))
      .addIntegerOption((opt) =>
        opt
          .setName('jours_messages')
          .setDescription('Jours de messages à supprimer (0-7)')
          .setMinValue(0)
          .setMaxValue(7),
      )
      .addStringOption((opt) =>
        opt.setName('temps').setDescription('Durée du bannissement temporaire (ex: 30m, 24h, 7d, 2w)'),
      )
      .addStringOption((opt) => opt.setName('contexte').setDescription('Contexte interne pour le casier'))
      .addAttachmentOption((opt) => opt.setName('image').setDescription('Preuve / capture d’écran')),
    async execute(interaction, _client, ctx) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('membre', true);
      const defaultReason = String(ctx?.customParams.defaultReason ?? 'Aucune raison fournie');
      const dmTarget = Boolean(ctx?.customParams.dmTarget ?? true);
      const defaultDeleteDays = Number(ctx?.customParams.defaultDeleteDays ?? 0);

      const reason = interaction.options.getString('raison') ?? defaultReason;
      const deleteDays = interaction.options.getInteger('jours_messages') ?? defaultDeleteDays;
      const tempsRaw = interaction.options.getString('temps');
      const context = interaction.options.getString('contexte');
      const image = interaction.options.getAttachment('image');

      let durationMs: number | null = null;
      if (tempsRaw) {
        durationMs = parseDuration(tempsRaw, { minMs: 60_000, maxMs: 365 * 86_400_000 });
        if (!durationMs) {
          await interaction.reply({
            embeds: [errorEmbed('Durée invalide', 'Format attendu : `30m`, `12h`, `7d`, `2w` (entre 1 min et 365 jours).')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
      }

      if (target.id === interaction.user.id) {
        await interaction.reply({ embeds: [errorEmbed('Action impossible', 'Vous ne pouvez pas vous bannir vous-même.')], flags: MessageFlags.Ephemeral });
        return;
      }

      const member = await interaction.guild.members.fetch(target.id).catch(() => null);
      if (member && !member.bannable) {
        await interaction.reply({ embeds: [errorEmbed('Action impossible', 'Je ne peux pas bannir ce membre (rôle trop élevé).')], flags: MessageFlags.Ephemeral });
        return;
      }

      if (dmTarget) {
        const dmDesc = [
          `Vous avez été banni de **${interaction.guild.name}**.`,
          `**Raison :** ${reason}`,
          ...(durationMs ? [`**Durée :** ${formatDuration(durationMs)}`] : []),
        ].join('\n');
        await target.send({ embeds: [modEmbed('Bannissement', dmDesc)] }).catch(() => null);
      }

      await interaction.guild.members.ban(target.id, {
        reason: `${interaction.user.tag} : ${reason}`,
        deleteMessageSeconds: Math.min(7, Math.max(0, deleteDays)) * 86400,
      });

      let expiresAt: Date | null = null;
      if (durationMs) {
        expiresAt = new Date(Date.now() + durationMs);
        await prisma.tempSanction.create({
          data: {
            guildId: interaction.guild.id,
            userId: target.id,
            type: 'BAN',
            reason,
            expiresAt,
          },
        });
      }

      await logModerationAction({
        guild: interaction.guild,
        action: 'BAN',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        targetId: target.id,
        targetTag: target.tag,
        channelId: interaction.channelId,
        reason,
        metadata: {
          durationMs,
          expiresAt: expiresAt?.toISOString() ?? null,
          context: context ?? null,
          imageUrl: image?.url ?? null,
        },
      });

      const details = [
        `**${target.tag}** a été banni${durationMs ? ` pour **${formatDuration(durationMs)}**` : ''}.`,
        `**Raison :** ${reason}`,
        ...(expiresAt ? [`**Fin prévue :** <t:${Math.floor(expiresAt.getTime() / 1000)}:R>`] : []),
        ...(context ? [`**Contexte :** ${context}`] : []),
      ].join('\n');

      const embed = modEmbed('Membre banni', details);
      if (image?.url) embed.setImage(image.url);
      await interaction.reply({ embeds: [embed] });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('deban')
      .setDescription('Débannir un utilisateur via son identifiant Discord')
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
      .addStringOption((opt) => opt.setName('utilisateur_id').setDescription('ID Discord de l’utilisateur').setRequired(true))
      .addStringOption((opt) => opt.setName('raison').setDescription('Raison du débannissement'))
      .addStringOption((opt) => opt.setName('contexte').setDescription('Contexte interne')),
    async execute(interaction) {
      if (!interaction.guild) return;
      const userId = interaction.options.getString('utilisateur_id', true).trim();
      const reason = interaction.options.getString('raison') ?? 'Aucune raison fournie';
      const context = interaction.options.getString('contexte');

      if (!SNOWFLAKE_RE.test(userId)) {
        await interaction.reply({
          embeds: [errorEmbed('Identifiant invalide', 'Veuillez fournir un identifiant Discord numérique valide (17 à 20 chiffres).')],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      try {
        const user = await interaction.guild.members.unban(userId, `${interaction.user.tag} : ${reason}`);
        await prisma.tempSanction.updateMany({
          where: { guildId: interaction.guild.id, userId, type: 'BAN', completed: false },
          data: { completed: true },
        });

        await logModerationAction({
          guild: interaction.guild,
          action: 'UNBAN',
          moderatorId: interaction.user.id,
          moderatorTag: interaction.user.tag,
          targetId: userId,
          targetTag: user?.tag ?? userId,
          channelId: interaction.channelId,
          reason,
          metadata: { context: context ?? null },
        });

        await interaction.reply({
          embeds: [
            successEmbed(
              'Utilisateur débanni',
              `L'utilisateur \`${user?.tag ?? userId}\` a été débanni.\n**Raison :** ${reason}${context ? `\n**Contexte :** ${context}` : ''}`,
            ),
          ],
        });
      } catch {
        await interaction.reply({
          embeds: [errorEmbed('Débannissement impossible', 'Cet identifiant est introuvable dans la liste des bans.')],
          flags: MessageFlags.Ephemeral,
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
      .addStringOption((opt) => opt.setName('raison').setDescription('Raison de l’expulsion'))
      .addStringOption((opt) => opt.setName('contexte').setDescription('Contexte interne'))
      .addAttachmentOption((opt) => opt.setName('image').setDescription('Preuve / capture d’écran')),
    async execute(interaction, _client, ctx) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('membre', true);
      const reason = interaction.options.getString('raison') ?? 'Aucune raison fournie';
      const context = interaction.options.getString('contexte');
      const image = interaction.options.getAttachment('image');
      const dmTarget = Boolean(ctx?.customParams.dmTarget ?? true);

      const member = await interaction.guild.members.fetch(target.id).catch(() => null);
      if (!member || !member.kickable) {
        await interaction.reply({ embeds: [errorEmbed('Action impossible', 'Je ne peux pas expulser ce membre.')], flags: MessageFlags.Ephemeral });
        return;
      }

      if (dmTarget) {
        await target
          .send({ embeds: [modEmbed('Expulsion', `Vous avez été expulsé de **${interaction.guild.name}**.\n**Raison :** ${reason}`)] })
          .catch(() => null);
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
        metadata: { context: context ?? null, imageUrl: image?.url ?? null },
      });

      const embed = modEmbed(
        'Membre expulsé',
        `**${target.tag}** a été expulsé.\n**Raison :** ${reason}${context ? `\n**Contexte :** ${context}` : ''}`,
      );
      if (image?.url) embed.setImage(image.url);
      await interaction.reply({ embeds: [embed] });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('exclure')
      .setDescription('Exclure temporairement un membre (timeout / mute)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) => opt.setName('membre').setDescription('Membre à exclure').setRequired(true))
      .addIntegerOption((opt) =>
        opt
          .setName('minutes')
          .setDescription('Durée en minutes (0 pour lever l’exclusion)')
          .setMinValue(0)
          .setMaxValue(40320),
      )
      .addStringOption((opt) => opt.setName('raison').setDescription('Raison de l’exclusion'))
      .addStringOption((opt) => opt.setName('duree').setDescription('Durée formatée (ex: 15m, 2h, 3d — prioritaire sur minutes)'))
      .addStringOption((opt) => opt.setName('contexte').setDescription('Contexte interne'))
      .addAttachmentOption((opt) => opt.setName('image').setDescription('Preuve / capture d’écran')),
    async execute(interaction, _client, ctx) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('membre', true);
      const minutesOpt = interaction.options.getInteger('minutes');
      const dureeRaw = interaction.options.getString('duree');
      const reason = interaction.options.getString('raison') ?? 'Aucune raison fournie';
      const context = interaction.options.getString('contexte');
      const image = interaction.options.getAttachment('image');

      const defaultMinutes = Number(ctx?.customParams.defaultMinutes ?? 10);
      const dmTarget = Boolean(ctx?.customParams.dmTarget ?? true);

      let durationMs: number | null = null;
      let isLift = false;

      if (dureeRaw) {
        const parsed = parseDuration(dureeRaw, { minMs: 1_000, maxMs: 28 * 86_400_000 });
        if (!parsed) {
          await interaction.reply({
            embeds: [errorEmbed('Durée invalide', 'Format attendu : `30s`, `15m`, `2h`, `7d` (max 28 jours pour un timeout Discord).')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        durationMs = parsed;
      } else if (minutesOpt !== null) {
        if (minutesOpt === 0) {
          isLift = true;
        } else {
          durationMs = minutesOpt * 60_000;
        }
      } else {
        durationMs = Math.max(1, defaultMinutes) * 60_000;
      }

      const member = await interaction.guild.members.fetch(target.id).catch(() => null);
      if (!member || !member.moderatable) {
        await interaction.reply({ embeds: [errorEmbed('Action impossible', 'Je ne peux pas exclure ce membre.')], flags: MessageFlags.Ephemeral });
        return;
      }

      if (!isLift && durationMs && dmTarget) {
        await target
          .send({
            embeds: [
              modEmbed(
                'Exclusion temporaire',
                `Vous avez été exclu temporairement sur **${interaction.guild.name}** pendant **${formatDuration(durationMs)}**.\n**Raison :** ${reason}`,
              ),
            ],
          })
          .catch(() => null);
      }

      await member.timeout(isLift ? null : durationMs, `${interaction.user.tag} : ${reason}`);

      const durationMinutes = isLift ? 0 : Math.round((durationMs ?? 0) / 60_000);
      await logModerationAction({
        guild: interaction.guild,
        action: 'TIMEOUT',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        targetId: target.id,
        targetTag: target.tag,
        channelId: interaction.channelId,
        reason,
        metadata: { durationMinutes, durationMs, context: context ?? null, imageUrl: image?.url ?? null },
      });

      const msg = isLift
        ? `L'exclusion de **${target.tag}** a été levée.`
        : `**${target.tag}** est exclu pendant **${formatDuration(durationMs ?? 0)}**.\n**Raison :** ${reason}${context ? `\n**Contexte :** ${context}` : ''}`;

      const embed = modEmbed('Exclusion temporaire', msg);
      if (image?.url) embed.setImage(image.url);
      await interaction.reply({ embeds: [embed] });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('avertir')
      .setDescription('Donner un avertissement à un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) => opt.setName('membre').setDescription('Membre à avertir').setRequired(true))
      .addStringOption((opt) => opt.setName('raison').setDescription('Raison de l’avertissement').setRequired(true))
      .addStringOption((opt) => opt.setName('contexte').setDescription('Contexte interne'))
      .addAttachmentOption((opt) => opt.setName('image').setDescription('Preuve / capture d’écran')),
    async execute(interaction, _client, ctx) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('membre', true);
      const reason = interaction.options.getString('raison', true);
      const context = interaction.options.getString('contexte');
      const image = interaction.options.getAttachment('image');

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
        metadata: { totalWarnings: count, context: context ?? null, imageUrl: image?.url ?? null },
      });

      await target
        .send({
          embeds: [
            warningEmbed(
              'Avertissement reçu',
              `Vous avez reçu un avertissement sur **${interaction.guild.name}**.\n**Raison :** ${reason}\n**Total :** ${count} avertissement(s).`,
            ),
          ],
        })
        .catch(() => null);

      const threshold = Number(ctx?.customParams.autoEscalateThreshold ?? 3);
      const escalationAction = String(ctx?.customParams.escalationAction ?? 'TIMEOUT_1H');
      let escalationSummary = '';

      if (threshold > 0 && count >= threshold && escalationAction !== 'NONE') {
        const member = await interaction.guild.members.fetch(target.id).catch(() => null);
        if (escalationAction === 'TIMEOUT_1H' && member?.moderatable) {
          await member.timeout(3_600_000, `Escalade automatique (${count} avertissements)`).catch(() => null);
          await logModerationAction({
            guild: interaction.guild,
            action: 'TIMEOUT',
            moderatorId: interaction.client.user.id,
            moderatorTag: 'Escalade Auto',
            targetId: target.id,
            targetTag: target.tag,
            reason: `Seuil d’avertissements atteint (${count}/${threshold}) — Exclusion 1h`,
            metadata: { durationMinutes: 60 },
          });
          escalationSummary = `\n⚡ **Escalade automatique :** Exclusion de **1 heure** appliquée (seuil ${count}/${threshold}).`;
        } else if (escalationAction === 'KICK' && member?.kickable) {
          await member.kick(`Escalade automatique (${count} avertissements)`).catch(() => null);
          await logModerationAction({
            guild: interaction.guild,
            action: 'KICK',
            moderatorId: interaction.client.user.id,
            moderatorTag: 'Escalade Auto',
            targetId: target.id,
            targetTag: target.tag,
            reason: `Seuil d’avertissements atteint (${count}/${threshold}) — Expulsion`,
          });
          escalationSummary = `\n⚡ **Escalade automatique :** Membre **expulsé** (seuil ${count}/${threshold}).`;
        } else if (escalationAction === 'BAN' && (!member || member.bannable)) {
          await interaction.guild.members.ban(target.id, { reason: `Escalade automatique (${count} avertissements)` }).catch(() => null);
          await logModerationAction({
            guild: interaction.guild,
            action: 'BAN',
            moderatorId: interaction.client.user.id,
            moderatorTag: 'Escalade Auto',
            targetId: target.id,
            targetTag: target.tag,
            reason: `Seuil d’avertissements atteint (${count}/${threshold}) — Bannissement`,
          });
          escalationSummary = `\n⚡ **Escalade automatique :** Membre **banni** (seuil ${count}/${threshold}).`;
        }
      }

      const embed = warningEmbed(
        'Membre averti',
        `**${target.tag}** a reçu un avertissement.\n**Raison :** ${reason}\n**Total :** ${count} avertissement(s).${
          context ? `\n**Contexte :** ${context}` : ''
        }${escalationSummary}`,
      );
      if (image?.url) embed.setImage(image.url);
      await interaction.reply({ embeds: [embed] });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('avertissements')
      .setDescription('Voir, supprimer ou réinitialiser les avertissements d’un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) => opt.setName('membre').setDescription('Membre concerné').setRequired(true))
      .addBooleanOption((opt) => opt.setName('reinitialiser').setDescription('Supprimer tous les avertissements'))
      .addStringOption((opt) => opt.setName('supprimer_id').setDescription('ID exact d’un avertissement à supprimer')),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('membre', true);
      const reset = interaction.options.getBoolean('reinitialiser') ?? false;
      const deleteId = interaction.options.getString('supprimer_id')?.trim();

      if (deleteId) {
        const res = await prisma.warning.deleteMany({
          where: { id: deleteId, guildId: interaction.guild.id, userId: target.id },
        });
        if (res.count === 0) {
          await interaction.reply({
            embeds: [errorEmbed('Introuvable', `Aucun avertissement \`${deleteId}\` trouvé pour **${target.tag}**.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        await logModerationAction({
          guild: interaction.guild,
          action: 'UNWARN',
          moderatorId: interaction.user.id,
          moderatorTag: interaction.user.tag,
          targetId: target.id,
          targetTag: target.tag,
          reason: `Suppression de l’avertissement ${deleteId}`,
        });
        await interaction.reply({
          embeds: [successEmbed('Avertissement supprimé', `L’avertissement \`${deleteId}\` de **${target.tag}** a été retiré.`)],
        });
        return;
      }

      if (reset) {
        const res = await prisma.warning.deleteMany({ where: { guildId: interaction.guild.id, userId: target.id } });
        await logModerationAction({
          guild: interaction.guild,
          action: 'UNWARN',
          moderatorId: interaction.user.id,
          moderatorTag: interaction.user.tag,
          targetId: target.id,
          targetTag: target.tag,
          reason: `Réinitialisation des avertissements (${res.count})`,
        });
        await interaction.reply({
          embeds: [successEmbed('Avertissements effacés', `Tous les avertissements de **${target.tag}** (${res.count}) ont été supprimés.`)],
        });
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
            `**${i + 1}.** ${w.reason}\n   └ ID \`${w.id}\` • Par <@${w.moderatorId}> • <t:${Math.floor(w.createdAt.getTime() / 1000)}:R>`,
        )
        .join('\n\n');

      await interaction.reply({ embeds: [modEmbed(`Avertissements de ${target.tag} (${warns.length})`, list)] });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('effacer')
      .setDescription('Supprimer rapidement des messages avec filtres optionnels')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addIntegerOption((opt) =>
        opt.setName('nombre').setDescription('Nombre de messages (1 à 100)').setRequired(true).setMinValue(1).setMaxValue(100),
      )
      .addUserOption((opt) => opt.setName('membre').setDescription('Supprimer uniquement les messages de ce membre'))
      .addStringOption((opt) => opt.setName('contient').setDescription('Supprimer les messages contenant ce texte'))
      .addBooleanOption((opt) => opt.setName('bots_seulement').setDescription('Supprimer uniquement les messages de bots'))
      .addBooleanOption((opt) => opt.setName('liens_seulement').setDescription('Supprimer uniquement les messages contenant un lien')),
    async execute(interaction, _client, ctx) {
      if (!interaction.guild || !interaction.channel || interaction.channel.type !== ChannelType.GuildText) {
        await interaction.reply({ embeds: [errorEmbed('Salon invalide', 'Utilisez cette commande dans un salon textuel.')], flags: MessageFlags.Ephemeral });
        return;
      }

      const requestedAmount = interaction.options.getInteger('nombre', true);
      const maxMessages = Math.min(100, Math.max(1, Number(ctx?.customParams.maxMessages ?? 100)));
      const effectiveAmount = Math.min(requestedAmount, maxMessages);

      const targetMember = interaction.options.getUser('membre');
      const contains = interaction.options.getString('contient')?.toLowerCase();
      const botsOnly = interaction.options.getBoolean('bots_seulement') ?? false;
      const linksOnly = interaction.options.getBoolean('liens_seulement') ?? false;

      const hasFilters = Boolean(targetMember || contains || botsOnly || linksOnly);
      const channel = interaction.channel as TextChannel;

      const fetched = await channel.messages.fetch({ limit: hasFilters ? 100 : effectiveAmount });
      const cutoff = Date.now() - FOURTEEN_DAYS_MS;

      const matching = [...fetched.values()]
        .filter((m) => m.createdTimestamp > cutoff)
        .filter((m) => {
          if (targetMember && m.author.id !== targetMember.id) return false;
          if (botsOnly && !m.author.bot) return false;
          if (contains && !m.content.toLowerCase().includes(contains)) return false;
          if (linksOnly && !/https?:\/\/\S+/i.test(m.content)) return false;
          return true;
        })
        .slice(0, effectiveAmount);

      if (matching.length === 0) {
        await interaction.reply({
          embeds: [warningEmbed('Aucun message supprimé', 'Aucun message récent (< 14 jours) ne correspond aux critères.')],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const deleted = await channel.bulkDelete(matching, true);

      await logModerationAction({
        guild: interaction.guild,
        action: 'CLEAR',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        channelId: interaction.channelId,
        reason: `${deleted.size} message(s) supprimé(s)`,
        metadata: {
          count: deleted.size,
          requestedAmount,
          maxMessages,
          filterMember: targetMember?.id ?? null,
          filterContains: contains ?? null,
          botsOnly,
          linksOnly,
        },
      });

      const capNote = requestedAmount > maxMessages ? `\n*(Plafonné à **${maxMessages}** selon la configuration du serveur.)*` : '';
      await interaction.reply({
        embeds: [successEmbed('Messages supprimés', `**${deleted.size}** message(s) ont été effacés.${capNote}`)],
        flags: MessageFlags.Ephemeral,
      });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('verrouiller')
      .setDescription('Verrouiller un salon pour empêcher l’envoi de messages')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addStringOption((opt) => opt.setName('raison').setDescription('Raison du verrouillage'))
      .addChannelOption((opt) =>
        opt.setName('salon').setDescription('Salon à verrouiller (défaut : salon actuel)').addChannelTypes(ChannelType.GuildText),
      )
      .addRoleOption((opt) => opt.setName('role').setDescription('Rôle ciblé (défaut : @everyone)')),
    async execute(interaction) {
      if (!interaction.guild) return;
      const targetChannel = (interaction.options.getChannel('salon') ?? interaction.channel) as TextChannel | null;
      if (!targetChannel || targetChannel.type !== ChannelType.GuildText) {
        await interaction.reply({ embeds: [errorEmbed('Salon invalide', 'Sélectionnez un salon textuel.')], flags: MessageFlags.Ephemeral });
        return;
      }
      const targetRole = (interaction.options.getRole('role') as Role | null) ?? interaction.guild.roles.everyone;
      const reason = interaction.options.getString('raison') ?? 'Salon verrouillé par la modération';

      await targetChannel.permissionOverwrites.edit(targetRole, { SendMessages: false });
      await logModerationAction({
        guild: interaction.guild,
        action: 'LOCK',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        channelId: targetChannel.id,
        reason,
        metadata: { roleId: targetRole.id },
      });

      await interaction.reply({
        embeds: [
          modEmbed(
            'Salon verrouillé',
            `<#${targetChannel.id}> est verrouillé pour <@&${targetRole.id}>.\n**Raison :** ${reason}`,
          ),
        ],
      });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('deverrouiller')
      .setDescription('Déverrouiller un salon précédemment verrouillé')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addChannelOption((opt) =>
        opt.setName('salon').setDescription('Salon à déverrouiller (défaut : salon actuel)').addChannelTypes(ChannelType.GuildText),
      )
      .addRoleOption((opt) => opt.setName('role').setDescription('Rôle ciblé (défaut : @everyone)')),
    async execute(interaction) {
      if (!interaction.guild) return;
      const targetChannel = (interaction.options.getChannel('salon') ?? interaction.channel) as TextChannel | null;
      if (!targetChannel || targetChannel.type !== ChannelType.GuildText) {
        await interaction.reply({ embeds: [errorEmbed('Salon invalide', 'Sélectionnez un salon textuel.')], flags: MessageFlags.Ephemeral });
        return;
      }
      const targetRole = (interaction.options.getRole('role') as Role | null) ?? interaction.guild.roles.everyone;

      await targetChannel.permissionOverwrites.edit(targetRole, { SendMessages: null });
      await logModerationAction({
        guild: interaction.guild,
        action: 'UNLOCK',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        channelId: targetChannel.id,
        reason: 'Salon déverrouillé',
        metadata: { roleId: targetRole.id },
      });

      await interaction.reply({
        embeds: [successEmbed('Salon déverrouillé', `<#${targetChannel.id}> est de nouveau ouvert pour <@&${targetRole.id}>.`)],
      });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('mode-lent')
      .setDescription('Configurer le délai entre deux messages dans un salon')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addIntegerOption((opt) =>
        opt.setName('secondes').setDescription('Délai en secondes (0 pour désactiver)').setRequired(true).setMinValue(0).setMaxValue(21600),
      )
      .addChannelOption((opt) =>
        opt.setName('salon').setDescription('Salon ciblé (défaut : salon actuel)').addChannelTypes(ChannelType.GuildText),
      ),
    async execute(interaction) {
      if (!interaction.guild) return;
      const targetChannel = (interaction.options.getChannel('salon') ?? interaction.channel) as TextChannel | null;
      if (!targetChannel || targetChannel.type !== ChannelType.GuildText) {
        await interaction.reply({ embeds: [errorEmbed('Salon invalide', 'Sélectionnez un salon textuel.')], flags: MessageFlags.Ephemeral });
        return;
      }
      const seconds = interaction.options.getInteger('secondes', true);
      await targetChannel.setRateLimitPerUser(seconds);
      await logModerationAction({
        guild: interaction.guild,
        action: 'SLOWMODE',
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        channelId: targetChannel.id,
        reason: seconds === 0 ? 'Mode lent désactivé' : `Mode lent fixé à ${seconds}s`,
        metadata: { seconds },
      });
      await interaction.reply({
        embeds: [
          successEmbed(
            'Mode lent mis à jour',
            seconds === 0
              ? `Le mode lent est maintenant désactivé dans <#${targetChannel.id}>.`
              : `Les membres devront attendre **${seconds}s** entre chaque message dans <#${targetChannel.id}>.`,
          ),
        ],
      });
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('note')
      .setDescription('Ajouter, consulter ou supprimer des notes de modération privées')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addSubcommand((sub) =>
        sub
          .setName('ajouter')
          .setDescription('Ajouter une note sur un membre')
          .addUserOption((opt) => opt.setName('membre').setDescription('Membre ciblé').setRequired(true))
          .addStringOption((opt) => opt.setName('contenu').setDescription('Contenu de la note').setRequired(true).setMaxLength(500)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('liste')
          .setDescription('Lister les notes d’un membre')
          .addUserOption((opt) => opt.setName('membre').setDescription('Membre ciblé').setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('supprimer')
          .setDescription('Supprimer une note par son ID')
          .addStringOption((opt) => opt.setName('id').setDescription('ID de la note').setRequired(true)),
      ),
    async execute(interaction) {
      if (!interaction.guild) return;
      const sub = interaction.options.getSubcommand();

      if (sub === 'ajouter') {
        const target = interaction.options.getUser('membre', true);
        const content = interaction.options.getString('contenu', true).trim();
        const note = await prisma.moderationNote.create({
          data: {
            guildId: interaction.guild.id,
            userId: target.id,
            moderatorId: interaction.user.id,
            moderatorTag: interaction.user.tag,
            content,
          },
        });
        await logModerationAction({
          guild: interaction.guild,
          action: 'NOTE',
          moderatorId: interaction.user.id,
          moderatorTag: interaction.user.tag,
          targetId: target.id,
          targetTag: target.tag,
          reason: content,
        });
        await interaction.reply({
          embeds: [successEmbed('Note ajoutée', `Note \`${note.id}\` ajoutée au dossier de **${target.tag}**.`)],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (sub === 'liste') {
        const target = interaction.options.getUser('membre', true);
        const notes = await prisma.moderationNote.findMany({
          where: { guildId: interaction.guild.id, userId: target.id },
          orderBy: { createdAt: 'desc' },
          take: 20,
        });
        if (notes.length === 0) {
          await interaction.reply({ embeds: [infoEmbed('Aucune note', `Aucune note enregistrée pour **${target.tag}**.`)], flags: MessageFlags.Ephemeral });
          return;
        }
        const desc = notes
          .map((n, i) => `**${i + 1}.** ${n.content}\n   └ ID \`${n.id}\` • Par <@${n.moderatorId}> • <t:${Math.floor(n.createdAt.getTime() / 1000)}:R>`)
          .join('\n\n');
        await interaction.reply({ embeds: [infoEmbed(`Notes de ${target.tag} (${notes.length})`, desc)], flags: MessageFlags.Ephemeral });
        return;
      }

      if (sub === 'supprimer') {
        const id = interaction.options.getString('id', true).trim();
        const res = await prisma.moderationNote.deleteMany({
          where: { id, guildId: interaction.guild.id },
        });
        if (res.count === 0) {
          await interaction.reply({ embeds: [errorEmbed('Note introuvable', `Aucune note avec l’ID \`${id}\`.`)], flags: MessageFlags.Ephemeral });
          return;
        }
        await interaction.reply({ embeds: [successEmbed('Note supprimée', `La note \`${id}\` a été supprimée.`)], flags: MessageFlags.Ephemeral });
      }
    },
  },
  {
    category: 'Modération',
    data: new SlashCommandBuilder()
      .setName('casier')
      .setDescription('Consulter ou exporter le casier complet d’un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addSubcommand((sub) =>
        sub
          .setName('voir')
          .setDescription('Afficher l’historique unifié d’un membre')
          .addUserOption((opt) => opt.setName('membre').setDescription('Membre (par défaut : vous-même)'))
          .addStringOption((opt) =>
            opt
              .setName('filtre')
              .setDescription('Filtrer les entrées')
              .addChoices(
                { name: 'Tout', value: 'ALL' },
                { name: 'Avertissements', value: 'WARNINGS' },
                { name: 'Notes', value: 'NOTES' },
                { name: 'Sanctions / Logs', value: 'LOGS' },
              ),
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName('exporter')
          .setDescription('Exporter le casier complet en fichier')
          .addUserOption((opt) => opt.setName('membre').setDescription('Membre à exporter').setRequired(true))
          .addStringOption((opt) =>
            opt
              .setName('format')
              .setDescription('Format du fichier exporté')
              .addChoices({ name: 'Texte (.txt)', value: 'TXT' }, { name: 'JSON (.json)', value: 'JSON' }),
          ),
      ),
    async execute(interaction) {
      if (!interaction.guild) return;
      const sub = interaction.options.getSubcommand();
      const target = interaction.options.getUser('membre') ?? interaction.user;

      const [warnings, notes, logs] = await Promise.all([
        prisma.warning.findMany({
          where: { guildId: interaction.guild.id, userId: target.id },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
        prisma.moderationNote.findMany({
          where: { guildId: interaction.guild.id, userId: target.id },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
        prisma.moderationLog.findMany({
          where: { guildId: interaction.guild.id, targetId: target.id },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
      ]);

      if (sub === 'exporter') {
        const format = interaction.options.getString('format') ?? 'TXT';
        if (format === 'JSON') {
          const payload = JSON.stringify({ guildId: interaction.guild.id, userId: target.id, tag: target.tag, warnings, notes, logs }, null, 2);
          const file = new AttachmentBuilder(Buffer.from(payload, 'utf8'), { name: `casier-${target.id}.json` });
          await interaction.reply({
            embeds: [successEmbed('Export JSON prêt', `Casier de **${target.tag}** exporté.`)],
            files: [file],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const lines = [
          `=== CASIER DE ${target.tag} (${target.id}) ===`,
          `Serveur : ${interaction.guild.name} (${interaction.guild.id})`,
          '',
          `--- AVERTISSEMENTS (${warnings.length}) ---`,
          ...warnings.map((w) => `[${w.createdAt.toISOString()}] (${w.id}) Par ${w.moderatorTag}: ${w.reason}`),
          '',
          `--- NOTES (${notes.length}) ---`,
          ...notes.map((n) => `[${n.createdAt.toISOString()}] (${n.id}) Par ${n.moderatorTag}: ${n.content}`),
          '',
          `--- JOURNAUX DE MODÉRATION (${logs.length}) ---`,
          ...logs.map((l) => `[${l.createdAt.toISOString()}] ${l.action} par ${l.moderatorTag}: ${l.reason ?? '-'}`),
        ];
        const file = new AttachmentBuilder(Buffer.from(lines.join('\n'), 'utf8'), { name: `casier-${target.id}.txt` });
        await interaction.reply({
          embeds: [successEmbed('Export texte prêt', `Casier de **${target.tag}** exporté.`)],
          files: [file],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const filtre = interaction.options.getString('filtre') ?? 'ALL';
      const embed = modEmbed(`Casier de ${target.tag}`)
        .setThumbnail(target.displayAvatarURL({ size: 128 }))
        .setDescription(
          `⚠️ **${warnings.length}** avertissement(s) • 📝 **${notes.length}** note(s) • 🛡️ **${logs.length}** sanction(s)`,
        );

      if (filtre === 'ALL' || filtre === 'WARNINGS') {
        const val = warnings.slice(0, 5).map((w) => `• ${w.reason} (<t:${Math.floor(w.createdAt.getTime() / 1000)}:R>)`).join('\n');
        embed.addFields({ name: '⚠️ Avertissements récents', value: val || 'Aucun', inline: false });
      }
      if (filtre === 'ALL' || filtre === 'NOTES') {
        const val = notes.slice(0, 5).map((n) => `• ${n.content} (par ${n.moderatorTag})`).join('\n');
        embed.addFields({ name: '📝 Notes internes', value: val || 'Aucune', inline: false });
      }
      if (filtre === 'ALL' || filtre === 'LOGS') {
        const val = logs.slice(0, 6).map((l) => `• **${l.action}** — ${l.reason ?? 'Aucune raison'} (<t:${Math.floor(l.createdAt.getTime() / 1000)}:R>)`).join('\n');
        embed.addFields({ name: '🛡️ Historique sanctions', value: val || 'Aucune', inline: false });
      }

      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    },
  },
];
