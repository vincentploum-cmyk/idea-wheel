import { describe, expect, test } from '@jest/globals';
import { cardRequest, tonightOf, graphGames } from '@/components/nhl/PlayerCard';

describe('NHL player card: what the host keeps of an open()', () => {
  test('keeps the opener\'s slot and the panel\'s date (the card reads req.pos, req.line, req.date)', () => {
    expect(cardRequest({ id: 8482475, opp: 'BUF', venue: 'A', pos: 'LW', line: 2, date: '2026-11-28', extra: 1 }))
      .toEqual({ id: 8482475, opp: 'BUF', venue: 'A', pos: 'LW', line: 2, date: '2026-11-28' });
  });
  test('an opener that knows only the player sends nulls', () => {
    expect(cardRequest({ id: 7 })).toEqual({ id: 7, opp: null, venue: null, pos: null, line: null, date: null });
  });
});

describe('NHL player card: the night\'s lineup slot', () => {
  const snapRw3 = { pos: 'RW', line: 3, date: '2026-11-28', source: 'lineup', inLineup: true };
  test('the opener\'s slot wins when it carries a line (the rink chip; Chinakhov, 2026-10-31)', () => {
    expect(tonightOf({ pos: 'LW', line: 2, date: '2026-11-28' }, snapRw3)).toMatchObject({ pos: 'LW', line: 2, date: '2026-11-28', source: null, inLineup: true });
    // The same slot as the snapshot keeps the snapshot's source.
    expect(tonightOf({ pos: 'RW', line: 3 }, snapRw3)).toMatchObject({ pos: 'RW', line: 3, source: 'lineup' });
  });
  test('an opener with no slot reads the snapshot', () => {
    expect(tonightOf({}, snapRw3)).toBe(snapRw3);
  });
  test('a bare position does not hide that the lineup leaves him out', () => {
    const out = { pos: 'RW', line: null, date: '2026-11-30', source: 'lineup', inLineup: false };
    expect(tonightOf({ pos: 'RW', line: null }, out)).toBe(out);
  });
  test('the opener\'s bare position stands in when the snapshot has nothing; nothing at all is null', () => {
    expect(tonightOf({ pos: 'C', line: null, date: '2026-11-30' }, null)).toMatchObject({ pos: 'C', line: null, date: '2026-11-30', inLineup: true });
    expect(tonightOf({}, null)).toBeNull();
  });
});

describe('NHL player card: the games a split draws', () => {
  const g = (date, venue = 'H') => ({ date, venue, sog: 2 });
  const p = { games: [g('2026-03-30'), g('2026-04-10', 'A'), g('2026-10-08'), g('2026-10-10', 'A'), g('2026-11-28')], h2hGames: [g('2026-04-10', 'A')], last: g('2026-11-28') };
  test('the season tile draws the season of his last game, not last season\'s games under its label', () => {
    expect(graphGames(p, 'season', 'H').map((x) => x.date)).toEqual(['2026-10-08', '2026-10-10', '2026-11-28']);
  });
  test('the windows and the head-to-head still cross the seasons; the venue tile is this season (2026-12-25)', () => {
    expect(graphGames(p, 'l5', 'H').length).toBe(5);
    expect(graphGames(p, 'tonight', 'A').map((x) => x.date)).toEqual(['2026-10-10']);
    expect(graphGames(p, 'h2h', 'A')).toBe(p.h2hGames);
    expect(graphGames(null, 'season', 'H')).toEqual([]);
  });
});

describe('NHL player card: tonight\'s chances and prices', () => {
  const { playerOdds, readFor } = require('@/lib/nhl-data/player-odds');
  const read = { id: 8480, p3: 0.48, p4: 0.24, p5: 0.1, p1g: 0.31, p2g: 0.05, calibrated: 'isotonic', source: 'run' };
  const prop = {
    sog: { line: 2.5, lines: [{ line: 2.5, odds: 108, book: 'FanDuel' }, { line: 3.5, odds: 265, book: 'Fanatics' }, { line: 4.5, odds: null, book: null }] },
    goal: { line: 0.5, lines: [{ line: 0.5, odds: 190, book: 'FanDuel' }, { line: 1.5, odds: 1296, book: 'FanDuel' }] },
  };
  test('the five heights carry the board\'s chance and the book\'s price on the same line', () => {
    const o = playerOdds(read, prop);
    expect(o.rows.map((r) => [r.key, r.line, r.p, r.odds, r.book])).toEqual([
      ['g1', 0.5, 0.31, 190, 'FanDuel'], ['g2', 1.5, 0.05, 1296, 'FanDuel'],
      ['s3', 2.5, 0.48, 108, 'FanDuel'], ['s4', 3.5, 0.24, 265, 'Fanatics'], ['s5', 4.5, 0.1, null, null],
    ]);
    // +108 implies 48.1%: the 48% read is no edge; +190 implies 34.5%.
    expect(o.rows[2]).toMatchObject({ implied: 0.481, edge: -0.001 });
    expect(o.rows[4].edge).toBeNull();
    // The least price each chance is worth: 31% → +223, 48% → +108.
    expect(o.rows.map((r) => r.fair)).toEqual(['+223', '+1900', '+108', '+317', '+900']);
    expect(o.calibrated).toBe('isotonic');
  });
  test('a price without a read, a read without a price, and neither', () => {
    expect(playerOdds(null, prop).rows[0]).toMatchObject({ p: null, odds: 190, edge: null });
    expect(playerOdds(read, null).rows[0]).toMatchObject({ p: 0.31, odds: null, book: null });
    expect(playerOdds(null, null)).toBeNull();
    expect(playerOdds({}, { sog: null, goal: null })).toBeNull();
  });
  test('the read is found by the NHL id before the model\'s key', () => {
    const reads = { 'COL|a': { id: 1, p3: 0.4 }, 'COL|b': { id: 2, p3: 0.5 } };
    expect(readFor(reads, { id: 2, key: 'COL|a' }).p3).toBe(0.5);
    expect(readFor(reads, { id: 9, key: 'COL|a' }).p3).toBe(0.4);
    expect(readFor(null, { id: 1, key: 'x' })).toBeNull();
  });
});

