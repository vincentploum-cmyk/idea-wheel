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
