import { describe, expect, test } from '@jest/globals';
import { GAP_RULES, fairOf } from '@/lib/nhl-data/price-gap-pure';
import { closeOf, figureOf, settle, gradeNight, nightInterval, gapVerdict, patternVerdict, fitTest, runTest, gapReport, flagSummary, rulesBefore } from '@/lib/nhl-data/price-gap-grade';

const START = '2026-12-27T00:00:00Z';
const ago = (min) => new Date(Date.parse(START) - min * 60000).toISOString();
const four = { DraftKings: [-110, -110], BetMGM: [-112, -108], Caesars: [-108, -112], Fanatics: [-110, -110] };
const flag = (over = {}) => ({ game: 1, id: 87, market: 'sog', line: 2.5, side: 'over', book: 'FanDuel', price: 120, band: 'gap', kind: 'two', n: 4, fair: 0.5, ev: 0.1, at: ago(300), hoursOut: 5, lead: true, held: true, ...over });
const row = (last, over = {}) => ({ game: 1, id: 87, name: 'Sidney Crosby', market: 'sog', line: 2.5, main: true, first: { at: ago(300), books: four }, last, pat: null, ...over });
const box = { skaters: [{ id: 87, sog: 3, g: 0, toi: 18 }, { id: 88, sog: 0, g: 0, toi: 0 }], goalies: [{ id: 30, sv: 24, toi: 60, starter: true }, { id: 31, sv: 5, toi: 12, starter: false }] };

describe('the close', () => {
  test('leaves the flagged book out again', () => {
    const books = { ...four, FanDuel: [-200, 160] };
    expect(closeOf(flag(), row({ at: ago(20), books }), START)).toMatchObject({ p: fairOf(four).p, n: 4 });
  });
  test('a read from the flag’s own pull, or more than 45 minutes out, is no close', () => {
    expect(closeOf(flag({ at: ago(20) }), row({ at: ago(20), books: four }), START).why).toBe('no later pull');
    expect(closeOf(flag(), row({ at: ago(46), books: four }), START).why).toBe('last read too early');
    expect(closeOf(flag(), row({ at: ago(45), books: four }), START).p).not.toBeNull();
    expect(closeOf(flag(), row({ at: ago(20), books: { DraftKings: [-110, -110] } }), START).why).toBe('too few books at the close');
    expect(closeOf(flag({ kind: 'one' }), row({ at: ago(20), books: four }), START).why).toBe('one-sided');
  });
});

describe('the result', () => {
  test('a scratch is void, a missing box score is not settled, a whole number on the line is a push', () => {
    expect(settle('over', 2.5, figureOf(box, 87, 'sog'))).toBe('win');
    expect(settle('under', 2.5, figureOf(box, 87, 'sog'))).toBe('loss');
    expect(settle('over', 3, figureOf(box, 87, 'sog'))).toBe('push');
    expect(settle('over', 2.5, figureOf(box, 99, 'sog'))).toBe('void');
    expect(settle('over', 0.5, figureOf(box, 88, 'sog'))).toBe('void');
    expect(settle('over', 2.5, figureOf(undefined, 87, 'sog'))).toBe('open');
    expect(settle('over', 22.5, figureOf(box, 30, 'saves'))).toBe('win');
    expect(settle('over', 22.5, figureOf(box, 31, 'saves'))).toBe('void');   // came on in relief
  });
  test('a night: the leaders alone; a postponed game stays open and never counts as a loss', () => {
    const log = { version: 1, date: '2026-12-26', games: { 1: { start: START }, 2: { start: START } }, rows: { '87|sog|2.5': row({ at: ago(10), books: four }), '90|sog|2.5': { ...row({ at: ago(10), books: four }), game: 2, id: 90 } }, flags: [flag(), flag({ book: 'BetMGM', lead: false }), flag({ game: 2, id: 90 })] };
    const n = gradeNight(log, { 1: box });
    expect(n.flags.map((f) => [f.result, f.ret])).toEqual([['win', 1.2], ['open', null]]);
    expect(n.flags[0].closeEv).toBeCloseTo(fairOf(four).p * 2.2 - 1, 4);
    const s = flagSummary(n.flags, { ...GAP_RULES, few: 1 });
    expect(s).toMatchObject({ n: 2, settled: 1, open: 1, ret: 1.2 });
    expect(flagSummary(n.flags)).toMatchObject({ few: true, ret: null, beat: null });
  });
});

const day = (i) => `2027-01-${String(i + 1).padStart(2, '0')}`;
const gaps = (n, nights, v) => Array.from({ length: n }, (_, i) => ({ date: day(i % nights), kind: 'two', band: 'gap', market: 'sog', held: true, closeEv: v(i), result: 'win', ret: 1, needed: 0.5 }));

