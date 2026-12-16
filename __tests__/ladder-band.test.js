import { describe, expect, test } from '@jest/globals';
import { sensibleRungs, ladderValue, LADDER_BAND } from '../lib/picks/value';

// Vincent, 2026-12-16, of a points ladder from o9.5 at -1730 to o49.5 at +6000: "keep only the most logical ones, remove
// the extremes". The rungs and prices of his screenshot (the board's chance, the over's price), the main line o20.5.
const LADDER = [
  [9.5, 0.86, -1730], [10.5, 0.9, -2500], [11.5, 0.88, -1100], [12.5, 0.86, -1200], [13.5, 0.82, -750], [14.5, 0.79, -454],
  [15.5, 0.76, -435], [16.5, 0.76, -340], [17.5, 0.69, -230], [18.5, 0.64, -210], [19.5, 0.57, -145], [20.5, 0.51, -125],
  [21.5, 0.49, 103], [22.5, 0.43, 110], [23.5, 0.39, 130], [24.5, 0.34, 184], [25.5, 0.3, 190], [26.5, 0.26, 230],
  [27.5, 0.23, 285], [28.5, 0.19, 340], [29.5, 0.17, 479], [30.5, 0.14, 475], [31.5, 0.12, 575], [32.5, 0.09, 675],
  [33.5, 0.08, 750], [34.5, 0.08, 1045], [35.5, 0.05, 1000], [36.5, 0.04, 1200], [37.5, 0.03, 1400], [38.5, 0.03, 1600],
  [39.5, 0.04, 2500], [44.5, 0.02, 5000], [49.5, 0.01, 6000],
].map(([line, p, odds]) => ({ line, p, odds, main: line === 20.5 }));

describe('the ladder keeps the rungs worth reading', () => {
  test('-300 to +400: o17.5 at -230 through o28.5 at +340, nothing beyond', () => {
    expect(LADDER_BAND).toEqual({ short: -300, long: 400 });
    expect(sensibleRungs(LADDER).map((r) => r.line)).toEqual([17.5, 18.5, 19.5, 20.5, 21.5, 22.5, 23.5, 24.5, 25.5, 26.5, 27.5, 28.5]);
  });
  test('the main line and the picked one stay whatever their price; an unpriced rung reads the board’s chance', () => {
    expect(sensibleRungs(LADDER, { keep: 39.5 }).map((r) => r.line)).toContain(39.5);
    expect(sensibleRungs([{ line: 9.5, p: 0.9, odds: -1730, main: true }]).map((r) => r.line)).toEqual([9.5]);
    expect(sensibleRungs([{ line: 1.5, p: 0.6 }, { line: 4.5, p: 0.1 }]).map((r) => r.line)).toEqual([1.5]);
    // The under side reads the under's price.
    expect(sensibleRungs([{ line: 20.5, p: 0.5, odds: -125, underOdds: -105 }, { line: 9.5, p: 0.9, odds: -1730, underOdds: 900 }], { side: 'under' }).map((r) => r.line)).toEqual([20.5]);
  });
  test('the best value is picked among the rungs kept', () => {
    const rungs = [...LADDER.slice(0, 2).map((r) => ({ ...r, p: 0.99 })), ...LADDER.slice(2)];   // o9.5 / o10.5 made +EV at -1730 / -2500
    expect(ladderValue(rungs).find((r) => r.best).line).toBe(9.5);
    expect(ladderValue(sensibleRungs(rungs)).find((r) => r.best)).toBeUndefined();
  });
});
