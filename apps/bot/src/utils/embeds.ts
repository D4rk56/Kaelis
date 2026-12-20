import {
  resolveTemplateVariables,
  type EmbedTemplateConfig,
  type TemplateVariableContext,
} from '@bot/database';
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

function isValidHttpUrl(url: string): boolean {
  return /^https?:\/\/\S+/i.test(url.trim());
}

function parseHexColor(color?: string): number | null {
  if (!color) return null;
  const cleaned = color.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
  return Number.parseInt(cleaned, 16);
}

export function buildEmbedFromTemplate(
  template: EmbedTemplateConfig,
  ctx: TemplateVariableContext,
  fallbackColor: ColorResolvable = COLORS.PRIMARY,
): EmbedBuilder {
  const colorInt = parseHexColor(template.color);
  const embed = new EmbedBuilder().setColor(colorInt !== null ? colorInt : fallbackColor);

  if (template.title && template.title.trim()) {
    embed.setTitle(resolveTemplateVariables(template.title, ctx).slice(0, 256));
  }
  if (template.description && template.description.trim()) {
    embed.setDescription(resolveTemplateVariables(template.description, ctx).slice(0, 4096));
  }
  if (template.authorName && template.authorName.trim()) {
    const resolvedIcon = template.authorIconUrl
      ? resolveTemplateVariables(template.authorIconUrl, ctx).trim()
      : '';
    embed.setAuthor({
      name: resolveTemplateVariables(template.authorName, ctx).slice(0, 256),
      iconURL: resolvedIcon && isValidHttpUrl(resolvedIcon) ? resolvedIcon : undefined,
    });
  }
  if (template.thumbnailUrl && template.thumbnailUrl.trim()) {
    const resolvedThumb = resolveTemplateVariables(template.thumbnailUrl, ctx).trim();
    if (isValidHttpUrl(resolvedThumb)) {
      embed.setThumbnail(resolvedThumb);
    }
  }
  if (template.imageUrl && template.imageUrl.trim()) {
    const resolvedImg = resolveTemplateVariables(template.imageUrl, ctx).trim();
    if (isValidHttpUrl(resolvedImg)) {
      embed.setImage(resolvedImg);
    }
  }
  if (template.footerText && template.footerText.trim()) {
    const resolvedFooterIcon = template.footerIconUrl
      ? resolveTemplateVariables(template.footerIconUrl, ctx).trim()
      : '';
    embed.setFooter({
      text: resolveTemplateVariables(template.footerText, ctx).slice(0, 2048),
      iconURL: resolvedFooterIcon && isValidHttpUrl(resolvedFooterIcon) ? resolvedFooterIcon : undefined,
    });
  }
  if (template.fields && template.fields.length > 0) {
    const validFields = template.fields
      .filter((f) => f.name.trim() && f.value.trim())
      .slice(0, 25)
      .map((f) => ({
        name: resolveTemplateVariables(f.name, ctx).slice(0, 256),
        value: resolveTemplateVariables(f.value, ctx).slice(0, 1024),
        inline: Boolean(f.inline),
      }));
    if (validFields.length > 0) {
      embed.setFields(validFields);
    }
  }
  if (template.timestamp) {
    embed.setTimestamp();
  }

  return embed;
}

export function applyCustomEmbedOverride(
  base: EmbedBuilder,
  template: EmbedTemplateConfig,
  ctx: TemplateVariableContext,
): EmbedBuilder {
  const clone = EmbedBuilder.from(base.toJSON());

  const colorInt = parseHexColor(template.color);
  if (colorInt !== null) {
    clone.setColor(colorInt);
  }
  if (template.title !== undefined && template.title.trim()) {
    clone.setTitle(resolveTemplateVariables(template.title, ctx).slice(0, 256));
  }
  if (template.description !== undefined && template.description.trim()) {
    clone.setDescription(resolveTemplateVariables(template.description, ctx).slice(0, 4096));
  }
  if (template.authorName !== undefined && template.authorName.trim()) {
    const resolvedIcon = template.authorIconUrl
      ? resolveTemplateVariables(template.authorIconUrl, ctx).trim()
      : '';
    clone.setAuthor({
      name: resolveTemplateVariables(template.authorName, ctx).slice(0, 256),
      iconURL: resolvedIcon && isValidHttpUrl(resolvedIcon) ? resolvedIcon : undefined,
    });
  }
  if (template.thumbnailUrl !== undefined && template.thumbnailUrl.trim()) {
    const resolvedThumb = resolveTemplateVariables(template.thumbnailUrl, ctx).trim();
    if (isValidHttpUrl(resolvedThumb)) {
      clone.setThumbnail(resolvedThumb);
    }
  }
  if (template.imageUrl !== undefined && template.imageUrl.trim()) {
    const resolvedImg = resolveTemplateVariables(template.imageUrl, ctx).trim();
    if (isValidHttpUrl(resolvedImg)) {
      clone.setImage(resolvedImg);
    }
  }
  if (template.footerText !== undefined && template.footerText.trim()) {
    const resolvedFooterIcon = template.footerIconUrl
      ? resolveTemplateVariables(template.footerIconUrl, ctx).trim()
      : '';
    clone.setFooter({
      text: resolveTemplateVariables(template.footerText, ctx).slice(0, 2048),
      iconURL: resolvedFooterIcon && isValidHttpUrl(resolvedFooterIcon) ? resolvedFooterIcon : undefined,
    });
  }
  if (template.fields && template.fields.length > 0) {
    const validFields = template.fields
      .filter((f) => f.name.trim() && f.value.trim())
      .slice(0, 25)
      .map((f) => ({
        name: resolveTemplateVariables(f.name, ctx).slice(0, 256),
        value: resolveTemplateVariables(f.value, ctx).slice(0, 1024),
        inline: Boolean(f.inline),
      }));
    if (validFields.length > 0) {
      clone.setFields(validFields);
    }
  }
  if (template.timestamp === true) {
    clone.setTimestamp();
  }

  return clone;
}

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
