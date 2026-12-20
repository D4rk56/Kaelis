import { parseJsonArray, parseLogEnabledEvents, prisma } from '@bot/database';
import { ChannelType, type Guild } from 'discord.js';
import { baseEmbed, COLORS } from './embeds.js';

export type LogActionType =
  | 'BAN'
  | 'UNBAN'
  | 'KICK'
  | 'TIMEOUT'
  | 'WARN'
  | 'UNWARN'
  | 'NOTE'
  | 'CLEAR'
  | 'VOICE_MOVE'
  | 'MESSAGE_MOVE'
  | 'TICKET_CLOSE'
  | 'AUTOMOD'
  | 'LOCK'
  | 'UNLOCK'
  | 'LOCKDOWN'
  | 'SLOWMODE';

export const ACTION_LABELS: Record<LogActionType, { label: string; emoji: string; color: number }> = {
  BAN: { label: 'Bannissement', emoji: '🔨', color: 0xef4444 },
  UNBAN: { label: 'Débannissement', emoji: '♻️', color: 0x22c55e },
  KICK: { label: 'Expulsion', emoji: '👢', color: 0xf97316 },
  TIMEOUT: { label: 'Exclusion temporaire', emoji: '🔇', color: 0xf59e0b },
  WARN: { label: 'Avertissement', emoji: '⚠️', color: 0xeab308 },
  UNWARN: { label: 'Avertissement retiré', emoji: '🗑️', color: 0x22c55e },
  NOTE: { label: 'Note de modération', emoji: '📝', color: 0x3b82f6 },
  CLEAR: { label: 'Suppression de messages', emoji: '🧹', color: 0x3b82f6 },
  VOICE_MOVE: { label: 'Déplacement vocal', emoji: '🎙️', color: 0x8b5cf6 },
  MESSAGE_MOVE: { label: 'Déplacement de messages', emoji: '📨', color: 0x06b6d4 },
  TICKET_CLOSE: { label: 'Ticket fermé', emoji: '🎫', color: 0x10b981 },
  AUTOMOD: { label: 'Auto-Modération', emoji: '🤖', color: 0xf43f5e },
  LOCK: { label: 'Salon verrouillé', emoji: '🔒', color: 0x64748b },
  UNLOCK: { label: 'Salon déverrouillé', emoji: '🔓', color: 0x22c55e },
  LOCKDOWN: { label: 'Verrouillage global', emoji: '🚨', color: 0xef4444 },
  SLOWMODE: { label: 'Mode lent', emoji: '🐢', color: 0x3b82f6 },
};

export interface LogActionParams {
  guild: Guild;
  action: LogActionType;
  moderatorId: string;
  moderatorTag: string;
  targetId?: string | null;
  targetTag?: string | null;
  channelId?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown>;
}

export async function logModerationAction(params: LogActionParams): Promise<void> {
  const { guild, action, moderatorId, moderatorTag, targetId, targetTag, channelId, reason, metadata } = params;

  try {
    await prisma.moderationLog.create({
      data: {
        guildId: guild.id,
        action,
        moderatorId,
        moderatorTag,
        targetId: targetId ?? null,
        targetTag: targetTag ?? null,
        channelId: channelId ?? null,
        reason: reason ?? null,
        metadata: JSON.stringify(metadata ?? {}),
      },
    });
  } catch (err) {
    console.error('[Logger] Erreur enregistrement SQLite:', err);
  }

  try {
    const config = await prisma.guildConfig.findUnique({ where: { id: guild.id } });
    if (!config?.logChannelId) return;
    if (!config.modLogs) return;

    const ignoredChannels = parseJsonArray<string>(config.logIgnoredChannels);
    if (channelId && ignoredChannels.includes(channelId)) return;

    const enabledEvents = parseLogEnabledEvents(config.logEnabledEvents);
    if (!enabledEvents.moderation) return;

    const channel = await guild.channels.fetch(config.logChannelId).catch(() => null);
    if (!channel || channel.type !== ChannelType.GuildText) return;

    const meta = ACTION_LABELS[action] ?? { label: action, emoji: '📝', color: COLORS.INFO };
    const embed = baseEmbed(meta.color)
      .setTitle(`${meta.emoji} ${meta.label}`)
      .addFields(
        { name: 'Modérateur', value: `<@${moderatorId}> (\`${moderatorTag}\`)`, inline: true },
        ...(targetId
          ? [{ name: 'Cible', value: `<@${targetId}> (\`${targetTag ?? targetId}\`)`, inline: true }]
          : targetTag
            ? [{ name: 'Cible', value: `\`${targetTag}\``, inline: true }]
            : []),
        ...(channelId ? [{ name: 'Salon', value: `<#${channelId}>`, inline: true }] : []),
        ...(reason ? [{ name: 'Raison', value: reason.slice(0, 1000), inline: false }] : []),
      );

    await channel.send({ embeds: [embed] });
  } catch (err) {
    console.error('[Logger] Erreur envoi log Discord:', err);
  }
}
