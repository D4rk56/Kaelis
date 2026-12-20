import { prisma } from '@bot/database';
import {
  MessageFlags,
  ActionRowBuilder,
  ChannelType,
  Events,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type Guild,
  type Message,
  type TextChannel,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, COLORS, errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import {
  computeGuildStatMetric,
  fetchSocialFeedPreview,
  formatStatChannelName,
  generateInterserverCode,
  parseHexColor,
  validateSocialSubscription,
  type StatMetric,
} from './logic.js';
import { autoThreadCommand, handleAutoThreadMessage } from './autoThread.js';

const SNOWFLAKE_RE = /^\d{17,20}$/;

const METRIC_DEFAULTS: Record<StatMetric, string> = {
  MEMBERS: '👥 Membres : {compte}',
  HUMANS: '🧑 Humains : {compte}',
  BOTS: '🤖 Bots : {compte}',
  ONLINE: '🟢 En ligne : {compte}',
  BOOSTS: '💎 Boosts : {compte}',
  ROLES: '🎭 Rôles : {compte}',
};

export const communicationModule: BotModule = {
  name: 'communication',
  commands: [
    // === /dire ===
    {
      category: 'Communication',
      data: new SlashCommandBuilder()
        .setName('dire')
        .setDescription('Faire parler le bot dans un salon ou en réponse à un message')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .addStringOption((opt) => opt.setName('message').setDescription('Contenu à envoyer').setRequired(true).setMaxLength(2000))
        .addChannelOption((opt) =>
          opt.setName('salon').setDescription('Salon cible (défaut : actuel)').addChannelTypes(ChannelType.GuildText),
        )
        .addStringOption((opt) => opt.setName('repondre_a').setDescription('ID d’un message auquel répondre')),
      async execute(interaction) {
        if (!interaction.guild) return;
        const content = interaction.options.getString('message', true);
        const targetCh = (interaction.options.getChannel('salon') ?? interaction.channel) as TextChannel | null;
        const replyToId = interaction.options.getString('repondre_a')?.trim();

        if (!targetCh || targetCh.type !== ChannelType.GuildText) {
          await interaction.reply({ embeds: [errorEmbed('Salon invalide', 'Sélectionnez un salon textuel.')], flags: MessageFlags.Ephemeral });
          return;
        }

        if (replyToId) {
          if (!SNOWFLAKE_RE.test(replyToId)) {
            await interaction.reply({ embeds: [errorEmbed('ID invalide', 'L’ID du message cible est invalide.')], flags: MessageFlags.Ephemeral });
            return;
          }
          const targetMsg = await targetCh.messages.fetch(replyToId).catch(() => null);
          if (!targetMsg) {
            await interaction.reply({ embeds: [errorEmbed('Message introuvable', 'Message introuvable dans ce salon.')], flags: MessageFlags.Ephemeral });
            return;
          }
          await targetMsg.reply({ content, allowedMentions: { parse: ['users'] } });
        } else {
          await targetCh.send({ content, allowedMentions: { parse: ['users'] } });
        }

        await interaction.reply({ embeds: [successEmbed('Message envoyé', `Publié dans <#${targetCh.id}>.`)], flags: MessageFlags.Ephemeral });
      },
    },

    // === /embed ===
    {
      category: 'Communication',
      data: new SlashCommandBuilder()
        .setName('embed')
        .setDescription('Créer et envoyer un embed personnalisé via formulaire ou options')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .addSubcommand((sub) => sub.setName('modal').setDescription('Créer un embed via formulaire interactif'))
        .addSubcommand((sub) =>
          sub
            .setName('creer')
            .setDescription('Créer un embed directement par options')
            .addStringOption((opt) => opt.setName('titre').setDescription('Titre de l’embed').setRequired(true).setMaxLength(256))
            .addStringOption((opt) => opt.setName('description').setDescription('Contenu principal').setRequired(true).setMaxLength(4000))
            .addStringOption((opt) => opt.setName('couleur').setDescription('Couleur hexadécimale (ex: #5865F2)'))
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon cible (défaut : actuel)').addChannelTypes(ChannelType.GuildText),
            )
            .addStringOption((opt) => opt.setName('footer').setDescription('Texte du pied de page').setMaxLength(200))
            .addStringOption((opt) => opt.setName('image').setDescription('URL https:// d’une image'))
            .addStringOption((opt) => opt.setName('miniature').setDescription('URL https:// d’une miniature')),
        ),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();

        if (sub === 'modal') {
          const modal = new ModalBuilder().setCustomId('embed:create').setTitle('Créer un message Embed');
          modal.addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder().setCustomId('title').setLabel('Titre de l’embed').setStyle(TextInputStyle.Short).setRequired(true),
            ),
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder()
                .setCustomId('description')
                .setLabel('Contenu / Description')
                .setStyle(TextInputStyle.Paragraph)
                .setRequired(true),
            ),
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder()
                .setCustomId('color')
                .setLabel('Couleur hex (ex: #5865F2)')
                .setStyle(TextInputStyle.Short)
                .setRequired(false),
            ),
          );
          await interaction.showModal(modal);
          return;
        }

        const title = interaction.options.getString('titre', true);
        const description = interaction.options.getString('description', true);
        const color = parseHexColor(interaction.options.getString('couleur'));
        const targetCh = (interaction.options.getChannel('salon') ?? interaction.channel) as TextChannel | null;
        const footer = interaction.options.getString('footer');
        const image = interaction.options.getString('image')?.trim();
        const thumbnail = interaction.options.getString('miniature')?.trim();

        if (!targetCh || targetCh.type !== ChannelType.GuildText) {
          await interaction.reply({ embeds: [errorEmbed('Salon invalide', 'Sélectionnez un salon textuel.')], flags: MessageFlags.Ephemeral });
          return;
        }

        const embed = baseEmbed(color).setTitle(title).setDescription(description);
        if (footer) embed.setFooter({ text: footer });
        if (image && image.startsWith('https://')) embed.setImage(image);
        if (thumbnail && thumbnail.startsWith('https://')) embed.setThumbnail(thumbnail);

        await targetCh.send({ embeds: [embed] });
        await interaction.reply({ embeds: [successEmbed('Embed envoyé', `Embed publié dans <#${targetCh.id}>.`)], flags: MessageFlags.Ephemeral });
      },
    },

    // === /snippet ===
    {
      category: 'Communication',
      data: new SlashCommandBuilder()
        .setName('snippet')
        .setDescription('Créer et envoyer des messages pré-enregistrés (snippets)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .addSubcommand((sub) =>
          sub
            .setName('envoyer')
            .setDescription('Envoyer un snippet existant')
            .addStringOption((opt) =>
              opt.setName('nom').setDescription('Nom du snippet').setRequired(true).setAutocomplete(true),
            )
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon cible (défaut : actuel)').addChannelTypes(ChannelType.GuildText),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('creer')
            .setDescription('Créer ou mettre à jour un snippet')
            .addStringOption((opt) => opt.setName('nom').setDescription('Identifiant court').setRequired(true).setMaxLength(32))
            .addStringOption((opt) => opt.setName('contenu').setDescription('Contenu du message').setRequired(true).setMaxLength(2000))
            .addStringOption((opt) => opt.setName('titre').setDescription('Titre d’embed optionnel').setMaxLength(200))
            .addStringOption((opt) => opt.setName('couleur').setDescription('Couleur hexadécimale (ex: #5865F2)')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('supprimer')
            .setDescription('Supprimer un snippet')
            .addStringOption((opt) =>
              opt.setName('nom').setDescription('Nom du snippet').setRequired(true).setAutocomplete(true),
            ),
        )
        .addSubcommand((sub) => sub.setName('liste').setDescription('Lister les snippets du serveur')),
      async autocomplete(interaction) {
        if (!interaction.guildId) return;
        const focused = interaction.options.getFocused().toLowerCase();
        const rows = await prisma.snippet.findMany({
          where: { guildId: interaction.guildId },
          orderBy: { name: 'asc' },
          take: 25,
        });
        await interaction.respond(
          rows
            .filter((s) => s.name.toLowerCase().includes(focused))
            .slice(0, 25)
            .map((s) => ({ name: s.name, value: s.name })),
        );
      },
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();

        if (sub === 'liste') {
          const list = await prisma.snippet.findMany({
            where: { guildId: interaction.guild.id },
            orderBy: { name: 'asc' },
            take: 30,
          });
          if (list.length === 0) {
            await interaction.reply({ embeds: [infoEmbed('Snippets', 'Aucun snippet enregistré sur ce serveur.')], flags: MessageFlags.Ephemeral });
            return;
          }
          const lines = list.map((s) => `• \`${s.name}\`${s.title ? ` — **${s.title}**` : ''} (${s.content.slice(0, 60)})`);
          await interaction.reply({ embeds: [infoEmbed('📋 Snippets du serveur', lines.join('\n'))], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'creer') {
          const name = interaction.options.getString('nom', true).trim().toLowerCase();
          const content = interaction.options.getString('contenu', true);
          const title = interaction.options.getString('titre');
          const embedColor = interaction.options.getString('couleur');

          await prisma.snippet.upsert({
            where: { guildId_name: { guildId: interaction.guild.id, name } },
            update: { content, title: title ?? null, embedColor: embedColor ?? null, authorId: interaction.user.id },
            create: {
              guildId: interaction.guild.id,
              name,
              content,
              title: title ?? null,
              embedColor: embedColor ?? null,
              authorId: interaction.user.id,
            },
          });

          await interaction.reply({
            embeds: [successEmbed('Snippet enregistré', `Le snippet \`${name}\` est prêt à être utilisé.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'supprimer') {
          const name = interaction.options.getString('nom', true).trim().toLowerCase();
          const res = await prisma.snippet.deleteMany({ where: { guildId: interaction.guild.id, name } });
          if (res.count === 0) {
            await interaction.reply({ embeds: [errorEmbed('Introuvable', `Aucun snippet nommé \`${name}\`.`)], flags: MessageFlags.Ephemeral });
            return;
          }
          await interaction.reply({ embeds: [successEmbed('Snippet supprimé', `Le snippet \`${name}\` a été supprimé.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        const name = interaction.options.getString('nom', true).trim().toLowerCase();
        const snippet = await prisma.snippet.findUnique({
          where: { guildId_name: { guildId: interaction.guild.id, name } },
        });
        if (!snippet) {
          await interaction.reply({ embeds: [errorEmbed('Introuvable', `Aucun snippet nommé \`${name}\`.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        const targetCh = (interaction.options.getChannel('salon') ?? interaction.channel) as TextChannel | null;
        if (!targetCh || targetCh.type !== ChannelType.GuildText) {
          await interaction.reply({ embeds: [errorEmbed('Salon invalide', 'Sélectionnez un salon textuel.')], flags: MessageFlags.Ephemeral });
          return;
        }

        if (snippet.title || snippet.embedColor) {
          const embed = baseEmbed(parseHexColor(snippet.embedColor)).setDescription(snippet.content);
          if (snippet.title) embed.setTitle(snippet.title);
          await targetCh.send({ embeds: [embed] });
        } else {
          await targetCh.send({ content: snippet.content });
        }

        await interaction.reply({ embeds: [successEmbed('Snippet envoyé', `Snippet \`${name}\` envoyé dans <#${targetCh.id}>.`)], flags: MessageFlags.Ephemeral });
      },
    },

    // === /messages-recurrents ===
    {
      category: 'Communication',
      data: new SlashCommandBuilder()
        .setName('messages-recurrents')
        .setDescription('Planifier des messages automatiques envoyés à intervalle régulier')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) =>
          sub
            .setName('creer')
            .setDescription('Créer un message récurrent')
            .addStringOption((opt) => opt.setName('nom').setDescription('Nom de la tâche').setRequired(true).setMaxLength(64))
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon cible').addChannelTypes(ChannelType.GuildText).setRequired(true),
            )
            .addIntegerOption((opt) =>
              opt.setName('intervalle_minutes').setDescription('Fréquence en minutes').setRequired(true).setMinValue(1).setMaxValue(43200),
            )
            .addStringOption((opt) => opt.setName('contenu').setDescription('Message à envoyer').setRequired(true).setMaxLength(2000))
            .addStringOption((opt) => opt.setName('titre_embed').setDescription('Titre si envoyé en embed').setMaxLength(200))
            .addStringOption((opt) => opt.setName('couleur').setDescription('Couleur hex (ex: #5865F2)')),
        )
        .addSubcommand((sub) => sub.setName('liste').setDescription('Lister les messages récurrents'))
        .addSubcommand((sub) =>
          sub
            .setName('activer')
            .setDescription('Activer un message récurrent')
            .addStringOption((opt) => opt.setName('id').setDescription('ID du message récurrent').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('desactiver')
            .setDescription('Mettre en pause un message récurrent')
            .addStringOption((opt) => opt.setName('id').setDescription('ID du message récurrent').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('supprimer')
            .setDescription('Supprimer un message récurrent')
            .addStringOption((opt) => opt.setName('id').setDescription('ID du message récurrent').setRequired(true)),
        ),
      async execute(interaction, _client, ctx) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();
        const minInterval = Math.max(1, Number(ctx?.customParams.minIntervalMinutes ?? 15));
        const maxPerGuild = Math.max(1, Number(ctx?.customParams.maxPerGuild ?? 10));

        if (sub === 'liste') {
          const list = await prisma.recurringMessage.findMany({
            where: { guildId: interaction.guild.id },
            orderBy: { createdAt: 'desc' },
          });
          if (list.length === 0) {
            await interaction.reply({ embeds: [infoEmbed('Messages récurrents', 'Aucun message récurrent configuré.')], flags: MessageFlags.Ephemeral });
            return;
          }
          const lines = list.map(
            (r) =>
              `${r.enabled ? '🟢' : '🔴'} **${r.name}** (\`${r.id}\`) — <#${r.channelId}> • toutes les **${r.intervalMinutes} min**`,
          );
          await interaction.reply({ embeds: [infoEmbed('🔁 Messages récurrents', lines.join('\n'))], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'activer' || sub === 'desactiver' || sub === 'supprimer') {
          const id = interaction.options.getString('id', true).trim();
          const row = await prisma.recurringMessage.findFirst({ where: { id, guildId: interaction.guild.id } });
          if (!row) {
            await interaction.reply({ embeds: [errorEmbed('Introuvable', `Aucun message récurrent avec l’ID \`${id}\`.`)], flags: MessageFlags.Ephemeral });
            return;
          }
          if (sub === 'supprimer') {
            await prisma.recurringMessage.delete({ where: { id: row.id } });
            await interaction.reply({ embeds: [successEmbed('Supprimé', `Le message récurrent **${row.name}** a été supprimé.`)], flags: MessageFlags.Ephemeral });
            return;
          }
          const enabled = sub === 'activer';
          await prisma.recurringMessage.update({
            where: { id: row.id },
            data: {
              enabled,
              ...(enabled ? { nextRunAt: new Date(Date.now() + row.intervalMinutes * 60_000) } : {}),
            },
          });
          await interaction.reply({
            embeds: [successEmbed(enabled ? 'Activé' : 'Mis en pause', `**${row.name}** est maintenant **${enabled ? 'actif' : 'en pause'}**.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const name = interaction.options.getString('nom', true).trim();
        const salon = interaction.options.getChannel('salon', true);
        const interval = interaction.options.getInteger('intervalle_minutes', true);
        const content = interaction.options.getString('contenu', true);
        const embedTitle = interaction.options.getString('titre_embed');
        const embedColor = interaction.options.getString('couleur');

        if (interval < minInterval) {
          await interaction.reply({
            embeds: [errorEmbed('Intervalle trop court', `L’intervalle minimal configuré est de **${minInterval} minute(s)** .`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const count = await prisma.recurringMessage.count({ where: { guildId: interaction.guild.id } });
        if (count >= maxPerGuild) {
          await interaction.reply({
            embeds: [errorEmbed('Limite atteinte', `Maximum **${maxPerGuild}** messages récurrents par serveur.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const created = await prisma.recurringMessage.create({
          data: {
            guildId: interaction.guild.id,
            channelId: salon.id,
            name,
            content,
            embedTitle: embedTitle ?? null,
            embedColor: embedColor ?? null,
            intervalMinutes: interval,
            enabled: true,
            nextRunAt: new Date(Date.now() + interval * 60_000),
          },
        });

        await interaction.reply({
          embeds: [
            successEmbed(
              'Message récurrent créé',
              `**${created.name}** (\`${created.id}\`) sera envoyé dans <#${salon.id}> toutes les **${interval} min**.`,
            ),
          ],
          flags: MessageFlags.Ephemeral,
        });
      },
    },

    // === /salon-stats ===
    {
      category: 'Communication',
      data: new SlashCommandBuilder()
        .setName('salon-stats')
        .setDescription('Gérer les salons compteurs de statistiques en temps réel')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
        .addSubcommand((sub) =>
          sub
            .setName('creer')
            .setDescription('Créer un salon compteur de statistiques')
            .addStringOption((opt) =>
              opt
                .setName('metrique')
                .setDescription('Statistique à afficher')
                .setRequired(true)
                .addChoices(
                  { name: 'Total membres', value: 'MEMBERS' },
                  { name: 'Humains', value: 'HUMANS' },
                  { name: 'Bots', value: 'BOTS' },
                  { name: 'En ligne', value: 'ONLINE' },
                  { name: 'Boosts', value: 'BOOSTS' },
                  { name: 'Rôles', value: 'ROLES' },
                ),
            )
            .addStringOption((opt) => opt.setName('modele').setDescription('Modèle de nom (utilisez {compte})').setMaxLength(80))
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon existant à utiliser (sinon crée un vocal verrouillé)').addChannelTypes(ChannelType.GuildVoice),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('supprimer')
            .setDescription('Supprimer un salon compteur')
            .addChannelOption((opt) => opt.setName('salon').setDescription('Salon compteur').setRequired(true)),
        )
        .addSubcommand((sub) => sub.setName('actualiser').setDescription('Forcer la mise à jour des compteurs'))
        .addSubcommand((sub) => sub.setName('liste').setDescription('Lister les salons de statistiques')),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();

        if (sub === 'liste') {
          const stats = await prisma.statChannel.findMany({ where: { guildId: interaction.guild.id } });
          if (stats.length === 0) {
            await interaction.reply({ embeds: [infoEmbed('Salons Stats', 'Aucun salon compteur configuré.')], flags: MessageFlags.Ephemeral });
            return;
          }
          const lines = stats.map((s) => `• <#${s.channelId}> — \`${s.metric}\` (${s.template})`);
          await interaction.reply({ embeds: [infoEmbed('📊 Salons de Statistiques', lines.join('\n'))], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'actualiser') {
          const count = await refreshGuildStatChannels(interaction.guild);
          await interaction.reply({
            embeds: [successEmbed('Compteurs actualisés', `**${count}** salon(s) de statistiques mis à jour.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'supprimer') {
          const ch = interaction.options.getChannel('salon', true);
          const res = await prisma.statChannel.deleteMany({
            where: { guildId: interaction.guild.id, channelId: ch.id },
          });
          if (res.count === 0) {
            await interaction.reply({ embeds: [errorEmbed('Introuvable', 'Ce salon n’est pas un salon compteur enregistré.')], flags: MessageFlags.Ephemeral });
            return;
          }
          await interaction.reply({ embeds: [successEmbed('Compteur supprimé', `<#${ch.id}> ne sera plus mis à jour.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        const metric = interaction.options.getString('metrique', true) as StatMetric;
        const template = interaction.options.getString('modele') ?? METRIC_DEFAULTS[metric];
        const existingChannel = interaction.options.getChannel('salon');

        const value = computeGuildStatMetric(interaction.guild, metric);
        const formattedName = formatStatChannelName(template, value);

        let channelId: string;
        if (existingChannel) {
          channelId = existingChannel.id;
          const fetched = await interaction.guild.channels.fetch(channelId).catch(() => null);
          if (fetched && 'setName' in fetched) {
            await fetched.setName(formattedName).catch(() => null);
          }
        } else {
          const created = await interaction.guild.channels.create({
            name: formattedName,
            type: ChannelType.GuildVoice,
            permissionOverwrites: [
              { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.Connect] },
            ],
          });
          channelId = created.id;
        }

        await prisma.statChannel.upsert({
          where: { channelId },
          update: { metric, template },
          create: { guildId: interaction.guild.id, channelId, metric, template },
        });

        await interaction.reply({
          embeds: [successEmbed('Salon stats créé', `<#${channelId}> configuré sur \`${metric}\` (**${formattedName}**).`)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },

    // === /notifications-sociales ===
    {
      category: 'Communication',
      data: new SlashCommandBuilder()
        .setName('notifications-sociales')
        .setDescription('Configurer les alertes automatiques Twitch, YouTube et flux RSS')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) =>
          sub
            .setName('ajouter')
            .setDescription('Ajouter une notification sociale ou RSS')
            .addStringOption((opt) =>
              opt
                .setName('plateforme')
                .setDescription('Plateforme source')
                .setRequired(true)
                .addChoices(
                  { name: 'Flux RSS (HTTPS)', value: 'RSS' },
                  { name: 'YouTube (ID chaîne ou flux HTTPS)', value: 'YOUTUBE' },
                  { name: 'Twitch (login streamer)', value: 'TWITCH' },
                ),
            )
            .addStringOption((opt) => opt.setName('identifiant').setDescription('URL RSS https://, ID YouTube ou pseudo Twitch').setRequired(true))
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon d’annonce').addChannelTypes(ChannelType.GuildText).setRequired(true),
            )
            .addStringOption((opt) =>
              opt.setName('message').setDescription('Modèle ({titre}, {lien}, {handle})').setMaxLength(500),
            )
            .addRoleOption((opt) => opt.setName('role_ping').setDescription('Rôle à mentionner')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('retirer')
            .setDescription('Supprimer une notification')
            .addStringOption((opt) => opt.setName('id').setDescription('ID de la notification').setRequired(true)),
        )
        .addSubcommand((sub) => sub.setName('liste').setDescription('Lister les notifications configurées'))
        .addSubcommand((sub) =>
          sub
            .setName('tester')
            .setDescription('Tester une notification immédiatement')
            .addStringOption((opt) => opt.setName('id').setDescription('ID de la notification').setRequired(true)),
        ),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();

        if (sub === 'liste') {
          const list = await prisma.socialNotification.findMany({ where: { guildId: interaction.guild.id } });
          if (list.length === 0) {
            await interaction.reply({ embeds: [infoEmbed('Notifications sociales', 'Aucune notification configurée.')], flags: MessageFlags.Ephemeral });
            return;
          }
          const lines = list.map(
            (n) => `${n.enabled ? '🟢' : '🔴'} [\`${n.id}\`] **${n.platform}** \`${n.handle}\` → <#${n.channelId}>`,
          );
          await interaction.reply({ embeds: [infoEmbed('📣 Notifications sociales', lines.join('\n'))], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'retirer') {
          const id = interaction.options.getString('id', true).trim();
          const res = await prisma.socialNotification.deleteMany({ where: { id, guildId: interaction.guild.id } });
          if (res.count === 0) {
            await interaction.reply({ embeds: [errorEmbed('Introuvable', `Aucune notification trouvée avec l’ID \`${id}\`.`)], flags: MessageFlags.Ephemeral });
            return;
          }
          await interaction.reply({ embeds: [successEmbed('Notification supprimée', `La notification \`${id}\` a été retirée.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'tester') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const id = interaction.options.getString('id', true).trim();
          const notif = await prisma.socialNotification.findFirst({ where: { id, guildId: interaction.guild.id } });
          if (!notif) {
            await interaction.editReply({ embeds: [errorEmbed('Introuvable', `Aucune notification trouvée avec l’ID \`${id}\`.`)] });
            return;
          }

          const preview = await fetchSocialFeedPreview(notif.platform as 'TWITCH' | 'YOUTUBE' | 'RSS', notif.handle);
          if (!preview.ok) {
            await interaction.editReply({ embeds: [errorEmbed('Test échoué', preview.error)] });
            return;
          }

          await interaction.editReply({
            embeds: [
              successEmbed(
                `Test réussi (${notif.platform})`,
                `**Dernier élément :** ${preview.title}\n**Source :** ${preview.link}`,
              ),
            ],
          });
          return;
        }

        const platform = interaction.options.getString('plateforme', true) as 'TWITCH' | 'YOUTUBE' | 'RSS';
        const handle = interaction.options.getString('identifiant', true);
        const salon = interaction.options.getChannel('salon', true);
        const messageTemplate =
          interaction.options.getString('message') ?? '📢 Nouvelle publication de **{handle}** : **{titre}**\n{lien}';
        const pingRole = interaction.options.getRole('role_ping');

        const check = await validateSocialSubscription(platform, handle);
        if (!check.ok) {
          await interaction.reply({ embeds: [errorEmbed('Configuration invalide', check.error)], flags: MessageFlags.Ephemeral });
          return;
        }

        const created = await prisma.socialNotification.create({
          data: {
            guildId: interaction.guild.id,
            platform,
            handle: check.normalizedHandle,
            channelId: salon.id,
            messageTemplate,
            pingRoleId: pingRole?.id ?? null,
          },
        });

        await interaction.reply({
          embeds: [
            successEmbed(
              'Notification ajoutée',
              `ID : \`${created.id}\`\n**Plateforme :** ${platform}\n**Cible :** \`${created.handle}\` → <#${salon.id}>`,
            ),
          ],
          flags: MessageFlags.Ephemeral,
        });
      },
    },

    // === /interserveur ===
    {
      category: 'Communication',
      data: new SlashCommandBuilder()
        .setName('interserveur')
        .setDescription('Connecter des salons entre serveurs via une fréquence partagée')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) =>
          sub
            .setName('generer')
            .setDescription('Générer une nouvelle fréquence interserveur pour ce salon')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon à relier (défaut : actuel)').addChannelTypes(ChannelType.GuildText),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('lier')
            .setDescription('Lier ce salon à une fréquence existante')
            .addStringOption((opt) => opt.setName('code').setDescription('Code fréquence (ex: KAELIS-A1B2C3)').setRequired(true))
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon à relier (défaut : actuel)').addChannelTypes(ChannelType.GuildText),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('delier')
            .setDescription('Délier ce salon du réseau interserveur')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon à délier (défaut : actuel)').addChannelTypes(ChannelType.GuildText),
            ),
        )
        .addSubcommand((sub) => sub.setName('statut').setDescription('Afficher la liaison interserveur du salon')),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();
        const targetCh = (interaction.options.getChannel('salon') ?? interaction.channel) as TextChannel | null;
        if (!targetCh) return;

        if (sub === 'statut') {
          const link = await prisma.interserverLink.findUnique({
            where: { guildId_channelId: { guildId: interaction.guild.id, channelId: targetCh.id } },
          });
          if (!link) {
            await interaction.reply({ embeds: [infoEmbed('Interserveur', `<#${targetCh.id}> n’est relié à aucune fréquence.`)], flags: MessageFlags.Ephemeral });
            return;
          }
          const peers = await prisma.interserverLink.count({ where: { frequencyCode: link.frequencyCode } });
          await interaction.reply({
            embeds: [
              infoEmbed(
                '📡 Liaison Interserveur',
                `**Salon :** <#${targetCh.id}>\n**Fréquence :** \`${link.frequencyCode}\`\n**Salons connectés :** ${peers}`,
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'delier') {
          const res = await prisma.interserverLink.deleteMany({
            where: { guildId: interaction.guild.id, channelId: targetCh.id },
          });
          if (res.count === 0) {
            await interaction.reply({ embeds: [infoEmbed('Non lié', `<#${targetCh.id}> n’était pas lié.`)], flags: MessageFlags.Ephemeral });
            return;
          }
          await interaction.reply({ embeds: [successEmbed('Salon délié', `<#${targetCh.id}> a quitté le réseau interserveur.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'generer') {
          const code = generateInterserverCode();
          await prisma.interserverLink.upsert({
            where: { guildId_channelId: { guildId: interaction.guild.id, channelId: targetCh.id } },
            update: { frequencyCode: code, createdById: interaction.user.id },
            create: {
              frequencyCode: code,
              guildId: interaction.guild.id,
              channelId: targetCh.id,
              createdById: interaction.user.id,
            },
          });
          await interaction.reply({
            embeds: [
              successEmbed(
                'Fréquence créée',
                `<#${targetCh.id}> est maintenant relié à la fréquence \`${code}\`.\nPartagez ce code pour connecter d’autres serveurs via \`/interserveur lier\`.`,
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const code = interaction.options.getString('code', true).trim().toUpperCase();
        const existingFreq = await prisma.interserverLink.findFirst({ where: { frequencyCode: code } });
        if (!existingFreq) {
          await interaction.reply({
            embeds: [errorEmbed('Fréquence introuvable', `Aucune fréquence active avec le code \`${code}\`.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        await prisma.interserverLink.upsert({
          where: { guildId_channelId: { guildId: interaction.guild.id, channelId: targetCh.id } },
          update: { frequencyCode: code, createdById: interaction.user.id },
          create: {
            frequencyCode: code,
            guildId: interaction.guild.id,
            channelId: targetCh.id,
            createdById: interaction.user.id,
          },
        });

        await interaction.reply({
          embeds: [successEmbed('Salon relié', `<#${targetCh.id}> est maintenant connecté à la fréquence \`${code}\` !`)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },
    autoThreadCommand,
  ],
  modals: [
    {
      customIdPrefix: 'embed:create',
      async execute(interaction) {
        if (!interaction.channel || interaction.channel.type !== ChannelType.GuildText) return;
        const title = interaction.fields.getTextInputValue('title');
        const description = interaction.fields.getTextInputValue('description');
        const color = parseHexColor(interaction.fields.getTextInputValue('color'));

        await interaction.channel.send({ embeds: [baseEmbed(color).setTitle(title).setDescription(description)] });
        await interaction.reply({ embeds: [successEmbed('Embed envoyé', 'Votre message personnalisé a bien été publié.')], flags: MessageFlags.Ephemeral });
      },
    },
  ],
  events: [
    {
      name: Events.MessageCreate,
      async execute(client, message: Message) {
        if (!message.guild || message.author.bot || message.webhookId) return;

        await handleAutoThreadMessage(message);

        if (!message.content.trim()) return;

        const sourceLink = await prisma.interserverLink.findUnique({
          where: { guildId_channelId: { guildId: message.guild.id, channelId: message.channelId } },
        });
        if (!sourceLink) return;

        const sourceCfg = await prisma.guildConfig.findUnique({ where: { id: message.guild.id } });
        if (sourceCfg && !sourceCfg.modCommunication) return;

        const peers = await prisma.interserverLink.findMany({
          where: {
            frequencyCode: sourceLink.frequencyCode,
            channelId: { not: message.channelId },
          },
        });
        if (peers.length === 0) return;

        const relayEmbed = baseEmbed(COLORS.PRIMARY)
          .setAuthor({ name: message.author.tag, iconURL: message.author.displayAvatarURL() })
          .setDescription(message.content.slice(0, 4000))
          .setFooter({ text: `📡 Interserveur • ${message.guild.name}` });

        for (const peer of peers) {
          const peerCfg = await prisma.guildConfig.findUnique({ where: { id: peer.guildId } });
          if (peerCfg && !peerCfg.modCommunication) continue;

          const ch = await client.channels.fetch(peer.channelId).catch(() => null);
          if (ch && ch.type === ChannelType.GuildText) {
            await ch.send({ embeds: [relayEmbed] }).catch(() => null);
          }
        }
      },
    },
  ],
};

async function refreshGuildStatChannels(guild: Guild): Promise<number> {
  const stats = await prisma.statChannel.findMany({ where: { guildId: guild.id } });
  let updated = 0;
  for (const s of stats) {
    const ch = await guild.channels.fetch(s.channelId).catch(() => null);
    if (!ch || !('setName' in ch)) continue;
    const val = computeGuildStatMetric(guild, s.metric as StatMetric);
    const nextName = formatStatChannelName(s.template, val);
    if (ch.name !== nextName) {
      await ch.setName(nextName).catch(() => null);
    }
    updated++;
  }
  return updated;
}
