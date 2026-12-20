import { parseJsonArray, parseLogEnabledEvents, prisma, type LogEventKey } from '@bot/database';
import {
  MessageFlags,
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type EmbedBuilder,
  type Guild,
  type GuildMember,
  type Message,
  type PartialGuildMember,
  type PartialMessage,
  type Role,
  type VoiceState,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, COLORS, errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig } from '../../utils/guild.js';

function parseLogColor(raw?: string | null): number {
  if (!raw) return COLORS.INFO as number;
  const cleaned = raw.trim();
  if (/^#?[0-9a-fA-F]{6}$/.test(cleaned)) {
    return Number.parseInt(cleaned.replace('#', ''), 16);
  }
  return COLORS.INFO as number;
}

export async function dispatchGuildEventLog(params: {
  guild: Guild;
  eventKey: LogEventKey;
  sourceChannelId?: string | null;
  buildEmbed: (color: number) => EmbedBuilder;
}): Promise<boolean> {
  const { guild, eventKey, sourceChannelId, buildEmbed } = params;
  const config = await prisma.guildConfig.findUnique({ where: { id: guild.id } });
  if (!config || !config.modLogs || !config.logChannelId) return false;

  if (sourceChannelId) {
    const ignored = parseJsonArray<string>(config.logIgnoredChannels);
    if (ignored.includes(sourceChannelId) || sourceChannelId === config.logChannelId) {
      return false;
    }
  }

  const enabledEvents = parseLogEnabledEvents(config.logEnabledEvents);
  if (!enabledEvents[eventKey]) return false;

  const logChannel = await guild.channels.fetch(config.logChannelId).catch(() => null);
  if (!logChannel || logChannel.type !== ChannelType.GuildText) return false;

  const color = parseLogColor(config.logColor);
  await logChannel.send({ embeds: [buildEmbed(color)] }).catch(() => null);
  return true;
}

