/**
 * @jest-environment node
 */
// The Mispriced tab (Vincent, 2026-12-13: "compare the price of the books with the projected %"): the NFL / NBA rows read off
// the board (lib/picks/mispriced.js), the NHL's off the picks' candidates (lib/nhl-data/mispriced-pure.js), the shared table.
import { describe, expect, test } from '@jest/globals';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Mispriced, { sortMispriced } from '../components/picks/Mispriced';
import { mispricedRows, mispricedView, mispricedGames, noVigOf, priceRow, MISPRICED } from '../lib/picks/mispriced';
import { mispricedPlays } from '../lib/nhl-data/mispriced-pure';

const NOW = Date.parse('2026-12-13T12:00:00Z');
const rung = (o) => ({ main: false, books: 3, ...o });
const player = (o) => ({ key: 'a', player: 'A Receiver', pos: 'WR', out: false, plays: [], ladders: {}, ...o });
const game = (o) => ({ id: 'g1', state: 'pre', final: false, date: '2026-12-14T18:00Z', sides: { AAA: { team: 'AAA', opp: 'BBB', venue: 'home', players: [] }, BBB: { team: 'BBB', opp: 'AAA', venue: 'away', players: [] } }, ...o });
const boardOf = (players, gameExtra = {}) => { const g = game(gameExtra); g.sides.AAA.players = players; return { games: [g] }; };

describe('noVigOf / priceRow', () => {
  test('the over’s share of both implied chances', () => {
    expect(noVigOf(-110, -110)).toBe(0.5);
    expect(noVigOf(-150, 120)).toBeCloseTo(0.569, 3);
    expect(noVigOf(-110, null)).toBeNull();
  });
  test('a row: implied, edge, EV; none outside the price limits', () => {
    const r = priceRow({ id: 'x' }, { p: 0.6, odds: 100 });
    expect(r).toMatchObject({ id: 'x', p: 0.6, odds: 100, implied: 0.5, edge: 0.1, ev: 0.2 });
    expect(priceRow({}, { p: 0.95, odds: -500 })).toBeNull();          // past -400
    expect(priceRow({}, { p: 0.05, odds: 3000 })).toBeNull();          // past +2400
    expect(priceRow({}, { p: null, odds: 100 })).toBeNull();
    expect(MISPRICED.maxImplied).toBe(0.8);
  });
});

