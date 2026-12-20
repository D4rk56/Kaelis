import { COMMAND_CATALOG, parseJsonArray, type CustomCommand } from '@bot/database';
import { COLORS } from '../../utils/embeds.js';

export const MAX_REMINDER_DURATION_MS = 90 * 86_400_000;

export const EIGHT_BALL_ANSWERS = [
  'Oui, absolument !',
  'C’est certain.',
  'Sans aucun doute.',
  'Très probablement.',
  'Les astres disent oui.',
  'Reposez la question plus tard.',
  'Mieux vaut ne pas vous le dire maintenant.',
  'Impossible à prédire.',
  'N’y comptez pas trop.',
  'Ma réponse est non.',
  'Très peu probable.',
  'Absolument pas.',
];

export const FRENCH_JOKES = [
  'Pourquoi les plongeurs plongent-ils toujours en arrière et jamais en avant ? Parce que sinon ils tombent dans le bateau !',
  'Que fait une fraise sur un cheval ? Tagada !',
  'Pourquoi les développeurs n’aiment-ils pas la nature ? Parce qu’il y a trop de bugs.',
  'Quel est le comble pour un électricien ? De ne pas être au courant.',
  'Pourquoi le livre de maths est-il toujours triste ? Parce qu’il a trop de problèmes.',
  'Qu’est-ce qu’un ordinateur qui chante ? Un Dell.',
  'Comment appelle-t-on un chat tombé dans un pot de peinture le jour de Noël ? Un chat-peint de Noël.',
];

export function computeShipScore(idA: string, idB: string): number {
  const sorted = [idA, idB].sort().join(':');
  let hash = 2166136261;
  for (let i = 0; i < sorted.length; i++) {
    hash ^= sorted.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % 101;
}

export function shipComment(score: number): string {
  if (score >= 90) return '💘 Âmes sœurs absolues !';
  if (score >= 70) return '❤️ Une très belle alchimie !';
  if (score >= 50) return '💛 Pourquoi pas, ça peut fonctionner !';
  if (score >= 25) return '💙 Plutôt une belle amitié.';
  return '💔 Mieux vaut rester de simples connaissances...';
}

export function normalizeCustomCommandName(raw: string): string | null {
  const clean = raw.trim().toLowerCase();
  if (!/^[a-z0-9-]{1,32}$/.test(clean)) return null;
  return clean;
}

export function canUseCustomCommand(
  cmd: Pick<CustomCommand, 'allowedRoleIds' | 'allowedChannelIds'>,
  memberRoleIds: string[],
  channelId: string | null,
): boolean {
  const allowedChannels = parseJsonArray<string>(cmd.allowedChannelIds);
  if (allowedChannels.length > 0 && (!channelId || !allowedChannels.includes(channelId))) {
    return false;
  }
  const allowedRoles = parseJsonArray<string>(cmd.allowedRoleIds);
  if (allowedRoles.length > 0 && !memberRoleIds.some((r) => allowedRoles.includes(r))) {
    return false;
  }
  return true;
}

export function filterVisibleHelpCustomCommands<T extends Pick<CustomCommand, 'hiddenFromHelp'>>(cmds: T[]): T[] {
  return cmds.filter((c) => !c.hiddenFromHelp);
}

export function getCatalogCategories(): string[] {
  return [...new Set(COMMAND_CATALOG.map((c) => c.category))];
}

export function parseColorOrDefault(raw?: string | null, fallback = COLORS.PRIMARY as number): number {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (/^#?[0-9a-fA-F]{6}$/.test(trimmed)) {
    return Number.parseInt(trimmed.replace('#', ''), 16);
  }
  return fallback;
}
