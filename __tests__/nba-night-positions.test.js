import { describe, expect, test } from '@jest/globals';
import { nightPositions, nightBook } from '../lib/nba/night-positions';
import { vsPositionRows, positionBook } from '../lib/nba/vs-position';

// Each night's positions (Vincent, 2026-12-14: "store nightly positions"): the night's own word, not one position a season.
const player = (name, team, o = {}) => ({ name, team, pos: 'G', played: true, starter: false, min: 20, ast: 2, ...o });
const game = (o = {}) => ({
  id: 'g1', away: 'TOR', home: 'CHA', final: true, awayScore: 110, homeScore: 104,
  players: [
    player('Immanuel Quickley', 'TOR', { starter: true, min: 34, ast: 8 }),
    player('Gradey Dick', 'TOR', { starter: true, min: 30 }),
    player('Ja’Kobe Walter', 'TOR', { min: 18 }),
    player('Jamal Shead', 'TOR', { min: 14 }),
    player('Unknown Rookie', 'TOR', { pos: 'F', min: 6 }),
    player('Did Not Play', 'TOR', { played: false, min: 0 }),
    player('LaMelo Ball', 'CHA', { starter: true, min: 33 }),
  ],
  ...o,
});
const pull = {
  at: '2026-12-12T23:40:00Z',
  data: {
    players: [{ key: 'jamal shead', pos: 'G' }, { key: 'gradey dick', pos: 'SG' }, { key: 'lamelo ball', pos: 'PG' }],
    depth: { TOR: { PG: [{ key: 'immanuel quickley', depth: 1 }, { key: 'jakobe walter', depth: 3 }], SG: [{ key: 'gradey dick', depth: 1 }, { key: 'jakobe walter', depth: 2 }] } },
  },
};
const lineups = { fetchedAt: '2026-12-12T23:50:00Z', teams: { TOR: { status: 'confirmed', starters: [{ pos: 'PG', name: 'Immanuel Quickley' }, { pos: 'SF', name: 'Gradey Dick' }, { pos: 'SG', name: 'Scottie Barnes' }] } } };

describe('the night’s positions', () => {
  test('RotoWire’s five for a starter, then the night’s depth chart, the roster position, ESPN’s group', () => {
    const night = nightPositions({ date: '2026-12-12', results: [game()], pull, lineups });
    const p = night.players;
    expect(p['immanuel quickley']).toMatchObject({ pos: 'PG', from: 'lineup', starter: true, slot: 'PG', depth: 1 });
    expect(p['gradey dick']).toMatchObject({ pos: 'SF', from: 'lineup', slot: 'SG', lineupPos: 'SF' });   // the night's five over the chart
    expect(p['jakobe walter']).toMatchObject({ pos: 'SG', from: 'depth', depth: 2 });                    // the lowest depth he holds
    expect(p['jamal shead']).toMatchObject({ pos: 'SG', from: 'roster' });                                // G → SG
    expect(p['unknown rookie']).toMatchObject({ pos: 'F', from: 'espn' });
    expect(p['lamelo ball']).toMatchObject({ pos: 'PG', from: 'roster' });                                // CHA: no five, no chart
    expect(p['did not play']).toBeUndefined();
    expect(night.counts).toEqual({ players: 6, lineup: 2, depth: 1, roster: 2, espn: 1, none: 0 });
    expect(night.teams.TOR).toMatchObject({ started: ['immanuel quickley', 'gradey dick'], missed: [], sameFive: null });
    expect(night.teams.CHA.lineup).toBeNull();
    expect(night.pullAt).toBe(pull.at);
    expect(night.lineupsAt).toBe(lineups.fetchedAt);
  });
  test('a starter RotoWire did not name is placed by the chart, and the team says the five missed him', () => {
    const g = game();
    g.players.find((x) => x.name === 'Ja’Kobe Walter').starter = true;
    const night = nightPositions({ date: '2026-12-12', results: [g], pull, lineups });
    expect(night.players['jakobe walter']).toMatchObject({ pos: 'SG', from: 'depth', starter: true });
    expect(night.teams.TOR.missed).toEqual(['jakobe walter']);
  });
  test('nothing until every game of the night is final', () => {
    expect(nightPositions({ date: '2026-12-12', results: [game({ final: false })], pull, lineups })).toBeNull();
    expect(nightPositions({ date: '2026-12-12', results: [], pull, lineups })).toBeNull();
  });
  test('the card’s rows read the night’s position before the season’s book', () => {
    const night = nightPositions({ date: '2026-12-12', results: [game()], pull, lineups });
    const results = [{ date: '2026-12-12', ...game() }];
    const book = positionBook([{ data: { players: [{ key: 'gradey dick', pos: 'SG' }, { key: 'unknown rookie', pos: 'PF' }] } }]);
    const rows = vsPositionRows(results, { opp: 'CHA', through: '2026-12-14', book, nights: { '2026-12-12': nightBook(night) } });
    expect(rows.find((r) => r.key === 'gradey dick')).toMatchObject({ pos: 'SF', posFrom: 'lineup', night: true });
    // The night fell back to ESPN's group, another pull knows him: the book.
    expect(rows.find((r) => r.key === 'unknown rookie')).toMatchObject({ pos: 'PF', posFrom: 'propfinder', night: false });
    // Without the night's file the season's book places them as before.
    expect(vsPositionRows(results, { opp: 'CHA', through: '2026-12-14', book }).find((r) => r.key === 'gradey dick')).toMatchObject({ pos: 'SG', posFrom: 'propfinder', night: false });
  });
});