describe('mispricedRows (NFL / NBA board)', () => {
  const pl = player({
    ladders: { rec_yds: [rung({ line: 45.5, odds: -110, underOdds: -110, main: true, p: 0.62 }), rung({ line: 65.5, odds: 200, p: 0.4 }), rung({ line: 25.5, odds: null, p: 0.9 })] },
    plays: [
      { market: 'rec_yds', label: 'Receiving yards', line: 45.5, side: 'over', p: 0.62, odds: -105, book: 'FanDuel', main: true },
      { market: 'anytime_td', label: 'Anytime TD', line: 0.5, side: 'yes', p: 0.3, odds: 300, book: 'DraftKings', main: true },
      { market: 'rec_long', label: 'Longest reception', line: 20.5, side: 'over', p: 0.7, odds: -900, steep: true, main: true },
    ],
  });
  const rows = mispricedRows(boardOf([pl]), { labelOf: (m) => m.toUpperCase(), now: NOW });
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));

  test('the main line both ways, the alt over, the touchdown; a steep play and an unpriced rung left out', () => {
    expect(Object.keys(byId).sort()).toEqual(['a|anytime_td|0.5|yes', 'a|rec_yds|45.5|over', 'a|rec_yds|45.5|under', 'a|rec_yds|65.5|over']);
  });
  test('the play prices the over and names its book; the ladder adds the no-vig chance', () => {
    expect(byId['a|rec_yds|45.5|over']).toMatchObject({ odds: -105, book: 'FanDuel', noVig: 0.5, books: 3, side: 'over', main: true, team: 'AAA', opp: 'BBB', start: '2026-12-14T18:00Z' });
    expect(byId['a|rec_yds|45.5|under']).toMatchObject({ p: 0.38, odds: -110, noVig: 0.5, label: 'REC_YDS' });
    expect(byId['a|rec_yds|65.5|over']).toMatchObject({ main: false, implied: 0.333, edge: 0.067 });
    expect(byId['a|anytime_td|0.5|yes']).toMatchObject({ label: 'Anytime TD', implied: 0.25, edge: 0.05, book: 'DraftKings' });
  });
  test('a skipped market is left off', () => {
    const skipped = mispricedRows(boardOf([pl]), { now: NOW, skip: new Set(['rec_yds']) });
    expect(skipped.map((r) => r.market)).toEqual(['anytime_td']);
  });
  test('the biggest edge first', () => {
    for (let i = 1; i < rows.length; i += 1) expect(rows[i - 1].edge).toBeGreaterThanOrEqual(rows[i].edge);
  });
  test('a started game, a final, an out player and a near-certain read are left out', () => {
    expect(mispricedRows(boardOf([pl], { state: 'in' }), { now: NOW })).toEqual([]);
    expect(mispricedRows(boardOf([pl], { final: true }), { now: NOW })).toEqual([]);
    expect(mispricedRows(boardOf([pl], { date: '2026-12-13T10:00Z' }), { now: NOW })).toEqual([]);
    expect(mispricedRows(boardOf([{ ...pl, out: true }]), { now: NOW })).toEqual([]);
    // The board's 0.6% on a back-up the book prices as the starter: no read, no row either way.
    const backup = player({ key: 'b', ladders: { rush_yds: [rung({ line: 26.5, odds: -106, underOdds: -120, main: true, p: 0.006 })] } });
    expect(mispricedRows(boardOf([backup]), { now: NOW })).toEqual([]);
  });
  test('the view: over the price by the minimum, a side, a market, main lines unless alts', () => {
    expect(mispricedView(rows).map((r) => r.id).sort()).toEqual(['a|anytime_td|0.5|yes', 'a|rec_yds|45.5|over']);
    expect(mispricedView(rows, { alts: true }).map((r) => r.id)).toContain('a|rec_yds|65.5|over');
    expect(mispricedView(rows, { minEdge: 0.06 }).map((r) => r.id)).toEqual(['a|rec_yds|45.5|over']);
    expect(mispricedView(rows, { side: 'yes' }).map((r) => r.id)).toEqual(['a|anytime_td|0.5|yes']);
    expect(mispricedView(rows, { market: 'rec_yds', alts: true }).length).toBe(2);
  });
});

