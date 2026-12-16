import { describe, expect, test, jest } from '@jest/globals';

// His record at tonight's position (Vincent, 2026-12-16: "I need to see directly if a certain player performed well on that
// position, like how we indicate the edge in a green bar under a player if someone is out"): each game placed by its night's
// stored file, the "at SF edge" tag when the record at the spot beats the price by 10 points over 8 games or more and beats
// his record at his other spots; the card's "at SF" split draws those games.
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { positionRecord, withPositionEdges, tonightPos, POS_EDGE } = require('../lib/nba/position-edge');
const { nightsOfGames } = require('../lib/nba/night-positions');
const { splitGames, PosEdgeTag } = require('../components/nba/NbaPlayerCard');
const FIX = require('./fixtures/nba-merrill-nights.json');

// Twelve nights: nine at SF (7 over 9.5 points), three at SG (none over).
const DAYS = Array.from({ length: 12 }, (_, i) => `2026-11-${String(10 + i).padStart(2, '0')}`);
const PTS = [12, 14, 11, 8, 15, 10, 13, 7, 16, 6, 5, 9];
const SPOT = ['SF', 'SF', 'SF', 'SF', 'SF', 'SF', 'SF', 'SF', 'SF', 'SG', 'SG', 'SG'];
const games = DAYS.map((day, i) => ({ day, date: day, opp: 'BOS', type: 'REG', pts: PTS[i], reb: 3 })).reverse();
const files = Object.fromEntries(DAYS.map((day, i) => [day, { players: { wing: { team: 'CLE', gameId: `g${i}`, pos: SPOT[i], starter: SPOT[i] === 'SF' } }, teams: { CLE: { gameId: `g${i}` }, BOS: { gameId: `g${i}` } } }]));
const nights = nightsOfGames(games, files, ['wing']);

describe('the record at tonight’s position', () => {
  test('the flag holds: 7 of 9 at SF against a 50% price, 0 of 3 at his other spots', () => {
    const rec = positionRecord(games, nights, 'SF', { market: 'pts', line: 9.5, side: 'over', implied: 0.5 });
    expect(rec.at).toEqual({ hits: 7, n: 9, rate: 0.778 });
    expect(rec.other).toEqual({ hits: 0, n: 3, rate: 0 });
    expect(rec.edge).toEqual({ pos: 'SF', rate: 0.778, hits: 7, n: 9, implied: 0.5, gap: 0.278, other: rec.other });
  });
  test('no flag under the price’s gap, under 8 games, or without games elsewhere to beat', () => {
    expect(positionRecord(games, nights, 'SF', { market: 'pts', line: 9.5, side: 'over', implied: 0.7 }).edge).toBeNull();
    expect(positionRecord(games.slice(0, 6), nights, 'SF', { market: 'pts', line: 9.5, side: 'over', implied: 0.5 }).edge).toBeNull();
    const allSf = { ...nights }; for (const d of DAYS) allSf[d] = { pos: 'SF' };
    expect(positionRecord(games, allSf, 'SF', { market: 'pts', line: 9.5, side: 'over', implied: 0.4 }).edge).toBeNull();
    expect(POS_EDGE).toEqual({ gap: 0.1, n: 8, other: 3 });
  });
  test('Sam Merrill’s real nights: at SF he cleared 4.5 points 5 of 7, at his other spots 3 of 3, so no flag', () => {
    const real = nightsOfGames(FIX.games, FIX.nights, [FIX.key]);
    const rec = positionRecord(FIX.games, real, 'SF', { market: 'pts', line: 4.5, side: 'over', implied: 0.5 });
    expect([rec.at, rec.other]).toEqual([{ hits: 5, n: 7, rate: 0.714 }, { hits: 3, n: 3, rate: 1 }]);
    expect(rec.edge).toBeNull();
  });
  test('tonight’s position: the board’s spot, else the slot, else the roster position (G → SG)', () => {
    expect(tonightPos({ envPos: 'PF', slot: 'SF', pos: 'F' })).toBe('PF');
    expect(tonightPos({ slot: 'SF', pos: 'G' })).toBe('SF');
    expect(tonightPos({ pos: 'G' })).toBe('SG');
    expect(tonightPos({})).toBeNull();
  });
});

describe('on the board', () => {
  const board = { games: [{ id: 'g', away: 'CLE', home: 'BOS', sides: { CLE: { team: 'CLE', players: [
    { key: 'wing', player: 'Wing', envPos: 'SF', plays: [{ id: 'a', market: 'pts', line: 9.5, side: 'over', implied: 0.5 }, { id: 'b', market: 'reb', line: 2.5, side: 'over', implied: 0.6 }] },
    { key: 'nobody', player: 'Nobody', envPos: 'C', plays: [{ id: 'c', market: 'pts', line: 9.5, side: 'over', implied: 0.5 }] },
  ] } } }] };
  test('the flag rides on the play it holds for; the rest come back untouched', () => {
    const out = withPositionEdges(board, { logs: { wing: games }, files });
    const [wing, nobody] = out.games[0].sides.CLE.players;
    expect(wing.plays[0].posEdge).toMatchObject({ pos: 'SF', hits: 7, n: 9, gap: 0.278 });
    expect(wing.plays[1]).toBe(board.games[0].sides.CLE.players[0].plays[1]);   // 3 rebounds every night: no split
    expect(nobody).toBe(board.games[0].sides.CLE.players[1]);
    expect(board.games[0].sides.CLE.players[0].plays[0].posEdge).toBeUndefined();   // the built board is untouched
  });
  test('the Games table carries the widest flag of the stat; the tag says it', () => {
    const { tierRows } = require('@/components/nba/NbaGames');
    const out = withPositionEdges(board, { logs: { wing: games }, files });
    jest.spyOn(require('@/lib/picks/boards'), 'ladderBoard').mockReturnValue([{ team: 'CLE', key: 'wing', player: 'Wing', proj: 12 }]);
    const [row] = tierRows(out, null, 'pts');
    expect(row.posEdge).toMatchObject({ pos: 'SF', line: 9.5, side: 'over', rate: 0.778, implied: 0.5 });
    expect(tierRows(out, null, 'reb')[0].posEdge).toBeNull();
    const html = renderToStaticMarkup(React.createElement(PosEdgeTag, { e: row.posEdge }));
    expect(html).toContain('at SF edge o9.5 · 78% vs 50%');
    expect(html).toContain('At SF this season he cleared o9.5 in 7 of 9 games (78%); at his other spots 0 of 3 (0%)');
  });
});

describe('on the card', () => {
  test('the "at SF" split draws his games at tonight’s position, none before the nights land', () => {
    const ctx = { season: 2026, nights, pos: 'SF' };
    expect(splitGames(games, 'pos', ctx).map((g) => g.pts)).toEqual([16, 7, 13, 10, 15, 8, 11, 14, 12]);
    expect(splitGames(games, 'pos', { ...ctx, nights: null })).toEqual([]);
  });
});
