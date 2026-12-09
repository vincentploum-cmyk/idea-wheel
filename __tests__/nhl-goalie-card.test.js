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

describe('goalieProjection', () => {
  const { goalieProjection } = require('@/lib/nhl-data/goalie-card');
  const { savesRow, savesChance } = require('@/lib/nhl-data/goalies-pure');
  const sorokin = { id: 1, name: 'Ilya Sorokin', starts: 20, gp: 20, pct: 0.91, svPct: 0.908 };
  const backup = { id: 7, name: 'Back Up', starts: 4, gp: 5, pct: 0.89, svPct: 0.897 };
  const row = savesRow({ team: 'NYI', opp: 'ANA', venue: 'H', starter: { goalie: sorokin, reason: 'most starts' }, shots: 30, shotsFrom: 'the shots read', prop: { line: 26.5, odds: -115, book: 'FanDuel' } });
  const picks = { games: [{ saves: [row] }] };
  const book = { teams: { NYI: { goalies: [sorokin, backup] } } };

  test('the board\'s own row for its likely starter: the projection, the ladder and the strip', () => {
    const p = goalieProjection({ picks, book, id: 1, team: 'NYI' });
    expect(p.saves).toBe(row.lam);
    expect(p.saves).toBeCloseTo(30 * 0.97 * 0.908, 1);
    expect(p).toMatchObject({ boardStarter: true, line: 26.5, venue: 'H', opp: 'ANA', shots: 30 });
    expect(p.ladder[26.5]).toBe(savesChance(row.lam, 27));
    expect(p.rows.map((r) => r.label)).toEqual(['20+ SV', '25+ SV', '30+ SV', '35+ SV', 'o26.5 SV']);
    expect(p.rows[1]).toMatchObject({ market: 'saves', line: 24.5, p: row.p25 });
  });
  test('another goalie named on the rink reads the same shots with his own save %', () => {
    const p = goalieProjection({ picks, book, id: 7, team: 'NYI', prop: null });
    expect(p.boardStarter).toBe(false);
    expect(p.likely).toBe('Ilya Sorokin');
    expect(p.saves).toBeCloseTo(30 * 0.97 * 0.897, 1);
    expect(p.line).toBeNull();
    expect(p.rows.map((r) => r.label)).toEqual(['20+ SV', '25+ SV', '30+ SV', '35+ SV', '40+ SV']);
  });
  test('no game on the board, or a goalie the book does not know: no projection', () => {
    expect(goalieProjection({ picks, book, id: 1, team: 'BOS' })).toBeNull();
    expect(goalieProjection({ picks, book, id: 99, team: 'NYI' })).toBeNull();
  });
  test('the read carries every game and the card\'s splits', () => {
    const rows = [row2('2026-11-01', 'H', 30, 2), row2('2026-11-05', 'A', 20, 1), row2('2026-03-05', 'A', 40, 4)];
    const r = goalieCardRead(rows, { id: 1, vs: 'ANA' });
    expect(r.games).toHaveLength(3);
    expect(r.splits.season.games).toBe(2);
    expect(r.splits.home).toMatchObject({ games: 1, sv: 28 });
    expect(r.splits.away.games).toBe(2);
  });
});
const row2 = (date, venue, sa, ga) => ({ date, gameId: date, playerId: 1, name: 'Ilya Sorokin', team: 'NYI', opp: 'ANA', venue, toi: 60, sa, ga, sv: sa - ga, starter: 1 });
