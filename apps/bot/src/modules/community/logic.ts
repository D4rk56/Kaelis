import { baseEmbed, COLORS, progressBar } from '../../utils/embeds.js';

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * Validates a DD-MM calendar birthday (rejects invalid dates like 31-02 or 31-04).
 */
export function isValidBirthdayDate(day: number, month: number): boolean {
  if (!Number.isInteger(day) || !Number.isInteger(month)) return false;
  if (month < 1 || month > 12) return false;
  const maxDays = DAYS_IN_MONTH[month - 1];
  return day >= 1 && day <= maxDays;
}

export function formatBirthdayKey(day: number, month: number): string | null {
  if (!isValidBirthdayDate(day, month)) return null;
  return `${String(day).padStart(2, '0')}-${String(month).padStart(2, '0')}`;
}

export function parsePollOptionsInput(raw: string, maxOptions = 10): string[] {
  const sep = raw.includes('|') ? '|' : ';';
  const parts = raw
    .split(sep)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => s.slice(0, 80));

  const unique: string[] = [];
  for (const p of parts) {
    if (!unique.includes(p)) unique.push(p);
  }
  return unique.slice(0, Math.min(10, Math.max(2, maxOptions)));
}

export interface PollOption {
  id: string;
  label: string;
}

export function parseVotesMap(raw: string): Record<string, string[]> {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (Array.isArray(v)) {
        out[k] = v.filter((u): u is string => typeof u === 'string');
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function applyPollVote(
  votes: Record<string, string[]>,
  optionId: string,
  userId: string,
  allowMultiple: boolean,
): { votes: Record<string, string[]>; action: 'ADDED' | 'REMOVED' } {
  const next: Record<string, string[]> = {};
  for (const [k, arr] of Object.entries(votes)) {
    next[k] = [...arr];
  }

  const currentForOpt = next[optionId] ?? [];
  const alreadyVotedOpt = currentForOpt.includes(userId);

  if (!allowMultiple) {
    for (const key of Object.keys(next)) {
      next[key] = next[key].filter((id) => id !== userId);
    }
    if (alreadyVotedOpt) {
      return { votes: next, action: 'REMOVED' };
    }
    next[optionId] = [...(next[optionId] ?? []), userId];
    return { votes: next, action: 'ADDED' };
  }

  if (alreadyVotedOpt) {
    next[optionId] = currentForOpt.filter((id) => id !== userId);
    return { votes: next, action: 'REMOVED' };
  }

  next[optionId] = [...currentForOpt, userId];
  return { votes: next, action: 'ADDED' };
}

export function buildPollEmbed(params: {
  question: string;
  options: PollOption[];
  votes: Record<string, string[]>;
  allowMultiple: boolean;
  anonymous: boolean;
  ended: boolean;
  endsAt: Date | null;
  authorId: string;
}) {
  const totalVotes = Object.values(params.votes).reduce((sum, arr) => sum + arr.length, 0);
  const lines = params.options.map((opt, idx) => {
    const voters = params.votes[opt.id] ?? [];
    const count = voters.length;
    const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
    const bar = progressBar(count, Math.max(1, totalVotes), 10);
    return `**${idx + 1}. ${opt.label}**\n${bar} **${count}** vote(s) (${pct}%)`;
  });

  const metaParts: string[] = [
    `Par <@${params.authorId}>`,
    params.allowMultiple ? 'Choix multiples' : 'Choix unique',
    params.anonymous ? 'Anonyme' : 'Public',
  ];
  if (params.ended) {
    metaParts.push('Clôturé');
  } else if (params.endsAt) {
    metaParts.push(`Fin <t:${Math.floor(params.endsAt.getTime() / 1000)}:R>`);
  }

  return baseEmbed(params.ended ? COLORS.SUCCESS : COLORS.PRIMARY)
    .setTitle(`📊 ${params.ended ? 'Sondage terminé : ' : ''}${params.question}`)
    .setDescription(`${lines.join('\n\n')}\n\n${metaParts.join(' • ')}`)
    .setFooter({ text: `Total : ${totalVotes} vote(s)` });
}
