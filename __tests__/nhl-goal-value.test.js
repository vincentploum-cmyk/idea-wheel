import { describe, expect, test } from '@jest/globals';
import { goalLineOf, sogLinesOf, skaterPropsOf } from '../lib/nhl-data/skater-props';
import { bookRead } from '../lib/nhl-data/edge-pure';
import { goalValuePlays, GOAL_VALUE } from '../lib/nhl-data/picks-pure';
import { withBookOdds, bookOddsPath } from '../lib/nhl-data/propfinder-api';

const goal = (book, price, extra = {}) => ({ sportsbook: book, market: 'Player Goals', categoryMapping: 'goals', isMain: true, selectionLine: 'over', price, points: 0.5, ...extra });
const sog = (book, price) => ({ sportsbook: book, market: 'Player Shots on Goal', categoryMapping: 'shots', isMain: true, selectionLine: 'over', price, points: 1.5 });
const parayko = { id: 'pf-1', name: 'Colton Parayko', positionAbbreviation: 'D', team: { abbreviation: 'STL' }, odds: [goal('Hard Rock', 600), goal('FanDuel', 1300), goal('Underdog', 510), sog('Bally Bet', 132), sog('FanDuel', 120)] };
const faulk = { id: 'pf-2', name: 'Justin Faulk', positionAbbreviation: 'D', team: { abbreviation: 'STL' }, odds: [goal('Underdog', 900)] };
const thomas = { id: 'pf-3', name: 'Robert Thomas', positionAbbreviation: 'C', team: { abbreviation: 'STL' }, odds: [goal('Hard Rock', 250), goal('Caesars', 240)] };

describe('the price the plays are made at, and the goal value list', () => {
  test('FanDuel’s price is the one read when it prices the line, every book’s price kept beside it', () => {
    const g = goalLineOf(parayko);
    expect(g).toMatchObject({ odds: 1300, book: 'FanDuel', dfs: false, books: 3, implied: 0.071 });
    expect(g.prices).toEqual([{ book: 'FanDuel', odds: 1300 }, { book: 'Hard Rock', odds: 600 }, { book: 'Underdog', odds: 510 }]);
    expect(sogLinesOf(parayko)).toMatchObject({ line: 1.5, odds: 120, book: 'FanDuel' });
    // Without FanDuel: the best sportsbook; a pick'em product only when nobody else prices him, and marked.
    expect(goalLineOf(thomas)).toMatchObject({ odds: 250, book: 'Hard Rock', dfs: false });
    expect(goalLineOf(faulk)).toMatchObject({ odds: 900, book: 'Underdog', dfs: true });
  });

  test('skaterPropsOf counts the books that priced each market on the pull', () => {
    const got = skaterPropsOf([parayko, faulk, thomas]);
    expect(got.books.goal).toEqual({ 'Hard Rock': 2, FanDuel: 1, Underdog: 2, Caesars: 1 });
    expect(got.books.sog).toEqual({ 'Bally Bet': 1, FanDuel: 1 });
  });

  test('goalValuePlays: a longshot priced longer than the board’s chance asks, the best return first; no pick’em figure, no floor on the chance', () => {
    const cand = (p, name, p1g) => ({ id: name, name, book: bookRead({ p1g, lamG: -Math.log(1 - p1g) }, { goal: goalLineOf(p) }) });
    const rows = goalValuePlays([cand(thomas, 'Thomas', 0.3), cand(parayko, 'Parayko', 0.09), cand(faulk, 'Faulk', 0.2), cand({ ...parayko, odds: [goal('Hard Rock', 600)] }, 'Parayko at +600', 0.09)]);
    expect(rows.map((c) => c.name)).toEqual(['Parayko', 'Thomas']);
    expect(rows[0].book.goal).toMatchObject({ odds: 1300, p: 0.09, implied: 0.071, edge: 0.019, ret: 0.26, book: 'FanDuel' });
    expect(rows[1].book.goal.ret).toBeCloseTo(0.05, 3);
    expect(rows.every((c) => c.book.goal.ret >= GOAL_VALUE.minRet)).toBe(true);
  });

  test('withBookOdds: the books’ own items go on their player once, for his game only; the reader then takes FanDuel’s', () => {
    expect(bookOddsPath(['fanduel', 'draftkings'])).toBe('/NHL/odds?sportsbooks=fanduel&sportsbooks=draftkings');
    const listed = [{ id: 'p1', name: 'Colton Parayko', positionAbbreviation: 'D', odds: [goal('Hard Rock', 600, { id: 1, gameId: 'g1' })] }, { id: 'p2', name: 'Robert Thomas', odds: [] }, { id: 'p3', name: 'No Price' }];
    const items = [goal('FanDuel', 1300, { id: 2, gameId: 'g1', playerId: 'p1' }), goal('Hard Rock', 600, { id: 1, gameId: 'g1', playerId: 'p1' }), goal('FanDuel', 900, { id: 3, gameId: 'other', playerId: 'p1' }), goal('DraftKings', 240, { id: 4, gameId: 'g1', playerId: 'p2' }), goal('FanDuel', 300, { id: 5, gameId: 'g1', playerId: 'nobody' }), { market: 'Moneyline', sportsbook: 'FanDuel' }];
    const got = withBookOdds(listed, items);
    expect(got.added).toBe(2);
    expect(got.books).toEqual({ FanDuel: 1, DraftKings: 1 });
    expect(got.players[0].odds.map((o) => o.id)).toEqual([1, 2]);
    expect(goalLineOf(got.players[0])).toMatchObject({ odds: 1300, book: 'FanDuel' });
    expect(got.players[2]).toBe(listed[2]);
    expect(withBookOdds(listed, null)).toMatchObject({ added: 0, books: {} });
  });
});
