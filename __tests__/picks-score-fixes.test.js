import { describe, expect, test } from '@jest/globals';
import { ladderValue, DEFAULTS } from '../lib/picks/value';
import { rowOf, slatePayload, gamePayload } from '../lib/picks/v1';
import { sameCalibration } from '../lib/picks/calibration';
import { reliabilityOf } from '../lib/picks/reliability';
import { summarize, scorePriced } from '../lib/picks/scorecard';
import { picksOf } from '../lib/picks/scorecard-words';

describe('the ladder’s under side', () => {
  test('an anchored rung reads the board’s own chance, never the complement of the anchored over', () => {
    const rung = { line: 8.5, main: true, p: 0.46, own: 0.528, anchored: true, odds: -104, underOdds: -104, evUnder: null, fair: '+117' };
    const [u] = ladderValue([rung], 'under');
    expect(u).toMatchObject({ p: 0.472, odds: -104, best: false });   // a losing rung is never the best value (2026-12-14)
    expect(u.ev).toBeLessThan(0);
    expect(u.edge).toBeLessThan(0);
    // The over side is the anchored chance as printed.
    expect(ladderValue([rung], 'over')[0]).toMatchObject({ p: 0.46, fair: '+117' });
    // An anchored rung without the board's own chance has no under read at all.
    const [bare] = ladderValue([{ ...rung, own: undefined }], 'under');
    expect(bare).toMatchObject({ p: null, ev: null, edge: null, pBook: null, fair: null, best: false });
    // A rung the anchor never touched flips as before.
    expect(ladderValue([{ line: 20.5, p: 0.7, odds: -200, underOdds: 150 }], 'under')[0]).toMatchObject({ p: 0.3, odds: 150 });
  });
  test('the break-even is the under’s own', () => {
    const [u] = ladderValue([{ line: 30.5, p: 0.15, odds: 450, underOdds: null, fair: '+567' }], 'under');
    expect(u).toMatchObject({ p: 0.85, odds: null, fair: '-567' });
    expect(ladderValue([{ line: 30.5, p: 0.15, odds: 450, fair: '+567' }], 'over')[0].fair).toBe('+567');
    expect(ladderValue([{ line: 30.5, p: null, fair: null }], 'under')[0].fair).toBeNull();
  });
});

describe('the v1 payloads', () => {
  const row = (id, ev, more = {}) => ({ id, player: id, key: id, team: 'BOS', opp: 'NY', game: 'g1', market: 'pts', label: 'Points', group: 'points', line: 20.5, side: 'over', p: 0.6, odds: -110, ev, edge: 0.07, ...more });
  const game = { id: 'g1', away: 'BOS', home: 'NY', date: '2026-10-31T23:30Z', tables: { points: { rows: [row('t', 0.08, { proj: 24.5 })], marginal: [row('m', 0.03)], total: 2 } }, sides: { BOS: { opp: 'NY', venue: 'A', picks: [row('s', 0.03)], players: [] } } };
  const board = { sport: 'nba', games: [game], best: [row('c', 0.12), row('a', 0.08), row('b', 0.03)] };
  test('fails / marginal follow the floors the request sent', () => {
    const low = { ...DEFAULTS, minEv: 0.02 };
    expect(slatePayload(board, { filters: low }).top_plays.map((r) => [r.id, r.fails, r.marginal])).toEqual([['c', null, false], ['a', null, false], ['b', null, false]]);
    const high = { ...DEFAULTS, minEv: 0.1 };
    const all = slatePayload(board, { filters: high, marginal: true });
    expect(Object.fromEntries(all.top_plays.map((r) => [r.id, r.fails]))).toEqual({ c: null, a: 'ev', b: 'ev' });
    expect(all.games[0].plays_passing).toBe(1);
    expect(all.games[0].top_plays.every((r) => r.fails == null)).toBe(true);
    const one = gamePayload(board, 'g1', { filters: low });
    expect(one.tables.points.marginal[0]).toMatchObject({ id: 'm', fails: null, marginal: false });
    expect(one.sides.BOS.picks[0]).toMatchObject({ id: 's', fails: null });
    expect(one.best.map((r) => r.fails)).toEqual([null, null, null]);
    // The defaults when no floors are handed in.
    expect(rowOf(row('b', 0.03))).toMatchObject({ fails: 'ev', marginal: true });
    expect(gamePayload(board, 'g1').tables.points.marginal[0]).toMatchObject({ fails: 'ev', marginal: true });
  });
  test('a sheet’s projection (a number), the calibration as the board carries it, the price’s implied chance', () => {
    expect(gamePayload(board, 'g1').tables.points.rows[0].projection).toEqual({ exp: 24.5, floor: null, ceiling: null });
    expect(rowOf(row('x', 0.1, { proj: { exp: 22, floor: 15, ceiling: 30 } })).projection).toEqual({ exp: 22, floor: 15, ceiling: 30 });
    expect(rowOf(row('x', 0.1)).projection).toBeNull();
    const calibration = { at: '2026-11-20T10:00:00Z', from: '2026-10-21', to: '2026-11-19', nights: 28, plays: ['reb'], rungs: ['reb', 'ast'], anchored: { plays: ['pts'], rungs: [] }, checked: 3, reads: { plays: {}, rungs: {} } };
    expect(slatePayload({ ...board, calibration }).calibration).toEqual({ applied: { at: calibration.at, from: '2026-10-21', to: '2026-11-19', nights: 28, plays: ['reb'], rungs: ['reb', 'ast'], anchored: { plays: ['pts'], rungs: [] } } });
    expect(slatePayload(board).calibration).toBeNull();
    // The NFL's best rows carry no `implied`: it is the price's.
    expect(rowOf(row('x', 0.1)).implied).toBeCloseTo(0.524, 3);
    expect(rowOf(row('x', 0.1, { implied: 0.5 })).implied).toBe(0.5);
    expect(rowOf(row('x', null, { odds: null })).implied).toBeNull();
  });
});

