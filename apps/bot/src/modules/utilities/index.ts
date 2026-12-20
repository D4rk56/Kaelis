import {
  COMMAND_CATALOG,
  getCommandMeta,
  MODULE_DEFINITIONS,
  parseJsonArray,
  parseModuleSettings,
  prisma,
} from '@bot/database';
import {
  MessageFlags,
  ActionRowBuilder,
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  type Role,
  type TextChannel,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { formatDuration, parseDuration } from '../../utils/duration.js';
import { baseEmbed, COLORS, errorEmbed, infoEmbed, progressBar, successEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig } from '../../utils/guild.js';
import {
  canUseCustomCommand,
  computeShipScore,
  EIGHT_BALL_ANSWERS,
  filterVisibleHelpCustomCommands,
  FRENCH_JOKES,
  getCatalogCategories,
  MAX_REMINDER_DURATION_MS,
  normalizeCustomCommandName,
  parseColorOrDefault,
  shipComment,
} from './logic.js';

function getMemberRoleIds(member: unknown): string[] {
  const m = member as { roles?: { cache?: Map<string, unknown> } | string[] } | null | undefined;
  if (!m?.roles) return [];
  if (Array.isArray(m.roles)) return m.roles;
  if (m.roles.cache && typeof m.roles.cache.keys === 'function') return [...m.roles.cache.keys()];
  return [];
}

export const utilitiesModule: BotModule = {
  name: 'utilities',
  commands: [
    // === /aide ===
    {
      category: 'Utilitaires',
      data: new SlashCommandBuilder()
        .setName('aide')
        .setDescription('Afficher le menu d’aide interactif de Kaelis ou le détail d’une commande')
        .addStringOption((opt) =>
          opt.setName('categorie').setDescription('Afficher directement une catégorie').setAutocomplete(true),
        )
        .addStringOption((opt) =>
          opt.setName('commande').setDescription('Afficher les détails d’une commande').setAutocomplete(true),
        ),
      async autocomplete(interaction) {
        const focused = interaction.options.getFocused(true);
        const query = focused.value.toLowerCase();

        if (focused.name === 'categorie') {
          const cats = getCatalogCategories();
          await interaction.respond(
            cats
              .filter((c) => c.toLowerCase().includes(query))
              .slice(0, 25)
              .map((c) => ({ name: c, value: c })),
          );
          return;
        }

        const catalogMatches = COMMAND_CATALOG.filter((c) => c.name.toLowerCase().includes(query)).map((c) => ({
          name: `/${c.name} (${c.category})`,
          value: c.name,
        }));

        let customMatches: Array<{ name: string; value: string }> = [];
        if (interaction.guildId) {
          const customs = await prisma.customCommand.findMany({
            where: { guildId: interaction.guildId, hiddenFromHelp: false },
            take: 25,
          });
          customMatches = customs
            .filter((c) => c.name.toLowerCase().includes(query))
            .map((c) => ({ name: `/perso ${c.name} (Perso)`, value: `perso:${c.name}` }));
        }

        await interaction.respond([...catalogMatches, ...customMatches].slice(0, 25));
      },
      async execute(interaction, client) {
        const catOpt = interaction.options.getString('categorie');
        const cmdOpt = interaction.options.getString('commande');

        if (cmdOpt) {
          if (cmdOpt.startsWith('perso:') && interaction.guildId) {
            const customName = cmdOpt.slice('perso:'.length);
            const custom = await prisma.customCommand.findUnique({
              where: { guildId_name: { guildId: interaction.guildId, name: customName } },
            });
            if (!custom || custom.hiddenFromHelp) {
              await interaction.reply({ embeds: [errorEmbed('Introuvable', `Commande \`${customName}\` introuvable.`)], flags: MessageFlags.Ephemeral });
              return;
            }
            await interaction.reply({
              embeds: [
                baseEmbed(COLORS.PRIMARY)
                  .setTitle(`📖 /perso ${custom.name}`)
                  .setDescription(custom.description)
                  .addFields({ name: 'Type', value: 'Commande personnalisée', inline: true }),
              ],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const cleanName = cmdOpt.replace(/^\//, '').toLowerCase();
          const meta = getCommandMeta(cleanName);
          if (!meta) {
            if (interaction.guildId) {
              const custom = await prisma.customCommand.findUnique({
                where: { guildId_name: { guildId: interaction.guildId, name: cleanName } },
              });
              if (custom && !custom.hiddenFromHelp) {
                await interaction.reply({
                  embeds: [
                    baseEmbed(COLORS.PRIMARY)
                      .setTitle(`📖 /perso ${custom.name}`)
                      .setDescription(custom.description),
                  ],
                  flags: MessageFlags.Ephemeral,
                });
                return;
              }
            }
            await interaction.reply({ embeds: [errorEmbed('Commande introuvable', `Aucune commande nommée \`/${cleanName}\`.`)], flags: MessageFlags.Ephemeral });
            return;
          }

          const subList = meta.subcommands.length
            ? meta.subcommands.map((s) => `• \`${s.name}\` — ${s.description}`).join('\n')
            : '*Aucune sous-commande*';
          await interaction.reply({
            embeds: [
              baseEmbed(COLORS.PRIMARY)
                .setTitle(`📖 Aide — /${meta.name}`)
                .setDescription(meta.description)
                .addFields(
                  { name: 'Catégorie', value: meta.category, inline: true },
                  { name: 'Cooldown par défaut', value: `${meta.defaultCooldownSeconds}s`, inline: true },
                  { name: 'Sous-commandes', value: subList.slice(0, 1024), inline: false },
                ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (catOpt) {
          const cmds = COMMAND_CATALOG.filter((c) => c.category.toLowerCase() === catOpt.toLowerCase());
          if (cmds.length === 0) {
            await interaction.reply({ embeds: [errorEmbed('Catégorie introuvable', `Catégorie **${catOpt}** inconnue.`)], flags: MessageFlags.Ephemeral });
            return;
          }
          const lines = cmds.map((c) => `**/${c.name}** — ${c.description}`);
          if (cmds[0].category === 'Utilitaires' && interaction.guildId) {
            const customs = filterVisibleHelpCustomCommands(
              await prisma.customCommand.findMany({ where: { guildId: interaction.guildId } }),
            );
            for (const cu of customs) {
              lines.push(`**/perso ${cu.name}** — ${cu.description}`);
            }
          }
          await interaction.reply({
            embeds: [baseEmbed(COLORS.PRIMARY).setTitle(`📂 Catégorie : ${cmds[0].category}`).setDescription(lines.join('\n').slice(0, 4000))],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const categories = getCatalogCategories();
        const select = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId('help:category')
            .setPlaceholder('Choisissez une catégorie de commandes')
            .addOptions(
              categories.slice(0, 25).map((cat) => {
                const mod = MODULE_DEFINITIONS.find((m) => m.category === cat);
                return {
                  label: cat,
                  value: cat,
                  emoji: mod?.emoji,
                  description: `Voir les commandes ${cat}`.slice(0, 100),
                };
              }),
            ),
        );

        await interaction.reply({
          embeds: [
            baseEmbed(COLORS.PRIMARY)
              .setTitle('📚 Aide — Kaelis (100% Français)')
              .setDescription(
                `Bienvenue sur **Kaelis** !\nParcourez nos **${client.commands.size || COMMAND_CATALOG.length} commandes slash** réparties en **${categories.length} catégories** grâce au menu ci-dessous.\n\n💡 Utilisez \`/aide commande:<nom>\` pour obtenir le détail complet d’une commande.`,
              ),
          ],
          components: [select],
          flags: MessageFlags.Ephemeral,
        });
      },
    },

    // === /ping ===
    {
      category: 'Utilitaires',
      data: new SlashCommandBuilder()
        .setName('ping')
        .setDescription('Afficher la latence Discord, base de données et le temps de fonctionnement'),
      async execute(interaction, client) {
        const t0 = Date.now();
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const restMs = Date.now() - t0;

        const dbStart = performance.now();
        await prisma.$queryRaw`SELECT 1`;
        const dbMs = Math.round(performance.now() - dbStart);

        const wsMs = Math.max(0, Math.round(client.ws.ping));
        const uptime = formatDuration(process.uptime() * 1000);

        await interaction.editReply({
          embeds: [
            infoEmbed('🏓 Pong ! Latence de Kaelis')
              .addFields(
                { name: 'WebSocket Discord', value: `\`${wsMs} ms\``, inline: true },
                { name: 'API REST Discord', value: `\`${restMs} ms\``, inline: true },
                { name: 'Base de données', value: `\`${dbMs} ms\``, inline: true },
                { name: 'Temps en ligne', value: `\`${uptime}\``, inline: true },
              ),
          ],
        });
      },
    },

    // === /config ===
    {
      category: 'Utilitaires',
      data: new SlashCommandBuilder()
        .setName('config')
        .setDescription('Configurer les modules, salons et commandes du serveur Kaelis')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) => sub.setName('vue').setDescription('Afficher un résumé complet de la configuration'))
        .addSubcommand((sub) =>
          sub
            .setName('salon-logs')
            .setDescription('Définir le salon des logs')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon des logs').addChannelTypes(ChannelType.GuildText).setRequired(true),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('bienvenue')
            .setDescription('Configurer le salon de bienvenue')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon de bienvenue').addChannelTypes(ChannelType.GuildText),
            )
            .addStringOption((opt) => opt.setName('message').setDescription('Message de bienvenue')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('au-revoir')
            .setDescription('Configurer le salon de départ')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon de départ').addChannelTypes(ChannelType.GuildText),
            )
            .addStringOption((opt) => opt.setName('message').setDescription('Message de départ')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('automod')
            .setDescription('Activer ou désactiver l’auto-modération')
            .addBooleanOption((opt) => opt.setName('actif').setDescription('Activer l’auto-modération ?').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('economie')
            .setDescription('Configurer la monnaie du serveur')
            .addBooleanOption((opt) => opt.setName('actif').setDescription('Activer le module Économie ?'))
            .addStringOption((opt) => opt.setName('symbole').setDescription('Émoji / symbole de monnaie'))
            .addStringOption((opt) => opt.setName('nom').setDescription('Nom de la monnaie')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('niveaux')
            .setDescription('Configurer les paramètres d’XP et de niveaux')
            .addBooleanOption((opt) => opt.setName('actif').setDescription('Activer le module Niveaux ?'))
            .addChannelOption((opt) =>
              opt.setName('salon_annonce').setDescription('Salon d’annonce de niveau').addChannelTypes(ChannelType.GuildText),
            )
            .addNumberOption((opt) => opt.setName('multiplicateur').setDescription('Multiplicateur XP (0.1 à 10)').setMinValue(0.1).setMaxValue(10)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('tickets')
            .setDescription('Configurer la catégorie et les logs des tickets')
            .addBooleanOption((opt) => opt.setName('actif').setDescription('Activer le module Tickets ?'))
            .addChannelOption((opt) =>
              opt.setName('categorie').setDescription('Catégorie des tickets').addChannelTypes(ChannelType.GuildCategory),
            )
            .addChannelOption((opt) =>
              opt.setName('salon_logs').setDescription('Salon des transcripts').addChannelTypes(ChannelType.GuildText),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('vocaux-temp')
            .setDescription('Configurer les salons vocaux temporaires')
            .addBooleanOption((opt) => opt.setName('actif').setDescription('Activer les vocaux temporaires ?'))
            .addChannelOption((opt) =>
              opt.setName('salon_createur').setDescription('Salon vocal déclencheur').addChannelTypes(ChannelType.GuildVoice),
            )
            .addChannelOption((opt) =>
              opt.setName('categorie').setDescription('Catégorie cible').addChannelTypes(ChannelType.GuildCategory),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('suggestions')
            .setDescription('Définir le salon des suggestions')
            .addBooleanOption((opt) => opt.setName('actif').setDescription('Activer les suggestions ?'))
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon des suggestions').addChannelTypes(ChannelType.GuildText),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('anniversaires')
            .setDescription('Définir le salon des anniversaires')
            .addBooleanOption((opt) => opt.setName('actif').setDescription('Activer les anniversaires ?'))
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon d’annonce').addChannelTypes(ChannelType.GuildText),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('signalements')
            .setDescription('Définir le salon des signalements')
            .addBooleanOption((opt) => opt.setName('actif').setDescription('Activer les signalements ?'))
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon des signalements staff').addChannelTypes(ChannelType.GuildText),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('captcha')
            .setDescription('Configurer la vérification captcha')
            .addBooleanOption((opt) => opt.setName('actif').setDescription('Activer le module Sécurité ?'))
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon du captcha').addChannelTypes(ChannelType.GuildText),
            )
            .addRoleOption((opt) => opt.setName('role').setDescription('Rôle attribué après captcha')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('reglement')
            .setDescription('Configurer le règlement interactif')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon du règlement').addChannelTypes(ChannelType.GuildText),
            )
            .addRoleOption((opt) => opt.setName('role').setDescription('Rôle attribué après acceptation')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('starboard')
            .setDescription('Configurer le starboard')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon du starboard').addChannelTypes(ChannelType.GuildText),
            )
            .addIntegerOption((opt) => opt.setName('seuil').setDescription('Nombre minimal d’étoiles').setMinValue(1).setMaxValue(50))
            .addStringOption((opt) => opt.setName('emoji').setDescription('Émoji déclencheur')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('commande')
            .setDescription('Activer ou désactiver une commande slash')
            .addStringOption((opt) =>
              opt.setName('nom').setDescription('Nom de la commande').setRequired(true).setAutocomplete(true),
            )
            .addBooleanOption((opt) => opt.setName('active').setDescription('Commande activée ?').setRequired(true)),
        ),
      async autocomplete(interaction) {
        const focused = interaction.options.getFocused().toLowerCase();
        await interaction.respond(
          COMMAND_CATALOG.filter((c) => c.name.toLowerCase().includes(focused))
            .slice(0, 25)
            .map((c) => ({ name: `/${c.name}`, value: c.name })),
        );
      },
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();
        const cfg = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);

        if (sub === 'vue') {
          const ch = (id: string | null) => (id ? `<#${id}>` : '*Non défini*');
          const rl = (id: string | null) => (id ? `<@&${id}>` : '*Non défini*');
          const tog = (b: boolean) => (b ? '🟢' : '🔴');

          await interaction.reply({
            embeds: [
              infoEmbed(
                `⚙️ Configuration — ${interaction.guild.name}`,
                [
                  `**Modules :** Mod ${tog(cfg.modModeration)} • AutoMod ${tog(cfg.modAutomod)} • Séc ${tog(cfg.modSecurity)} • Logs ${tog(cfg.modLogs)} • XP ${tog(cfg.modLevels)} • Éco ${tog(cfg.modEconomy)} • Tickets ${tog(cfg.modTickets)}`,
                  `**Logs :** ${ch(cfg.logChannelId)} • **Signalements :** ${ch(cfg.reportChannelId)}`,
                  `**Bienvenue :** ${ch(cfg.welcomeChannelId)} • **Départ :** ${ch(cfg.goodbyeChannelId)}`,
                  `**Suggestions :** ${ch(cfg.suggestionChannelId)} • **Anniversaires :** ${ch(cfg.birthdayChannelId)}`,
                  `**Captcha :** ${ch(cfg.captchaChannelId)} (${rl(cfg.captchaRoleId)})`,
                  `**Règlement :** ${ch(cfg.rulesChannelId)} (${rl(cfg.rulesRoleId)})`,
                  `**Starboard :** ${ch(cfg.starboardChannelId)} (${cfg.starboardThreshold} ${cfg.starboardEmoji})`,
                  `**Monnaie :** ${cfg.currencySymbol} ${cfg.currencyName} • **Multiplicateur XP :** ×${cfg.levelMultiplier}`,
                ].join('\n'),
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'commande') {
          const name = interaction.options.getString('nom', true).trim().toLowerCase();
          const active = interaction.options.getBoolean('active', true);
          if (!getCommandMeta(name)) {
            await interaction.reply({ embeds: [errorEmbed('Commande inconnue', `\`/${name}\` n’existe pas.`)], flags: MessageFlags.Ephemeral });
            return;
          }
          if (name === 'config' && !active) {
            await interaction.reply({ embeds: [errorEmbed('Action interdite', 'La commande `/config` ne peut pas être désactivée.')], flags: MessageFlags.Ephemeral });
            return;
          }
          await prisma.guildCommandConfig.upsert({
            where: { guildId_commandName: { guildId: interaction.guild.id, commandName: name } },
            update: { enabled: active },
            create: { guildId: interaction.guild.id, commandName: name, enabled: active },
          });
          await interaction.reply({
            embeds: [successEmbed('Commande mise à jour', `\`/${name}\` est maintenant **${active ? 'activée' : 'désactivée'}**.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const updates: Record<string, unknown> = {};
        if (sub === 'salon-logs') {
          updates.logChannelId = interaction.options.getChannel('salon', true).id;
        } else if (sub === 'bienvenue') {
          const salon = interaction.options.getChannel('salon');
          const msg = interaction.options.getString('message');
          if (salon) updates.welcomeChannelId = salon.id;
          if (msg !== null) updates.welcomeMessage = msg;
        } else if (sub === 'au-revoir') {
          const salon = interaction.options.getChannel('salon');
          const msg = interaction.options.getString('message');
          if (salon) updates.goodbyeChannelId = salon.id;
          if (msg !== null) updates.goodbyeMessage = msg;
        } else if (sub === 'automod') {
          updates.modAutomod = interaction.options.getBoolean('actif', true);
        } else if (sub === 'economie') {
          const actif = interaction.options.getBoolean('actif');
          const sym = interaction.options.getString('symbole');
          const nom = interaction.options.getString('nom');
          if (actif !== null) updates.modEconomy = actif;
          if (sym !== null) updates.currencySymbol = sym;
          if (nom !== null) updates.currencyName = nom;
        } else if (sub === 'niveaux') {
          const actif = interaction.options.getBoolean('actif');
          const salon = interaction.options.getChannel('salon_annonce');
          const mult = interaction.options.getNumber('multiplicateur');
          if (actif !== null) updates.modLevels = actif;
          if (salon) updates.levelUpChannelId = salon.id;
          if (mult !== null) updates.levelMultiplier = mult;
        } else if (sub === 'tickets') {
          const actif = interaction.options.getBoolean('actif');
          const cat = interaction.options.getChannel('categorie');
          const logs = interaction.options.getChannel('salon_logs');
          if (actif !== null) updates.modTickets = actif;
          if (cat) updates.ticketCategoryId = cat.id;
          if (logs) updates.ticketLogChannelId = logs.id;
        } else if (sub === 'vocaux-temp') {
          const actif = interaction.options.getBoolean('actif');
          const creator = interaction.options.getChannel('salon_createur');
          const cat = interaction.options.getChannel('categorie');
          if (actif !== null) updates.modTempVoice = actif;
          if (creator) updates.tempVoiceCreatorId = creator.id;
          if (cat) updates.tempVoiceCategoryId = cat.id;
        } else if (sub === 'suggestions') {
          const actif = interaction.options.getBoolean('actif');
          const salon = interaction.options.getChannel('salon');
          if (actif !== null) updates.modSuggestions = actif;
          if (salon) updates.suggestionChannelId = salon.id;
        } else if (sub === 'anniversaires') {
          const actif = interaction.options.getBoolean('actif');
          const salon = interaction.options.getChannel('salon');
          if (actif !== null) updates.modBirthdays = actif;
          if (salon) updates.birthdayChannelId = salon.id;
        } else if (sub === 'signalements') {
          const actif = interaction.options.getBoolean('actif');
          const salon = interaction.options.getChannel('salon');
          if (actif !== null) updates.modReports = actif;
          if (salon) updates.reportChannelId = salon.id;
        } else if (sub === 'captcha') {
          const actif = interaction.options.getBoolean('actif');
          const salon = interaction.options.getChannel('salon');
          const role = interaction.options.getRole('role');
          if (actif !== null) updates.modSecurity = actif;
          if (salon) updates.captchaChannelId = salon.id;
          if (role) updates.captchaRoleId = role.id;
        } else if (sub === 'reglement') {
          const salon = interaction.options.getChannel('salon');
          const role = interaction.options.getRole('role');
          if (salon) updates.rulesChannelId = salon.id;
          if (role) updates.rulesRoleId = role.id;
        } else if (sub === 'starboard') {
          const salon = interaction.options.getChannel('salon');
          const seuil = interaction.options.getInteger('seuil');
          const emoji = interaction.options.getString('emoji');
          if (salon) updates.starboardChannelId = salon.id;
          if (seuil !== null) updates.starboardThreshold = seuil;
          if (emoji !== null) updates.starboardEmoji = emoji;
        }

        if (Object.keys(updates).length > 0) {
          await prisma.guildConfig.update({ where: { id: interaction.guild.id }, data: updates });
        }

        await interaction.reply({
          embeds: [successEmbed('Configuration mise à jour', `Le paramètre \`${sub}\` a été enregistré.`)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },

    // === /info ===
    {
      category: 'Utilitaires',
      data: new SlashCommandBuilder()
        .setName('info')
        .setDescription('Afficher des informations sur le serveur, un membre, un rôle, un salon ou le bot')
        .addSubcommand((sub) => sub.setName('serveur').setDescription('Informations détaillées sur le serveur'))
        .addSubcommand((sub) =>
          sub
            .setName('membre')
            .setDescription('Informations sur un membre')
            .addUserOption((opt) => opt.setName('utilisateur').setDescription('Membre à inspecter')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('role')
            .setDescription('Informations sur un rôle')
            .addRoleOption((opt) => opt.setName('role').setDescription('Rôle à inspecter').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('salon')
            .setDescription('Informations sur un salon')
            .addChannelOption((opt) => opt.setName('salon').setDescription('Salon à inspecter (défaut : actuel)')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('avatar')
            .setDescription('Afficher l’avatar d’un membre')
            .addUserOption((opt) => opt.setName('utilisateur').setDescription('Membre (défaut : vous)')),
        )
        .addSubcommand((sub) => sub.setName('bot').setDescription('Statistiques et version de Kaelis')),
      async execute(interaction, client) {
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

        if (sub === 'membre') {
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
                  ...(member
                    ? [
                        {
                          name: `Rôles (${Math.max(0, member.roles.cache.size - 1)})`,
                          value:
                            member.roles.cache
                              .filter((r) => r.id !== interaction.guild!.id)
                              .map((r) => `<@&${r.id}>`)
                              .slice(0, 15)
                              .join(' ') || '*Aucun*',
                          inline: false,
                        },
                      ]
                    : []),
                ),
            ],
          });
          return;
        }

        if (sub === 'role') {
          const role = interaction.options.getRole('role', true) as Role;
          await interaction.reply({
            embeds: [
              baseEmbed(role.colors.primaryColor || COLORS.INFO)
                .setTitle(`🎭 Rôle — ${role.name}`)
                .addFields(
                  { name: 'Identifiant', value: `\`${role.id}\``, inline: true },
                  { name: 'Couleur', value: `\`${role.hexColor}\``, inline: true },
                  { name: 'Position', value: `**${role.position}**`, inline: true },
                  { name: 'Membres (cache)', value: `**${role.members.size}**`, inline: true },
                  { name: 'Mentionnable', value: role.mentionable ? 'Oui' : 'Non', inline: true },
                  { name: 'Affiché séparément', value: role.hoist ? 'Oui' : 'Non', inline: true },
                ),
            ],
          });
          return;
        }

        if (sub === 'salon') {
          const ch = interaction.options.getChannel('salon') ?? interaction.channel;
          if (!ch) return;
          const fetched = await interaction.guild.channels.fetch(ch.id).catch(() => null);
          const createdTs = fetched?.createdTimestamp ? Math.floor(fetched.createdTimestamp / 1000) : null;
          await interaction.reply({
            embeds: [
              infoEmbed(`📺 Salon — #${'name' in ch && ch.name ? ch.name : ch.id}`)
                .addFields(
                  { name: 'Identifiant', value: `\`${ch.id}\``, inline: true },
                  { name: 'Type', value: `\`${ChannelType[ch.type] ?? ch.type}\``, inline: true },
                  ...(createdTs ? [{ name: 'Créé le', value: `<t:${createdTs}:D>`, inline: true }] : []),
                ),
            ],
          });
          return;
        }

        if (sub === 'avatar') {
          const user = interaction.options.getUser('utilisateur') ?? interaction.user;
          const url = user.displayAvatarURL({ size: 1024 });
          await interaction.reply({
            embeds: [
              baseEmbed(COLORS.PRIMARY)
                .setTitle(`🖼️ Avatar de ${user.tag}`)
                .setDescription(`[Ouvrir l’image originale](${url})`)
                .setImage(url),
            ],
          });
          return;
        }

        const memMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
        await interaction.reply({
          embeds: [
            infoEmbed('🤖 Statistiques de Kaelis')
              .addFields(
                { name: 'Serveurs', value: `**${client.guilds.cache.size}**`, inline: true },
                { name: 'Commandes', value: `**${client.commands.size}**`, inline: true },
                { name: 'Latence WS', value: `\`${Math.max(0, Math.round(client.ws.ping))} ms\``, inline: true },
                { name: 'Mémoire RSS', value: `\`${memMb} Mo\``, inline: true },
                { name: 'Node.js', value: `\`${process.version}\``, inline: true },
                { name: 'En ligne depuis', value: `\`${formatDuration(process.uptime() * 1000)}\``, inline: true },
              ),
          ],
        });
      },
    },

    // === /rappel ===
    {
      category: 'Utilitaires',
      data: new SlashCommandBuilder()
        .setName('rappel')
        .setDescription('Créer, consulter, modifier ou supprimer des rappels personnels')
        .addSubcommand((sub) =>
          sub
            .setName('creer')
            .setDescription('Créer un nouveau rappel (max 90 jours)')
            .addStringOption((opt) => opt.setName('duree').setDescription('Délai (ex: 15m, 2h, 3d, 1w)').setRequired(true))
            .addStringOption((opt) => opt.setName('message').setDescription('Contenu du rappel').setRequired(true).setMaxLength(500))
            .addBooleanOption((opt) => opt.setName('en_mp').setDescription('Envoyer en message privé ?')),
        )
        .addSubcommand((sub) => sub.setName('liste').setDescription('Lister vos rappels en attente'))
        .addSubcommand((sub) =>
          sub
            .setName('modifier')
            .setDescription('Modifier un rappel existant')
            .addStringOption((opt) => opt.setName('id').setDescription('ID du rappel').setRequired(true))
            .addStringOption((opt) => opt.setName('duree').setDescription('Nouvelle durée à partir de maintenant'))
            .addStringOption((opt) => opt.setName('message').setDescription('Nouveau message').setMaxLength(500)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('supprimer')
            .setDescription('Supprimer un rappel')
            .addStringOption((opt) => opt.setName('id').setDescription('ID du rappel').setRequired(true)),
        ),
      async execute(interaction, _client, ctx) {
        const sub = interaction.options.getSubcommand();
        const maxReminders = Math.max(1, Number(ctx?.customParams.maxReminders ?? 15));
        const allowDm = Boolean(ctx?.customParams.allowDm ?? true);

        if (sub === 'liste') {
          const rows = await prisma.reminder.findMany({
            where: { userId: interaction.user.id, completed: false },
            orderBy: { triggerAt: 'asc' },
            take: 25,
          });
          if (rows.length === 0) {
            await interaction.reply({ embeds: [infoEmbed('Rappels', 'Vous n’avez aucun rappel en attente.')], flags: MessageFlags.Ephemeral });
            return;
          }
          const lines = rows.map(
            (r) =>
              `• \`${r.id}\` — <t:${Math.floor(r.triggerAt.getTime() / 1000)}:R> (${r.deliverInDm ? 'MP' : 'Salon'}) : ${r.message.slice(0, 80)}`,
          );
          await interaction.reply({ embeds: [infoEmbed('⏰ Vos rappels actifs', lines.join('\n'))], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'supprimer') {
          const id = interaction.options.getString('id', true).trim();
          const res = await prisma.reminder.deleteMany({
            where: { id, userId: interaction.user.id, completed: false },
          });
          if (res.count === 0) {
            await interaction.reply({ embeds: [errorEmbed('Introuvable', `Aucun rappel actif avec l’ID \`${id}\`.`)], flags: MessageFlags.Ephemeral });
            return;
          }
          await interaction.reply({ embeds: [successEmbed('Rappel supprimé', `Le rappel \`${id}\` a été annulé.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'modifier') {
          const id = interaction.options.getString('id', true).trim();
          const dureeRaw = interaction.options.getString('duree');
          const msg = interaction.options.getString('message');

          const existing = await prisma.reminder.findFirst({
            where: { id, userId: interaction.user.id, completed: false },
          });
          if (!existing) {
            await interaction.reply({ embeds: [errorEmbed('Introuvable', `Aucun rappel actif avec l’ID \`${id}\`.`)], flags: MessageFlags.Ephemeral });
            return;
          }

          let nextTrigger = existing.triggerAt;
          if (dureeRaw) {
            const ms = parseDuration(dureeRaw, { minMs: 60_000, maxMs: MAX_REMINDER_DURATION_MS });
            if (!ms) {
              await interaction.reply({
                embeds: [errorEmbed('Durée invalide', 'Format attendu : `15m`, `2h`, `7d` (max 90 jours).')],
                flags: MessageFlags.Ephemeral,
              });
              return;
            }
            nextTrigger = new Date(Date.now() + ms);
          }

          await prisma.reminder.update({
            where: { id: existing.id },
            data: {
              triggerAt: nextTrigger,
              ...(msg !== null ? { message: msg } : {}),
            },
          });

          await interaction.reply({
            embeds: [successEmbed('Rappel modifié', `Rappel \`${id}\` prévu <t:${Math.floor(nextTrigger.getTime() / 1000)}:R>.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        // creer
        const dureeRaw = interaction.options.getString('duree', true);
        const message = interaction.options.getString('message', true);
        const inDm = interaction.options.getBoolean('en_mp') ?? false;

        if (inDm && !allowDm) {
          await interaction.reply({
            embeds: [errorEmbed('MP désactivés', 'Les rappels par message privé sont désactivés sur ce serveur.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const durationMs = parseDuration(dureeRaw, { minMs: 60_000, maxMs: MAX_REMINDER_DURATION_MS });
        if (!durationMs) {
          await interaction.reply({
            embeds: [errorEmbed('Durée invalide', 'Format attendu : `15m`, `2h`, `7d`, `2w` (entre 1 minute et 90 jours).')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const activeCount = await prisma.reminder.count({
          where: { userId: interaction.user.id, completed: false },
        });
        if (activeCount >= maxReminders) {
          await interaction.reply({
            embeds: [errorEmbed('Limite atteinte', `Vous avez déjà **${maxReminders}** rappels actifs.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const triggerAt = new Date(Date.now() + durationMs);
        const created = await prisma.reminder.create({
          data: {
            guildId: interaction.guildId,
            userId: interaction.user.id,
            channelId: inDm ? null : interaction.channelId,
            message,
            deliverInDm: inDm,
            triggerAt,
          },
        });

        await interaction.reply({
          embeds: [
            successEmbed(
              'Rappel programmé',
              `ID : \`${created.id}\`\nJe vous rappellerai dans **${formatDuration(durationMs)}** (<t:${Math.floor(triggerAt.getTime() / 1000)}:R>).`,
            ),
          ],
          flags: MessageFlags.Ephemeral,
        });
      },
    },

    // === /commandes-perso ===
    {
      category: 'Utilitaires',
      data: new SlashCommandBuilder()
        .setName('commandes-perso')
        .setDescription('Gérer les commandes personnalisées du serveur')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) =>
          sub
            .setName('creer')
            .setDescription('Créer une commande personnalisée')
            .addStringOption((opt) => opt.setName('nom').setDescription('Nom (lettres, chiffres, tirets)').setRequired(true).setMaxLength(32))
            .addStringOption((opt) => opt.setName('reponse').setDescription('Texte de réponse ({membre}, {serveur})').setRequired(true).setMaxLength(2000))
            .addStringOption((opt) => opt.setName('description').setDescription('Description affichée dans /aide').setMaxLength(100))
            .addStringOption((opt) => opt.setName('titre_embed').setDescription('Titre d’embed optionnel').setMaxLength(200))
            .addStringOption((opt) => opt.setName('couleur').setDescription('Couleur hexadécimale (ex: #5865F2)'))
            .addBooleanOption((opt) => opt.setName('cacher_aide').setDescription('Masquer cette commande dans /aide ?'))
            .addBooleanOption((opt) => opt.setName('ephemere').setDescription('Réponse visible uniquement par l’auteur ?'))
            .addRoleOption((opt) => opt.setName('role_autorise').setDescription('Limiter à un rôle spécifique'))
            .addChannelOption((opt) => opt.setName('salon_autorise').setDescription('Limiter à un salon spécifique')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('modifier')
            .setDescription('Modifier une commande personnalisée')
            .addStringOption((opt) => opt.setName('nom').setDescription('Nom existant').setRequired(true).setAutocomplete(true))
            .addStringOption((opt) => opt.setName('reponse').setDescription('Nouvelle réponse').setMaxLength(2000))
            .addStringOption((opt) => opt.setName('description').setDescription('Nouvelle description').setMaxLength(100))
            .addStringOption((opt) => opt.setName('titre_embed').setDescription('Nouveau titre d’embed').setMaxLength(200))
            .addStringOption((opt) => opt.setName('couleur').setDescription('Nouvelle couleur hex'))
            .addBooleanOption((opt) => opt.setName('cacher_aide').setDescription('Masquer dans /aide ?'))
            .addBooleanOption((opt) => opt.setName('ephemere').setDescription('Réponse éphémère ?')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('supprimer')
            .setDescription('Supprimer une commande personnalisée')
            .addStringOption((opt) => opt.setName('nom').setDescription('Nom de la commande').setRequired(true).setAutocomplete(true)),
        )
        .addSubcommand((sub) => sub.setName('liste').setDescription('Lister les commandes personnalisées')),
      async autocomplete(interaction) {
        if (!interaction.guildId) return;
        const focused = interaction.options.getFocused().toLowerCase();
        const rows = await prisma.customCommand.findMany({
          where: { guildId: interaction.guildId },
          orderBy: { name: 'asc' },
          take: 25,
        });
        await interaction.respond(
          rows
            .filter((r) => r.name.toLowerCase().includes(focused))
            .slice(0, 25)
            .map((r) => ({ name: r.name, value: r.name })),
        );
      },
      async execute(interaction, _client, ctx) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();
        const maxCustom = Math.max(1, Number(ctx?.customParams.maxCustomCommands ?? 50));

        if (sub === 'liste') {
          const rows = await prisma.customCommand.findMany({
            where: { guildId: interaction.guild.id },
            orderBy: { name: 'asc' },
          });
          if (rows.length === 0) {
            await interaction.reply({ embeds: [infoEmbed('Commandes personnalisées', 'Aucune commande personnalisée définie.')], flags: MessageFlags.Ephemeral });
            return;
          }
          const lines = rows.map(
            (r) => `• \`/perso ${r.name}\` — ${r.description}${r.hiddenFromHelp ? ' *(cachée de /aide)*' : ''}`,
          );
          await interaction.reply({ embeds: [infoEmbed('🧩 Commandes personnalisées', lines.join('\n').slice(0, 4000))], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'supprimer') {
          const name = interaction.options.getString('nom', true).trim().toLowerCase();
          const res = await prisma.customCommand.deleteMany({
            where: { guildId: interaction.guild.id, name },
          });
          if (res.count === 0) {
            await interaction.reply({ embeds: [errorEmbed('Introuvable', `Aucune commande personnalisée \`${name}\`.`)], flags: MessageFlags.Ephemeral });
            return;
          }
          await interaction.reply({ embeds: [successEmbed('Supprimée', `La commande \`/perso ${name}\` a été supprimée.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'modifier') {
          const name = interaction.options.getString('nom', true).trim().toLowerCase();
          const existing = await prisma.customCommand.findUnique({
            where: { guildId_name: { guildId: interaction.guild.id, name } },
          });
          if (!existing) {
            await interaction.reply({ embeds: [errorEmbed('Introuvable', `Aucune commande personnalisée \`${name}\`.`)], flags: MessageFlags.Ephemeral });
            return;
          }

          const response = interaction.options.getString('reponse');
          const description = interaction.options.getString('description');
          const embedTitle = interaction.options.getString('titre_embed');
          const embedColor = interaction.options.getString('couleur');
          const hiddenFromHelp = interaction.options.getBoolean('cacher_aide');
          const ephemeral = interaction.options.getBoolean('ephemere');

          await prisma.customCommand.update({
            where: { id: existing.id },
            data: {
              ...(response !== null ? { response } : {}),
              ...(description !== null ? { description } : {}),
              ...(embedTitle !== null ? { embedTitle } : {}),
              ...(embedColor !== null ? { embedColor } : {}),
              ...(hiddenFromHelp !== null ? { hiddenFromHelp } : {}),
              ...(ephemeral !== null ? { ephemeral } : {}),
            },
          });

          await interaction.reply({ embeds: [successEmbed('Commande modifiée', `\`/perso ${name}\` a été mise à jour.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        // creer
        const rawName = interaction.options.getString('nom', true);
        const name = normalizeCustomCommandName(rawName);
        if (!name) {
          await interaction.reply({
            embeds: [errorEmbed('Nom invalide', 'Utilisez uniquement des lettres minuscules, chiffres et tirets (`a-z`, `0-9`, `-`).')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const count = await prisma.customCommand.count({ where: { guildId: interaction.guild.id } });
        if (count >= maxCustom) {
          await interaction.reply({
            embeds: [errorEmbed('Limite atteinte', `Maximum **${maxCustom}** commandes personnalisées sur ce serveur.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const response = interaction.options.getString('reponse', true);
        const description = interaction.options.getString('description') ?? `Commande personnalisée ${name}`;
        const embedTitle = interaction.options.getString('titre_embed');
        const embedColor = interaction.options.getString('couleur');
        const hiddenFromHelp = interaction.options.getBoolean('cacher_aide') ?? false;
        const ephemeral = interaction.options.getBoolean('ephemere') ?? false;
        const allowedRole = interaction.options.getRole('role_autorise');
        const allowedChannel = interaction.options.getChannel('salon_autorise');

        await prisma.customCommand.upsert({
          where: { guildId_name: { guildId: interaction.guild.id, name } },
          update: {
            description,
            response,
            embedTitle: embedTitle ?? null,
            embedColor: embedColor ?? null,
            hiddenFromHelp,
            ephemeral,
            allowedRoleIds: JSON.stringify(allowedRole ? [allowedRole.id] : []),
            allowedChannelIds: JSON.stringify(allowedChannel ? [allowedChannel.id] : []),
          },
          create: {
            guildId: interaction.guild.id,
            name,
            description,
            response,
            embedTitle: embedTitle ?? null,
            embedColor: embedColor ?? null,
            hiddenFromHelp,
            ephemeral,
            allowedRoleIds: JSON.stringify(allowedRole ? [allowedRole.id] : []),
            allowedChannelIds: JSON.stringify(allowedChannel ? [allowedChannel.id] : []),
          },
        });

        await interaction.reply({
          embeds: [successEmbed('Commande créée', `Utilisez \`/perso nom:${name}\` pour l’exécuter.`)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },

    // === /perso ===
    {
      category: 'Utilitaires',
      data: new SlashCommandBuilder()
        .setName('perso')
        .setDescription('Exécuter une commande personnalisée définie sur le serveur')
        .addStringOption((opt) =>
          opt.setName('nom').setDescription('Nom de la commande personnalisée').setRequired(true).setAutocomplete(true),
        ),
      async autocomplete(interaction) {
        if (!interaction.guildId) {
          await interaction.respond([]);
          return;
        }
        const focused = interaction.options.getFocused().toLowerCase();
        const memberRoleIds = getMemberRoleIds(interaction.member);
        const rows = await prisma.customCommand.findMany({
          where: { guildId: interaction.guildId },
          orderBy: { name: 'asc' },
          take: 50,
        });
        const visible = rows
          .filter((c) => canUseCustomCommand(c, memberRoleIds, interaction.channelId))
          .filter((c) => c.name.toLowerCase().includes(focused))
          .slice(0, 25)
          .map((c) => ({ name: `${c.name} — ${c.description}`.slice(0, 100), value: c.name }));
        await interaction.respond(visible);
      },
      async execute(interaction) {
        if (!interaction.guild) return;
        const name = interaction.options.getString('nom', true).trim().toLowerCase();
        const cmd = await prisma.customCommand.findUnique({
          where: { guildId_name: { guildId: interaction.guild.id, name } },
        });
        if (!cmd) {
          await interaction.reply({ embeds: [errorEmbed('Introuvable', `Aucune commande personnalisée nommée \`${name}\`.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        const memberRoleIds = getMemberRoleIds(interaction.member);
        if (!canUseCustomCommand(cmd, memberRoleIds, interaction.channelId)) {
          await interaction.reply({
            embeds: [errorEmbed('Accès refusé', 'Vous n’avez pas l’autorisation d’utiliser cette commande ici.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const rendered = cmd.response
          .replaceAll('{membre}', interaction.user.username)
          .replaceAll('{mention}', `<@${interaction.user.id}>`)
          .replaceAll('{serveur}', interaction.guild.name)
          .replaceAll('{compteur}', String(interaction.guild.memberCount));

        if (cmd.embedTitle || cmd.embedColor) {
          const embed = baseEmbed(parseColorOrDefault(cmd.embedColor)).setDescription(rendered);
          if (cmd.embedTitle) embed.setTitle(cmd.embedTitle);
          await interaction.reply({
            embeds: [embed],
            ...(cmd.ephemeral ? { flags: MessageFlags.Ephemeral } : {}),
          });
        } else {
          await interaction.reply({
            content: rendered,
            ...(cmd.ephemeral ? { flags: MessageFlags.Ephemeral } : {}),
          });
        }
      },
    },

    // === /fun ===
    {
      category: 'Mini-Jeux',
      data: new SlashCommandBuilder()
        .setName('fun')
        .setDescription('Commandes amusantes : boule magique 8ball, blague, pile ou face, dé, ship')
        .addSubcommand((sub) =>
          sub
            .setName('8ball')
            .setDescription('Poser une question à la boule magique')
            .addStringOption((opt) => opt.setName('question').setDescription('Votre question').setRequired(true).setMaxLength(200)),
        )
        .addSubcommand((sub) => sub.setName('blague').setDescription('Afficher une blague aléatoire'))
        .addSubcommand((sub) => sub.setName('pile-ou-face').setDescription('Lancer une pièce'))
        .addSubcommand((sub) =>
          sub
            .setName('de')
            .setDescription('Lancer un dé configurable')
            .addIntegerOption((opt) => opt.setName('faces').setDescription('Nombre de faces (défaut : 6)').setMinValue(2).setMaxValue(1000)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('ship')
            .setDescription('Calculer la compatibilité entre deux membres')
            .addUserOption((opt) => opt.setName('membre1').setDescription('Premier membre').setRequired(true))
            .addUserOption((opt) => opt.setName('membre2').setDescription('Deuxième membre (défaut : vous)')),
        ),
      async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        if (sub === '8ball') {
          const question = interaction.options.getString('question', true);
          const answer = EIGHT_BALL_ANSWERS[Math.floor(Math.random() * EIGHT_BALL_ANSWERS.length)];
          await interaction.reply({
            embeds: [
              baseEmbed(COLORS.PRIMARY)
                .setTitle('🎱 Boule Magique')
                .addFields(
                  { name: 'Question', value: question },
                  { name: 'Réponse', value: `**${answer}**` },
                ),
            ],
          });
          return;
        }

        if (sub === 'blague') {
          const joke = FRENCH_JOKES[Math.floor(Math.random() * FRENCH_JOKES.length)];
          await interaction.reply({ embeds: [infoEmbed('😂 Blague du moment', joke)] });
          return;
        }

        if (sub === 'pile-ou-face') {
          const side = Math.random() < 0.5 ? 'Pile' : 'Face';
          await interaction.reply({ embeds: [infoEmbed('🪙 Pile ou Face', `La pièce tombe sur **${side}** !`)] });
          return;
        }

        if (sub === 'de') {
          const sides = interaction.options.getInteger('faces') ?? 6;
          const rolled = Math.floor(Math.random() * sides) + 1;
          await interaction.reply({
            embeds: [infoEmbed(`🎲 Lancer de dé (D${sides})`, `<@${interaction.user.id}> obtient **${rolled}** / ${sides} !`)],
          });
          return;
        }

        const u1 = interaction.options.getUser('membre1', true);
        const u2 = interaction.options.getUser('membre2') ?? interaction.user;
        const score = computeShipScore(u1.id, u2.id);
        const bar = progressBar(score, 100, 10);

        await interaction.reply({
          embeds: [
            baseEmbed(COLORS.PRIMARY)
              .setTitle('💞 Compatibilité Amoureuse')
              .setDescription(`<@${u1.id}> ❤️ <@${u2.id}>\n\n${bar} **${score}%**\n${shipComment(score)}`),
          ],
        });
      },
    },

    // === /emotion ===
    {
      category: 'Mini-Jeux',
      data: new SlashCommandBuilder()
        .setName('emotion')
        .setDescription('Exprimer une émotion envers un membre (câlin, bisou, tape, danse...)')
        .addSubcommand((sub) =>
          sub
            .setName('calin')
            .setDescription('Faire un câlin à un membre')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre cible').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('bisou')
            .setDescription('Envoyer un bisou à un membre')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre cible').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('tape')
            .setDescription('Donner une petite tape amicale')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre cible').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('danser')
            .setDescription('Danser seul ou avec un membre')
            .addUserOption((opt) => opt.setName('membre').setDescription('Partenaire de danse (optionnel)')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('chatouiller')
            .setDescription('Chatouiller un membre')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre cible').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('saluer')
            .setDescription('Saluer chaleureusement un membre')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre cible').setRequired(true)),
        ),
      async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        const target = interaction.options.getUser('membre');

        const map: Record<string, { emoji: string; title: string; text: string }> = {
          calin: {
            emoji: '🫂',
            title: 'Câlin',
            text: `<@${interaction.user.id}> fait un gros câlin à <@${target?.id}> !`,
          },
          bisou: {
            emoji: '😘',
            title: 'Bisou',
            text: `<@${interaction.user.id}> envoie un doux bisou à <@${target?.id}> !`,
          },
          tape: {
            emoji: '🖐️',
            title: 'Petite tape',
            text: `<@${interaction.user.id}> donne une tape amicale à <@${target?.id}> !`,
          },
          danser: {
            emoji: '💃',
            title: 'Danse',
            text: target
              ? `<@${interaction.user.id}> se met à danser avec <@${target.id}> !`
              : `<@${interaction.user.id}> danse joyeusement !`,
          },
          chatouiller: {
            emoji: '🤣',
            title: 'Chatouilles',
            text: `<@${interaction.user.id}> chatouille <@${target?.id}> sans pitié !`,
          },
          saluer: {
            emoji: '👋',
            title: 'Salutation',
            text: `<@${interaction.user.id}> salue chaleureusement <@${target?.id}> !`,
          },
        };

        const info = map[sub];
        await interaction.reply({
          embeds: [baseEmbed(COLORS.PRIMARY).setTitle(`${info.emoji} ${info.title}`).setDescription(info.text)],
        });
      },
    },
  ],
  selectMenus: [
    {
      customIdPrefix: 'help:category',
      async execute(interaction) {
        if (!interaction.isStringSelectMenu()) return;
        const category = interaction.values[0];
        const cmds = COMMAND_CATALOG.filter((c) => c.category === category);
        const lines = cmds.map((c) => `**/${c.name}** — ${c.description}`);

        if (category === 'Utilitaires' && interaction.guildId) {
          const customs = filterVisibleHelpCustomCommands(
            await prisma.customCommand.findMany({ where: { guildId: interaction.guildId } }),
          );
          for (const cu of customs) {
            lines.push(`**/perso ${cu.name}** — ${cu.description}`);
          }
        }

        await interaction.update({
          embeds: [
            baseEmbed(COLORS.PRIMARY)
              .setTitle(`📂 Catégorie : ${category}`)
              .setDescription(lines.join('\n').slice(0, 4000) || 'Aucune commande.'),
          ],
        });
      },
    },
  ],
};

// Re-export TextChannel type helper if needed elsewhere
export type { TextChannel };
