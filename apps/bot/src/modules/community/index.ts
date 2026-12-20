import { parseJsonArray, prisma } from '@bot/database';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type TextChannel,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, COLORS, errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig, getOrCreateProfile } from '../../utils/guild.js';

export const communityModule: BotModule = {
  name: 'community',
  commands: [
    // === CONCOURS (GIVEAWAYS) ===
    {
      category: 'Communauté',
      data: new SlashCommandBuilder()
        .setName('concours')
        .setDescription('Organiser des concours (giveaways)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageEvents)
        .addSubcommand((sub) =>
          sub
            .setName('creer')
            .setDescription('Lancer un nouveau concours')
            .addStringOption((opt) => opt.setName('lot').setDescription('Récompense à gagner').setRequired(true))
            .addIntegerOption((opt) => opt.setName('minutes').setDescription('Durée en minutes').setRequired(true).setMinValue(1).setMaxValue(43200))
            .addIntegerOption((opt) => opt.setName('gagnants').setDescription('Nombre de gagnants').setMinValue(1).setMaxValue(20)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('terminer')
            .setDescription('Terminer un concours immédiatement')
            .addStringOption((opt) => opt.setName('message_id').setDescription('ID du message du concours').setRequired(true)),
        ),
      async execute(interaction) {
        if (!interaction.guild || !interaction.channel || interaction.channel.type !== ChannelType.GuildText) return;
        const sub = interaction.options.getSubcommand();

        if (sub === 'terminer') {
          const msgId = interaction.options.getString('message_id', true).trim();
          const gw = await prisma.giveaway.findUnique({ where: { messageId: msgId } });
          if (!gw) {
            await interaction.reply({ embeds: [errorEmbed('Introuvable', 'Aucun concours trouvé avec cet ID.')], ephemeral: true });
            return;
          }
          await endGiveaway(interaction.client, gw.id);
          await interaction.reply({ embeds: [successEmbed('Concours terminé', 'Le tirage au sort a été effectué !')], ephemeral: true });
          return;
        }

        const prize = interaction.options.getString('lot', true);
        const minutes = interaction.options.getInteger('minutes', true);
        const winnerCount = interaction.options.getInteger('gagnants') ?? 1;
        const endsAt = new Date(Date.now() + minutes * 60_000);
        const endTs = Math.floor(endsAt.getTime() / 1000);

        const embed = baseEmbed(COLORS.PRIMARY)
          .setTitle(`🎉 CONCOURS : ${prize}`)
          .setDescription(
            `Cliquez sur le bouton ci-dessous pour participer !\n\n**Gagnant(s) :** ${winnerCount}\n**Fin :** <t:${endTs}:R> (<t:${endTs}:f>)\n**Organisé par :** <@${interaction.user.id}>\n**Participants :** 0`,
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
            winnerCount,
            hostId: interaction.user.id,
            endsAt,
          },
        });

        setTimeout(() => void endGiveaway(interaction.client, gw.id), Math.min(minutes * 60_000, 2_147_483_647));

        await interaction.reply({ embeds: [successEmbed('Concours lancé !', `Le concours pour **${prize}** est en ligne.`)], ephemeral: true });
      },
    },

    // === SUGGESTIONS ===
    {
      category: 'Communauté',
      data: new SlashCommandBuilder()
        .setName('suggestion')
        .setDescription('Proposer une idée pour le serveur')
        .addStringOption((opt) => opt.setName('idee').setDescription('Votre suggestion détaillée').setRequired(true)),
      async execute(interaction) {
        if (!interaction.guild || !interaction.channel) return;
        const idea = interaction.options.getString('idee', true);
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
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
            content: idea,
          },
        });

        await interaction.reply({
          embeds: [successEmbed('Suggestion envoyée', `Votre idée a été publiée dans <#${targetChannel.id}> !`)],
          ephemeral: true,
        });
      },
    },

    // === ANNIVERSAIRES ===
    {
      category: 'Communauté',
      data: new SlashCommandBuilder()
        .setName('anniversaire')
        .setDescription('Gérer les anniversaires du serveur')
        .addSubcommand((sub) =>
          sub
            .setName('definir')
            .setDescription('Enregistrer votre date d’anniversaire')
            .addIntegerOption((opt) => opt.setName('jour').setDescription('Jour (1-31)').setRequired(true).setMinValue(1).setMaxValue(31))
            .addIntegerOption((opt) => opt.setName('mois').setDescription('Mois (1-12)').setRequired(true).setMinValue(1).setMaxValue(12)),
        )
        .addSubcommand((sub) => sub.setName('liste').setDescription('Voir les anniversaires enregistrés')),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();
        if (sub === 'definir') {
          const jour = String(interaction.options.getInteger('jour', true)).padStart(2, '0');
          const mois = String(interaction.options.getInteger('mois', true)).padStart(2, '0');
          const profile = await getOrCreateProfile(interaction.guild.id, interaction.user.id, interaction.user.tag);
          await prisma.userProfile.update({
            where: { id: profile.id },
            data: { birthday: `${jour}-${mois}` },
          });
          await interaction.reply({
            embeds: [successEmbed('Anniversaire enregistré', `Votre anniversaire est fixé au **${jour}/${mois}** 🎂`)],
            ephemeral: true,
          });
          return;
        }

        const list = await prisma.userProfile.findMany({
          where: { guildId: interaction.guild.id, birthday: { not: null } },
          take: 25,
        });
        const desc = list.length
          ? list.map((p) => `🎂 <@${p.userId}> — **${p.birthday?.replace('-', '/')}**`).join('\n')
          : 'Aucun anniversaire enregistré.';
        await interaction.reply({ embeds: [infoEmbed('Anniversaires du serveur', desc)] });
      },
    },

    // === INFORMATIONS ===
    {
      category: 'Utilitaires',
      data: new SlashCommandBuilder()
        .setName('info')
        .setDescription('Obtenir des informations sur le serveur ou un membre')
        .addSubcommand((sub) => sub.setName('serveur').setDescription('Informations détaillées sur le serveur'))
        .addSubcommand((sub) =>
          sub
            .setName('membre')
            .setDescription('Informations sur un membre')
            .addUserOption((opt) => opt.setName('utilisateur').setDescription('Membre à inspecter')),
        ),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();
        if (sub === 'serveur') {
          const g = interaction.guild;
          await interaction.reply({
            embeds: [
              infoEmbed(`Informations — ${g.name}`)
                .setThumbnail(g.iconURL({ size: 256 }) ?? null)
                .addFields(
                  { name: 'Propriétaire', value: `<@${g.ownerId}>`, inline: true },
                  { name: 'Membres', value: `**${g.memberCount}**`, inline: true },
                  { name: 'Salons', value: `**${g.channels.cache.size}**`, inline: true },
                  { name: 'Rôles', value: `**${g.roles.cache.size}**`, inline: true },
                  { name: 'Boosts', value: `Niveau **${g.premiumTier}** (${g.premiumSubscriptionCount ?? 0})`, inline: true },
                  { name: 'Créé le', value: `<t:${Math.floor(g.createdTimestamp / 1000)}:D>`, inline: true },
                ),
            ],
          });
          return;
        }

        const user = interaction.options.getUser('utilisateur') ?? interaction.user;
        const member = await interaction.guild.members.fetch(user.id).catch(() => null);
        await interaction.reply({
          embeds: [
            infoEmbed(`Profil — ${user.tag}`)
              .setThumbnail(user.displayAvatarURL({ size: 256 }))
              .addFields(
                { name: 'Identifiant', value: `\`${user.id}\``, inline: true },
                { name: 'Compte créé', value: `<t:${Math.floor(user.createdTimestamp / 1000)}:D>`, inline: true },
                ...(member?.joinedTimestamp
                  ? [{ name: 'A rejoint le', value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>`, inline: true }]
                  : []),
              ),
          ],
        });
      },
    },

    // === AIDE INTERACTIVE ===
    {
      category: 'Utilitaires',
      data: new SlashCommandBuilder().setName('aide').setDescription('Afficher le menu d’aide interactif de Kaelis'),
      async execute(interaction, client) {
        const categories = [...new Set(client.commands.map((c) => c.category))];
        const select = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId('help:category')
            .setPlaceholder('Choisissez une catégorie de commandes')
            .addOptions(categories.map((cat) => ({ label: cat, value: cat, description: `Voir les commandes ${cat}` }))),
        );

        await interaction.reply({
          embeds: [
            baseEmbed(COLORS.PRIMARY)
              .setTitle('📚 Aide — Kaelis (100% Français)')
              .setDescription(
                `Bienvenue sur **Kaelis** !\nUtilisez le menu déroulant ci-dessous pour parcourir nos **${client.commands.size} commandes slash** réparties en **${categories.length} catégories**.\n\n💡 **Astuce :** Vous pouvez aussi faire clic droit sur un membre ou un message pour accéder aux déplacements rapides.`,
              ),
          ],
          components: [select],
          ephemeral: true,
        });
      },
    },

    // === CONSTRUCTEUR D'EMBED ===
    {
      category: 'Utilitaires',
      data: new SlashCommandBuilder()
        .setName('embed')
        .setDescription('Créer et envoyer un embed personnalisé via un formulaire')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
      async execute(interaction) {
        const modal = new ModalBuilder().setCustomId('embed:create').setTitle('Créer un message Embed');
        modal.addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('title').setLabel('Titre de l’embed').setStyle(TextInputStyle.Short).setRequired(true),
          ),
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('description').setLabel('Contenu / Description').setStyle(TextInputStyle.Paragraph).setRequired(true),
          ),
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('color').setLabel('Couleur hex (ex: #5865F2)').setStyle(TextInputStyle.Short).setRequired(false),
          ),
        );
        await interaction.showModal(modal);
      },
    },

    // === RÔLES PAR BOUTONS ===
    {
      category: 'Utilitaires',
      data: new SlashCommandBuilder()
        .setName('roles-boutons')
        .setDescription('Créer un panneau moderne d’auto-attribution de rôle par bouton')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
        .addStringOption((opt) => opt.setName('titre').setDescription('Titre du panneau').setRequired(true))
        .addRoleOption((opt) => opt.setName('role1').setDescription('Rôle 1').setRequired(true))
        .addRoleOption((opt) => opt.setName('role2').setDescription('Rôle 2'))
        .addRoleOption((opt) => opt.setName('role3').setDescription('Rôle 3'))
        .addRoleOption((opt) => opt.setName('role4').setDescription('Rôle 4')),
      async execute(interaction) {
        if (!interaction.guild || !interaction.channel || interaction.channel.type !== ChannelType.GuildText) return;
        const title = interaction.options.getString('titre', true);
        const roles = [1, 2, 3, 4]
          .map((i) => interaction.options.getRole(`role${i}`))
          .filter((r): r is NonNullable<typeof r> => r !== null);

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          roles.map((r) =>
            new ButtonBuilder()
              .setCustomId(`rrole:${r.id}`)
              .setLabel(r.name)
              .setStyle(ButtonStyle.Secondary),
          ),
        );

        const embed = baseEmbed(COLORS.PRIMARY)
          .setTitle(`🎭 ${title}`)
          .setDescription('Cliquez sur un bouton ci-dessous pour ajouter ou retirer le rôle correspondant.');

        const msg = await interaction.channel.send({ embeds: [embed], components: [row] });
        await prisma.reactionRolePanel.create({
          data: {
            guildId: interaction.guild.id,
            channelId: interaction.channelId,
            messageId: msg.id,
            title,
            items: JSON.stringify(roles.map((r) => ({ roleId: r.id, label: r.name }))),
          },
        });

        await interaction.reply({ embeds: [successEmbed('Panneau créé', 'Les rôles par boutons sont actifs.')], ephemeral: true });
      },
    },
  ],
  buttons: [
    {
      customIdPrefix: 'giveaway:join',
      async execute(interaction) {
        const gw = await prisma.giveaway.findUnique({ where: { messageId: interaction.message.id } });
        if (!gw || gw.ended) {
          await interaction.reply({ embeds: [errorEmbed('Concours terminé', 'Ce concours n’accepte plus de participants.')], ephemeral: true });
          return;
        }
        const participants = parseJsonArray<string>(gw.participants);
        if (participants.includes(interaction.user.id)) {
          await interaction.reply({ embeds: [infoEmbed('Déjà inscrit', 'Vous participez déjà à ce concours !')], ephemeral: true });
          return;
        }
        participants.push(interaction.user.id);
        await prisma.giveaway.update({
          where: { id: gw.id },
          data: { participants: JSON.stringify(participants) },
        });

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId('giveaway:join')
            .setLabel(`Participer (${participants.length})`)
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
            await interaction.reply({ embeds: [errorEmbed('Permission refusée', 'Réservé à la modération.')], ephemeral: true });
            return;
          }
          status = action === 'approve' ? 'APPROVED' : 'DENIED';
        }

        await prisma.suggestion.update({
          where: { id: sug.id },
          data: { upvotes: JSON.stringify(upvotes), downvotes: JSON.stringify(downvotes), status },
        });

        const statusLabel = status === 'APPROVED' ? '🟢 Acceptée' : status === 'DENIED' ? '🔴 Refusée' : '🟡 En attente';
        const color = status === 'APPROVED' ? COLORS.SUCCESS : status === 'DENIED' ? COLORS.ERROR : COLORS.INFO;
        const embed = baseEmbed(color)
          .setAuthor({ name: `Suggestion de ${sug.authorTag}` })
          .setDescription(sug.content)
          .addFields(
            { name: 'Statut', value: statusLabel, inline: true },
            { name: 'Votes', value: `👍 **${upvotes.length}**  •  👎 **${downvotes.length}**`, inline: true },
          );

        await interaction.update({ embeds: [embed] });
      },
    },
    {
      customIdPrefix: 'rrole:',
      async execute(interaction) {
        if (!interaction.guild) return;
        const roleId = interaction.customId.split(':')[1];
        const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
        if (!member) return;

        if (member.roles.cache.has(roleId)) {
          await member.roles.remove(roleId);
          await interaction.reply({ embeds: [infoEmbed('Rôle retiré', `Le rôle <@&${roleId}> vous a été retiré.`)], ephemeral: true });
        } else {
          await member.roles.add(roleId);
          await interaction.reply({ embeds: [successEmbed('Rôle ajouté', `Le rôle <@&${roleId}> vous a été attribué.`)], ephemeral: true });
        }
      },
    },
  ],
  selectMenus: [
    {
      customIdPrefix: 'help:category',
      async execute(interaction, client) {
        if (!interaction.isStringSelectMenu()) return;
        const category = interaction.values[0];
        const cmds = [...client.commands.values()].filter((c) => c.category === category);
        const desc = cmds.map((c) => `**/${c.data.name}** — ${c.data.description}`).join('\n');
        await interaction.update({
          embeds: [baseEmbed(COLORS.PRIMARY).setTitle(`📂 Catégorie : ${category}`).setDescription(desc)],
        });
      },
    },
  ],
  modals: [
    {
      customIdPrefix: 'embed:create',
      async execute(interaction) {
        if (!interaction.channel || interaction.channel.type !== ChannelType.GuildText) return;
        const title = interaction.fields.getTextInputValue('title');
        const description = interaction.fields.getTextInputValue('description');
        const colorRaw = interaction.fields.getTextInputValue('color').trim();
        const color = /^#?[0-9a-fA-F]{6}$/.test(colorRaw)
          ? parseInt(colorRaw.replace('#', ''), 16)
          : (COLORS.PRIMARY as number);

        await interaction.channel.send({ embeds: [baseEmbed(color).setTitle(title).setDescription(description)] });
        await interaction.reply({ embeds: [successEmbed('Embed envoyé', 'Votre message personnalisé a bien été publié.')], ephemeral: true });
      },
    },
  ],
};

async function endGiveaway(client: any, giveawayId: string) {
  const gw = await prisma.giveaway.findUnique({ where: { id: giveawayId } });
  if (!gw || gw.ended) return;

  await prisma.giveaway.update({ where: { id: gw.id }, data: { ended: true } });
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
}
