import { describe, expect, test } from '@jest/globals';
import { boardItem, mergeLivePrices, withLivePrices } from '@/lib/nhl-data/live-prices';
import { skaterPropFor } from '@/lib/nhl-data/skater-props';
import { savesLineFor } from '@/lib/nhl-data/goalie-props';
import { priceAtShots } from '@/lib/nhl-data/board-reads';

// Vincent, 2026-12-22: Broberg's 3+ shots at +308 on the site, +320 at FanDuel. The pages' prices follow the light odds pull.
const DATE = '2026-12-22'; const START = Date.parse('2026-12-23T00:12:00Z');
const at = (min) => START - min * 60000; const iso = (min) => new Date(at(min)).toISOString();
const schedule = [{ id: 9, away: 'STL', home: 'TBL', startTimeUTC: new Date(START).toISOString(), state: 'FUT' }];
const shot = (price, points, sportsbook = 'FanDuel', playerId = 'b') => ({ playerId, gameId: 'g', sportsbook, market: 'Player Shots On Goal', categoryMapping: 'shots', selectionLine: 'over', price, points });
const saves = (price) => ({ playerId: 'v', gameId: 'g', sportsbook: 'FanDuel', market: 'Player Saves', categoryMapping: 'saves', selectionLine: 'over', price, points: 24.5 });
const quotes = [{ pf: 'b', name: 'Philip Broberg', team: 'STL', market: 'sog' }, { pf: 'n', name: 'New Man', team: 'STL', market: 'sog' }, { pf: 'v', name: 'Andrei Vasilevskiy', team: 'TBL', market: 'saves' }].map((q) => ({ ...q, game: 'g', gameId: 9 }));
const line = (odds, l, book) => ({ line: l, odds, underOdds: null, book, books: 1, main: false });
const read = (...lines) => ({ ...lines[0], lines });
const base = { at: iso(362), date: DATE, source: 'propfinder-api', skaters: [
  { pfId: 'b', name: 'Philip Broberg', key: 'philip broberg', team: 'STL', pos: 'D', sog: read(line(308, 2.5, 'FanDuel'), line(800, 3.5, 'Fanatics')), goal: read(line(750, 0.5, 'FanDuel')) },
  { pfId: 'x', name: 'Taken Down', key: 'taken down', team: 'STL', pos: 'C', sog: read(line(150, 2.5, 'FanDuel')), goal: null },
  { pfId: 'u', name: 'Pick Em', key: 'pick em', team: 'STL', pos: 'C', sog: read(line(-120, 1.5, 'Underdog')), goal: null },
  { pfId: 'o', name: 'Other Game', key: 'other game', team: 'BOS', pos: 'C', sog: read(line(110, 2.5, 'FanDuel')), goal: null }] };
const look = (min, items, prev = null) => mergeLivePrices(prev, items.map(boardItem).filter(Boolean), quotes, { now: at(min), date: DATE, schedule, known: base.skaters });
const items = [shot(318, 2.5), shot(320, 2.5, 'Fanatics'), shot(900, 3.5, 'Fanatics'), shot(400, 2.5, 'Kalshi'), shot(200, 2.5, 'FanDuel', 'n'), saves(-115)];
const sog = (file, name, min) => priceAtShots(skaterPropFor(file, name), min);

describe('the pages’ prices through the day', () => {
  test('a newer look replaces the pull’s prices: FanDuel’s first, else the best of the board’s books', () => {
    const r = withLivePrices(base, look(300, items), 'skaters', DATE);
    expect(sog(r, 'Philip Broberg', 3)).toEqual({ odds: 318, book: 'FanDuel' });
    expect(sog(r, 'Philip Broberg', 4)).toEqual({ odds: 900, book: 'Fanatics' });
    expect(sog(r, 'New Man', 3)).toEqual({ odds: 200, book: 'FanDuel' });
    expect(r).toMatchObject({ at: iso(300), withSog: 4, pricesAt: { STL: iso(300), TBL: iso(300) } });
    expect(base.skaters[0].sog.odds).toBe(308);   // the stored file is graded on: untouched
  });
  test('a line taken down has no price; a pick’em line, another game and a market the look did not see stand', () => {
    const r = withLivePrices(base, look(300, items), 'skaters', DATE);
    expect(skaterPropFor(r, 'Taken Down').sog).toBe(null);
    expect(skaterPropFor(r, 'Pick Em').sog).toMatchObject({ odds: -120 });
    expect(sog(r, 'Other Game', 3)).toEqual({ odds: 110, book: 'FanDuel' });
    expect(skaterPropFor(r, 'Philip Broberg').goal).toMatchObject({ odds: 750 });
  });
  test('a player of the pull whose name the NHL’s list does not tie still gets his new price', () => {
    const r = withLivePrices(base, look(300, [...items, shot(165, 2.5, 'FanDuel', 'x')]), 'skaters', DATE);
    expect(sog(r, 'Taken Down', 3)).toEqual({ odds: 165, book: 'FanDuel' });
  });
  test('a full pull made after the look wins; no look, or another date’s, changes nothing', () => {
    expect(withLivePrices(base, look(400, items), 'skaters', DATE)).toBe(base);
    expect(withLivePrices(base, null, 'skaters', DATE)).toBe(base);
    expect(withLivePrices(base, { ...look(300, items), date: '2026-12-21' }, 'skaters', DATE)).toBe(base);
    expect(withLivePrices({ ...base, date: '2026-12-21' }, null, 'skaters', DATE)).toBe(null);
  });
  test('once the game has started its last look before the start stays', () => {
    const before = look(5, items);
    expect(look(-10, [shot(5000, 2.5)], before)).toEqual(before);
  });
  test('the goalies’ saves lines too, and before any full pull of the day', () => {
    const goalies = { at: iso(362), date: DATE, goalies: [{ pfId: 'v', name: 'Andrei Vasilevskiy', key: 'andrei vasilevskiy', team: 'TBL', status: 'ACT', ...read(line(-105, 24.5, 'FanDuel')) }] };
    const live = look(300, items);
    for (const b of [goalies, null]) expect(savesLineFor(withLivePrices(b, live, 'goalies', DATE), { name: 'Andrei Vasilevskiy' }, 'TBL')).toMatchObject({ line: 24.5, odds: -115, book: 'FanDuel' });
    expect(savesLineFor(withLivePrices(goalies, look(300, [shot(318, 2.5)]), 'goalies', DATE), { name: 'Andrei Vasilevskiy' }, 'TBL')).toMatchObject({ odds: -105 });
  });
});
