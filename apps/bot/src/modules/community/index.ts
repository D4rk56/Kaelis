import { parseJsonArray, prisma } from '@bot/database';
import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  PollLayoutType,
  SlashCommandBuilder,
  type Client,
  type GuildMember,
  type TextChannel,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, COLORS, errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig, getOrCreateProfile } from '../../utils/guild.js';
import {
  applyPollVote,
  buildPollEmbed,
  formatBirthdayKey,
  parsePollOptionsInput,
  parseVotesMap,
  type PollOption,
} from './logic.js';

export const communityModule: BotModule = {
  name: 'community',
  commands: [
    // === CONCOURS (GIVEAWAYS) ===
    {
      category: 'Communauté',
      data: new SlashCommandBuilder()
        .setName('concours')
        .setDescription('Créer, terminer, relancer et lister les concours (giveaways)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageEvents)
        .addSubcommand((sub) =>
          sub
            .setName('creer')
            .setDescription('Lancer un nouveau concours')
            .addStringOption((opt) => opt.setName('lot').setDescription('Récompense à gagner').setRequired(true))
            .addIntegerOption((opt) =>
              opt.setName('minutes').setDescription('Durée en minutes').setRequired(true).setMinValue(1).setMaxValue(43200),
            )
            .addIntegerOption((opt) =>
              opt.setName('gagnants').setDescription('Nombre de gagnants').setMinValue(1).setMaxValue(20),
            )
            .addRoleOption((opt) => opt.setName('role_requis').setDescription('Rôle requis pour participer'))
            .addIntegerOption((opt) =>
              opt.setName('niveau_requis').setDescription('Niveau minimal requis pour participer').setMinValue(1).setMaxValue(1000),
            )
            .addStringOption((opt) =>
              opt
                .setName('type_lot')
                .setDescription('Type de récompense')
                .addChoices(
                  { name: 'Cadeau / Texte', value: 'TEXT' },
                  { name: 'Crédits économie', value: 'CREDITS' },
                  { name: 'Rôle Discord', value: 'ROLE' },
                  { name: 'Nitro / Abonnement', value: 'NITRO' },
                ),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('terminer')
            .setDescription('Terminer un concours immédiatement')
            .addStringOption((opt) => opt.setName('message_id').setDescription('ID du message du concours').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('relancer')
            .setDescription('Tirer un nouveau gagnant pour un concours terminé')
            .addStringOption((opt) => opt.setName('message_id').setDescription('ID du message du concours').setRequired(true)),
        )
        .addSubcommand((sub) => sub.setName('liste').setDescription('Lister les concours actifs du serveur')),
      async execute(interaction, client, ctx) {
        if (!interaction.guild || !interaction.channel || interaction.channel.type !== ChannelType.GuildText) return;
        const sub = interaction.options.getSubcommand();
        const dmWinners = Boolean(ctx?.customParams.dmWinners ?? true);

        if (sub === 'liste') {
          const active = await prisma.giveaway.findMany({
            where: { guildId: interaction.guild.id, ended: false },
            orderBy: { endsAt: 'asc' },
            take: 15,
          });
          if (active.length === 0) {
            await interaction.reply({ embeds: [infoEmbed('Concours actifs', 'Aucun concours en cours actuellement.')], flags: MessageFlags.Ephemeral });
            return;
          }
          const lines = active.map((gw) => {
            const count = parseJsonArray<string>(gw.participants).length;
            const ts = Math.floor(gw.endsAt.getTime() / 1000);
            return `• **${gw.prize}** (${gw.winnerCount} gagnant(s)) — **${count}** participant(s) • Fin <t:${ts}:R> • ID : \`${gw.messageId}\``;
          });
          await interaction.reply({ embeds: [infoEmbed('🎉 Concours actifs', lines.join('\n'))], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'terminer') {
          const msgId = interaction.options.getString('message_id', true).trim();
          const gw = await prisma.giveaway.findFirst({ where: { messageId: msgId, guildId: interaction.guild.id } });
          if (!gw) {
            await interaction.reply({ embeds: [errorEmbed('Introuvable', 'Aucun concours trouvé avec cet ID.')], flags: MessageFlags.Ephemeral });
            return;
          }
          if (gw.ended) {
            await interaction.reply({ embeds: [infoEmbed('Déjà terminé', 'Ce concours est déjà terminé.')], flags: MessageFlags.Ephemeral });
            return;
          }
          await endGiveaway(client, gw.id, dmWinners);
          await interaction.reply({ embeds: [successEmbed('Concours terminé', 'Le tirage au sort a été effectué !')], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'relancer') {
          const msgId = interaction.options.getString('message_id', true).trim();
          const gw = await prisma.giveaway.findFirst({ where: { messageId: msgId, guildId: interaction.guild.id } });
          if (!gw) {
            await interaction.reply({ embeds: [errorEmbed('Introuvable', 'Aucun concours trouvé avec cet ID.')], flags: MessageFlags.Ephemeral });
            return;
          }
          if (!gw.ended) {
            await interaction.reply({
              embeds: [errorEmbed('Concours en cours', 'Utilisez `/concours terminer` avant de relancer un tirage.')],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }
          const participants = parseJsonArray<string>(gw.participants);
          if (participants.length === 0) {
            await interaction.reply({ embeds: [errorEmbed('Aucun participant', 'Personne n’a participé à ce concours.')], flags: MessageFlags.Ephemeral });
            return;
          }
          const winner = participants[Math.floor(Math.random() * participants.length)];
          await interaction.channel.send({
            content: `<@${winner}>`,
            embeds: [
              successEmbed(
                `Relance du concours : ${gw.prize}`,
                `🎉 Nouveau gagnant tiré au sort : <@${winner}> !`,
              ),
            ],
          });
          if (dmWinners) {
            const user = await client.users.fetch(winner).catch(() => null);
            await user
              ?.send({
                embeds: [successEmbed('Vous avez gagné un concours !', `Félicitations ! Vous avez gagné **${gw.prize}** sur **${interaction.guild.name}**.`)],
              })
              .catch(() => null);
          }
          await interaction.reply({ embeds: [successEmbed('Tirage relancé', `<@${winner}> a été sélectionné.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        const prize = interaction.options.getString('lot', true);
        const minutes = interaction.options.getInteger('minutes', true);
        const defaultWinners = Math.min(20, Math.max(1, Number(ctx?.customParams.defaultWinners ?? 1)));
        const winnerCount = interaction.options.getInteger('gagnants') ?? defaultWinners;
        const requiredRole = interaction.options.getRole('role_requis');
        const requiredLevel = interaction.options.getInteger('niveau_requis');
        const prizeType = interaction.options.getString('type_lot') ?? 'TEXT';

        const endsAt = new Date(Date.now() + minutes * 60_000);
        const endTs = Math.floor(endsAt.getTime() / 1000);

        const condLines: string[] = [];
        if (requiredRole) condLines.push(`**Rôle requis :** <@&${requiredRole.id}>`);
        if (requiredLevel) condLines.push(`**Niveau requis :** ${requiredLevel}`);

        const embed = baseEmbed(COLORS.PRIMARY)
          .setTitle(`🎉 CONCOURS : ${prize}`)
          .setDescription(
            [
              'Cliquez sur le bouton ci-dessous pour participer !',
              '',
              `**Type :** \`${prizeType}\``,
              `**Gagnant(s) :** ${winnerCount}`,
              `**Fin :** <t:${endTs}:R> (<t:${endTs}:f>)`,
              `**Organisé par :** <@${interaction.user.id}>`,
              ...condLines,
              '**Participants :** 0',
            ].join('\n'),
          );

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId('giveaway:join').setLabel('Participer (0)').setEmoji('🎉').setStyle(ButtonStyle.Success),
        );

        const msg = await interaction.channel.send({ embeds: [embed], components: [row] });
        const gw = await prisma.giveaway.create({
          data: {
            guildId: interaction.guild.id,
            channelId: interaction.channelId,
            messageId: msg.id,
            prize,
            prizeType,
            winnerCount,
            requiredRoleId: requiredRole?.id ?? null,
            requiredLevel: requiredLevel ?? null,
            hostId: interaction.user.id,
            endsAt,
          },
        });

        const timer = setTimeout(() => void endGiveaway(client, gw.id, dmWinners), Math.min(minutes * 60_000, 2_147_483_647));
        if (typeof timer.unref === 'function') timer.unref();

        await interaction.reply({ embeds: [successEmbed('Concours lancé !', `Le concours pour **${prize}** est en ligne.`)], flags: MessageFlags.Ephemeral });
      },
    },

    // === SUGGESTIONS ===
    {
      category: 'Communauté',
      data: new SlashCommandBuilder()
        .setName('suggestion')
        .setDescription('Proposer une suggestion, y répondre ou configurer le salon dédié')
        .addSubcommand((sub) =>
          sub
            .setName('proposer')
            .setDescription('Proposer une nouvelle suggestion')
            .addStringOption((opt) => opt.setName('idee').setDescription('Votre suggestion détaillée').setRequired(true))
            .addStringOption((opt) => opt.setName('titre').setDescription('Titre court de la suggestion').setMaxLength(100))
            .addAttachmentOption((opt) => opt.setName('image').setDescription('Illustration optionnelle')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('repondre')
            .setDescription('Accepter ou refuser une suggestion (staff)')
            .addStringOption((opt) => opt.setName('message_id').setDescription('ID du message de la suggestion').setRequired(true))
            .addStringOption((opt) =>
              opt
                .setName('statut')
                .setDescription('Décision')
                .setRequired(true)
                .addChoices(
                  { name: 'Accepter', value: 'APPROVED' },
                  { name: 'Refuser', value: 'DENIED' },
                  { name: 'Remettre en attente', value: 'PENDING' },
                ),
            )
            .addStringOption((opt) => opt.setName('raison').setDescription('Commentaire officiel du staff')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('liste')
            .setDescription('Afficher les suggestions récentes')
            .addStringOption((opt) =>
              opt
                .setName('statut')
                .setDescription('Filtrer par statut')
                .addChoices(
                  { name: 'Toutes', value: 'ALL' },
                  { name: 'En attente', value: 'PENDING' },
                  { name: 'Acceptées', value: 'APPROVED' },
                  { name: 'Refusées', value: 'DENIED' },
                ),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('configurer')
            .setDescription('Définir le salon des suggestions')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon des suggestions').addChannelTypes(ChannelType.GuildText).setRequired(true),
            ),
        ),
      async execute(interaction) {
        if (!interaction.guild || !interaction.channel) return;
        const sub = interaction.options.getSubcommand();
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);

        if (sub === 'configurer') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            await interaction.reply({
              embeds: [errorEmbed('Permission refusée', 'La permission **Gérer le serveur** est requise.')],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }
          const salon = interaction.options.getChannel('salon', true);
          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: { suggestionChannelId: salon.id },
          });
          await interaction.reply({
            embeds: [successEmbed('Suggestions configurées', `Les suggestions seront publiées dans <#${salon.id}>.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'liste') {
          const filter = interaction.options.getString('statut') ?? 'ALL';
          const list = await prisma.suggestion.findMany({
            where: {
              guildId: interaction.guild.id,
              ...(filter !== 'ALL' ? { status: filter } : {}),
            },
            orderBy: { createdAt: 'desc' },
            take: 15,
          });
          if (list.length === 0) {
            await interaction.reply({ embeds: [infoEmbed('Suggestions', 'Aucune suggestion trouvée.')], flags: MessageFlags.Ephemeral });
            return;
          }
          const lines = list.map((s) => {
            const icon = s.status === 'APPROVED' ? '🟢' : s.status === 'DENIED' ? '🔴' : '🟡';
            const up = parseJsonArray<string>(s.upvotes).length;
            const down = parseJsonArray<string>(s.downvotes).length;
            const label = s.title ? `**${s.title}**` : s.content.slice(0, 60);
            return `${icon} ${label} — 👍 ${up} / 👎 ${down} • ID \`${s.messageId}\``;
          });
          await interaction.reply({ embeds: [infoEmbed('💡 Suggestions récentes', lines.join('\n'))], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'repondre') {
          const staffRoles = parseJsonArray<string>(config.staffRoleIds);
          const memberRoles =
            interaction.member && 'roles' in interaction.member && 'cache' in interaction.member.roles
              ? [...interaction.member.roles.cache.keys()]
              : [];
          const isStaff =
            Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) ||
            staffRoles.some((rid) => memberRoles.includes(rid));

          if (!isStaff) {
            await interaction.reply({ embeds: [errorEmbed('Permission refusée', 'Réservé au staff.')], flags: MessageFlags.Ephemeral });
            return;
          }

          const msgId = interaction.options.getString('message_id', true).trim();
          const status = interaction.options.getString('statut', true);
          const reason = interaction.options.getString('raison') ?? null;

          const sug = await prisma.suggestion.findFirst({ where: { messageId: msgId, guildId: interaction.guild.id } });
          if (!sug) {
            await interaction.reply({ embeds: [errorEmbed('Introuvable', 'Aucune suggestion trouvée avec cet ID.')], flags: MessageFlags.Ephemeral });
            return;
          }

          const updated = await prisma.suggestion.update({
            where: { id: sug.id },
            data: { status, reason },
          });

          const ch = await interaction.guild.channels.fetch(sug.channelId).catch(() => null);
          if (ch && ch.type === ChannelType.GuildText) {
            const msg = await ch.messages.fetch(sug.messageId).catch(() => null);
            if (msg) {
              await msg.edit({ embeds: [buildSuggestionEmbed(updated)] }).catch(() => null);
            }
          }

          await interaction.reply({
            embeds: [successEmbed('Suggestion mise à jour', `La suggestion \`${msgId}\` est maintenant **${status}**.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const idea = interaction.options.getString('idee', true);
        const title = interaction.options.getString('titre');
        const image = interaction.options.getAttachment('image');

        const targetChannel =
          (config.suggestionChannelId
            ? ((await interaction.guild.channels.fetch(config.suggestionChannelId).catch(() => null)) as TextChannel | null)
            : null) ?? (interaction.channel as TextChannel);

        const embed = baseEmbed(COLORS.INFO)
          .setAuthor({ name: `Suggestion de ${interaction.user.tag}`, iconURL: interaction.user.displayAvatarURL() })
          .setDescription(idea)
          .addFields(
            { name: 'Statut', value: '🟡 En attente', inline: true },
            { name: 'Votes', value: '👍 **0**  •  👎 **0**', inline: true },
          );
        if (title) embed.setTitle(`💡 ${title}`);
        if (image?.url) embed.setImage(image.url);

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId('suggestion:up').setLabel('Pour').setEmoji('👍').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId('suggestion:down').setLabel('Contre').setEmoji('👎').setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId('suggestion:approve').setLabel('Accepter').setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId('suggestion:deny').setLabel('Refuser').setStyle(ButtonStyle.Secondary),
        );

        const msg = await targetChannel.send({ embeds: [embed], components: [row] });
        await prisma.suggestion.create({
          data: {
            guildId: interaction.guild.id,
            channelId: targetChannel.id,
            messageId: msg.id,
            authorId: interaction.user.id,
            authorTag: interaction.user.tag,
            title: title ?? null,
            content: idea,
          },
        });

        await interaction.reply({
          embeds: [successEmbed('Suggestion envoyée', `Votre idée a été publiée dans <#${targetChannel.id}> !`)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },

    // === ANNIVERSAIRES ===
    {
      category: 'Communauté',
      data: new SlashCommandBuilder()
        .setName('anniversaire')
        .setDescription('Enregistrer, consulter ou configurer les anniversaires du serveur')
        .addSubcommand((sub) =>
          sub
            .setName('definir')
            .setDescription('Enregistrer votre date d’anniversaire')
            .addIntegerOption((opt) =>
              opt.setName('jour').setDescription('Jour (1-31)').setRequired(true).setMinValue(1).setMaxValue(31),
            )
            .addIntegerOption((opt) =>
              opt.setName('mois').setDescription('Mois (1-12)').setRequired(true).setMinValue(1).setMaxValue(12),
            ),
        )
        .addSubcommand((sub) => sub.setName('liste').setDescription('Voir les anniversaires enregistrés'))
        .addSubcommand((sub) => sub.setName('supprimer').setDescription('Supprimer votre date d’anniversaire'))
        .addSubcommand((sub) =>
          sub
            .setName('configurer')
            .setDescription('Définir le salon d’annonce des anniversaires')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon d’annonce').addChannelTypes(ChannelType.GuildText).setRequired(true),
            ),
        ),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();

        if (sub === 'definir') {
          const jourNum = interaction.options.getInteger('jour', true);
          const moisNum = interaction.options.getInteger('mois', true);
          const formatted = formatBirthdayKey(jourNum, moisNum);
          if (!formatted) {
            await interaction.reply({
              embeds: [errorEmbed('Date invalide', `La date **${String(jourNum).padStart(2, '0')}/${String(moisNum).padStart(2, '0')}** n’existe pas dans le calendrier.`)],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const profile = await getOrCreateProfile(interaction.guild.id, interaction.user.id, interaction.user.tag);
          await prisma.userProfile.update({
            where: { id: profile.id },
            data: { birthday: formatted },
          });
          await interaction.reply({
            embeds: [successEmbed('Anniversaire enregistré', `Votre anniversaire est fixé au **${formatted.replace('-', '/')}** 🎂`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'supprimer') {
          const profile = await getOrCreateProfile(interaction.guild.id, interaction.user.id, interaction.user.tag);
          if (!profile.birthday) {
            await interaction.reply({ embeds: [infoEmbed('Aucun anniversaire', 'Vous n’avez aucun anniversaire enregistré.')], flags: MessageFlags.Ephemeral });
            return;
          }
          await prisma.userProfile.update({
            where: { id: profile.id },
            data: { birthday: null },
          });
          await interaction.reply({ embeds: [successEmbed('Anniversaire supprimé', 'Votre date d’anniversaire a été effacée.')], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'configurer') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            await interaction.reply({
              embeds: [errorEmbed('Permission refusée', 'La permission **Gérer le serveur** est requise.')],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }
          const salon = interaction.options.getChannel('salon', true);
          await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: { birthdayChannelId: salon.id },
          });
          await interaction.reply({
            embeds: [successEmbed('Anniversaires configurés', `Les anniversaires seront souhaités dans <#${salon.id}>.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const list = await prisma.userProfile.findMany({
          where: { guildId: interaction.guild.id, birthday: { not: null } },
          take: 50,
        });
        const sorted = [...list].sort((a, b) => {
          const [da, ma] = (a.birthday ?? '99-99').split('-').map(Number);
          const [db, mb] = (b.birthday ?? '99-99').split('-').map(Number);
          return ma !== mb ? ma - mb : da - db;
        });
        const desc = sorted.length
          ? sorted.slice(0, 25).map((p) => `🎂 <@${p.userId}> — **${p.birthday?.replace('-', '/')}**`).join('\n')
          : 'Aucun anniversaire enregistré.';
        await interaction.reply({ embeds: [infoEmbed('Anniversaires du serveur', desc)] });
      },
    },

    // === SONDAGES ===
    {
      category: 'Communauté',
      data: new SlashCommandBuilder()
        .setName('sondage')
        .setDescription('Créer des sondages interactifs avec choix multiples, anonymat et durée')
        .addSubcommand((sub) =>
          sub
            .setName('creer')
            .setDescription('Créer un nouveau sondage')
            .addStringOption((opt) =>
              opt.setName('question').setDescription('Question du sondage').setRequired(true).setMaxLength(256),
            )
            .addStringOption((opt) =>
              opt
                .setName('options')
                .setDescription('Choix séparés par | (ex: Oui | Non | Peut-être)')
                .setRequired(true),
            )
            .addIntegerOption((opt) =>
              opt.setName('duree_minutes').setDescription('Durée en minutes (0 = illimité)').setMinValue(0).setMaxValue(43200),
            )
            .addBooleanOption((opt) => opt.setName('choix_multiples').setDescription('Autoriser plusieurs choix ?'))
            .addBooleanOption((opt) => opt.setName('anonyme').setDescription('Sondage anonyme ?'))
            .addBooleanOption((opt) => opt.setName('natif').setDescription('Utiliser un sondage natif Discord ?')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('terminer')
            .setDescription('Clôturer un sondage en cours')
            .addStringOption((opt) => opt.setName('message_id').setDescription('ID du message du sondage').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('resultats')
            .setDescription('Afficher les résultats d’un sondage')
            .addStringOption((opt) => opt.setName('message_id').setDescription('ID du message du sondage').setRequired(true)),
        ),
      async execute(interaction, _client, ctx) {
        if (!interaction.guild || !interaction.channel || interaction.channel.type !== ChannelType.GuildText) return;
        const sub = interaction.options.getSubcommand();

        if (sub === 'terminer') {
          const msgId = interaction.options.getString('message_id', true).trim();
          const poll = await prisma.poll.findFirst({ where: { messageId: msgId, guildId: interaction.guild.id } });
          if (!poll) {
            await interaction.reply({ embeds: [errorEmbed('Introuvable', 'Aucun sondage trouvé avec cet ID.')], flags: MessageFlags.Ephemeral });
            return;
          }
          if (poll.authorId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            await interaction.reply({
              embeds: [errorEmbed('Permission refusée', 'Seul l’auteur ou un modérateur peut clôturer ce sondage.')],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }
          const claimed = await prisma.poll.updateMany({
            where: { id: poll.id, ended: false },
            data: { ended: true },
          });
          if (claimed.count === 0) {
            await interaction.reply({ embeds: [infoEmbed('Déjà clôturé', 'Ce sondage est déjà terminé.')], flags: MessageFlags.Ephemeral });
            return;
          }
          const options = parseJsonArray<PollOption>(poll.options);
          const votes = parseVotesMap(poll.votes);
          const finalEmbed = buildPollEmbed({
            question: poll.question,
            options,
            votes,
            allowMultiple: poll.allowMultiple,
            anonymous: poll.anonymous,
            ended: true,
            endsAt: poll.endsAt,
            authorId: poll.authorId,
          });
          const ch = await interaction.guild.channels.fetch(poll.channelId).catch(() => null);
          if (ch && ch.type === ChannelType.GuildText) {
            const msg = await ch.messages.fetch(poll.messageId).catch(() => null);
            await msg?.edit({ embeds: [finalEmbed], components: [] }).catch(() => null);
          }
          await interaction.reply({ embeds: [successEmbed('Sondage clôturé', 'Les résultats finaux ont été publiés.')], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'resultats') {
          const msgId = interaction.options.getString('message_id', true).trim();
          const poll = await prisma.poll.findFirst({ where: { messageId: msgId, guildId: interaction.guild.id } });
          if (!poll) {
            await interaction.reply({ embeds: [errorEmbed('Introuvable', 'Aucun sondage trouvé avec cet ID.')], flags: MessageFlags.Ephemeral });
            return;
          }
          const options = parseJsonArray<PollOption>(poll.options);
          const votes = parseVotesMap(poll.votes);
          const embed = buildPollEmbed({
            question: poll.question,
            options,
            votes,
            allowMultiple: poll.allowMultiple,
            anonymous: poll.anonymous,
            ended: poll.ended,
            endsAt: poll.endsAt,
            authorId: poll.authorId,
          });
          if (!poll.anonymous) {
            const details = options
              .map((o) => {
                const v = votes[o.id] ?? [];
                return `**${o.label}** : ${v.length ? v.slice(0, 10).map((id) => `<@${id}>`).join(', ') : '*Aucun*'}`;
              })
              .join('\n');
            embed.addFields({ name: 'Détail des votants', value: details.slice(0, 1024) });
          }
          await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
          return;
        }

        const question = interaction.options.getString('question', true);
        const maxOpts = Math.min(10, Math.max(2, Number(ctx?.customParams.maxOptions ?? 10)));
        const labels = parsePollOptionsInput(interaction.options.getString('options', true), maxOpts);
        if (labels.length < 2) {
          await interaction.reply({
            embeds: [errorEmbed('Options insuffisantes', 'Fournissez au moins **2** choix séparés par `|` (ex: `Oui | Non`).')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const defaultDuration = Number(ctx?.customParams.defaultDurationMinutes ?? 1440);
        const durationMinutes = interaction.options.getInteger('duree_minutes') ?? defaultDuration;
        const allowMultiple = interaction.options.getBoolean('choix_multiples') ?? false;
        const anonymous = interaction.options.getBoolean('anonyme') ?? false;
        const useNative = interaction.options.getBoolean('natif') ?? false;

        if (useNative) {
          const durationHours = Math.min(768, Math.max(1, Math.round((durationMinutes > 0 ? durationMinutes : 1440) / 60)));
          await interaction.channel.send({
            poll: {
              question: { text: question.slice(0, 300) },
              answers: labels.slice(0, 10).map((label) => ({ text: label.slice(0, 55) })),
              duration: durationHours,
              allowMultiselect: allowMultiple,
              layoutType: PollLayoutType.Default,
            },
          });
          await interaction.reply({
            embeds: [successEmbed('Sondage natif créé', `Le sondage natif Discord a été publié (durée : **${durationHours}h**).`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const endsAt = durationMinutes > 0 ? new Date(Date.now() + durationMinutes * 60_000) : null;
        const options: PollOption[] = labels.map((label, idx) => ({ id: String(idx), label }));

        const embed = buildPollEmbed({
          question,
          options,
          votes: {},
          allowMultiple,
          anonymous,
          ended: false,
          endsAt,
          authorId: interaction.user.id,
        });

        const rows: ActionRowBuilder<ButtonBuilder>[] = [];
        for (let i = 0; i < options.length; i += 5) {
          const slice = options.slice(i, i + 5);
          rows.push(
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              slice.map((opt) =>
                new ButtonBuilder()
                  .setCustomId(`poll:${opt.id}`)
                  .setLabel(`${Number(opt.id) + 1}. ${opt.label}`.slice(0, 80))
                  .setStyle(ButtonStyle.Secondary),
              ),
            ),
          );
        }

        const msg = await interaction.channel.send({ embeds: [embed], components: rows });
        await prisma.poll.create({
          data: {
            guildId: interaction.guild.id,
            channelId: interaction.channelId,
            messageId: msg.id,
            question,
            options: JSON.stringify(options),
            votes: '{}',
            allowMultiple,
            anonymous,
            endsAt,
            authorId: interaction.user.id,
          },
        });

        await interaction.reply({ embeds: [successEmbed('Sondage publié', 'Le sondage interactif est en ligne !')], flags: MessageFlags.Ephemeral });
      },
    },
  ],
  buttons: [
    {
      customIdPrefix: 'giveaway:join',
      async execute(interaction) {
        if (!interaction.guild) return;

        const result = await prisma.$transaction(async (tx) => {
          const gw = await tx.giveaway.findUnique({ where: { messageId: interaction.message.id } });
          if (!gw || gw.ended || gw.endsAt <= new Date()) {
            return { ok: false as const, title: 'Concours terminé', reason: 'Ce concours n’accepte plus de participants.' };
          }

          if (gw.requiredRoleId) {
            const member = interaction.member as GuildMember | null;
            const hasRole = member?.roles?.cache?.has(gw.requiredRoleId) ?? false;
            if (!hasRole) {
              return {
                ok: false as const,
                title: 'Condition non remplie',
                reason: `Vous devez posséder le rôle <@&${gw.requiredRoleId}> pour participer.`,
              };
            }
          }

          if (gw.requiredLevel && gw.requiredLevel > 0) {
            const profile = await tx.userProfile.findUnique({
              where: { guildId_userId: { guildId: gw.guildId, userId: interaction.user.id } },
            });
            if ((profile?.level ?? 0) < gw.requiredLevel) {
              return {
                ok: false as const,
                title: 'Niveau insuffisant',
                reason: `Vous devez être au moins **niveau ${gw.requiredLevel}** pour participer.`,
              };
            }
          }

          const participants = parseJsonArray<string>(gw.participants);
          if (participants.includes(interaction.user.id)) {
            return { ok: false as const, title: 'Déjà inscrit', reason: 'Vous participez déjà à ce concours !', info: true };
          }

          participants.push(interaction.user.id);
          await tx.giveaway.update({
            where: { id: gw.id },
            data: { participants: JSON.stringify(participants) },
          });

          return { ok: true as const, count: participants.length };
        });

        if (!result.ok) {
          await interaction.reply({
            embeds: [result.info ? infoEmbed(result.title, result.reason) : errorEmbed(result.title, result.reason)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId('giveaway:join')
            .setLabel(`Participer (${result.count})`)
            .setEmoji('🎉')
            .setStyle(ButtonStyle.Success),
        );
        await interaction.update({ components: [row] });
      },
    },
    {
      customIdPrefix: 'suggestion:',
      async execute(interaction) {
        const action = interaction.customId.split(':')[1];
        const sug = await prisma.suggestion.findUnique({ where: { messageId: interaction.message.id } });
        if (!sug) return;

        let upvotes = parseJsonArray<string>(sug.upvotes);
        let downvotes = parseJsonArray<string>(sug.downvotes);
        let status = sug.status;

        if (action === 'up') {
          downvotes = downvotes.filter((id) => id !== interaction.user.id);
          upvotes = upvotes.includes(interaction.user.id)
            ? upvotes.filter((id) => id !== interaction.user.id)
            : [...upvotes, interaction.user.id];
        } else if (action === 'down') {
          upvotes = upvotes.filter((id) => id !== interaction.user.id);
          downvotes = downvotes.includes(interaction.user.id)
            ? downvotes.filter((id) => id !== interaction.user.id)
            : [...downvotes, interaction.user.id];
        } else if (action === 'approve' || action === 'deny') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            await interaction.reply({ embeds: [errorEmbed('Permission refusée', 'Réservé à la modération.')], flags: MessageFlags.Ephemeral });
            return;
          }
          status = action === 'approve' ? 'APPROVED' : 'DENIED';
        }

        const updated = await prisma.suggestion.update({
          where: { id: sug.id },
          data: { upvotes: JSON.stringify(upvotes), downvotes: JSON.stringify(downvotes), status },
        });

        await interaction.update({ embeds: [buildSuggestionEmbed(updated)] });
      },
    },
    {
      customIdPrefix: 'poll:',
      async execute(interaction) {
        if (!interaction.guild) return;
        const optId = interaction.customId.slice('poll:'.length);

        const result = await prisma.$transaction(async (tx) => {
          const poll = await tx.poll.findUnique({ where: { messageId: interaction.message.id } });
          if (!poll || poll.ended || (poll.endsAt && poll.endsAt <= new Date())) {
            return { ok: false as const, error: 'Ce sondage est terminé.' };
          }
          const options = parseJsonArray<PollOption>(poll.options);
          if (!options.some((o) => o.id === optId)) {
            return { ok: false as const, error: 'Option de sondage invalide.' };
          }
          const currentVotes = parseVotesMap(poll.votes);
          const next = applyPollVote(currentVotes, optId, interaction.user.id, poll.allowMultiple);
          const updated = await tx.poll.update({
            where: { id: poll.id },
            data: { votes: JSON.stringify(next.votes) },
          });
          return { ok: true as const, poll: updated, options, votes: next.votes };
        });

        if (!result.ok) {
          await interaction.reply({ embeds: [errorEmbed('Sondage indisponible', result.error)], flags: MessageFlags.Ephemeral });
          return;
        }

        const embed = buildPollEmbed({
          question: result.poll.question,
          options: result.options,
          votes: result.votes,
          allowMultiple: result.poll.allowMultiple,
          anonymous: result.poll.anonymous,
          ended: result.poll.ended,
          endsAt: result.poll.endsAt,
          authorId: result.poll.authorId,
        });

        await interaction.update({ embeds: [embed] });
      },
    },
  ],
};

function buildSuggestionEmbed(sug: {
  authorTag: string;
  title: string | null;
  content: string;
  status: string;
  reason: string | null;
  upvotes: string;
  downvotes: string;
}) {
  const upvotes = parseJsonArray<string>(sug.upvotes);
  const downvotes = parseJsonArray<string>(sug.downvotes);
  const statusLabel = sug.status === 'APPROVED' ? '🟢 Acceptée' : sug.status === 'DENIED' ? '🔴 Refusée' : '🟡 En attente';
  const color = sug.status === 'APPROVED' ? COLORS.SUCCESS : sug.status === 'DENIED' ? COLORS.ERROR : COLORS.INFO;
  const embed = baseEmbed(color)
    .setAuthor({ name: `Suggestion de ${sug.authorTag}` })
    .setDescription(sug.content)
    .addFields(
      { name: 'Statut', value: statusLabel, inline: true },
      { name: 'Votes', value: `👍 **${upvotes.length}**  •  👎 **${downvotes.length}**`, inline: true },
      ...(sug.reason ? [{ name: 'Réponse du staff', value: sug.reason.slice(0, 1000), inline: false }] : []),
    );
  if (sug.title) embed.setTitle(`💡 ${sug.title}`);
  return embed;
}

export async function endGiveaway(client: Client, giveawayId: string, dmWinners = true): Promise<void> {
  const gw = await prisma.giveaway.findUnique({ where: { id: giveawayId } });
  if (!gw || gw.ended) return;

  const claimed = await prisma.giveaway.updateMany({ where: { id: gw.id, ended: false }, data: { ended: true } });
  if (claimed.count !== 1) return;

  const channel = await client.channels.fetch(gw.channelId).catch(() => null);
  if (!channel || channel.type !== ChannelType.GuildText) return;

  const participants = parseJsonArray<string>(gw.participants);
  if (participants.length === 0) {
    await channel.send({ embeds: [infoEmbed(`Concours terminé : ${gw.prize}`, 'Personne n’a participé 😔')] });
    return;
  }

  const shuffled = [...participants].sort(() => Math.random() - 0.5);
  const winners = shuffled.slice(0, Math.min(gw.winnerCount, shuffled.length));
  await channel.send({
    content: winners.map((w) => `<@${w}>`).join(', '),
    embeds: [
      successEmbed(
        `Concours terminé : ${gw.prize}`,
        `🎉 Félicitations à ${winners.map((w) => `<@${w}>`).join(', ')} !\nMerci aux **${participants.length}** participants.`,
      ),
    ],
  });

  if (dmWinners) {
    for (const w of winners) {
      const user = await client.users.fetch(w).catch(() => null);
      await user
        ?.send({ embeds: [successEmbed('Vous avez gagné un concours !', `Félicitations ! Vous avez remporté **${gw.prize}**.`)] })
        .catch(() => null);
    }
  }
}
