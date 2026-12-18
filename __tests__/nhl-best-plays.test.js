import { describe, expect, test } from '@jest/globals';
import { bestPlaysOf, bestPlaysBySide, BEST_PLAYS } from '../lib/nhl-data/board-reads';

// A skater row as the picks payload carries it (`g.all`, shuffle-pure.js skaterRow): the board's chances and his book read.
const row = (name, p3, p1g, book = null, extra = {}) => ({ id: name.length, name, team: 'MTL', opp: 'EDM', pos: 'C', line: 2, chances: { p2: 0.7, p3, p4: p3 / 2, p1g }, lamS: p3 * 5, lamG: p1g, book, heat: null, oppPos: null, spot: null, ...extra });
const sogBook = (rungs) => ({ sog: { line: 2.5, mark: 3, odds: rungs.find((r) => r.line === 2.5)?.odds ?? null, book: 'FanDuel', lines: rungs } });

describe('the best plays above each rink (bestPlaysOf, 2026-12-14)', () => {
  test('the likeliest three for 3+ shots and for 1+ goal, each on its own chance', () => {
    const rows = [row('A', 0.30, 0.10), row('B', 0.55, 0.20), row('C', 0.46, 0.35), row('D', 0.20, 0.28), row('E', 0.10, 0.05)];
    const best = bestPlaysOf(rows);
    expect(best.shots.map((p) => p.name)).toEqual(['B', 'C', 'A']);
    expect(best.goals.map((p) => p.name)).toEqual(['C', 'D', 'B']);
    expect(best.shots[0]).toMatchObject({ market: '3+ SOG', stat: 'sog', min: 3, prob: 0.55, fair: '-122' });
    expect(best.goals[0]).toMatchObject({ market: '1+ G', stat: 'g', min: 1, prob: 0.35, fair: '+186' });
    expect(bestPlaysOf(rows, 2).shots).toHaveLength(2);
    expect(BEST_PLAYS.n).toBe(3);
  });
  test('the likeliest three for 4+ shots on their own chance (Vincent, 2026-12-15: "I need best 3+ shots and best 4+ shots displayed")', () => {
    // C is the likelier 3+ but B's 4+ is higher: each list ranks on its own rung.
    const rows = [row('A', 0.30, 0.1), row('B', 0.44, 0.1, null, { chances: { p3: 0.44, p4: 0.30, p1g: 0.1 } }), row('C', 0.46, 0.1, null, { chances: { p3: 0.46, p4: 0.22, p1g: 0.1 } }), row('D', 0.2, 0.1)];
    const best = bestPlaysOf(rows);
    expect(best.shots.map((p) => p.name)).toEqual(['C', 'B', 'A']);
    expect(best.shots4.map((p) => p.name)).toEqual(['B', 'C', 'A']);
    expect(best.shots4[0]).toMatchObject({ market: '4+ SOG', stat: 'sog', min: 4, prob: 0.3, fair: '+233' });
  });
  test('the price on the same bet: the o2.5 rung for 3+, the anytime price for a goal, and the edge over it', () => {
    // Larkin on Dec 14: 46% for 3+ against +117 (46%): no edge.
    const larkin = row('Dylan Larkin', 0.46, 0.28, { ...sogBook([{ line: 1.5, odds: -339, book: 'FanDuel' }, { line: 2.5, odds: 117, book: 'FanDuel' }]), goal: { odds: 260, book: 'FanDuel', dfs: false } });
    const [s] = bestPlaysOf([larkin]).shots;
    expect(s).toMatchObject({ odds: 117, book: 'FanDuel', implied: 0.461, edge: -0.001, value: false });
    const [g] = bestPlaysOf([larkin]).goals;
    expect(g).toMatchObject({ odds: 260, implied: 0.278, edge: 0.002, value: false });
    // Beats the price by 3+ points: a value play.
    const doan = row('Josh Doan', 0.3, 0.3, { goal: { odds: 270, book: 'FanDuel', dfs: false } });
    expect(bestPlaysOf([doan]).goals[0]).toMatchObject({ odds: 270, book: 'FanDuel', implied: 0.27, edge: 0.03, value: true });
    // FanDuel's price alone (Vincent, 2026-12-18: "Rinzel is not +1000 on FD", then "FanDuel only"): another book's is none,
    // in its `prices` FanDuel's still reads.
    expect(bestPlaysOf([row('DK', 0.3, 0.3, { goal: { odds: 270, book: 'DraftKings', dfs: false } })]).goals[0]).toMatchObject({ odds: null, edge: null, value: false });
    expect(bestPlaysOf([row('In', 0.3, 0.3, { goal: { odds: 300, book: 'Caesars', dfs: false, prices: [{ book: 'Caesars', odds: 300 }, { book: 'FanDuel', odds: 250 }] } })]).goals[0]).toMatchObject({ odds: 250, book: 'FanDuel' });
  });
  test('4+ is priced at the o3.5 rung, or a main line at 3.5; not at the o2.5 price', () => {
    const ladder = row('L', 0.5, 0.2, sogBook([{ line: 2.5, odds: 105, book: 'FanDuel' }, { line: 3.5, odds: 290, book: 'FanDuel' }]), { chances: { p3: 0.5, p4: 0.3, p1g: 0.2 } });
    const best = bestPlaysOf([ladder]);
    expect(best.shots[0]).toMatchObject({ odds: 105, market: '3+ SOG' });
    expect(best.shots4[0]).toMatchObject({ odds: 290, book: 'FanDuel', implied: 0.256, edge: 0.044, value: true });
    const main = row('M', 0.5, 0.2, { sog: { line: 3.5, odds: 240, book: 'FanDuel' } });
    expect(bestPlaysOf([main]).shots4[0]).toMatchObject({ odds: 240, book: 'FanDuel' });
    expect(bestPlaysOf([main]).shots[0].odds).toBe(null);
    // Rinzel on Dec 18: o3.5 at Fanatics +1000, DraftKings +900, Caesars +700, no FanDuel price: none.
    const rinzel = row('Sam Rinzel', 0.32, 0.1, sogBook([{ line: 2.5, odds: 263, book: 'FanDuel' }, { line: 3.5, odds: 1000, book: 'Fanatics', prices: [{ book: 'Fanatics', odds: 1000 }, { book: 'DraftKings', odds: 900 }, { book: 'Caesars', odds: 700 }] }]), { chances: { p3: 0.32, p4: 0.15, p1g: 0.1 } });
    expect(bestPlaysOf([rinzel]).shots[0]).toMatchObject({ odds: 263, book: 'FanDuel' });
    expect(bestPlaysOf([rinzel]).shots4[0]).toMatchObject({ odds: null, edge: null, value: false });
    const only25 = row('N', 0.5, 0.2, { sog: { line: 2.5, odds: 110, book: 'FanDuel' } });
    expect(bestPlaysOf([only25]).shots4[0].odds).toBe(null);
  });
  test('no price: a main line that is not o2.5, no ladder rung at 2.5, or a pick\'em product\'s figure', () => {
    const r = row('X', 0.5, 0.3, { sog: { line: 3.5, odds: 150, book: 'FanDuel', lines: [{ line: 3.5, odds: 150 }] }, goal: { odds: 100, book: 'PrizePicks', dfs: true } });
    const best = bestPlaysOf([r]);
    expect(best.shots[0]).toMatchObject({ odds: null, implied: null, edge: null, value: false });
    expect(best.goals[0]).toMatchObject({ odds: null, edge: null, value: false });
    // A main line at 2.5 without a ladder still prices 3+.
    expect(bestPlaysOf([row('Y', 0.5, 0.3, { sog: { line: 2.5, odds: 110, book: 'FanDuel' } })]).shots[0]).toMatchObject({ odds: 110, book: 'FanDuel' });
    expect(bestPlaysOf([row('W', 0.5, 0.3, { sog: { line: 2.5, odds: 110, book: 'Caesars' } })]).shots[0].odds).toBe(null);
    expect(bestPlaysOf([row('Z', 0.5, 0.3, null)]).shots[0].odds).toBe(null);
  });
  test('rows without a chance are left out; nothing in, nothing out', () => {
    expect(bestPlaysOf([row('A', 0, 0), { name: 'B' }])).toEqual({ shots: [], shots4: [], goals: [] });
    expect(bestPlaysOf(null)).toEqual({ shots: [], shots4: [], goals: [] });
  });
  test('by game and team off the picks payload', () => {
    const payload = { games: [{ id: 7, all: [row('A', 0.5, 0.3), row('B', 0.4, 0.2, null, { team: 'EDM', opp: 'MTL' })] }, { id: 8, skaters: 12 }] };
    const by = bestPlaysBySide(payload);
    expect(Object.keys(by)).toEqual(['7']);
    expect(by[7].MTL.shots.map((p) => p.name)).toEqual(['A']);
    expect(by[7].EDM.goals.map((p) => p.name)).toEqual(['B']);
    expect(bestPlaysBySide(null)).toEqual({});
  });
});
