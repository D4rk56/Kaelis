import { prisma } from '@bot/database';
import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, COLORS, errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig, getOrCreateProfile } from '../../utils/guild.js';

export const economyModule: BotModule = {
  name: 'economy',
  commands: [
    {
      category: 'Économie',
      data: new SlashCommandBuilder()
        .setName('solde')
        .setDescription('Consulter votre solde ou celui d’un membre')
        .addUserOption((opt) => opt.setName('membre').setDescription('Membre à consulter')),
      async execute(interaction) {
        if (!interaction.guild) return;
        const target = interaction.options.getUser('membre') ?? interaction.user;
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const profile = await getOrCreateProfile(interaction.guild.id, target.id, target.tag);

        await interaction.reply({
          embeds: [
            baseEmbed(COLORS.ECONOMY)
              .setTitle(`${config.currencySymbol} Portefeuille de ${target.username}`)
              .setDescription(`Solde actuel : **${profile.balance.toLocaleString('fr-FR')} ${config.currencyName}**`),
          ],
        });
      },
    },
    {
      category: 'Économie',
      data: new SlashCommandBuilder()
        .setName('journalier')
        .setDescription('Récupérer votre récompense quotidienne (avec bonus de série)'),
      async execute(interaction) {
        if (!interaction.guild) return;
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const profile = await getOrCreateProfile(interaction.guild.id, interaction.user.id, interaction.user.tag);

        const now = new Date();
        if (profile.lastDaily && now.getTime() - profile.lastDaily.getTime() < 24 * 3600_000) {
          const nextTs = Math.floor((profile.lastDaily.getTime() + 24 * 3600_000) / 1000);
          await interaction.reply({
            embeds: [errorEmbed('Déjà récupéré', `Revenez <t:${nextTs}:R> pour votre prochaine récompense.`)],
            ephemeral: true,
          });
          return;
        }

        const withinStreak =
          profile.lastDaily && now.getTime() - profile.lastDaily.getTime() < 48 * 3600_000;
        const streak = withinStreak ? profile.dailyStreak + 1 : 1;
        const reward = 150 + Math.min(streak, 14) * 25;

        await prisma.userProfile.update({
          where: { id: profile.id },
          data: {
            balance: profile.balance + reward,
            lastDaily: now,
            dailyStreak: streak,
          },
        });

        await interaction.reply({
          embeds: [
            baseEmbed(COLORS.ECONOMY)
              .setTitle(`${config.currencySymbol} Récompense journalière !`)
              .setDescription(
                `Vous avez reçu **+${reward} ${config.currencyName}** !\n🔥 Série actuelle : **${streak} jour(s)**\nNouveau solde : **${(profile.balance + reward).toLocaleString('fr-FR')} ${config.currencyName}**`,
              ),
          ],
        });
      },
    },
    {
      category: 'Économie',
      data: new SlashCommandBuilder()
        .setName('travailler')
        .setDescription('Travailler pour gagner quelques crédits'),
      async execute(interaction) {
        if (!interaction.guild) return;
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const profile = await getOrCreateProfile(interaction.guild.id, interaction.user.id, interaction.user.tag);

        const now = new Date();
        if (profile.lastWork && now.getTime() - profile.lastWork.getTime() < 3600_000) {
          const nextTs = Math.floor((profile.lastWork.getTime() + 3600_000) / 1000);
          await interaction.reply({
            embeds: [errorEmbed('Un peu de repos !', `Vous pourrez retravailler <t:${nextTs}:R>.`)],
            ephemeral: true,
          });
          return;
        }

        const jobs = [
          'développeur Discord',
          'modérateur bénévole',
          'livreur de pizzas',
          'graphiste freelance',
          'barista de nuit',
          'streamer gaming',
        ];
        const job = jobs[Math.floor(Math.random() * jobs.length)];
        const gain = Math.floor(Math.random() * 120) + 60;

        await prisma.userProfile.update({
          where: { id: profile.id },
          data: { balance: profile.balance + gain, lastWork: now },
        });

        await interaction.reply({
          embeds: [
            successEmbed(
              'Travail terminé',
              `Vous avez travaillé comme **${job}** et gagné **+${gain} ${config.currencyName}** ${config.currencySymbol}.`,
            ),
          ],
        });
      },
    },
    {
      category: 'Économie',
      data: new SlashCommandBuilder()
        .setName('payer')
        .setDescription('Envoyer des crédits à un autre membre')
        .addUserOption((opt) => opt.setName('membre').setDescription('Destinataire').setRequired(true))
        .addIntegerOption((opt) => opt.setName('montant').setDescription('Montant à envoyer').setRequired(true).setMinValue(1)),
      async execute(interaction) {
        if (!interaction.guild) return;
        const target = interaction.options.getUser('membre', true);
        const amount = interaction.options.getInteger('montant', true);
        if (target.id === interaction.user.id || target.bot) {
          await interaction.reply({ embeds: [errorEmbed('Transfert impossible', 'Choisissez un autre membre.')], ephemeral: true });
          return;
        }

        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const sender = await getOrCreateProfile(interaction.guild.id, interaction.user.id, interaction.user.tag);
        if (sender.balance < amount) {
          await interaction.reply({ embeds: [errorEmbed('Solde insuffisant', `Il vous manque **${amount - sender.balance} ${config.currencyName}**.`)], ephemeral: true });
          return;
        }

        const receiver = await getOrCreateProfile(interaction.guild.id, target.id, target.tag);
        await prisma.$transaction([
          prisma.userProfile.update({ where: { id: sender.id }, data: { balance: { decrement: amount } } }),
          prisma.userProfile.update({ where: { id: receiver.id }, data: { balance: { increment: amount } } }),
        ]);

        await interaction.reply({
          embeds: [
            successEmbed('Transfert réussi', `Vous avez envoyé **${amount} ${config.currencyName}** à **${target.tag}**.`),
          ],
        });
      },
    },
    {
      category: 'Économie',
      data: new SlashCommandBuilder()
        .setName('boutique')
        .setDescription('Afficher les articles disponibles dans la boutique du serveur'),
      async execute(interaction) {
        if (!interaction.guild) return;
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const items = await prisma.shopItem.findMany({
          where: { guildId: interaction.guild.id },
          orderBy: { price: 'asc' },
        });

        if (items.length === 0) {
          await interaction.reply({
            embeds: [infoEmbed('Boutique vide', 'Aucun article n’est en vente pour le moment. Un administrateur peut en ajouter avec `/admin-economie ajouter-article`.')],
          });
          return;
        }

        const lines = items.map(
          (item) =>
            `• **${item.name}** — **${item.price} ${config.currencyName}** ${config.currencySymbol}\n  ${item.description || 'Article de la boutique'}${item.roleId ? ` • Rôle <@&${item.roleId}>` : ''}`,
        );

        await interaction.reply({
          embeds: [baseEmbed(COLORS.ECONOMY).setTitle('🛒 Boutique du serveur').setDescription(lines.join('\n\n'))],
        });
      },
    },
    {
      category: 'Économie',
      data: new SlashCommandBuilder()
        .setName('acheter')
        .setDescription('Acheter un article de la boutique')
        .addStringOption((opt) => opt.setName('nom').setDescription('Nom exact de l’article').setRequired(true)),
      async execute(interaction) {
        if (!interaction.guild) return;
        const name = interaction.options.getString('nom', true).trim();
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const item = await prisma.shopItem.findFirst({
          where: { guildId: interaction.guild.id, name },
        });

        if (!item) {
          await interaction.reply({ embeds: [errorEmbed('Article introuvable', `Aucun article nommé **${name}** n’existe.`)], ephemeral: true });
          return;
        }

        const profile = await getOrCreateProfile(interaction.guild.id, interaction.user.id, interaction.user.tag);
        if (profile.balance < item.price) {
          await interaction.reply({ embeds: [errorEmbed('Solde insuffisant', `Cet article coûte **${item.price} ${config.currencyName}**.`)], ephemeral: true });
          return;
        }

        await prisma.userProfile.update({ where: { id: profile.id }, data: { balance: { decrement: item.price } } });
        await prisma.userInventory.upsert({
          where: { guildId_userId_itemId: { guildId: interaction.guild.id, userId: interaction.user.id, itemId: item.id } },
          update: { quantity: { increment: 1 } },
          create: { guildId: interaction.guild.id, userId: interaction.user.id, itemId: item.id, quantity: 1 },
        });

        if (item.roleId) {
          const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
          await member?.roles.add(item.roleId).catch(() => null);
        }

        await interaction.reply({
          embeds: [successEmbed('Achat effectué', `Vous avez acheté **${item.name}** pour **${item.price} ${config.currencyName}** !`)],
        });
      },
    },
    {
      category: 'Économie',
      data: new SlashCommandBuilder()
        .setName('inventaire')
        .setDescription('Voir votre inventaire'),
      async execute(interaction) {
        if (!interaction.guild) return;
        const rows = await prisma.userInventory.findMany({
          where: { guildId: interaction.guild.id, userId: interaction.user.id },
          include: { item: true },
        });
        if (rows.length === 0) {
          await interaction.reply({ embeds: [infoEmbed('Inventaire vide', 'Visitez la `/boutique` pour obtenir vos premiers objets.')], ephemeral: true });
          return;
        }
        const desc = rows.map((r) => `• **${r.item.name}** × **${r.quantity}**`).join('\n');
        await interaction.reply({ embeds: [baseEmbed(COLORS.ECONOMY).setTitle('🎒 Votre inventaire').setDescription(desc)], ephemeral: true });
      },
    },
    {
      category: 'Économie',
      data: new SlashCommandBuilder()
        .setName('admin-economie')
        .setDescription('Gérer l’économie et la boutique du serveur')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand((sub) =>
          sub
            .setName('ajouter-credits')
            .setDescription('Ajouter ou retirer des crédits à un membre')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre').setRequired(true))
            .addIntegerOption((opt) => opt.setName('montant').setDescription('Montant (négatif pour retirer)').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('ajouter-article')
            .setDescription('Créer un article dans la boutique')
            .addStringOption((opt) => opt.setName('nom').setDescription('Nom de l’article').setRequired(true))
            .addIntegerOption((opt) => opt.setName('prix').setDescription('Prix').setRequired(true).setMinValue(1))
            .addStringOption((opt) => opt.setName('description').setDescription('Description'))
            .addRoleOption((opt) => opt.setName('role').setDescription('Rôle donné à l’achat')),
        ),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();
        if (sub === 'ajouter-credits') {
          const target = interaction.options.getUser('membre', true);
          const amount = interaction.options.getInteger('montant', true);
          const profile = await getOrCreateProfile(interaction.guild.id, target.id, target.tag);
          const newBal = Math.max(0, profile.balance + amount);
          await prisma.userProfile.update({ where: { id: profile.id }, data: { balance: newBal } });
          await interaction.reply({ embeds: [successEmbed('Solde modifié', `Nouveau solde de **${target.tag}** : **${newBal}**.`)], ephemeral: true });
          return;
        }

        const name = interaction.options.getString('nom', true);
        const price = interaction.options.getInteger('prix', true);
        const description = interaction.options.getString('description') ?? '';
        const role = interaction.options.getRole('role');
        await prisma.shopItem.create({
          data: { guildId: interaction.guild.id, name, price, description, roleId: role?.id ?? null },
        });
        await interaction.reply({ embeds: [successEmbed('Article ajouté', `**${name}** est maintenant en vente à **${price}**.`)], ephemeral: true });
      },
    },
  ],
};
