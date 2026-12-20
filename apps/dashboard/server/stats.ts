export interface LogEntry {
  id: string;
  action: string;
  moderatorId: string;
  moderatorTag: string;
  targetId?: string | null;
  targetTag?: string | null;
  channelId?: string | null;
  reason?: string | null;
  createdAt: Date | string;
}

export interface ModeratorStat {
  moderatorId: string;
  moderatorTag: string;
  total: number;
  byAction: Record<string, number>;
  ticketsClosed: number;
  movesCount: number;
  lastActionAt: string;
}

export function aggregateModeratorStats(logs: LogEntry[]): {
  moderators: ModeratorStat[];
  totalsByAction: Record<string, number>;
  dailySeries: Array<{ date: string; total: number; sanctions: number; moves: number; tickets: number }>;
} {
  const modMap = new Map<string, ModeratorStat>();
  const totalsByAction: Record<string, number> = {};
  const dayMap = new Map<string, { date: string; total: number; sanctions: number; moves: number; tickets: number }>();

  for (const log of logs) {
    totalsByAction[log.action] = (totalsByAction[log.action] ?? 0) + 1;

    const dt = typeof log.createdAt === 'string' ? new Date(log.createdAt) : log.createdAt;
    const iso = dt.toISOString();
    const dayKey = iso.slice(0, 10);

    const existing = modMap.get(log.moderatorId) ?? {
      moderatorId: log.moderatorId,
      moderatorTag: log.moderatorTag,
      total: 0,
      byAction: {},
      ticketsClosed: 0,
      movesCount: 0,
      lastActionAt: iso,
    };

    existing.total += 1;
    existing.byAction[log.action] = (existing.byAction[log.action] ?? 0) + 1;
    if (log.action === 'TICKET_CLOSE') existing.ticketsClosed += 1;
    if (log.action === 'VOICE_MOVE' || log.action === 'MESSAGE_MOVE') existing.movesCount += 1;
    if (iso > existing.lastActionAt) existing.lastActionAt = iso;
    modMap.set(log.moderatorId, existing);

    const day = dayMap.get(dayKey) ?? { date: dayKey, total: 0, sanctions: 0, moves: 0, tickets: 0 };
    day.total += 1;
    if (['BAN', 'KICK', 'TIMEOUT', 'WARN', 'AUTOMOD'].includes(log.action)) day.sanctions += 1;
    if (['VOICE_MOVE', 'MESSAGE_MOVE'].includes(log.action)) day.moves += 1;
    if (log.action === 'TICKET_CLOSE') day.tickets += 1;
    dayMap.set(dayKey, day);
  }

  const moderators = [...modMap.values()].sort((a, b) => b.total - a.total);
  const dailySeries = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date));

  return { moderators, totalsByAction, dailySeries };
}
