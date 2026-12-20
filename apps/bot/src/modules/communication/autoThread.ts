import { parseModuleSettings, prisma, type ModuleSettings } from '@bot/database';
import {
  MessageFlags,
  ChannelType,
  EmbedBuilder,
  MessageType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Message,
  type TextChannel,
} from 'discord.js';
import type { SlashCommand } from '../../core/BotClient.js';
import { COLORS, errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';

export type AutoThreadSettings = ModuleSettings['autoThread'];

export interface ShouldAutoThreadInput {
  moduleEnabled: boolean;
  settings: AutoThreadSettings;
  hasGuild: boolean;
  channelType: ChannelType;
  channelId: string;
  isBot: boolean;
  isWebhook: boolean;
  isReply: boolean;
  memberRoleIds: string[];
}

/**
 * Computes a clean, Discord-safe thread title (max 100 chars) from the target message content.
 * Strips @everyone/@here tags to avoid noisy mentions in thread names.
 */
export function buildAutoThreadName(
  targetContent: string,
  fallbackLabel: string,
  prefix = '',
): string {
  const cleanText = (text: string) =>
    text
      .replace(/@everyone/gi, 'everyone')
      .replace(/@here/gi, 'here')
      .replace(/\s+/g, ' ')
      .trim();

  const cleanPrefix = cleanText(prefix);
  const body = cleanText(targetContent) || cleanText(fallbackLabel) || 'Fil de discussion';
  const raw = cleanPrefix ? `${cleanPrefix} ${body}` : body;

  if (raw.length <= 100) return raw;
  return `${raw.slice(0, 99).trimEnd()}…`;
}

/**
 * Pure filter mirroring Thread It behavior rules plus per-guild configuration.
 */
export function shouldAutoThreadMessage(input: ShouldAutoThreadInput): boolean {
  if (!input.moduleEnabled || !input.settings.enabled) return false;
  if (!input.hasGuild || input.channelType !== ChannelType.GuildText) return false;
  if (input.isBot || input.isWebhook) return false;
  if (!input.isReply) return false;

  if (
    input.settings.allowedChannelIds.length > 0 &&
    !input.settings.allowedChannelIds.includes(input.channelId)
  ) {
    return false;
  }

  if (input.settings.ignoredChannelIds.includes(input.channelId)) {
    return false;
  }

  if (input.memberRoleIds.some((roleId) => input.settings.ignoredRoleIds.includes(roleId))) {
    return false;
  }

  return true;
}

const WEBHOOK_NAME = 'Kaelis Thread It';

async function repostReplyIntoThread(
  parentChannel: TextChannel,
  threadId: string,
  replyMessage: Message,
  useWebhook: boolean,
): Promise<void> {
  const files = [...replyMessage.attachments.values()].map((a) => ({
    attachment: a.url,
    name: a.name ?? undefined,
  }));
  const content = replyMessage.content || undefined;
  const embeds = replyMessage.embeds.length > 0 ? replyMessage.embeds : undefined;
  const username = replyMessage.member?.displayName ?? replyMessage.author.username;
  const avatarURL = replyMessage.author.displayAvatarURL();

  if (useWebhook) {
    try {
      const webhooks = await parentChannel.fetchWebhooks();
      let webhook = webhooks.find((w) => w.name === WEBHOOK_NAME);
      if (!webhook) {
        webhook = await parentChannel.createWebhook({ name: WEBHOOK_NAME });
      }
      await webhook.send({
        threadId,
        content,
        username,
        avatarURL,
        files,
        embeds,
        allowedMentions: { parse: ['users'] },
      });
      return;
    } catch {
      // Fall back to embed message when webhook permissions/limits fail.
    }
  }

  const thread = await parentChannel.threads.fetch(threadId).catch(() => null);
  if (!thread) return;

  const fallbackEmbed = new EmbedBuilder()
    .setColor(COLORS.PRIMARY)
    .setAuthor({ name: username, iconURL: avatarURL })
    .setDescription(content ?? '*[Message sans texte]*')
    .setTimestamp(replyMessage.createdAt);

  await thread.send({
    embeds: embeds ? [fallbackEmbed, ...embeds.slice(0, 9)] : [fallbackEmbed],
    files,
    allowedMentions: { parse: ['users'] },
  });
}

/**
 * Intercepts guild text channel replies and re-homes them into a public thread
 * anchored to the replied-to message (Thread It behavior).
 */
export async function handleAutoThreadMessage(message: Message): Promise<void> {
  if (
    !message.guild ||
    !message.author ||
    message.author.bot ||
    message.webhookId ||
    message.channel?.type !== ChannelType.GuildText ||
    message.type !== MessageType.Reply ||
    !message.reference?.messageId
  ) {
    return;
  }

  const config = await prisma.guildConfig.findUnique({ where: { id: message.guild.id } });
  const moduleEnabled = config ? config.modCommunication : true;
  const settings = parseModuleSettings(config?.moduleSettings).autoThread;

  const memberRoleIds = message.member ? [...message.member.roles.cache.keys()] : [];
  const shouldProcess = shouldAutoThreadMessage({
    moduleEnabled,
    settings,
    hasGuild: Boolean(message.guild),
    channelType: message.channel.type,
    channelId: message.channelId,
    isBot: message.author.bot,
    isWebhook: Boolean(message.webhookId),
    isReply: message.type === MessageType.Reply && Boolean(message.reference?.messageId),
    memberRoleIds,
  });

  if (!shouldProcess) return;

  const textChannel = message.channel as TextChannel;
  const botMember = message.guild.members.me;
  if (botMember) {
    const perms = textChannel.permissionsFor(botMember);
    const hasCorePerms =
      perms?.has(PermissionFlagsBits.CreatePublicThreads) &&
      perms?.has(PermissionFlagsBits.SendMessagesInThreads);
    if (!hasCorePerms) return;
    if (settings.deleteOriginal && !perms?.has(PermissionFlagsBits.ManageMessages)) return;
  }

  const targetMessage = await message.fetchReference().catch(() => null);
  if (!targetMessage || targetMessage.channelId !== message.channelId) return;

  try {
    let thread = targetMessage.hasThread ? targetMessage.thread : null;
    if (thread) {
      if (thread.archived) {
        await thread.setArchived(false).catch(() => null);
      }
    } else {
      const targetAuthorName =
        targetMessage.member?.displayName ?? targetMessage.author?.username ?? 'membre';
      const fallbackLabel =
        targetMessage.embeds[0]?.title ??
        targetMessage.attachments.first()?.name ??
        `Fil de ${targetAuthorName}`;
      const name = buildAutoThreadName(
        targetMessage.content ?? '',
        fallbackLabel,
        settings.threadNamePrefix,
      );
      thread = await targetMessage.startThread({
        name,
        autoArchiveDuration: settings.autoArchiveDuration,
      });
    }

    await thread.members.add(message.author.id).catch(() => null);
    await repostReplyIntoThread(textChannel, thread.id, message, settings.useWebhook);

    if (settings.deleteOriginal && message.deletable) {
      await message.delete().catch(() => null);
    }
  } catch {
    // Ignore transient Discord API errors so normal chat flow is never disrupted.
  }
}

async function updateAutoThreadSettings(
  guildId: string,
  updater: (current: AutoThreadSettings) => AutoThreadSettings,
): Promise<AutoThreadSettings> {
  const existing = await prisma.guildConfig.findUnique({ where: { id: guildId } });
  const parsed = parseModuleSettings(existing?.moduleSettings);
  const nextAutoThread = updater(parsed.autoThread);
  const nextModuleSettings = {
    ...parsed,
    autoThread: nextAutoThread,
  };

  await prisma.guildConfig.upsert({
    where: { id: guildId },
    update: { moduleSettings: JSON.stringify(nextModuleSettings) },
    create: { id: guildId, moduleSettings: JSON.stringify(nextModuleSettings) },
  });

  return nextAutoThread;
}

const ARCHIVE_LABELS: Record<AutoThreadSettings['autoArchiveDuration'], string> = {
  60: '1 heure',
  1440: '24 heures',
  4320: '3 jours',
  10080: '7 jours',
};

function formatList(ids: string[], type: 'channel' | 'role', emptyText: string): string {
  if (ids.length === 0) return emptyText;
  return ids.map((id) => (type === 'channel' ? `<#${id}>` : `<@&${id}>`)).join(', ');
}

export const autoThreadCommand: SlashCommand = {
  category: 'Communication',
  data: new SlashCommandBuilder()
    .setName('fil-auto')
    .setDescription('Transformer automatiquement les réponses en fils de discussion (Thread It)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addSubcommand((sub) =>
      sub.setName('etat').setDescription('Afficher la configuration actuelle des fils automatiques'),
    )
    .addSubcommand((sub) =>
      sub.setName('activer').setDescription('Activer la création automatique de fils sur réponse'),
    )
    .addSubcommand((sub) =>
      sub.setName('desactiver').setDescription('Désactiver la création automatique de fils sur réponse'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('configurer')
        .setDescription('Ajuster l’archivage, la suppression, le webhook et le préfixe')
        .addIntegerOption((opt) =>
          opt
            .setName('archivage')
            .setDescription('Durée avant archivage automatique')
            .addChoices(
              { name: '1 heure', value: 60 },
              { name: '24 heures', value: 1440 },
              { name: '3 jours', value: 4320 },
              { name: '7 jours', value: 10080 },
            ),
        )
        .addBooleanOption((opt) =>
          opt
            .setName('supprimer_original')
            .setDescription('Supprimer la réponse originale du salon principal'),
        )
        .addBooleanOption((opt) =>
          opt
            .setName('webhook')
            .setDescription('Republier via webhook (nom/avatar de l’auteur)'),
        )
        .addStringOption((opt) =>
          opt
            .setName('prefixe')
            .setDescription('Préfixe ajouté au nom des fils (max 20 car., vide pour retirer)')
            .setMaxLength(20),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('salon-autorise')
        .setDescription('Gérer la liste blanche des salons autorisés')
        .addStringOption((opt) =>
          opt
            .setName('action')
            .setDescription('Action à effectuer')
            .setRequired(true)
            .addChoices(
              { name: 'Ajouter', value: 'ajouter' },
              { name: 'Retirer', value: 'retirer' },
              { name: 'Vider la liste', value: 'vider' },
            ),
        )
        .addChannelOption((opt) =>
          opt
            .setName('salon')
            .setDescription('Salon textuel concerné')
            .addChannelTypes(ChannelType.GuildText),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('salon-ignore')
        .setDescription('Gérer la liste des salons ignorés')
        .addStringOption((opt) =>
          opt
            .setName('action')
            .setDescription('Action à effectuer')
            .setRequired(true)
            .addChoices(
              { name: 'Ajouter', value: 'ajouter' },
              { name: 'Retirer', value: 'retirer' },
              { name: 'Vider la liste', value: 'vider' },
            ),
        )
        .addChannelOption((opt) =>
          opt
            .setName('salon')
            .setDescription('Salon textuel concerné')
            .addChannelTypes(ChannelType.GuildText),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('role-ignore')
        .setDescription('Gérer la liste des rôles ignorés')
        .addStringOption((opt) =>
          opt
            .setName('action')
            .setDescription('Action à effectuer')
            .setRequired(true)
            .addChoices(
              { name: 'Ajouter', value: 'ajouter' },
              { name: 'Retirer', value: 'retirer' },
              { name: 'Vider la liste', value: 'vider' },
            ),
        )
        .addRoleOption((opt) => opt.setName('role').setDescription('Rôle concerné')),
    ),
  async execute(interaction) {
    if (!interaction.guild) return;
    const sub = interaction.options.getSubcommand();

    if (sub === 'etat') {
      const cfg = await prisma.guildConfig.findUnique({ where: { id: interaction.guild.id } });
      const s = parseModuleSettings(cfg?.moduleSettings).autoThread;
      await interaction.reply({
        embeds: [
          infoEmbed('Configuration Auto-Fils (Thread It)', s.enabled ? '✅ **Activé**' : '⏸️ **Désactivé**').addFields(
            { name: 'Archivage auto', value: ARCHIVE_LABELS[s.autoArchiveDuration] ?? `${s.autoArchiveDuration} min`, inline: true },
            { name: 'Supprimer original', value: s.deleteOriginal ? 'Oui' : 'Non', inline: true },
            { name: 'Utiliser webhook', value: s.useWebhook ? 'Oui' : 'Non', inline: true },
            { name: 'Préfixe', value: s.threadNamePrefix ? `\`${s.threadNamePrefix}\`` : '*Aucun*', inline: true },
            { name: 'Salons autorisés', value: formatList(s.allowedChannelIds, 'channel', '*Tous les salons textuels*') },
            { name: 'Salons ignorés', value: formatList(s.ignoredChannelIds, 'channel', '*Aucun*') },
            { name: 'Rôles ignorés', value: formatList(s.ignoredRoleIds, 'role', '*Aucun*') },
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'activer') {
      await updateAutoThreadSettings(interaction.guild.id, (cur) => ({ ...cur, enabled: true }));
      await interaction.reply({
        embeds: [successEmbed('Auto-Fils activé', 'Les réponses dans les salons configurés créeront automatiquement un fil.')],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'desactiver') {
      await updateAutoThreadSettings(interaction.guild.id, (cur) => ({ ...cur, enabled: false }));
      await interaction.reply({
        embeds: [successEmbed('Auto-Fils désactivé', 'Les réponses resteront désormais dans le salon principal.')],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'configurer') {
      const archivage = interaction.options.getInteger('archivage') as AutoThreadSettings['autoArchiveDuration'] | null;
      const deleteOriginal = interaction.options.getBoolean('supprimer_original');
      const useWebhook = interaction.options.getBoolean('webhook');
      const prefixe = interaction.options.getString('prefixe');

      if (archivage === null && deleteOriginal === null && useWebhook === null && prefixe === null) {
        await interaction.reply({
          embeds: [errorEmbed('Aucune option', 'Spécifiez au moins une option à modifier.')],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const next = await updateAutoThreadSettings(interaction.guild.id, (cur) => ({
        ...cur,
        autoArchiveDuration: archivage ?? cur.autoArchiveDuration,
        deleteOriginal: deleteOriginal ?? cur.deleteOriginal,
        useWebhook: useWebhook ?? cur.useWebhook,
        threadNamePrefix: prefixe !== null ? prefixe.trim() : cur.threadNamePrefix,
      }));

      await interaction.reply({
        embeds: [
          successEmbed(
            'Configuration mise à jour',
            `Archivage : **${ARCHIVE_LABELS[next.autoArchiveDuration]}** • Supprimer original : **${next.deleteOriginal ? 'Oui' : 'Non'}** • Webhook : **${next.useWebhook ? 'Oui' : 'Non'}** • Préfixe : ${next.threadNamePrefix ? `\`${next.threadNamePrefix}\`` : '*Aucun*'}`,
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'salon-autorise' || sub === 'salon-ignore') {
      const action = interaction.options.getString('action', true);
      const salon = interaction.options.getChannel('salon');
      const field = sub === 'salon-autorise' ? 'allowedChannelIds' : 'ignoredChannelIds';
      const label = sub === 'salon-autorise' ? 'salons autorisés' : 'salons ignorés';

      if (action === 'vider') {
        await updateAutoThreadSettings(interaction.guild.id, (cur) => ({ ...cur, [field]: [] }));
        await interaction.reply({
          embeds: [successEmbed('Liste vidée', `La liste des **${label}** a été réinitialisée.`)],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (!salon) {
        await interaction.reply({
          embeds: [errorEmbed('Salon requis', 'Veuillez sélectionner un salon textuel.')],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await updateAutoThreadSettings(interaction.guild.id, (cur) => {
        const list = cur[field];
        const nextList =
          action === 'ajouter'
            ? list.includes(salon.id)
              ? list
              : [...list, salon.id]
            : list.filter((id) => id !== salon.id);
        return { ...cur, [field]: nextList };
      });

      await interaction.reply({
        embeds: [
          successEmbed(
            'Liste mise à jour',
            action === 'ajouter'
              ? `<#${salon.id}> ajouté aux **${label}**.`
              : `<#${salon.id}> retiré des **${label}**.`,
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'role-ignore') {
      const action = interaction.options.getString('action', true);
      const role = interaction.options.getRole('role');

      if (action === 'vider') {
        await updateAutoThreadSettings(interaction.guild.id, (cur) => ({ ...cur, ignoredRoleIds: [] }));
        await interaction.reply({
          embeds: [successEmbed('Liste vidée', 'La liste des **rôles ignorés** a été réinitialisée.')],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (!role) {
        await interaction.reply({
          embeds: [errorEmbed('Rôle requis', 'Veuillez sélectionner un rôle.')],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await updateAutoThreadSettings(interaction.guild.id, (cur) => {
        const list = cur.ignoredRoleIds;
        const nextList =
          action === 'ajouter'
            ? list.includes(role.id)
              ? list
              : [...list, role.id]
            : list.filter((id) => id !== role.id);
        return { ...cur, ignoredRoleIds: nextList };
      });

      await interaction.reply({
        embeds: [
          successEmbed(
            'Liste mise à jour',
            action === 'ajouter'
              ? `<@&${role.id}> ajouté aux **rôles ignorés**.`
              : `<@&${role.id}> retiré des **rôles ignorés**.`,
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
