import { describe, expect, test } from '@jest/globals';
import { lineupCoverage } from '../lib/nhl-data/lineup-coverage';

// What the status route says of the lineups input: the coverage of the workbook the file route serves (buildLineups:
// the position snapshot first, NHL.com's preview rows only when the snapshot has no lines).
const lines = { source: 'gamedaytweets', players: {
  a: { id: 1, name: 'Artemi Panarin', pos: 'LW', line: 1 }, b: { id: 2, name: 'Vincent Trocheck', pos: 'C', line: 1 }, c: { id: 3, name: 'Mika Zibanejad', pos: 'RW', line: 1 },
  d: { id: 4, name: 'Adam Fox', pos: 'D', line: 1 }, e: { id: 5, name: 'Vladislav Gavrikov', pos: 'D', line: 1 },
} };
const bare = { source: 'roster', players: { a: { id: 9, name: 'No Line', pos: 'C', line: null } } };
const game = (away, home, a = lines, h = lines) => ({ away, home, teams: { [away]: a, [home]: h } });
const preview = (n, of) => ({ fetchedAt: '2026-11-30T14:00:00Z', games: Array.from({ length: of }, (_, i) => ({ gameId: i, rows: i < n ? ['Rangers projected lineup'] : [] })) });

describe('lineup coverage for the status route', () => {
  test('the snapshot has lines for every team while NHL.com has previews for one game of two: complete', () => {
    const snap = { updatedAt: '2026-11-30T16:30:00Z', games: { 1: game('NYR', 'FLA'), 2: game('BOS', 'DET') } };
    expect(lineupCoverage(snap, preview(1, 2))).toEqual({ games: 2, of: 2, complete: true, fetchedAt: '2026-11-30T16:30:00Z' });
  });
  test('a snapshot game with one team still on the bare roster is not covered: the workbook would drop that team', () => {
    const snap = { updatedAt: '2026-11-30T16:30:00Z', games: { 1: game('NYR', 'FLA'), 2: game('BOS', 'DET', lines, bare) } };
    expect(lineupCoverage(snap, preview(2, 2))).toEqual({ games: 1, of: 2, complete: false, fetchedAt: '2026-11-30T16:30:00Z' });
  });
  test('a game the previews list and the snapshot lacks counts against it', () => {
    const snap = { updatedAt: 'x', games: { 1: game('NYR', 'FLA') } };
    expect(lineupCoverage(snap, preview(2, 2))).toMatchObject({ games: 1, of: 2, complete: false });
  });
  test('no snapshot, or one without a line: the preview rows, as the workbook falls back to them', () => {
    expect(lineupCoverage(null, preview(1, 2))).toEqual({ games: 1, of: 2, complete: false, fetchedAt: '2026-11-30T14:00:00Z' });
    expect(lineupCoverage({ games: { 1: game('NYR', 'FLA', bare, bare) } }, preview(2, 2))).toEqual({ games: 2, of: 2, complete: true, fetchedAt: '2026-11-30T14:00:00Z' });
  });
  test('nothing anywhere: no slot', () => {
    expect(lineupCoverage(null, null)).toBeNull();
    expect(lineupCoverage({ games: {} }, preview(0, 2))).toBeNull();
  });
});
