import { describe, expect, it } from 'vitest';
import { aggregateModeratorStats } from './stats.js';

describe('Agrégation des statistiques modérateurs', () => {
  it('classe les modérateurs et regroupe les actions correctement', () => {
    const res = aggregateModeratorStats([
      { id: '1', action: 'BAN', moderatorId: 'm1', moderatorTag: 'Alice', createdAt: '2026-12-19T10:00:00.000Z' },
      { id: '2', action: 'VOICE_MOVE', moderatorId: 'm1', moderatorTag: 'Alice', createdAt: '2026-12-19T11:00:00.000Z' },
      { id: '3', action: 'MESSAGE_MOVE', moderatorId: 'm1', moderatorTag: 'Alice', createdAt: '2026-12-19T12:00:00.000Z' },
      { id: '4', action: 'TICKET_CLOSE', moderatorId: 'm2', moderatorTag: 'Bob', createdAt: '2026-12-18T09:00:00.000Z' },
    ]);

    expect(res.moderators[0].moderatorTag).toBe('Alice');
    expect(res.moderators[0].total).toBe(3);
    expect(res.moderators[0].movesCount).toBe(2);
    expect(res.moderators[1].moderatorTag).toBe('Bob');
    expect(res.moderators[1].ticketsClosed).toBe(1);
    expect(res.totalsByAction.BAN).toBe(1);
    expect(res.dailySeries.length).toBe(2);
  });
});