export const logsModule: BotModule = {
  name: 'logs',
  commands: [
    {
      category: 'Logs',
      data: new SlashCommandBuilder()
        .setName('logs')
        .setDescription('Configurer le salon des logs, les événements suivis et les salons ignorés')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) =>
          sub
            .setName('configurer')
            .setDescription('Définir le salon et la couleur des logs')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon des logs').addChannelTypes(ChannelType.GuildText),
            )
            .addStringOption((opt) => opt.setName('couleur').setDescription('Couleur hex des embeds (ex: #5865F2)')),
        )
        .addSubcommand((sub) => sub.setName('statut').setDescription('Voir les événements journalisés et salons ignorés'))
        .addSubcommand((sub) =>
          sub
            .setName('ignorer-salon')
            .setDescription('Ignorer ou réactiver un salon dans les logs')
            .addStringOption((opt) =>
              opt
                .setName('action')
                .setDescription('Action')
                .setRequired(true)
                .addChoices(
                  { name: 'Ignorer ce salon', value: 'ADD' },
                  { name: 'Réactiver ce salon', value: 'REMOVE' },
                  { name: 'Lister les salons ignorés', value: 'LIST' },
                ),
            )
            .addChannelOption((opt) => opt.setName('salon').setDescription('Salon concerné')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('evenement')
            .setDescription('Activer ou désactiver un type d’événement log')
            .addStringOption((opt) =>
              opt
                .setName('type')
                .setDescription('Type d’événement')
                .setRequired(true)
                .addChoices(
                  { name: 'Messages supprimés', value: 'messageDelete' },
                  { name: 'Messages modifiés', value: 'messageUpdate' },
                  { name: 'Arrivées de membres', value: 'memberJoin' },
                  { name: 'Départs de membres', value: 'memberLeave' },
                  { name: 'Activité vocale', value: 'voiceUpdate' },
                  { name: 'Création/suppression de rôles', value: 'roleUpdate' },
                  { name: 'Modération', value: 'moderation' },
                ),
            )
            .addBooleanOption((opt) => opt.setName('actif').setDescription('Journaliser cet événement ?').setRequired(true)),
        ),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);

        if (sub === 'configurer') {
          const salon = interaction.options.getChannel('salon');
          const couleur = interaction.options.getString('couleur')?.trim();
          if (couleur && !/^#?[0-9a-fA-F]{6}$/.test(couleur)) {
            await interaction.reply({
              embeds: [errorEmbed('Couleur invalide', 'Utilisez un format hexadécimal valide, ex: `#5865F2`.')],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: {
              ...(salon ? { logChannelId: salon.id } : {}),
              ...(couleur ? { logColor: couleur.startsWith('#') ? couleur : `#${couleur}` } : {}),
            },
          });
          await interaction.reply({
            embeds: [successEmbed('Logs configurés', 'Les paramètres de journalisation ont été enregistrés.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'ignorer-salon') {
          const action = interaction.options.getString('action', true);
          const salon = interaction.options.getChannel('salon');
          const ignored = parseJsonArray<string>(config.logIgnoredChannels);

          if (action === 'LIST') {
            await interaction.reply({
              embeds: [
                infoEmbed(
                  'Salons ignorés dans les logs',
                  ignored.length ? ignored.map((id) => `<#${id}>`).join(', ') : 'Aucun salon ignoré.',
                ),
              ],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          if (!salon) {
            await interaction.reply({ embeds: [errorEmbed('Salon requis', 'Sélectionnez un salon.')], flags: MessageFlags.Ephemeral });
            return;
          }

          const next = action === 'ADD' ? (ignored.includes(salon.id) ? ignored : [...ignored, salon.id]) : ignored.filter((id) => id !== salon.id);
          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: { logIgnoredChannels: JSON.stringify(next) },
          });

          await interaction.reply({
            embeds: [successEmbed('Salons ignorés mis à jour', `<#${salon.id}> a été ${action === 'ADD' ? 'ignoré' : 'réactivé'}.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'evenement') {
          const type = interaction.options.getString('type', true) as LogEventKey;
          const actif = interaction.options.getBoolean('actif', true);
          const events = parseLogEnabledEvents(config.logEnabledEvents);
          events[type] = actif;

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: { logEnabledEvents: JSON.stringify(events) },
          });
          await interaction.reply({
            embeds: [successEmbed('Événement mis à jour', `La journalisation de \`${type}\` est maintenant **${actif ? 'activée' : 'désactivée'}**.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const events = parseLogEnabledEvents(config.logEnabledEvents);
        const ignored = parseJsonArray<string>(config.logIgnoredChannels);
        const fmt = (b: boolean) => (b ? '🟢' : '🔴');

        await interaction.reply({
          embeds: [
            infoEmbed(
              '📜 Configuration des Logs',
              [
                `**Module Logs :** ${config.modLogs ? '🟢 Activé' : '🔴 Désactivé'}`,
                `**Salon :** ${config.logChannelId ? `<#${config.logChannelId}>` : '*Non défini*'} • **Couleur :** \`${config.logColor}\``,
                `**Salons ignorés :** ${ignored.length ? ignored.map((id) => `<#${id}>`).join(', ') : '*Aucun*'}`,
                `**Événements :**`,
                `${fmt(events.messageDelete)} Messages supprimés • ${fmt(events.messageUpdate)} Messages modifiés`,
                `${fmt(events.memberJoin)} Arrivées • ${fmt(events.memberLeave)} Départs`,
                `${fmt(events.voiceUpdate)} Vocaux • ${fmt(events.roleUpdate)} Rôles • ${fmt(events.moderation)} Modération`,
              ].join('\n'),
            ),
          ],
          flags: MessageFlags.Ephemeral,
        });
      },
    },
  ],
  events: [
    {
      name: 'messageDelete',
      async execute(_client, message: Message | PartialMessage) {
        if (!message.guild || message.author?.bot) return;
        await dispatchGuildEventLog({
          guild: message.guild,
          eventKey: 'messageDelete',
          sourceChannelId: message.channelId,
          buildEmbed: (color) =>
            baseEmbed(color)
              .setTitle('🗑️ Message supprimé')
              .addFields(
                { name: 'Auteur', value: message.author ? `<@${message.author.id}> (\`${message.author.tag}\`)` : '*Inconnu*', inline: true },
                { name: 'Salon', value: `<#${message.channelId}>`, inline: true },
              )
              .setDescription(message.content ? message.content.slice(0, 1900) : '*Contenu non mis en cache ou média*'),
        });
      },
    },
    {
      name: 'messageUpdate',
      async execute(_client, oldMsg: Message | PartialMessage, newMsg: Message | PartialMessage) {
        if (!newMsg.guild || newMsg.author?.bot) return;
        const before = oldMsg.content ?? '';
        const after = newMsg.content ?? '';
        if (before === after) return;

        await dispatchGuildEventLog({
          guild: newMsg.guild,
          eventKey: 'messageUpdate',
          sourceChannelId: newMsg.channelId,
          buildEmbed: (color) =>
            baseEmbed(color)
              .setTitle('✏️ Message modifié')
              .addFields(
                { name: 'Auteur', value: newMsg.author ? `<@${newMsg.author.id}> (\`${newMsg.author.tag}\`)` : '*Inconnu*', inline: true },
                { name: 'Salon', value: `<#${newMsg.channelId}>`, inline: true },
                { name: 'Avant', value: (before || '*Inconnu*').slice(0, 1000), inline: false },
                { name: 'Après', value: (after || '*Vide*').slice(0, 1000), inline: false },
              ),
        });
      },
    },
    {
      name: 'guildMemberAdd',
      async execute(_client, member: GuildMember) {
        await dispatchGuildEventLog({
          guild: member.guild,
          eventKey: 'memberJoin',
          buildEmbed: (color) =>
            baseEmbed(color)
              .setTitle('📥 Membre arrivé')
              .setThumbnail(member.user.displayAvatarURL())
              .addFields(
                { name: 'Membre', value: `<@${member.id}> (\`${member.user.tag}\`)`, inline: true },
                { name: 'Compte créé', value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`, inline: true },
                { name: 'Total membres', value: `${member.guild.memberCount}`, inline: true },
              ),
        });
      },
    },
    {
      name: 'guildMemberRemove',
      async execute(_client, member: GuildMember | PartialGuildMember) {
        await dispatchGuildEventLog({
          guild: member.guild,
          eventKey: 'memberLeave',
          buildEmbed: (color) =>
            baseEmbed(color)
              .setTitle('📤 Membre parti')
              .addFields(
                { name: 'Membre', value: `<@${member.id}> (\`${member.user.tag}\`)`, inline: true },
                { name: 'Total membres', value: `${member.guild.memberCount}`, inline: true },
              ),
        });
      },
    },
    {
      name: 'voiceStateUpdate',
      async execute(_client, oldState: VoiceState, newState: VoiceState) {
        if (oldState.channelId === newState.channelId) return;
        const member = newState.member ?? oldState.member;
        if (!member || member.user.bot) return;

        const desc = !oldState.channelId && newState.channelId
          ? `🔊 <@${member.id}> a rejoint <#${newState.channelId}>`
          : oldState.channelId && !newState.channelId
            ? `🔇 <@${member.id}> a quitté <#${oldState.channelId}>`
            : `🔀 <@${member.id}> est passé de <#${oldState.channelId}> à <#${newState.channelId}>`;

        await dispatchGuildEventLog({
          guild: newState.guild,
          eventKey: 'voiceUpdate',
          sourceChannelId: newState.channelId ?? oldState.channelId,
          buildEmbed: (color) => baseEmbed(color).setTitle('🎙️ Activité vocale').setDescription(desc),
        });
      },
    },
    {
      name: 'guildRoleCreate',
      async execute(_client, role: Role) {
        await dispatchGuildEventLog({
          guild: role.guild,
          eventKey: 'roleUpdate',
          buildEmbed: (color) =>
            baseEmbed(color)
              .setTitle('🎭 Rôle créé')
              .addFields(
                { name: 'Nom', value: role.name, inline: true },
                { name: 'Identifiant', value: `\`${role.id}\``, inline: true },
              ),
        });
      },
    },
    {
      name: 'guildRoleDelete',
      async execute(_client, role: Role) {
        await dispatchGuildEventLog({
          guild: role.guild,
          eventKey: 'roleUpdate',
          buildEmbed: (color) =>
            baseEmbed(color)
              .setTitle('🗑️ Rôle supprimé')
              .addFields(
                { name: 'Nom', value: role.name, inline: true },
                { name: 'Identifiant', value: `\`${role.id}\``, inline: true },
              ),
        });
      },
    },
  ],
};
