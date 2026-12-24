import { beforeEach, afterEach, describe, expect, jest, test } from '@jest/globals';
import { dueGames, nflOddsPath, priceRows, pullLivePrices, withLivePrices } from '../lib/nfl/live-prices';
import ITEMS from './fixtures/nfl-live-odds.json';   // PropFinder's odds route, HOU at PHI, 2026-12-24 5:20 PM ET, the five books

const COLLINS = 'bd56a50c-5fae-4ee2-8363-f74ae07b6887'; const SMITH = '3555d07e-57ae-43de-97d5-b1b5bf055f17';
const NOW = Date.parse('2026-12-24T22:20:00Z');
const game = (over = {}) => ({ id: 'g1', away: 'HOU', home: 'PHI', state: 'pre', date: '2026-12-25T01:15Z', ...over });
const players = [
  { id: COLLINS, key: 'nico collins', team: 'HOU', pos: 'WR' }, { id: SMITH, key: 'devonta smith', team: 'PHI', pos: 'WR' },
  { id: 'lb', key: 'a linebacker', team: 'PHI', pos: 'LB' }, { id: 'out', key: 'elsewhere', team: 'DAL', pos: 'WR' },
];
let quiet; beforeEach(() => { quiet = jest.spyOn(console, 'error').mockImplementation(() => {}); }); afterEach(() => quiet.mockRestore());

test('a player’s rows: the best of the five books, never another’s', () => {
  const mine = ITEMS.filter((o) => o.playerId === COLLINS);
  const extra = { ...mine.find((o) => o.categoryMapping === 'touchdowns' && o.points === 0.5 && o.selectionLine === 'over'), sportsbook: 'Courtside', price: 900 };
  const rows = Object.fromEntries(priceRows([...mine, extra]).map((r) => [r.market, r]));
  expect([rows.anytime_td.odds, rows.h1_anytime_td.odds, rows.first_td.odds, rows.two_td.odds]).toEqual([195, 380, 700, 1500]);
  expect([rows.h1_anytime_td.book, rows.first_td.book, rows.two_td.book]).toEqual(['FanDuel', 'BetMGM', 'DraftKings']);
  expect(rows.rec_yds.lines.length).toBeGreaterThan(3);
});

test('which games are due: every look late, hourly the last day, every four hours before, never once started', () => {
  const at = (min) => ({ games: { g1: { at: new Date(NOW - min * 60000).toISOString() } } });
  const due = (g, live) => dueGames([g], live, NOW).length === 1;
  const soon = game({ date: '2026-12-24T23:30Z' }); const sunday = game({ date: '2026-12-27T18:00Z' });
  expect([due(soon, null), due(soon, at(10)), due(soon, at(5))]).toEqual([true, true, false]);
  expect([due(game(), at(60)), due(game(), at(30))]).toEqual([true, false]);
  expect([due(sunday, at(240)), due(sunday, at(120))]).toEqual([true, false]);
  expect([due(game({ state: 'in' }), null), due(game({ date: '2026-12-24T22:00Z' }), null), due(game({ final: true }), null)]).toEqual([false, false, false]);
});

describe('the pull', () => {
  test('the game’s skill players alone, by id and at the five books', async () => {
    const asked = [];
    const r = await pullLivePrices({ games: [game()], players, live: null, get: async (p) => { asked.push(p); return ITEMS; }, now: () => NOW });
    expect(asked).toEqual([nflOddsPath([COLLINS, SMITH])]);
    expect(asked[0]).toBe(`/NFL/odds?playerIds=${COLLINS}&playerIds=${SMITH}&sportsbooks=draftkings&sportsbooks=fanduel&sportsbooks=betmgm&sportsbooks=caesars&sportsbooks=fanatics`);
    expect(r).toMatchObject({ pulled: ['g1'], calls: 1, failed: 0, players: 2 });
    expect(Object.keys(r.live.games.g1.players)).toEqual(['nico collins|HOU', 'devonta smith|PHI']);
  });
  test('a failed or empty read, or a kickoff meanwhile, keeps what was stored', async () => {
    const live = { at: 'x', games: { g1: { at: '2026-12-24T20:00:00Z', players: { a: [] } } } };
    const run = (get, now = () => NOW) => pullLivePrices({ games: [game()], players, live, get, now });
    for (const get of [async () => { throw new Error('502'); }, async () => [], async () => ({ error: 'x' })]) expect((await run(get)).live).toEqual(live);
    let t = NOW; expect((await run(async () => { t = Date.parse('2026-12-25T01:16Z'); return ITEMS; }, () => t)).live).toEqual(live);
  });
});

describe('over the board', () => {
  const row = (key, team, over = {}) => ({ key, team, game: 'g1', td: { p: 0.3, prices: { p: { odds: 173, book: 'Novig' }, p1h: { odds: 350 }, pFirst: { odds: 725 }, p2: { odds: 1400 } } },
    yards: { rec_yds: { proj: 52, line: 51.5, odds: -113, tiers: { strong: { mark: 40, p: 0.66, book: { odds: -172 } }, lean: null } }, rush_yds: { proj: 1, line: 3.5, odds: -110, tiers: {} } },
    outliers: { rec_yds: { mark: 70, p: 0.4, line: 51.5, book: { odds: 225 } } }, ...over });
  const board = (at = '2026-12-24T14:33:00Z') => ({ sources: { propfinder: { at } }, games: ['as is'], projections: { lists: {}, rows: { a: row('nico collins', 'HOU'), b: row('no price', 'PHI'), c: { ...row('other', 'DAL'), game: 'g2' } } } });
  const live = async () => (await pullLivePrices({ games: [game()], players, live: null, get: async () => ITEMS, now: () => NOW })).live;

  test('the prices move and nothing else does', async () => {
    const b = board(); const before = JSON.stringify(b);
    const out = withLivePrices(b, await live());
    expect(JSON.stringify(b)).toBe(before);
    const a = out.projections.rows.a;
    expect(a.td).toMatchObject({ p: 0.3, prices: { p: { odds: 195, implied: 0.339 }, p1h: { odds: 380 }, pFirst: { odds: 700 }, p2: { odds: 1500 } } });
    expect(a.yards.rec_yds).toMatchObject({ proj: 52, tiers: { strong: { mark: 40, p: 0.66, book: { line: 39.5 } }, lean: null } });
    expect(a.yards.rec_yds.tiers.strong.book.odds).not.toBe(-172);
    expect(a.yards.rush_yds).toEqual(b.projections.rows.a.yards.rush_yds);   // a market the look did not see
    expect(a.outliers.rec_yds.book.edge).toBeCloseTo(0.4 - a.outliers.rec_yds.book.implied, 3);
    expect(out.projections.rows.c).toBe(b.projections.rows.c);
    expect(out.games).toBe(b.games);
  });
  test('no price where none of the five books has one, and the pull’s when the live ones are long stale or missing', async () => {
    const l = await live(); const b = board();
    expect(withLivePrices(b, l).projections.rows.b.td.prices).toEqual({ p: null, p1h: null, pFirst: null, p2: null });
    expect(withLivePrices(b, null)).toBe(b);
    const later = board('2026-12-25T14:33:00Z'); expect(withLivePrices(later, l)).toBe(later);
  });
});
