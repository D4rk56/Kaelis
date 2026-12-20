import { parseModuleSettings, prisma } from '@bot/database';
import {
  MessageFlags,
  ChannelType,
  Events,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Message,
  type MessageReaction,
  type PartialMessageReaction,
  type PartialUser,
  type TextChannel,
  type User,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, COLORS, errorEmbed, infoEmbed, successEmbed, warningEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig, getOrCreateProfile } from '../../utils/guild.js';
import { parseContributorsMap, processInfiniteRoadAttempt, resolveAdventDay } from './logic.js';

export const engagementModule: BotModule = {
  name: 'engagement',
  commands: [
    // === /route-infini ===
    {
      category: 'Communauté',
      data: new SlashCommandBuilder()
        .setName('route-infini')
        .setDescription('Configurer et suivre le jeu de comptage infini (Route de l’Infini)')
        .addSubcommand((sub) =>
          sub
            .setName('configurer')
            .setDescription('Définir le salon et les règles de comptage')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon de comptage').addChannelTypes(ChannelType.GuildText).setRequired(true),
            )
            .addBooleanOption((opt) => opt.setName('consecutif').setDescription('Autoriser deux messages de suite par le même membre ?'))
            .addBooleanOption((opt) => opt.setName('texte_autorise').setDescription('Autoriser du texte après le nombre ?')),
        )
        .addSubcommand((sub) => sub.setName('statut').setDescription('Voir le nombre actuel et le record du serveur'))
        .addSubcommand((sub) => sub.setName('classement').setDescription('Voir les meilleurs contributeurs'))
        .addSubcommand((sub) => sub.setName('reinitialiser').setDescription('Remettre le compteur à zéro')),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();

        if (sub === 'configurer') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            await interaction.reply({ embeds: [errorEmbed('Permission refusée', 'Permission **Gérer le serveur** requise.')], flags: MessageFlags.Ephemeral });
            return;
          }
          const salon = interaction.options.getChannel('salon', true);
          const consecutive = interaction.options.getBoolean('consecutif');
          const textAfter = interaction.options.getBoolean('texte_autorise');

          const existing = await prisma.infiniteRoadState.findUnique({ where: { guildId: interaction.guild.id } });
          await prisma.infiniteRoadState.upsert({
            where: { guildId: interaction.guild.id },
            update: {
              channelId: salon.id,
              ...(consecutive !== null ? { allowConsecutive: consecutive } : {}),
              ...(textAfter !== null ? { allowTextAfterNumber: textAfter } : {}),
            },
            create: {
              guildId: interaction.guild.id,
              channelId: salon.id,
              allowConsecutive: consecutive ?? false,
              allowTextAfterNumber: textAfter ?? false,
            },
          });

          await interaction.reply({
            embeds: [
              successEmbed(
                'Route de l’Infini configurée',
                `Salon : <#${salon.id}>\nCompteur actuel : **${existing?.currentNumber ?? 0}** (prochain : **${(existing?.currentNumber ?? 0) + 1}**)`,
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'reinitialiser') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            await interaction.reply({ embeds: [errorEmbed('Permission refusée', 'Permission **Gérer le serveur** requise.')], flags: MessageFlags.Ephemeral });
            return;
          }
          await prisma.infiniteRoadState.upsert({
            where: { guildId: interaction.guild.id },
            update: { currentNumber: 0, lastUserId: null },
            create: { guildId: interaction.guild.id, currentNumber: 0 },
          });
          await interaction.reply({ embeds: [successEmbed('Compteur réinitialisé', 'Le prochain nombre attendu est **1**.')], flags: MessageFlags.Ephemeral });
          return;
        }

        const state = await prisma.infiniteRoadState.findUnique({ where: { guildId: interaction.guild.id } });
        if (!state || !state.channelId) {
          await interaction.reply({
            embeds: [infoEmbed('Route de l’Infini', 'Non configurée. Utilisez `/route-infini configurer` pour définir un salon.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'classement') {
          const contributors = parseContributorsMap(state.contributors);
          const sorted = Object.entries(contributors)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10);
          const lines = sorted.map(([uid, count], i) => `**#${i + 1}** <@${uid}> — **${count}** nombre(s) validé(s)`);
          await interaction.reply({
            embeds: [
              infoEmbed(
                '🏆 Classement Route de l’Infini',
                lines.length ? lines.join('\n') : 'Aucune contribution enregistrée pour le moment.',
              ),
            ],
          });
          return;
        }

        await interaction.reply({
          embeds: [
            infoEmbed(
              '♾️ Route de l’Infini',
              [
                `**Salon :** <#${state.channelId}>`,
                `**Nombre actuel :** **${state.currentNumber}** (prochain : **${state.currentNumber + 1}**)`,
                `**Record du serveur :** **${state.highestNumber}**`,
                `**Dernier joueur :** ${state.lastUserId ? `<@${state.lastUserId}>` : '*Aucun*'}`,
                `**Consécutif autorisé :** ${state.allowConsecutive ? 'Oui' : 'Non'} • **Texte après nombre :** ${state.allowTextAfterNumber ? 'Oui' : 'Non'}`,
              ].join('\n'),
            ),
          ],
        });
      },
    },

    // === /calendrier-avent ===
    {
      category: 'Communauté',
      data: new SlashCommandBuilder()
        .setName('calendrier-avent')
        .setDescription('Ouvrir votre case du jour ou configurer le calendrier de l’Avent')
        .addSubcommand((sub) =>
          sub
            .setName('ouvrir')
            .setDescription('Ouvrir la récompense du jour (1-25 décembre)')
            .addIntegerOption((opt) => opt.setName('jour').setDescription('Jour spécifique (1-25)').setMinValue(1).setMaxValue(25)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('configurer')
            .setDescription('Configurer une récompense pour un jour (1-25)')
            .addIntegerOption((opt) => opt.setName('jour').setDescription('Jour du mois (1-25)').setRequired(true).setMinValue(1).setMaxValue(25))
            .addStringOption((opt) =>
              opt
                .setName('type')
                .setDescription('Type de récompense')
                .setRequired(true)
                .addChoices(
                  { name: 'Crédits économie', value: 'CREDITS' },
                  { name: 'Points XP', value: 'XP' },
                  { name: 'Rôle Discord', value: 'ROLE' },
                  { name: 'Objet boutique', value: 'ITEM' },
                ),
            )
            .addIntegerOption((opt) => opt.setName('montant').setDescription('Quantité de crédits ou XP').setMinValue(1))
            .addRoleOption((opt) => opt.setName('role').setDescription('Rôle à attribuer (si type = ROLE)'))
            .addStringOption((opt) => opt.setName('objet').setDescription('Nom de l’article boutique (si type = ITEM)'))
            .addStringOption((opt) => opt.setName('message').setDescription('Message festif personnalisé')),
        )
        .addSubcommand((sub) => sub.setName('statut').setDescription('Voir votre progression et les récompenses configurées')),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();

        if (sub === 'configurer') {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            await interaction.reply({ embeds: [errorEmbed('Permission refusée', 'Permission **Gérer le serveur** requise.')], flags: MessageFlags.Ephemeral });
            return;
          }
          const day = interaction.options.getInteger('jour', true);
          const rewardType = interaction.options.getString('type', true);
          const amount = interaction.options.getInteger('montant') ?? 100;
          const role = interaction.options.getRole('role');
          const itemName = interaction.options.getString('objet');
          const message = interaction.options.getString('message');

          if (rewardType === 'ROLE' && !role) {
            await interaction.reply({ embeds: [errorEmbed('Rôle requis', 'Précisez un rôle pour le type ROLE.')], flags: MessageFlags.Ephemeral });
            return;
          }
          if (rewardType === 'ITEM' && !itemName) {
            await interaction.reply({ embeds: [errorEmbed('Objet requis', 'Précisez le nom de l’objet pour le type ITEM.')], flags: MessageFlags.Ephemeral });
            return;
          }

          await prisma.adventReward.upsert({
            where: { guildId_day: { guildId: interaction.guild.id, day } },
            update: { rewardType, amount, roleId: role?.id ?? null, itemName: itemName ?? null, message: message ?? null },
            create: {
              guildId: interaction.guild.id,
              day,
              rewardType,
              amount,
              roleId: role?.id ?? null,
              itemName: itemName ?? null,
              message: message ?? null,
            },
          });

          await interaction.reply({
            embeds: [successEmbed('Case configurée', `La récompense du **${day} décembre** (\`${rewardType}\`) a été enregistrée.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'statut') {
          const year = new Date().getFullYear();
          const [claims, rewards] = await Promise.all([
            prisma.adventClaim.findMany({ where: { guildId: interaction.guild.id, userId: interaction.user.id, year } }),
            prisma.adventReward.findMany({ where: { guildId: interaction.guild.id }, orderBy: { day: 'asc' } }),
          ]);
          const claimedDays = new Set(claims.map((c) => c.day));
          const grid = Array.from({ length: 25 }, (_, i) => {
            const d = i + 1;
            return claimedDays.has(d) ? `✅ ${d}` : `🎁 ${d}`;
          }).join(' • ');
          await interaction.reply({
            embeds: [
              infoEmbed(
                `🎄 Calendrier de l’Avent ${year}`,
                `${grid}\n\n**Cases ouvertes :** ${claims.length} / 25 • **Récompenses personnalisées :** ${rewards.length}`,
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        // ouvrir
        const reqDay = interaction.options.getInteger('jour');
        const resolved = resolveAdventDay(reqDay);
        if (!resolved.ok) {
          await interaction.reply({ embeds: [errorEmbed('Calendrier de l’Avent', resolved.error)], flags: MessageFlags.Ephemeral });
          return;
        }

        const existing = await prisma.adventClaim.findUnique({
          where: {
            guildId_userId_day_year: {
              guildId: interaction.guild.id,
              userId: interaction.user.id,
              day: resolved.day,
              year: resolved.year,
            },
          },
        });
        if (existing) {
          await interaction.reply({
            embeds: [infoEmbed('Case déjà ouverte', `Vous avez déjà ouvert la case du **${resolved.day} décembre ${resolved.year}** !`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const reward = await prisma.adventReward.findUnique({
          where: { guildId_day: { guildId: interaction.guild.id, day: resolved.day } },
        });
        const rewardType = reward?.rewardType ?? 'CREDITS';
        const amount = reward?.amount ?? 150;
        const profile = await getOrCreateProfile(interaction.guild.id, interaction.user.id, interaction.user.tag);

        await prisma.adventClaim.create({
          data: { guildId: interaction.guild.id, userId: interaction.user.id, day: resolved.day, year: resolved.year },
        });

        let rewardSummary = `**+${amount} crédits**`;
        if (rewardType === 'CREDITS') {
          await prisma.userProfile.update({ where: { id: profile.id }, data: { balance: { increment: amount } } });
          rewardSummary = `**+${amount} crédits**`;
        } else if (rewardType === 'XP') {
          await prisma.userProfile.update({ where: { id: profile.id }, data: { xp: { increment: amount } } });
          rewardSummary = `**+${amount} XP**`;
        } else if (rewardType === 'ROLE' && reward?.roleId) {
          const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
          await member?.roles.add(reward.roleId, 'Calendrier de l’Avent').catch(() => null);
          rewardSummary = `le rôle <@&${reward.roleId}>`;
        } else if (rewardType === 'ITEM' && reward?.itemName) {
          const item = await prisma.shopItem.findFirst({ where: { guildId: interaction.guild.id, name: reward.itemName } });
          if (item) {
            await prisma.userInventory.upsert({
              where: { guildId_userId_itemId: { guildId: interaction.guild.id, userId: interaction.user.id, itemId: item.id } },
              update: { quantity: { increment: 1 } },
              create: { guildId: interaction.guild.id, userId: interaction.user.id, itemId: item.id, quantity: 1 },
            });
          }
          rewardSummary = `l’objet **${reward.itemName}**`;
        }

        await interaction.reply({
          embeds: [
            successEmbed(
              `🎄 Case du ${resolved.day} décembre ouverte !`,
              `${reward?.message ? `${reward.message}\n\n` : ''}Vous avez reçu ${rewardSummary} !`,
            ),
          ],
        });
      },
    },

    // === /starboard ===
    {
      category: 'Communauté',
      data: new SlashCommandBuilder()
        .setName('starboard')
        .setDescription('Mettre en avant les meilleurs messages récompensés par des étoiles')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) =>
          sub
            .setName('configurer')
            .setDescription('Configurer le salon, le seuil et l’émoji du starboard')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon du starboard').addChannelTypes(ChannelType.GuildText).setRequired(true),
            )
            .addIntegerOption((opt) => opt.setName('seuil').setDescription('Nombre minimal d’étoiles (1-50)').setMinValue(1).setMaxValue(50))
            .addStringOption((opt) => opt.setName('emoji').setDescription('Émoji déclencheur (défaut : ⭐)'))
            .addBooleanOption((opt) => opt.setName('auto_star').setDescription('Autoriser l’auteur à voter pour son propre message ?')),
        )
        .addSubcommand((sub) => sub.setName('statut').setDescription('Afficher l’état du starboard'))
        .addSubcommand((sub) => sub.setName('desactiver').setDescription('Désactiver le starboard')),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const settings = parseModuleSettings(config.moduleSettings);

        if (sub === 'desactiver') {
          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: { starboardChannelId: null },
          });
          await interaction.reply({ embeds: [successEmbed('Starboard désactivé', 'Aucun message ne sera plus mis en avant.')], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'statut') {
          const total = await prisma.starboardEntry.count({ where: { guildId: interaction.guild.id } });
          await interaction.reply({
            embeds: [
              infoEmbed(
                '⭐ État du Starboard',
                [
                  `**Salon :** ${config.starboardChannelId ? `<#${config.starboardChannelId}>` : '*Désactivé*'}`,
                  `**Seuil :** **${config.starboardThreshold}** ${config.starboardEmoji}`,
                  `**Auto-star :** ${settings.starboard.selfStar ? 'Autorisé' : 'Refusé'}`,
                  `**Messages archivés :** ${total}`,
                ].join('\n'),
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const salon = interaction.options.getChannel('salon', true);
        const seuil = interaction.options.getInteger('seuil') ?? config.starboardThreshold;
        const emoji = interaction.options.getString('emoji')?.trim() || config.starboardEmoji;
        const selfStar = interaction.options.getBoolean('auto_star');

        if (selfStar !== null) settings.starboard.selfStar = selfStar;

        await prisma.guildConfig.update({
          where: { id: interaction.guild.id },
          data: {
            starboardChannelId: salon.id,
            starboardThreshold: seuil,
            starboardEmoji: emoji,
            moduleSettings: JSON.stringify(settings),
          },
        });

        await interaction.reply({
          embeds: [
            successEmbed(
              'Starboard configuré',
              `Salon : <#${salon.id}>\nSeuil : **${seuil}** ${emoji}`,
            ),
          ],
          flags: MessageFlags.Ephemeral,
        });
      },
    },
  ],
  events: [
    {
      name: Events.MessageCreate,
      async execute(_client, message: Message) {
        if (!message.guild || message.author.bot) return;

        const outcome = await processInfiniteRoadAttempt({
          guildId: message.guild.id,
          channelId: message.channelId,
          userId: message.author.id,
          content: message.content,
        });

        if (outcome.kind === 'IGNORED') return;

        if (outcome.kind === 'VALID') {
          await message.react(outcome.isMilestone ? '🎉' : '✅').catch(() => null);
          return;
        }

        await message.react('❌').catch(() => null);
        const reasonText =
          outcome.reason === 'CONSECUTIVE'
            ? `<@${message.author.id}> a compté deux fois de suite !`
            : `<@${message.author.id}> s’est trompé (attendu : **${outcome.expected}**) !`;
        if ('send' in message.channel) {
          await message.channel
            .send({
              embeds: [
                warningEmbed(
                  'Chaîne brisée !',
                  `${reasonText}\nLa série s’est arrêtée à **${outcome.previousNumber}**. Recommencez à **1** !`,
                ),
              ],
            })
            .catch(() => null);
        }
      },
    },
    {
      name: 'messageReactionAdd',
      async execute(client, reaction: MessageReaction | PartialMessageReaction, user: User | PartialUser) {
        if (user.bot) return;
        if (reaction.partial) {
          const fetched = await reaction.fetch().catch(() => null);
          if (!fetched) return;
          reaction = fetched;
        }
        const message = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
        if (!message || !message.guild) return;

        const config = await prisma.guildConfig.findUnique({ where: { id: message.guild.id } });
        if (!config || !config.modEngagement || !config.starboardChannelId) return;
        if (message.channelId === config.starboardChannelId) return;

        const emojiName = reaction.emoji.name ?? reaction.emoji.toString();
        if (emojiName !== config.starboardEmoji && reaction.emoji.toString() !== config.starboardEmoji) return;

        const settings = parseModuleSettings(config.moduleSettings).starboard;
        if (!settings.selfStar && message.author?.id === user.id) return;

        const starCount = reaction.count ?? 1;
        if (starCount < config.starboardThreshold) return;

        const starboardCh = await client.channels.fetch(config.starboardChannelId).catch(() => null);
        if (!starboardCh || starboardCh.type !== ChannelType.GuildText) return;

        const embed = baseEmbed(COLORS.ECONOMY)
          .setAuthor({
            name: message.author?.tag ?? 'Membre',
            iconURL: message.author?.displayAvatarURL(),
          })
          .setDescription(message.content || '*Contenu multimédia*')
          .addFields({ name: 'Message original', value: `[Aller au message](${message.url})`, inline: true });

        const img =
          typeof message.attachments?.first === 'function'
            ? message.attachments.first()
            : message.attachments?.values().next().value;
        if (img?.contentType?.startsWith('image/')) {
          embed.setImage(img.url);
        }

        const header = `${config.starboardEmoji} **${starCount}** • <#${message.channelId}>`;
        const existing = await prisma.starboardEntry.findUnique({
          where: { guildId_sourceMessageId: { guildId: message.guild.id, sourceMessageId: message.id } },
        });

        if (existing) {
          const sbMsg = await (starboardCh as TextChannel).messages.fetch(existing.starboardMessageId).catch(() => null);
          if (sbMsg) {
            await sbMsg.edit({ content: header, embeds: [embed] }).catch(() => null);
            await prisma.starboardEntry.update({ where: { id: existing.id }, data: { starCount } });
            return;
          }
        }

        const posted = await (starboardCh as TextChannel).send({ content: header, embeds: [embed] }).catch(() => null);
        if (posted) {
          await prisma.starboardEntry.upsert({
            where: { guildId_sourceMessageId: { guildId: message.guild.id, sourceMessageId: message.id } },
            update: { starboardMessageId: posted.id, starCount },
            create: {
              guildId: message.guild.id,
              sourceChannelId: message.channelId,
              sourceMessageId: message.id,
              starboardMessageId: posted.id,
              starCount,
            },
          });
        }
      },
    },
  ],
};