describe('NHL player card: expected minutes tonight', () => {
  const { expectedToiRead, expectedToiAt, expectedToiText, openMinutes, pastUnits, gamesBefore } = require('@/lib/nhl-data/expected-toi');
  const games = (n, toi, line) => Array.from({ length: n }, () => ({ toi, line }));
  test('a steady skater on his usual line reads near his own minutes; a line up or down moves it', () => {
    const read = expectedToiRead({ games: games(20, 16.5, 2) });
    expect(Math.abs(read.byLine.F2 - 16.5)).toBeLessThan(0.6);
    expect(read.byLine.F1).toBeGreaterThan(read.byLine.F2 + 0.4);
    expect(read.byLine.F3).toBeLessThan(read.byLine.F2 - 0.4);
    expect(expectedToiAt(read, 'C', 1)).toEqual({ toi: read.byLine.F1, key: 'F1' });
    expect(expectedToiAt(read, 'D', 4).key).toBe('D3');
  });
  test('a new power-play unit is worth about a minute; the same unit, or none posted, nothing', () => {
    const at = (x) => expectedToiRead({ games: games(20, 16.5, 2), ...x }).byLine.F2;
    const base = at({});
    expect(at({ unit: 1, ppKnown: true, units: [0, 0, 0] })).toBeCloseTo(base + 1.05, 1);
    expect(at({ unit: null, ppKnown: true, units: [1, 1] })).toBeCloseTo(base - 1.05, 1);
    expect(at({ unit: 1, ppKnown: true, units: [1, 1, 1] })).toBe(base);
    expect(at({ unit: null, ppKnown: false, units: [1, 1] })).toBe(base);
    expect(at({ unit: 1, ppFor: { expected: 4.2, usual: 3.2 } })).toBeCloseTo(base + 0.39, 2);
  });
  test('missing regulars leave minutes open; a lineup not posted whole reads 0', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ date: '2026-11-01', playerId: i, name: `Skater ${i}`, team: 'BUF', toi: 15 }));
    const fwd = (n) => Array.from({ length: n }, (_, i) => ({ id: i < 10 ? i : 100 + i, name: i < 10 ? `Skater ${i}` : `Callup ${i}`, pos: 'C', line: Math.floor(i / 3) + 1 }));
    const def = Array.from({ length: 6 }, (_, i) => ({ id: 200 + i, name: `Back ${i}`, pos: 'D', line: Math.floor(i / 2) + 1 }));
    for (const p of def) rows.push({ date: '2026-11-01', playerId: p.id, name: p.name, team: 'BUF', toi: 20 });
    const side = (n) => ({ players: Object.fromEntries([...fwd(n), ...def, { id: 300, name: 'Goalie', pos: 'G', line: 1 }].map((p) => [p.name, p])) });
    expect(openMinutes(side(12), rows, 'BUF', '2026-11-05')).toEqual({ F: 8, D: 0 });   // 10 regulars at 15 and two call-ups at 11
    expect(openMinutes(side(14), rows, 'BUF', '2026-11-05')).toEqual({ F: 8, D: 0 });   // the extras on a fifth line do not dress
    expect(openMinutes(side(9), rows, 'BUF', '2026-11-05')).toEqual({ F: 0, D: 0 });
    const read = expectedToiRead({ games: games(20, 16.5, 2), open: { F: 8, D: 0 } });
    expect(read.parts.F2.short).toBeCloseTo(0.46, 2);
    expect(expectedToiText(read, expectedToiAt(read, 'LW', 2))).toContain('+0.5 regulars out');
  });
  test('his past units come from the reads that name his team’s, and only this season’s games before the date count', () => {
    const read = { teams: { BUF: { pp1: [{ name: 'A One' }], pp2: [{ name: 'B Two' }] } } };
    expect(pastUnits([{ read, team: 'BUF' }, { read, team: 'TOR' }, { read: null, team: 'BUF' }], 'B Two')).toEqual([2]);
    expect(gamesBefore([{ date: '2026-12-21', toi: 9 }, { date: '2026-11-02', toi: 8 }, { date: '2026-10-05', toi: 7 }, { date: '2026-03-01', toi: 6 }], '2026-12-21').map((g) => g.toi)).toEqual([7, 8]);
  });
  test('no game this season, or no line tonight, gives none', () => {
    expect(expectedToiRead({ games: [] })).toBeNull();
    expect(expectedToiAt(expectedToiRead({ games: games(3, 15, 2) }), 'LW', null)).toBeNull();
    expect(expectedToiAt(null, 'LW', 1)).toBeNull();
    expect(expectedToiText(null, null)).toContain('needs his line');
  });
});
