import { describe, expect, test } from '@jest/globals';
import { pricedLines, withoutText, ownText } from '../components/nba/NbaPlayerCard';

// The card's texts that must agree with the board: the line menu's "main", the w/o split's sentence, the rate's recipe.
describe('the card’s line menu', () => {
  // Books flag their alternate ladders main too (Drummond o1.5 points, 2026-10-20): the main line is the pull's own, as on the board's ladder.
  test('main is the pull’s line, whatever a book flagged', () => {
    const prop = { market: 'pts', line: 8.5, odds: -115, lines: [{ line: 1.5, odds: -2000, main: true }, { line: 3.5, odds: -900, main: true }, { line: 8.5, odds: -115, main: true }, { line: 11.5, odds: 130, main: false }] };
    expect([...pricedLines(prop).values()].filter((x) => x.main).map((x) => x.line)).toEqual([8.5]);
    // No book flagged the pull's line: it is the main one all the same.
    expect([...pricedLines({ line: 8.5, lines: [{ line: 1.5, odds: -2000, main: true }, { line: 8.5, odds: -115 }] }).values()].filter((x) => x.main).map((x) => x.line)).toEqual([8.5]);
    // A prop without a ladder: its one line is the pull's.
    expect([...pricedLines({ line: 8.5, odds: -115 }).entries()]).toEqual([[8.5, { line: 8.5, odds: -115, main: true }]]);
    expect(pricedLines(undefined).size).toBe(0);
  });
});

describe('the card’s w/o sentence', () => {
  const without = { absent: [{ name: 'Austin Reaves', status: 'Out' }], names: ['Reaves'], n: 4, weight: 0.5, gameIds: ['x0', 'x1', 'x2', 'x3'] };
  // The NBA cocktail leaves the split out of the projection (`withoutSplit: false`, 2026-11-23): the card must not say the read moves toward it.
  test('it names the games and claims no blend', () => {
    const s = withoutText(without);
    expect(s).toContain('w/o Reaves (Austin Reaves: Out): his 4 games this season without him.');
    expect(s).not.toContain('moves toward');
    expect(s).not.toContain('0.5');
    expect(s).toContain('not in the board’s projection');
    expect(withoutText({ ...without, absent: [...without.absent, { name: 'Luka Doncic', status: 'Out', detail: 'Knee' }], names: ['Reaves', 'Doncic'], n: 1 })).toContain('w/o Reaves + Doncic (Austin Reaves: Out; Luka Doncic: Out, Knee): his 1 game this season without them.');
  });
});

describe('the card’s rate in words', () => {
  const proj = { from: 'board', weights: { season: 0.65, l10: 0.35 }, pull: null, volume: { att: 6.1, pct: 0.38 } };
  const dec = { dec: 15.19, decRate: 0.4624, decMin: 32.8, decHl: 15 };
  test('the recipe’s rate reads as a per-minute rate times his minutes, not as a window blend', () => {
    const s = ownText(proj, dec);
    expect(s).toContain('0.4624 a minute over his games');
    expect(s).toContain('32.8 minutes');
    expect(s).not.toContain('blended');
    expect(s).not.toContain('attempts a game');
  });
  test('without the recipe, or off the logs, the blend reads as before', () => {
    expect(ownText(proj, null)).toContain('blended with his last ten at 0.65 / 0.35');
    expect(ownText(proj, null)).toContain(': 6.1 attempts a game at 38.0%');
    expect(ownText({ ...proj, from: 'logs' }, dec)).not.toContain('a minute over his games');
  });
});
