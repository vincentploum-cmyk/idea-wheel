import { goalieCardRead } from '@/lib/nhl-data/goalie-card';

const row = (date, team, opp, sa, ga, extra = {}) => ({ date, gameId: date, playerId: 1, name: 'Ilya Sorokin', team, opp, venue: 'H', toi: 60, sa, ga, sv: sa - ga, starter: 1, decision: 'W', ...extra });

describe('goalieCardRead', () => {
  const rows = [
    row('2026-11-01', 'NYI', 'ANA', 30, 2), row('2026-11-05', 'NYI', 'BOS', 20, 1),
    row('2026-11-09', 'NYI', 'ANA', 25, 5), row('2026-11-12', 'NYI', 'TOR', 28, 3),
    row('2026-11-14', 'NYI', 'BOS', 0, 0, { toi: 0, sa: 0, sv: 0 }),
    { ...row('2026-11-02', 'NJD', 'ANA', 40, 4), playerId: 2, name: 'Other Guy' },
  ];
  test('recent games newest first, unplayed rows dropped, totals add up', () => {
    const r = goalieCardRead(rows, { id: 1, vs: 'ANA' });
    expect(r.recent.map((g) => g.date)).toEqual(['2026-11-12', '2026-11-09', '2026-11-05', '2026-11-01']);
    expect(r.l5.games).toBe(4);
    expect(r.l5.svPerGame).toBe(23);
  });
  test('head to head is his games against the rink team', () => {
    const r = goalieCardRead(rows, { id: 1, vs: 'ANA' });
    expect(r.h2h.map((g) => g.date)).toEqual(['2026-11-09', '2026-11-01']);
    expect(r.h2hTotals).toMatchObject({ games: 2, sa: 55, sv: 48, ga: 7, svPerGame: 24 });
    expect(r.h2hTotals.pct).toBeCloseTo(48 / 55, 3);
  });
  test('by name when there is no id; unknown goalie is not found', () => {
    expect(goalieCardRead(rows, { name: 'ilya sorokin', team: 'NYI' }).found).toBe(true);
    expect(goalieCardRead(rows, { id: 99 }).found).toBe(false);
  });
});
