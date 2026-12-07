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
  test('the windows, the venue and the head-to-head still cross the seasons', () => {
    expect(graphGames(p, 'l5', 'H').length).toBe(5);
    expect(graphGames(p, 'tonight', 'A').map((x) => x.date)).toEqual(['2026-04-10', '2026-10-10']);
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
  const { expectedToiRead, expectedToiAt } = require('@/lib/nhl-data/expected-toi');
  test('the line\'s fit on his own minutes: constant + 0.345 · last 5 + 0.442 · season', () => {
    const read = expectedToiRead({ l5: 21.2, season: 18.4 });
    expect(read.byLine.F1).toBeCloseTo(4.05 + 0.345 * 21.2 + 0.442 * 18.4, 1);
    expect(read.byLine.F3).toBeLessThan(read.byLine.F1);
    expect(read.pp).toBeNull();
    expect(expectedToiAt(read, 'C', 1)).toEqual({ toi: read.byLine.F1, key: 'F1' });
    expect(expectedToiAt(read, 'D', 4).key).toBe('D3');
  });
  test('a first-unit skater gets 0.39 minutes per power play over the team\'s usual; the second unit none', () => {
    const base = expectedToiRead({ l5: 20, season: 20 }).byLine.F1;
    const one = expectedToiRead({ l5: 20, season: 20, unit: 1, ppFor: { expected: 4.2, usual: 3.2 } });
    expect(one.byLine.F1).toBeCloseTo(base + 0.39, 2);
    expect(one.pp).toEqual({ unit: 1, expected: 4.2, usual: 3.2, minutes: 0.39 });
    expect(expectedToiRead({ l5: 20, season: 20, unit: 2, ppFor: { expected: 4.2, usual: 3.2 } }).byLine.F1).toBe(base);
    expect(expectedToiRead({ l5: 20, season: 20, unit: 1, ppFor: null }).byLine.F1).toBe(base);
  });
  test('no minutes on record, or no line tonight, is no figure', () => {
    expect(expectedToiRead({ l5: null, season: null })).toBeNull();
    expect(expectedToiAt(expectedToiRead({ l5: 15, season: null }), 'LW', null)).toBeNull();
    expect(expectedToiAt(null, 'LW', 1)).toBeNull();
  });
});