describe('the verdicts, set in advance', () => {
  test('the interval draws whole nights, not flags', () => {
    // Two nights that disagree: drawn by night the average is 0, 0.5 or 1; drawn by flag it would sit near 0.5.
    const rows = Array.from({ length: 200 }, (_, i) => ({ date: day(i % 2), v: i % 2 }));
    expect(nightInterval(rows, (xs) => xs.reduce((a, x) => a + x.v, 0) / xs.length)).toEqual([0, 1]);
    expect(nightInterval(rows.filter((r) => r.v), () => 1)).toBeNull();
  });
  test('gaps stay locked under 100 flags or 14 nights, and show no figure', () => {
    expect(gapVerdict(gaps(99, 20, () => 0.05))).toEqual({ state: 'locked', flags: 99, nights: 20, needFlags: 100, needNights: 14 });
    expect(gapVerdict(gaps(300, 13, () => 0.05)).state).toBe('locked');
    expect(gapVerdict([...gaps(99, 20, () => 0.05), ...gaps(50, 20, () => 0.05).map((f) => ({ ...f, band: 'check' })), ...gaps(50, 20, () => 0.05).map((f) => ({ ...f, kind: 'one' }))]).flags).toBe(99);
  });
  test('promising, no edge, not proven', () => {
    expect(gapVerdict(gaps(140, 14, (i) => 0.03 + (i % 3) / 1000)).state).toBe('promising');
    expect(gapVerdict(gaps(140, 14, () => 0)).state).toBe('none');
    expect(gapVerdict(gaps(140, 14, (i) => (i % 14 === 0 ? 0.5 : -0.02))).state).toBe('unproven');
    expect(gapVerdict(gaps(140, 14, () => 0.03).map((f, i) => ({ ...f, held: i % 3 === 0 }))).state).toBe('unproven');
  });
  test('only this version’s nights from its start date', () => {
    const night = (date, version) => ({ date, version, flags: gaps(1, 1, () => 0.1), lines: [] });
    expect(gapReport([night('2026-12-25', 1), night('2026-12-26', 1), night('2026-12-27', 2)]).record.n).toBe(1);
  });
});

describe('the patterns against the price', () => {
  // Results drawn so the truth sits `c` of the way from the price to the pattern.
  const rowsAt = (c, n = 3000, nights = 30) => {
    let s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const L = (p) => Math.log(p / (1 - p));
    return Array.from({ length: n }, (_, i) => { const fair = 0.3 + 0.4 * rnd(); const p = Math.min(0.9, Math.max(0.1, fair + (rnd() - 0.5) * 0.4)); const q = 1 / (1 + Math.exp(-(L(fair) + c * (L(p) - L(fair))))); return { date: day(i % nights), market: 'sog', fair, p, board: null, hit: rnd() < q ? 1 : 0 }; });
  };
  test('the weight is found, 0 when the price knows it all', () => {
    expect(fitTest(rowsAt(0.6)).c).toBeGreaterThan(0.4);
    expect(Math.abs(fitTest(rowsAt(0)).c)).toBeLessThan(0.2);
  });
  test('locked under 600 lines or 21 nights; "adds" needs the interval over 0 and a better score on later nights', () => {
    expect(patternVerdict(rowsAt(0.8, 599, 25))).toEqual({ state: 'locked', rows: 599, nights: 25, needRows: 600, needNights: 21 });
    expect(patternVerdict(rowsAt(0.8, 2000, 20)).state).toBe('locked');
    const yes = patternVerdict(rowsAt(0.8));
    expect(yes.state).toBe('adds');
    expect(yes.test.later.test.logLoss).toBeLessThan(yes.test.later.fair.logLoss);
    expect(patternVerdict(rowsAt(0)).state).toBe('nothing');
    expect(patternVerdict(rowsAt(0.8), { key: 'board' }).rows).toBe(0);
  });
  test('a night is scored by the nights before it alone', () => {
    const rows = rowsAt(0.5, 600, 10);
    const flipped = rows.map((r) => (r.date === day(9) ? { ...r, hit: 1 - r.hit } : r));
    const before = (xs) => runTest(xs.filter((r) => r.date < day(9)), { draws: 10 }).later;
    expect(before(flipped)).toEqual(before(rows));
    expect(runTest(rows, { draws: 10 }).later.nights).toBe(5);
  });
  test('the past-nights test refuses rules built through that night or later', () => {
    const v = [{ builtThrough: '2026-12-14' }, { builtThrough: '2026-12-06' }, { builtThrough: '2026-12-20' }];
    expect(rulesBefore(v, '2026-12-14').builtThrough).toBe('2026-12-06');
    expect(rulesBefore(v, '2026-12-15').builtThrough).toBe('2026-12-14');
    expect(rulesBefore(v, '2026-12-06')).toBeNull();
  });
});
