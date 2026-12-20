import { EmbedBuilder, type ColorResolvable } from 'discord.js';

export const COLORS = {
  PRIMARY: 0x5865f2 as ColorResolvable,
  SUCCESS: 0x22c55e as ColorResolvable,
  ERROR: 0xef4444 as ColorResolvable,
  WARNING: 0xf59e0b as ColorResolvable,
  INFO: 0x3b82f6 as ColorResolvable,
  MOD: 0xf97316 as ColorResolvable,
  ECONOMY: 0xeab308 as ColorResolvable,
  LEVEL: 0xa855f7 as ColorResolvable,
  DARK: 0x1e1f22 as ColorResolvable,
};

export const FOOTER_TEXT = 'Kaelis • Bot Discord Moderne FR';

export function baseEmbed(color: ColorResolvable = COLORS.PRIMARY): EmbedBuilder {
  return new EmbedBuilder().setColor(color).setTimestamp().setFooter({ text: FOOTER_TEXT });
}

export function successEmbed(title: string, description?: string): EmbedBuilder {
  const e = baseEmbed(COLORS.SUCCESS).setTitle(`✅ ${title}`);
  if (description) e.setDescription(description);
  return e;
}

export function errorEmbed(title: string, description?: string): EmbedBuilder {
  const e = baseEmbed(COLORS.ERROR).setTitle(`❌ ${title}`);
  if (description) e.setDescription(description);
  return e;
}

export function infoEmbed(title: string, description?: string): EmbedBuilder {
  const e = baseEmbed(COLORS.INFO).setTitle(`ℹ️ ${title}`);
  if (description) e.setDescription(description);
  return e;
}

export function warningEmbed(title: string, description?: string): EmbedBuilder {
  const e = baseEmbed(COLORS.WARNING).setTitle(`⚠️ ${title}`);
  if (description) e.setDescription(description);
  return e;
}

export function modEmbed(title: string, description?: string): EmbedBuilder {
  const e = baseEmbed(COLORS.MOD).setTitle(`🛡️ ${title}`);
  if (description) e.setDescription(description);
  return e;
}

export function progressBar(current: number, max: number, length = 12): string {
  if (max <= 0) return '█'.repeat(length);
  const ratio = Math.min(1, Math.max(0, current / max));
  const filled = Math.round(ratio * length);
  return '█'.repeat(filled) + '░'.repeat(length - filled);
}