describe('mispricedPlays (NHL picks)', () => {
  const cand = (o) => ({ id: 1, name: 'A Skater', team: 'AAA', opp: 'BBB', venue: 'H', pos: 'C', gameId: 9, final: false, startTimeUTC: '2026-12-14T00:00:00Z', lamS: 3, lamG: 0.4, p2: 0.8, p3: 0.6, p4: 0.38, p1g: 0.33, ...o });
  const book = {
    sog: { line: 2.5, mark: 3, odds: -110, underOdds: -110, book: 'FanDuel', books: 5, lines: [
      { line: 2.5, odds: -110, underOdds: -110, book: 'FanDuel', books: 5, main: true },
      { line: 3.5, odds: 200, underOdds: null, book: 'Caesars', books: 3, main: false },
      { line: 0.5, odds: -4000, underOdds: null, book: 'DraftKings', books: 1, main: false },
    ] },
    goal: { odds: 250, p: 0.33, book: 'BetMGM', books: 6, dfs: false },
  };
  test('the shots rungs at his chance of each height, the goal at his 1+; over the price only', () => {
    const rows = mispricedPlays([cand({ book })], []);
    const ids = rows.map((r) => r.id).sort();
    expect(ids).toEqual(['1|goal|0.5|yes', '1|sog|2.5|over', '1|sog|3.5|over']);
    const at = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(at['1|sog|2.5|over']).toMatchObject({ p: 0.6, implied: 0.524, noVig: 0.5, main: true, book: 'FanDuel', label: 'Shots', team: 'AAA', game: 9 });
    expect(at['1|sog|3.5|over']).toMatchObject({ p: 0.38, implied: 0.333, main: false, book: 'Caesars' });
    expect(at['1|goal|0.5|yes']).toMatchObject({ p: 0.33, implied: 0.286, label: 'Anytime goal' });
    expect(rows[0].edge).toBeGreaterThanOrEqual(rows[rows.length - 1].edge);
  });
  test('the main line’s under when the board likes it', () => {
    const rows = mispricedPlays([cand({ p3: 0.4, book: { sog: { ...book.sog, lines: [book.sog.lines[0]] } } })], []);
    expect(rows.map((r) => r.id)).toEqual(['1|sog|2.5|under']);
    expect(rows[0]).toMatchObject({ p: 0.6, side: 'under', noVig: 0.5 });
  });
  test('a pick’em figure, a final and a game’s saves line', () => {
    expect(mispricedPlays([cand({ book: { sog: null, goal: { ...book.goal, dfs: true } } })], [])).toEqual([]);
    expect(mispricedPlays([cand({ book, final: true })], [])).toEqual([]);
    const saves = [{ id: 7, name: 'A Goalie', team: 'BBB', opp: 'AAA', venue: 'A', line: 24.5, pLine: 0.62, odds: -115, underOdds: -105, book: 'FanDuel', books: 4 }];
    const rows = mispricedPlays([], [{ id: 9, final: false, startTimeUTC: '2026-12-14T00:00:00Z', saves }]);
    expect(rows.map((r) => r.id)).toEqual(['7|saves|24.5|over']);
    expect(rows[0]).toMatchObject({ pos: 'G', label: 'Saves', p: 0.62, book: 'FanDuel' });
    expect(mispricedPlays([], [{ id: 9, final: true, saves }])).toEqual([]);
  });
});

describe('the Mispriced table', () => {
  test('sorts by any column, a row without the figure last', () => {
    const rows = [{ id: 'a', player: 'B', edge: 0.05, odds: 120, noVig: null }, { id: 'b', player: 'A', edge: 0.1, odds: -110, noVig: 0.5 }, { id: 'c', player: 'C', edge: 0.03, odds: 300, noVig: 0.4 }];
    expect(sortMispriced(rows).map((r) => r.id)).toEqual(['b', 'a', 'c']);
    expect(sortMispriced(rows, { key: 'odds', dir: 'desc' }).map((r) => r.id)).toEqual(['c', 'a', 'b']);
    expect(sortMispriced(rows, { key: 'player', dir: 'asc' }).map((r) => r.id)).toEqual(['b', 'a', 'c']);
    expect(sortMispriced(rows, { key: 'noVig', dir: 'asc' }).map((r) => r.id)).toEqual(['c', 'b', 'a']);
  });

  test('draws the rows over the 3-point default, the record and the legend', () => {
    const rows = [
      { id: 'x|1', key: 'x', player: 'Big Edge', team: 'AAA', opp: 'BBB', venue: 'H', pos: 'C', start: '2099-01-01T00:00:00Z', market: 'sog', label: 'Shots', line: 2.5, side: 'over', main: true, p: 0.6, odds: 100, implied: 0.5, noVig: 0.48, edge: 0.1, ev: 0.2, book: 'FanDuel' },
      { id: 'y|1', key: 'y', player: 'Small Edge', team: 'AAA', opp: 'BBB', venue: 'A', pos: 'D', start: '2099-01-01T00:00:00Z', market: 'sog', label: 'Shots', line: 1.5, side: 'over', main: true, p: 0.51, odds: 100, implied: 0.5, noVig: null, edge: 0.01, ev: 0.02, book: null },
      { id: 'z|1', key: 'z', player: 'Started', team: 'AAA', opp: 'BBB', venue: 'A', pos: 'D', start: '2000-01-01T00:00:00Z', market: 'sog', label: 'Shots', line: 1.5, side: 'over', main: true, p: 0.9, odds: 100, implied: 0.5, edge: 0.4, ev: 0.8 },
    ];
    const html = renderToStaticMarkup(React.createElement(Mispriced, { rows, record: 'Graded: a test record.', now: Date.parse('2026-12-13T12:00:00Z') }));
    expect(html).toContain('Big Edge');
    expect(html).not.toContain('Small Edge');
    expect(html).not.toContain('Started');
    expect(html).toContain('Graded: a test record.');
    expect(html).toContain('+10.0');
    expect(html).toContain('-150');   // ours, 60%, as odds under the chance
    expect(html).toContain('o2.5');
    // The yes / no pill is named per sport, and drawn only with such a row on the board.
    const yes = [{ ...rows[0], id: 'g|1', side: 'yes', market: 'anytime_td', label: 'Anytime TD', line: 0.5 }];
    expect(renderToStaticMarkup(React.createElement(Mispriced, { rows: yes, yesLabel: 'TD scorer', now: Date.parse('2026-12-13T12:00:00Z') }))).toContain('TD scorer');
    expect(html).not.toContain('Yes/no');
  });
});


