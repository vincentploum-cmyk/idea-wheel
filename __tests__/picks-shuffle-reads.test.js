import { describe, expect, test } from '@jest/globals';
import { makeShuffle } from '../lib/picks/shuffle';
import { applyLineupOuts } from '../lib/picks/injuries';
import { buildBoard, shuffleOf, nbaBoard, COCKTAIL, SHUFFLE_MARKETS } from '../lib/nba/picks';

const logs = Array.from({ length: 20 }, (_, i) => ({ date: `2026-01-${String(10 + i).padStart(2, '0')}`, season: 2026, type: 'REG', opp: 'NY', min: 34, starter: 1, pts: 20 + (i % 5) * 3, reb: 8, ast: 5, tpm: 2, pra: 33 + (i % 5) * 3, stl: 1, blk: 0 }));
const prop = { market: 'pts', line: 25.5, odds: -110, underOdds: -110, books: 3, isMain: true };
const games = [{ id: 'g1', date: '2026-10-21T23:30Z', away: 'BOS', home: 'NY', final: false, state: 'pre' }];
const player = (id, name, pos, more = {}) => ({ id, name, key: name.toLowerCase(), team: 'BOS', pos, games: logs, props: [], ...more });

describe('the shuffle row’s matchup and where it is from', () => {
  // NY is soft to small forwards (26 against a league of 22) and stingy in all positions (104 against 114).
  const defense = {
    teams: { NY: { SF: { gp: 60, pts: 26, reb: 6 } }, BOS: { SF: { gp: 60, pts: 20, reb: 7 } } }, ranks: { NY: { SF: { pts: 1, reb: 2 } }, BOS: { SF: { pts: 2, reb: 1 } } }, count: 2, league: { SF: { pts: 22, reb: 6.5 } }, windows: {},
    totals: { NY: { gp: 60, against: { pts: 104 }, for: { pts: 110 } }, BOS: { gp: 60, against: { pts: 114 }, for: { pts: 116 } } }, leagueFor: { pts: 114 },
  };
  const pf = { at: '2026-10-20T14:00:00Z', data: { players: [player('p1', 'Jaylen Brown', 'SF', { props: [prop] })], defense } };
  test('the recipe’s factor rides with its own provenance, not the position cell’s', () => {
    const board = buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf, results: {} });
    const range = board.games[0].sides.BOS.players[0].ranges.pts;
    expect(range.matchupFrom).toMatchObject({ from: 'team' });
    const row = shuffleOf({ market: 'pts', board, pf, season: 2026 }).players[0];
    expect(row.matchup).toBe(range.matchup);
    expect(row.matchupFrom).toEqual(range.matchupFrom);
  });
});

describe('the shuffle reads RotoWire’s lineup outs as the board does', () => {
  const five = ['Jaylen Brown', 'Derrick White', 'Payton Pritchard', 'Sam Hauser', 'Neemias Queta'];
  const pf = { at: '2026-10-20T14:00:00Z', data: { players: [
    ...five.map((n, i) => player(`p${i}`, n, 'SF', i === 0 ? { props: [prop] } : {})),
    player('p9', 'Jayson Tatum', 'SF'),
  ], defense: null } };
  const lineups = { teams: { BOS: { status: 'confirmed', starters: five, mayNotPlay: [{ name: 'Jayson Tatum', status: 'OUT' }] } } };
  const board = { ...buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf, results: {}, lineups }), lineups };
  const site = nbaBoard();
  const args = { market: 'pts', board, pf, season: 2026 };
  test('the pull is read through the board’s lineups before the box scores', () => {
    expect(COCKTAIL.lineupOuts).toBe(true);
    expect(board.games[0].sides.BOS.players.find((p) => p.key === 'jayson tatum').health).toBe('Out');
    const seen = [];
    const spy = { ...site, applyLineupOuts: (p, l, o) => { seen.push([l, o]); return applyLineupOuts(p, l, o); }, applyBoxScores: (p, ...rest) => { seen.push(p.data.players.find((x) => x.key === 'jayson tatum').injury); return site.applyBoxScores(p, ...rest); } };
    const sh = makeShuffle({ board: spy, markets: SHUFFLE_MARKETS }).shuffleOf(args);
    expect(seen).toEqual([[lineups, { season: 2026 }], 'Out']);
    expect(sh.players.map((p) => p.player)).not.toContain('Jayson Tatum');
    expect(sh.players.map((p) => p.player)).toContain('Jaylen Brown');
  });
  test('not without the cocktail’s lineupOuts, nor without the function', () => {
    let calls = 0;
    const count = (p) => { calls++; return p; };
    makeShuffle({ board: { ...site, COCKTAIL: { ...site.COCKTAIL, lineupOuts: false }, applyLineupOuts: count }, markets: SHUFFLE_MARKETS }).shuffleOf(args);
    expect(calls).toBe(0);
    expect(makeShuffle({ board: { ...site, applyLineupOuts: undefined }, markets: SHUFFLE_MARKETS }).shuffleOf(args).players.length).toBeGreaterThan(0);
  });
});
