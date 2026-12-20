import { prisma } from '@bot/database';
import {
  MessageFlags,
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
import { getOrCreateGuildConfig, getOrCreateProfile } from '../../utils/guild.js';

interface ActiveDrop {
  guildId: string;
  amount: number;
  claimedBy: string | null;
}

const activeDrops = new Map<string, ActiveDrop>();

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
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const withinStreak =
          profile.lastDaily && now.getTime() - profile.lastDaily.getTime() < 48 * 3600_000;
        const streak = withinStreak ? profile.dailyStreak + 1 : 1;
        const baseReward = Math.max(0, config.dailyBaseReward);
        const streakBonus = Math.max(0, config.dailyStreakBonus);
        const reward = baseReward + Math.min(streak, 14) * streakBonus;

        await prisma.userProfile.update({
          where: { id: profile.id },
          data: {
            balance: { increment: reward },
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

        const cooldownMs = Math.max(10, config.workCooldownSeconds) * 1000;
        const now = new Date();
        if (profile.lastWork && now.getTime() - profile.lastWork.getTime() < cooldownMs) {
          const nextTs = Math.floor((profile.lastWork.getTime() + cooldownMs) / 1000);
          await interaction.reply({
            embeds: [errorEmbed('Un peu de repos !', `Vous pourrez retravailler <t:${nextTs}:R>.`)],
            flags: MessageFlags.Ephemeral,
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
        const minR = Math.max(1, config.workMinReward);
        const maxR = Math.max(minR, config.workMaxReward);
        const gain = Math.floor(Math.random() * (maxR - minR + 1)) + minR;

        await prisma.userProfile.update({
          where: { id: profile.id },
          data: { balance: { increment: gain }, lastWork: now },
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
      async execute(interaction, _client, ctx) {
        if (!interaction.guild) return;
        const target = interaction.options.getUser('membre', true);
        const amount = interaction.options.getInteger('montant', true);
        if (target.id === interaction.user.id || target.bot) {
          await interaction.reply({ embeds: [errorEmbed('Transfert impossible', 'Choisissez un autre membre.')], flags: MessageFlags.Ephemeral });
          return;
        }

        const minTransfer = Math.max(1, Number(ctx?.customParams.minTransfer ?? 1));
        const taxPercent = Math.min(50, Math.max(0, Number(ctx?.customParams.taxPercent ?? 0)));

        if (amount < minTransfer) {
          await interaction.reply({
            embeds: [errorEmbed('Montant trop faible', `Le montant minimal de transfert est de **${minTransfer}**.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const sender = await getOrCreateProfile(interaction.guild.id, interaction.user.id, interaction.user.tag);
        const receiver = await getOrCreateProfile(interaction.guild.id, target.id, target.tag);

        const tax = Math.floor((amount * taxPercent) / 100);
        const netAmount = Math.max(1, amount - tax);

        const ok = await prisma.$transaction(async (tx) => {
          const debited = await tx.userProfile.updateMany({
            where: { id: sender.id, balance: { gte: amount } },
            data: { balance: { decrement: amount } },
          });
          if (debited.count !== 1) return false;
          await tx.userProfile.update({
            where: { id: receiver.id },
            data: { balance: { increment: netAmount } },
          });
          return true;
        });

        if (!ok) {
          await interaction.reply({
            embeds: [errorEmbed('Solde insuffisant', `Vous n’avez pas **${amount} ${config.currencyName}**.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const taxNote = tax > 0 ? ` (taxe ${taxPercent}% : -${tax} ${config.currencyName})` : '';
        await interaction.reply({
          embeds: [
            successEmbed(
              'Transfert réussi',
              `Vous avez envoyé **${netAmount} ${config.currencyName}** à **${target.tag}**${taxNote}.`,
            ),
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

        const lines = items.map((item) => {
          const stockLabel = item.stock === -1 ? 'Stock illimité' : item.stock > 0 ? `Stock : ${item.stock}` : 'Rupture de stock';
          return `• **${item.name}** — **${item.price} ${config.currencyName}** ${config.currencySymbol} (${stockLabel})\n  ${item.description || 'Article de la boutique'}${item.roleId ? ` • Rôle <@&${item.roleId}>` : ''}`;
        });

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
        .addStringOption((opt) =>
          opt.setName('nom').setDescription('Nom exact de l’article').setRequired(true).setAutocomplete(true),
        ),
      async autocomplete(interaction) {
        if (!interaction.guildId) return;
        const focused = interaction.options.getFocused().toLowerCase();
        const items = await prisma.shopItem.findMany({
          where: { guildId: interaction.guildId },
          orderBy: { name: 'asc' },
          take: 25,
        });
        await interaction.respond(
          items
            .filter((i) => i.name.toLowerCase().includes(focused))
            .slice(0, 25)
            .map((i) => ({ name: `${i.name} (${i.price})`, value: i.name })),
        );
      },
      async execute(interaction) {
        if (!interaction.guild) return;
        const name = interaction.options.getString('nom', true).trim();
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const item = await prisma.shopItem.findFirst({
          where: { guildId: interaction.guild.id, name },
        });

        if (!item) {
          await interaction.reply({ embeds: [errorEmbed('Article introuvable', `Aucun article nommé **${name}** n’existe.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        const profile = await getOrCreateProfile(interaction.guild.id, interaction.user.id, interaction.user.tag);

        const txResult = await prisma.$transaction(async (tx) => {
          const freshItem = await tx.shopItem.findUnique({ where: { id: item.id } });
          if (!freshItem) return { ok: false as const, reason: 'NOT_FOUND' };
          if (freshItem.stock !== -1) {
            if (freshItem.stock <= 0) return { ok: false as const, reason: 'OUT_OF_STOCK' };
            const stockRes = await tx.shopItem.updateMany({
              where: { id: freshItem.id, stock: { gt: 0 } },
              data: { stock: { decrement: 1 } },
            });
            if (stockRes.count !== 1) return { ok: false as const, reason: 'OUT_OF_STOCK' };
          }

          const debited = await tx.userProfile.updateMany({
            where: { id: profile.id, balance: { gte: freshItem.price } },
            data: { balance: { decrement: freshItem.price } },
          });
          if (debited.count !== 1) {
            throw new Error('INSUFFICIENT_BALANCE');
          }

          await tx.userInventory.upsert({
            where: { guildId_userId_itemId: { guildId: interaction.guild!.id, userId: interaction.user.id, itemId: freshItem.id } },
            update: { quantity: { increment: 1 } },
            create: { guildId: interaction.guild!.id, userId: interaction.user.id, itemId: freshItem.id, quantity: 1 },
          });

          return { ok: true as const, item: freshItem };
        }).catch((err: Error) => {
          if (err.message === 'INSUFFICIENT_BALANCE') {
            return { ok: false as const, reason: 'INSUFFICIENT_BALANCE' };
          }
          throw err;
        });

        if (!txResult.ok) {
          if (txResult.reason === 'OUT_OF_STOCK') {
            await interaction.reply({ embeds: [errorEmbed('Rupture de stock', `L’article **${item.name}** n’est plus en stock.`)], flags: MessageFlags.Ephemeral });
          } else if (txResult.reason === 'INSUFFICIENT_BALANCE') {
            await interaction.reply({ embeds: [errorEmbed('Solde insuffisant', `Cet article coûte **${item.price} ${config.currencyName}**.`)], flags: MessageFlags.Ephemeral });
          } else {
            await interaction.reply({ embeds: [errorEmbed('Article introuvable', 'Cet article n’est plus disponible.')], flags: MessageFlags.Ephemeral });
          }
          return;
        }

        if (txResult.item.roleId) {
          const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
          await member?.roles.add(txResult.item.roleId).catch(() => null);
        }

        await interaction.reply({
          embeds: [successEmbed('Achat effectué', `Vous avez acheté **${txResult.item.name}** pour **${txResult.item.price} ${config.currencyName}** !`)],
        });
      },
    },
    {
      category: 'Économie',
      data: new SlashCommandBuilder()
        .setName('inventaire')
        .setDescription('Voir votre inventaire ou celui d’un membre')
        .addUserOption((opt) => opt.setName('membre').setDescription('Membre à consulter')),
      async execute(interaction) {
        if (!interaction.guild) return;
        const target = interaction.options.getUser('membre') ?? interaction.user;
        const rows = await prisma.userInventory.findMany({
          where: { guildId: interaction.guild.id, userId: target.id, quantity: { gt: 0 } },
          include: { item: true },
        });
        if (rows.length === 0) {
          await interaction.reply({
            embeds: [infoEmbed('Inventaire vide', target.id === interaction.user.id ? 'Visitez la `/boutique` pour obtenir vos premiers objets.' : `**${target.tag}** ne possède aucun objet.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const desc = rows
          .map((r) => `• **${r.item.name}** × **${r.quantity}**${r.item.roleId ? ` (Rôle <@&${r.item.roleId}>)` : ''}`)
          .join('\n');
        await interaction.reply({
          embeds: [baseEmbed(COLORS.ECONOMY).setTitle(`🎒 Inventaire de ${target.username}`).setDescription(desc)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },
    {
      category: 'Économie',
      data: new SlashCommandBuilder()
        .setName('utiliser')
        .setDescription('Utiliser un objet ou activer un rôle depuis votre inventaire')
        .addStringOption((opt) =>
          opt.setName('nom').setDescription('Nom de l’objet à utiliser').setRequired(true).setAutocomplete(true),
        ),
      async autocomplete(interaction) {
        if (!interaction.guildId) return;
        const focused = interaction.options.getFocused().toLowerCase();
        const rows = await prisma.userInventory.findMany({
          where: { guildId: interaction.guildId, userId: interaction.user.id, quantity: { gt: 0 } },
          include: { item: true },
          take: 25,
        });
        await interaction.respond(
          rows
            .filter((r) => r.item.name.toLowerCase().includes(focused))
            .slice(0, 25)
            .map((r) => ({ name: `${r.item.name} (×${r.quantity})`, value: r.item.name })),
        );
      },
      async execute(interaction) {
        if (!interaction.guild) return;
        const name = interaction.options.getString('nom', true).trim();
        const item = await prisma.shopItem.findFirst({
          where: { guildId: interaction.guild.id, name },
        });

        if (!item) {
          await interaction.reply({ embeds: [errorEmbed('Objet introuvable', `Aucun objet nommé **${name}** n’existe.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        const used = await prisma.$transaction(async (tx) => {
          const updated = await tx.userInventory.updateMany({
            where: { guildId: interaction.guild!.id, userId: interaction.user.id, itemId: item.id, quantity: { gte: 1 } },
            data: { quantity: { decrement: 1 } },
          });
          if (updated.count !== 1) return false;
          await tx.userInventory.deleteMany({
            where: { guildId: interaction.guild!.id, userId: interaction.user.id, itemId: item.id, quantity: { lte: 0 } },
          });
          return true;
        });

        if (!used) {
          await interaction.reply({
            embeds: [errorEmbed('Objet manquant', `Vous ne possédez pas **${item.name}** dans votre inventaire.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (item.roleId) {
          const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
          await member?.roles.add(item.roleId).catch(() => null);
        }

        await interaction.reply({
          embeds: [
            successEmbed(
              'Objet utilisé',
              `Vous avez utilisé **${item.name}**${item.roleId ? ` et reçu le rôle <@&${item.roleId}>` : ''} !`,
            ),
          ],
        });
      },
    },
    {
      category: 'Économie',
      data: new SlashCommandBuilder()
        .setName('topargent')
        .setDescription('Afficher le classement des membres les plus riches du serveur')
        .addIntegerOption((opt) => opt.setName('page').setDescription('Numéro de page').setMinValue(1)),
      async execute(interaction) {
        if (!interaction.guild) return;
        const page = interaction.options.getInteger('page') ?? 1;
        const perPage = 10;
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const total = await prisma.userProfile.count({ where: { guildId: interaction.guild.id } });
        const totalPages = Math.max(1, Math.ceil(total / perPage));
        const safePage = Math.min(Math.max(1, page), totalPages);

        const profiles = await prisma.userProfile.findMany({
          where: { guildId: interaction.guild.id },
          orderBy: { balance: 'desc' },
          skip: (safePage - 1) * perPage,
          take: perPage,
        });

        const medals = ['🥇', '🥈', '🥉'];
        const lines = profiles.map((p, idx) => {
          const rank = (safePage - 1) * perPage + idx + 1;
          const prefix = medals[rank - 1] ?? `**#${rank}**`;
          return `${prefix} <@${p.userId}> — **${p.balance.toLocaleString('fr-FR')} ${config.currencyName}** ${config.currencySymbol}`;
        });

        await interaction.reply({
          embeds: [
            baseEmbed(COLORS.ECONOMY)
              .setTitle(`💰 Classement Richesse — ${interaction.guild.name}`)
              .setDescription(lines.length ? lines.join('\n') : 'Aucun solde enregistré.')
              .setFooter({ text: `Page ${safePage} / ${totalPages}` }),
          ],
        });
      },
    },
    {
      category: 'Économie',
      data: new SlashCommandBuilder()
        .setName('dropargent')
        .setDescription('Faire apparaître un coffre de crédits à récupérer dans un salon')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addIntegerOption((opt) => opt.setName('montant').setDescription('Montant du coffre').setMinValue(1).setMaxValue(1_000_000))
        .addChannelOption((opt) =>
          opt.setName('salon').setDescription('Salon cible (défaut : salon actuel)').addChannelTypes(ChannelType.GuildText),
        ),
      async execute(interaction, _client, ctx) {
        if (!interaction.guild) return;
        const defaultAmount = Math.max(1, Number(ctx?.customParams.defaultAmount ?? 100));
        const amount = interaction.options.getInteger('montant') ?? defaultAmount;
        const channel = (interaction.options.getChannel('salon') ?? interaction.channel) as TextChannel | null;

        if (!channel || channel.type !== ChannelType.GuildText) {
          await interaction.reply({ embeds: [errorEmbed('Salon invalide', 'Sélectionnez un salon textuel.')], flags: MessageFlags.Ephemeral });
          return;
        }

        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const dropId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        if (activeDrops.size >= 500) {
          const oldest = activeDrops.keys().next().value;
          if (oldest) activeDrops.delete(oldest);
        }
        activeDrops.set(dropId, { guildId: interaction.guild.id, amount, claimedBy: null });

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`drop:${dropId}`)
            .setLabel(`Récupérer ${amount} ${config.currencyName}`)
            .setEmoji('🎁')
            .setStyle(ButtonStyle.Success),
        );

        await channel.send({
          embeds: [
            baseEmbed(COLORS.ECONOMY)
              .setTitle(`${config.currencySymbol} Coffre de crédits apparu !`)
              .setDescription(`Le premier membre à cliquer sur le bouton remporte **${amount} ${config.currencyName}** !`),
          ],
          components: [row],
        });

        await interaction.reply({
          embeds: [successEmbed('Drop lancé', `Un coffre de **${amount} ${config.currencyName}** a été envoyé dans <#${channel.id}>.`)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },
    {
      category: 'Économie',
      data: new SlashCommandBuilder()
        .setName('admin-economie')
        .setDescription('Administrer les soldes, la boutique et les inventaires du serveur')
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
            .addRoleOption((opt) => opt.setName('role').setDescription('Rôle donné à l’achat'))
            .addIntegerOption((opt) => opt.setName('stock').setDescription('Stock (-1 = illimité)').setMinValue(-1)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('modifier-article')
            .setDescription('Modifier un article existant')
            .addStringOption((opt) => opt.setName('nom').setDescription('Nom exact de l’article').setRequired(true))
            .addIntegerOption((opt) => opt.setName('prix').setDescription('Nouveau prix').setMinValue(1))
            .addStringOption((opt) => opt.setName('description').setDescription('Nouvelle description'))
            .addIntegerOption((opt) => opt.setName('stock').setDescription('Nouveau stock (-1 = illimité)').setMinValue(-1))
            .addRoleOption((opt) => opt.setName('role').setDescription('Nouveau rôle')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('supprimer-article')
            .setDescription('Supprimer un article de la boutique')
            .addStringOption((opt) => opt.setName('nom').setDescription('Nom de l’article').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('donner-objet')
            .setDescription('Donner un objet de la boutique à un membre')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre').setRequired(true))
            .addStringOption((opt) => opt.setName('nom').setDescription('Nom de l’article').setRequired(true))
            .addIntegerOption((opt) => opt.setName('quantite').setDescription('Quantité (défaut : 1)').setMinValue(1).setMaxValue(100)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('retirer-objet')
            .setDescription('Retirer un objet de l’inventaire d’un membre')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre').setRequired(true))
            .addStringOption((opt) => opt.setName('nom').setDescription('Nom de l’article').setRequired(true))
            .addIntegerOption((opt) => opt.setName('quantite').setDescription('Quantité (défaut : 1)').setMinValue(1).setMaxValue(100)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('reinitialiser')
            .setDescription('Réinitialiser les soldes de l’économie')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre spécifique (vide = tout le serveur)')),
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
          await interaction.reply({ embeds: [successEmbed('Solde modifié', `Nouveau solde de **${target.tag}** : **${newBal}**.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'ajouter-article') {
          const name = interaction.options.getString('nom', true).trim();
          const price = interaction.options.getInteger('prix', true);
          const description = interaction.options.getString('description') ?? '';
          const role = interaction.options.getRole('role');
          const stock = interaction.options.getInteger('stock') ?? -1;
          await prisma.shopItem.create({
            data: { guildId: interaction.guild.id, name, price, description, roleId: role?.id ?? null, stock },
          });
          await interaction.reply({
            embeds: [successEmbed('Article ajouté', `**${name}** est maintenant en vente à **${price}** (stock : ${stock === -1 ? 'illimité' : stock}).`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'modifier-article') {
          const name = interaction.options.getString('nom', true).trim();
          const item = await prisma.shopItem.findFirst({ where: { guildId: interaction.guild.id, name } });
          if (!item) {
            await interaction.reply({ embeds: [errorEmbed('Article introuvable', `Aucun article nommé **${name}**.`)], flags: MessageFlags.Ephemeral });
            return;
          }
          const price = interaction.options.getInteger('prix');
          const description = interaction.options.getString('description');
          const stock = interaction.options.getInteger('stock');
          const role = interaction.options.getRole('role');

          await prisma.shopItem.update({
            where: { id: item.id },
            data: {
              ...(price !== null ? { price } : {}),
              ...(description !== null ? { description } : {}),
              ...(stock !== null ? { stock } : {}),
              ...(role ? { roleId: role.id } : {}),
            },
          });
          await interaction.reply({ embeds: [successEmbed('Article modifié', `**${name}** a été mis à jour.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'supprimer-article') {
          const name = interaction.options.getString('nom', true).trim();
          const res = await prisma.shopItem.deleteMany({ where: { guildId: interaction.guild.id, name } });
          if (res.count === 0) {
            await interaction.reply({ embeds: [errorEmbed('Article introuvable', `Aucun article nommé **${name}**.`)], flags: MessageFlags.Ephemeral });
            return;
          }
          await interaction.reply({ embeds: [successEmbed('Article supprimé', `**${name}** a été retiré de la boutique.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'donner-objet' || sub === 'retirer-objet') {
          const target = interaction.options.getUser('membre', true);
          const name = interaction.options.getString('nom', true).trim();
          const qty = interaction.options.getInteger('quantite') ?? 1;
          const item = await prisma.shopItem.findFirst({ where: { guildId: interaction.guild.id, name } });
          if (!item) {
            await interaction.reply({ embeds: [errorEmbed('Article introuvable', `Aucun article nommé **${name}**.`)], flags: MessageFlags.Ephemeral });
            return;
          }

          if (sub === 'donner-objet') {
            await prisma.userInventory.upsert({
              where: { guildId_userId_itemId: { guildId: interaction.guild.id, userId: target.id, itemId: item.id } },
              update: { quantity: { increment: qty } },
              create: { guildId: interaction.guild.id, userId: target.id, itemId: item.id, quantity: qty },
            });
            await interaction.reply({ embeds: [successEmbed('Objet donné', `**${qty}× ${item.name}** donné(s) à **${target.tag}**.`)], flags: MessageFlags.Ephemeral });
          } else {
            const inv = await prisma.userInventory.findUnique({
              where: { guildId_userId_itemId: { guildId: interaction.guild.id, userId: target.id, itemId: item.id } },
            });
            if (!inv || inv.quantity <= 0) {
              await interaction.reply({ embeds: [errorEmbed('Absent', `**${target.tag}** ne possède pas **${item.name}**.`)], flags: MessageFlags.Ephemeral });
              return;
            }
            const nextQty = Math.max(0, inv.quantity - qty);
            if (nextQty === 0) {
              await prisma.userInventory.delete({ where: { id: inv.id } });
            } else {
              await prisma.userInventory.update({ where: { id: inv.id }, data: { quantity: nextQty } });
            }
            await interaction.reply({ embeds: [successEmbed('Objet retiré', `**${item.name}** retiré de l’inventaire de **${target.tag}**.`)], flags: MessageFlags.Ephemeral });
          }
          return;
        }

        if (sub === 'reinitialiser') {
          const target = interaction.options.getUser('membre');
          if (target) {
            await prisma.userProfile.updateMany({
              where: { guildId: interaction.guild.id, userId: target.id },
              data: { balance: 100, dailyStreak: 0, lastDaily: null, lastWork: null },
            });
            await interaction.reply({ embeds: [successEmbed('Solde réinitialisé', `L’économie de **${target.tag}** a été réinitialisée.`)], flags: MessageFlags.Ephemeral });
          } else {
            await prisma.userProfile.updateMany({
              where: { guildId: interaction.guild.id },
              data: { balance: 100, dailyStreak: 0, lastDaily: null, lastWork: null },
            });
            await interaction.reply({ embeds: [successEmbed('Économie réinitialisée', 'Tous les soldes du serveur ont été remis à 100 crédits.')], flags: MessageFlags.Ephemeral });
          }
        }
      },
    },
  ],
  buttons: [
    {
      customIdPrefix: 'drop:',
      async execute(interaction) {
        if (!interaction.guild) return;
        const dropId = interaction.customId.slice('drop:'.length);
        const drop = activeDrops.get(dropId);
        if (!drop || drop.claimedBy) {
          await interaction.reply({ embeds: [errorEmbed('Trop tard !', 'Ce coffre a déjà été récupéré.')], flags: MessageFlags.Ephemeral });
          return;
        }

        // Atomic in-memory claim before async DB write
        drop.claimedBy = interaction.user.id;
        activeDrops.delete(dropId);

        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const profile = await getOrCreateProfile(interaction.guild.id, interaction.user.id, interaction.user.tag);
        await prisma.userProfile.update({
          where: { id: profile.id },
          data: { balance: { increment: drop.amount } },
        });

        await interaction.update({
          embeds: [
            successEmbed(
              'Coffre récupéré !',
              `<@${interaction.user.id}> a récupéré **${drop.amount} ${config.currencyName}** ${config.currencySymbol} !`,
            ),
          ],
          components: [],
        });
      },
    },
  ],
};
