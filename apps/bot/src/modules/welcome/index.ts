import {
  parseJsonArray,
  parseModuleSettings,
  prisma,
  resolveTemplateVariables,
  type TemplateVariableContext,
} from '@bot/database';
import { MessageFlags, ChannelType, PermissionFlagsBits, SlashCommandBuilder, type GuildMember } from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, buildEmbedFromTemplate, COLORS, errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig } from '../../utils/guild.js';

export function buildMemberTemplateContext(member: GuildMember, commandName?: string): TemplateVariableContext {
  const avatarUrl = member.user.displayAvatarURL({ size: 512, extension: 'png' });
  const serverIconUrl = member.guild.iconURL({ size: 256, extension: 'png' }) ?? undefined;
  return {
    username: member.user.username,
    mention: `<@${member.id}>`,
    tag: member.user.tag,
    userId: member.id,
    avatarUrl,
    serverName: member.guild.name,
    serverIconUrl,
    memberCount: member.guild.memberCount,
    commandName,
  };
}

export function formatWelcomeTemplate(template: string, member: GuildMember): string {
  return resolveTemplateVariables(template, buildMemberTemplateContext(member));
}

export const welcomeModule: BotModule = {
  name: 'welcome',
  commands: [
    {
      category: 'Bienvenue',
      data: new SlashCommandBuilder()
        .setName('bienvenue')
        .setDescription('Configurer, tester et prévisualiser les messages de bienvenue et de départ')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) =>
          sub
            .setName('configurer-arrivee')
            .setDescription('Définir le salon et le message de bienvenue')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon d’arrivée').addChannelTypes(ChannelType.GuildText),
            )
            .addStringOption((opt) => opt.setName('message').setDescription('Message de bienvenue (voir /bienvenue variables)'))
            .addBooleanOption((opt) => opt.setName('embed').setDescription('Envoyer sous forme d’embed ?'))
            .addBooleanOption((opt) => opt.setName('mp_actif').setDescription('Envoyer aussi un message privé ?'))
            .addStringOption((opt) => opt.setName('mp_message').setDescription('Message privé personnalisé')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('configurer-depart')
            .setDescription('Définir le salon et le message de départ')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon de départ').addChannelTypes(ChannelType.GuildText),
            )
            .addStringOption((opt) => opt.setName('message').setDescription('Message de départ'))
            .addBooleanOption((opt) => opt.setName('embed').setDescription('Envoyer sous forme d’embed ?')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('tester')
            .setDescription('Prévisualiser le message de bienvenue ou de départ')
            .addStringOption((opt) =>
              opt
                .setName('type')
                .setDescription('Type de message à tester')
                .addChoices({ name: 'Arrivée (Bienvenue)', value: 'ARRIVEE' }, { name: 'Départ (Au revoir)', value: 'DEPART' }),
            ),
        )
        .addSubcommand((sub) => sub.setName('variables').setDescription('Lister les variables dynamiques disponibles'))
        .addSubcommand((sub) => sub.setName('statut').setDescription('Afficher la configuration bienvenue/départ')),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const settings = parseModuleSettings(config.moduleSettings);

        if (sub === 'configurer-arrivee') {
          const channel = interaction.options.getChannel('salon');
          const message = interaction.options.getString('message');
          const embedEnabled = interaction.options.getBoolean('embed');
          const dmEnabled = interaction.options.getBoolean('mp_actif');
          const dmMessage = interaction.options.getString('mp_message');

          if (embedEnabled !== null) settings.welcome.embedEnabled = embedEnabled;
          if (dmEnabled !== null) settings.welcome.dmEnabled = dmEnabled;
          if (dmMessage !== null) settings.welcome.dmMessage = dmMessage;

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: {
              ...(channel ? { welcomeChannelId: channel.id } : {}),
              ...(message !== null ? { welcomeMessage: message } : {}),
              moduleSettings: JSON.stringify(settings),
            },
          });

          await interaction.reply({
            embeds: [successEmbed('Bienvenue configurée', 'Les paramètres d’arrivée ont été enregistrés.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'configurer-depart') {
          const channel = interaction.options.getChannel('salon');
          const message = interaction.options.getString('message');
          const embedEnabled = interaction.options.getBoolean('embed');

          if (embedEnabled !== null) settings.welcome.goodbyeEmbedEnabled = embedEnabled;

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: {
              ...(channel ? { goodbyeChannelId: channel.id } : {}),
              ...(message !== null ? { goodbyeMessage: message } : {}),
              moduleSettings: JSON.stringify(settings),
            },
          });

          await interaction.reply({
            embeds: [successEmbed('Départ configuré', 'Les paramètres de départ ont été enregistrés.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'variables') {
          await interaction.reply({
            embeds: [
              infoEmbed(
                'Variables disponibles',
                [
                  '• `{membre}` — Nom d’utilisateur du membre',
                  '• `{mention}` — Mention du membre (`@pseudo`)',
                  '• `{tag}` — Tag complet du membre',
                  '• `{id}` — Identifiant Discord du membre',
                  '• `{avatar}` — URL de l’avatar (logo) du membre',
                  '• `{serveur}` — Nom du serveur',
                  '• `{serveur_icone}` — URL de l’icône du serveur',
                  '• `{compteur}` — Nombre total de membres',
                  '• `{date}` — Date du jour (format FR)',
                ].join('\n'),
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'statut') {
          await interaction.reply({
            embeds: [
              infoEmbed(
                'Statut Bienvenue & Départ',
                [
                  `**Module activé :** ${config.modWelcome ? '🟢 Oui' : '🔴 Non'}`,
                  `**Salon d’arrivée :** ${config.welcomeChannelId ? `<#${config.welcomeChannelId}>` : '*Non défini*'}`,
                  `**Message d’arrivée :** ${config.welcomeMessage}`,
                  `**MP à l’arrivée :** ${settings.welcome.dmEnabled ? '🟢 Activé' : '🔴 Désactivé'}`,
                  `**Salon de départ :** ${config.goodbyeChannelId ? `<#${config.goodbyeChannelId}>` : '*Non défini*'}`,
                  `**Message de départ :** ${config.goodbyeMessage}`,
                ].join('\n'),
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'tester') {
          const type = interaction.options.getString('type') ?? 'ARRIVEE';
          const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
          if (!member) {
            await interaction.reply({ embeds: [errorEmbed('Erreur', 'Impossible de charger votre profil membre.')], flags: MessageFlags.Ephemeral });
            return;
          }

          const memberCtx = buildMemberTemplateContext(member, 'bienvenue');
          if (type === 'ARRIVEE') {
            if (settings.welcome.welcomeEmbed?.enabled) {
              const customContent = settings.welcome.welcomeEmbed.content?.trim()
                ? resolveTemplateVariables(settings.welcome.welcomeEmbed.content, memberCtx)
                : `<@${member.id}>`;
              await interaction.reply({
                content: customContent,
                embeds: [buildEmbedFromTemplate(settings.welcome.welcomeEmbed, memberCtx, COLORS.SUCCESS)],
                flags: MessageFlags.Ephemeral,
              });
            } else {
              const desc = formatWelcomeTemplate(config.welcomeMessage, member);
              await interaction.reply({
                embeds: [
                  baseEmbed(COLORS.SUCCESS)
                    .setTitle(`👋 Aperçu — Bienvenue sur ${interaction.guild.name} !`)
                    .setDescription(desc)
                    .setThumbnail(member.user.displayAvatarURL({ size: 256 })),
                ],
                flags: MessageFlags.Ephemeral,
              });
            }
          } else {
            if (settings.welcome.goodbyeEmbed?.enabled) {
              const customContent = settings.welcome.goodbyeEmbed.content?.trim()
                ? resolveTemplateVariables(settings.welcome.goodbyeEmbed.content, memberCtx)
                : undefined;
              await interaction.reply({
                ...(customContent ? { content: customContent } : {}),
                embeds: [buildEmbedFromTemplate(settings.welcome.goodbyeEmbed, memberCtx, COLORS.DARK)],
                flags: MessageFlags.Ephemeral,
              });
            } else {
              const desc = formatWelcomeTemplate(config.goodbyeMessage, member);
              await interaction.reply({
                embeds: [
                  baseEmbed(COLORS.DARK)
                    .setTitle('🚪 Aperçu — Un membre nous a quittés')
                    .setDescription(desc)
                    .setThumbnail(member.user.displayAvatarURL({ size: 256 })),
                ],
                flags: MessageFlags.Ephemeral,
              });
            }
          }
        }
      },
    },
  ],
  events: [
    {
      name: 'guildMemberAdd',
      async execute(_client, member: GuildMember) {
        const config = await prisma.guildConfig.findUnique({ where: { id: member.guild.id } });
        if (!config) return;

        // Auto-rôles d'arrivée (gouverné par modRoles)
        if (config.modRoles) {
          const autoRoles = parseJsonArray<string>(config.autoRoleIds);
          for (const roleId of autoRoles) {
            await member.roles.add(roleId).catch(() => null);
          }
        }

        // Messages de bienvenue (gouvernés par modWelcome)
        if (!config.modWelcome) return;

        const settings = parseModuleSettings(config.moduleSettings).welcome;

        if (settings.dmEnabled && settings.dmMessage) {
          const dmText = formatWelcomeTemplate(settings.dmMessage, member);
          await member.send({ content: dmText }).catch(() => null);
        }

        if (!config.welcomeChannelId) return;
        const channel = await member.guild.channels.fetch(config.welcomeChannelId).catch(() => null);
        if (!channel || channel.type !== ChannelType.GuildText) return;

        const memberCtx = buildMemberTemplateContext(member);
        if (settings.welcomeEmbed?.enabled) {
          const customContent = settings.welcomeEmbed.content?.trim()
            ? resolveTemplateVariables(settings.welcomeEmbed.content, memberCtx)
            : `<@${member.id}>`;
          await channel.send({
            content: customContent,
            embeds: [buildEmbedFromTemplate(settings.welcomeEmbed, memberCtx, COLORS.SUCCESS)],
          });
        } else {
          const description = formatWelcomeTemplate(config.welcomeMessage, member);
          if (settings.embedEnabled) {
            await channel.send({
              content: `<@${member.id}>`,
              embeds: [
                baseEmbed(COLORS.SUCCESS)
                  .setTitle(`👋 Bienvenue sur ${member.guild.name} !`)
                  .setDescription(description)
                  .setThumbnail(member.user.displayAvatarURL({ size: 256 })),
              ],
            });
          } else {
            await channel.send({ content: description });
          }
        }
      },
    },
    {
      name: 'guildMemberRemove',
      async execute(_client, member: GuildMember) {
        const config = await prisma.guildConfig.findUnique({ where: { id: member.guild.id } });
        if (!config || !config.modWelcome || !config.goodbyeChannelId) return;

        const settings = parseModuleSettings(config.moduleSettings).welcome;
        const channel = await member.guild.channels.fetch(config.goodbyeChannelId).catch(() => null);
        if (!channel || channel.type !== ChannelType.GuildText) return;

        const memberCtx = buildMemberTemplateContext(member);
        if (settings.goodbyeEmbed?.enabled) {
          const customContent = settings.goodbyeEmbed.content?.trim()
            ? resolveTemplateVariables(settings.goodbyeEmbed.content, memberCtx)
            : undefined;
          await channel.send({
            ...(customContent ? { content: customContent } : {}),
            embeds: [buildEmbedFromTemplate(settings.goodbyeEmbed, memberCtx, COLORS.DARK)],
          });
        } else {
          const description = formatWelcomeTemplate(config.goodbyeMessage, member);
          if (settings.goodbyeEmbedEnabled) {
            await channel.send({
              embeds: [
                baseEmbed(COLORS.DARK)
                  .setTitle('🚪 Un membre nous a quittés')
                  .setDescription(description)
                  .setThumbnail(member.user.displayAvatarURL({ size: 256 })),
              ],
            });
          } else {
            await channel.send({ content: description });
          }
        }
      },
    },
  ],
};