describe('the stored calibration is not rewritten unchanged', () => {
  const night = (d) => ({ key: `2026-11-${String(d).padStart(2, '0')}`, plays: Array.from({ length: 40 }, (_, i) => ({ market: 'reb', side: 'over', p: 0.5 + (i % 10) / 25, odds: -110, implied: 0.524, hit: i % 3 !== 0 })), rungs: [] });
  const graded = Array.from({ length: 20 }, (_, i) => night(i + 1));
  test('the reliability’s timestamp is not a difference', () => {
    const a = { nights: 20, plays: 800, rungs: 0, reads: { plays: {}, rungs: {} } };
    const r1 = reliabilityOf(graded, { at: '2026-11-01T00:00:00Z' });
    const r2 = reliabilityOf(graded, { at: '2026-11-02T00:00:00Z' });
    expect(sameCalibration({ ...a, reliability: JSON.parse(JSON.stringify(r1)) }, { ...a, reliability: r2 })).toBe(true);
    expect(sameCalibration({ ...a, reliability: r1 }, { ...a })).toBe(false);
    expect(sameCalibration({ ...a, reliability: r1 }, { ...a, reliability: { ...r2, from: 'elsewhere' } })).toBe(false);
  });
});

describe('the scorecard', () => {
  test('bySlate is newest first with the NFL’s postseason weeks after week 18', () => {
    const slate = (key) => ({ key, label: key, games: 1, finals: 1, graded: 1, plays: [], rungs: [] });
    expect(summarize(['2026/w17', '2026/w18', '2026/p1', '2026/p2'].map(slate)).bySlate.map((s) => s.key)).toEqual(['2026/p2', '2026/p1', '2026/w18', '2026/w17']);
    expect(summarize(['2026-11-01', '2026-11-03', '2026-11-02'].map(slate)).bySlate.map((s) => s.key)).toEqual(['2026-11-03', '2026-11-02', '2026-11-01']);
  });
  test('the sentence prints the hits counted, not rebuilt from the rounded rate', () => {
    const rows = Array.from({ length: 2600 }, (_, i) => ({ p: 0.6, odds: -110, implied: 0.524, hit: i < 1083 }));
    const s = scorePriced(rows);
    expect(s).toMatchObject({ n: 2600, hits: 1083, hit: 0.417 });
    expect(picksOf(s)).toMatch(/1083 of 2600 hit \(42%\)/);
    expect(scorePriced(rows.map((r) => ({ ...r, odds: null }))).hits).toBe(1083);
    // A score without the count keeps the old read.
    expect(picksOf({ n: 20, said: 0.721, hit: 0.7, priced: 0 })).toMatch(/14 of 20 hit/);
  });
});