test('NFL Mispriced defaults to updated projection rows, leaving the original engine selectable', () => {
  const base = { team: 'AAA', opp: 'BBB', venue: 'H', pos: 'WR', start: '2099-01-01T00:00:00Z', market: 'rec_yds', label: 'Receiving yards', line: 49.5, side: 'over', main: true, p: .7, odds: 100, implied: .5, edge: .2, ev: .4 };
  const rows = [{ ...base, id: 'p', key: 'p', player: 'Current Projection', forecastSource: 'projection' }, { ...base, id: 'l', key: 'l', player: 'Old Engine', forecastSource: 'legacy' }];
  const html = renderToStaticMarkup(React.createElement(Mispriced, { rows, forecastSources: true, now: NOW }));
  expect(html).toContain('Current Projection');
  expect(html).not.toContain('Old Engine');
  expect(html).toContain('Updated projections');
  expect(html).toContain('Original model');
});

test('NFL game selector lists each upcoming matchup in kickoff order and filters alongside the current market and edge', () => {
  const schedule = [
    { id: 2, away: 'CCC', home: 'DDD', date: '2026-12-14T21:25:00Z', state: 'pre' },
    { id: 1, away: 'AAA', home: 'BBB', date: '2026-12-14T18:00:00Z', state: 'pre' },
    { id: 3, away: 'EEE', home: 'FFF', date: '2026-12-13T10:00:00Z', state: 'pre' },
    { id: 4, away: 'GGG', home: 'HHH', date: '2026-12-14T18:00:00Z', final: true },
  ];
  expect(mispricedGames([...schedule, schedule[0]], NOW).map(g => g.id)).toEqual(['1', '2']);
  const base = { team:'AAA', opp:'BBB', venue:'A', pos:'WR', start:schedule[1].date, market:'rec_yds', label:'Receiving yards', line:49.5, side:'over', main:true, p:.7, odds:100, implied:.5, edge:.2, ev:.4, forecastSource:'projection' };
  const rows = [
    { ...base, game:1, id:'x', key:'x', player:'Selected Matchup' },
    { ...base, game:2, id:'y', key:'y', player:'Other Matchup', start:schedule[0].date },
    { ...base, game:1, id:'z', key:'z', player:'Small Edge', edge:.01 },
    { ...base, game:1, id:'a', key:'a', player:'Other Market', market:'rush_yds' },
  ];
  expect(mispricedView(rows, { game:'1', market:'rec_yds', minEdge:.03 }).map(r=>r.id)).toEqual(['x']);
  expect(mispricedView(rows, { game:'all', minEdge:.03 }).map(r=>r.id)).toEqual(['x','y','a']);
  const html = renderToStaticMarkup(React.createElement(Mispriced, { rows, games:schedule, initialGame:'1', forecastSources:true, now:NOW }));
  expect(html).toContain('All games');
  expect(html).toContain('AAA @ BBB');
  expect(html).toContain('CCC @ DDD');
  expect(html).not.toContain('EEE @ FFF');
  expect(html).toContain('Selected Matchup');
  expect(html).not.toContain('Other Matchup');
  expect(html).not.toContain('Small Edge');
});
