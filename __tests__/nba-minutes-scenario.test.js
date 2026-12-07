/**
 * @jest-environment node
 */
import { describe, expect, test } from '@jest/globals';
import { scenarioMinutes, groupOf, spreadFor, groupOutFactor, groupOutWords } from '../lib/picks/minutes-scenario';

// His minutes by scenario (Vincent, 2026-12-07: "we need to be better at predicting minutes like this. Look at the past,
// think of scenarios"): the parts, each on its own, with round coefficients.
const S = {
  w: { a: 0, bench: -2, hi: -0.5, lastd: 0.1, back1: -1, back3: -2, back10: -3, short_b: 1, short_s: 0.3, deep_b: -0.5, deep_s: -0.6, newSame_b: 0.4, newSame_s: 0.2, retSame_b: -0.3, retSame_s: -0.1, b2b_hi: -0.7, fav10_s: -1.5, dog10_s: -0.8, dog10_b: 0.6 },
  stats: ['back', 'returns', 'favourite'], center: 0, clip: [0.7, 1.4],
};
const base = { minutes: 24, start: true, missed: 0, dressed: 9, newSame: 0, retSame: 0, b2b: false, spread: null, last: 24, dec: 24 };

describe('the scenario’s minutes', () => {
  test('nothing around him: the board’s minutes, the level alone for a bench player and a 35-minute starter', () => {
    expect(scenarioMinutes(base, S)).toEqual({ tonight: 24, before: 24, delta: 0, rel: 1, parts: [] });
    expect(scenarioMinutes({ ...base, start: false }, S)).toMatchObject({ tonight: 22, delta: -2, rel: 1, parts: [] });   // the level moves the minutes, not the projection
    expect(scenarioMinutes({ ...base, minutes: 36, last: 36, dec: 36 }, S)).toMatchObject({ tonight: 33, rel: 1 });
    expect(scenarioMinutes({ ...base, minutes: 0 }, S)).toBeNull();
    expect(scenarioMinutes(base, null)).toBeNull();
  });
  test('back from an absence: eased in by how long he was away, and the projection follows', () => {
    expect(scenarioMinutes({ ...base, missed: 1 }, S)).toMatchObject({ tonight: 23, parts: [['rest', -1]], rel: 1 });   // a game or two: the minutes move, the projection does not
    expect(scenarioMinutes({ ...base, missed: 5 }, S)).toMatchObject({ tonight: 22, parts: [['back', -2]] });
    expect(scenarioMinutes({ ...base, missed: 5 }, S).rel).toBe(0.917);
    expect(scenarioMinutes({ ...base, missed: 12 }, S)).toMatchObject({ tonight: 21, parts: [['back', -3]], rel: 0.875 });
  });
  test('short-handed stretches the bench, a full team shortens it; neither moves the projection here (not in `stats`)', () => {
    const bench = { ...base, start: false };
    expect(scenarioMinutes({ ...bench, dressed: 6 }, S)).toMatchObject({ tonight: 25, parts: [['short', 3]], rel: 1 });
    expect(scenarioMinutes({ ...bench, dressed: 3 }, S)).toMatchObject({ tonight: 26, parts: [['short', 4]] });           // four at most
    expect(scenarioMinutes({ ...base, dressed: 6 }, S)).toMatchObject({ tonight: 24.9, parts: [['short', 0.9]] });
    expect(scenarioMinutes({ ...bench, dressed: 11 }, S)).toMatchObject({ tonight: 21, parts: [['deep', -1]] });
  });
  test('a rotation player of his group newly out, and one back', () => {
    const bench = { ...base, start: false };
    expect(scenarioMinutes({ ...bench, newSame: 30 }, S)).toMatchObject({ tonight: 23.2, parts: [['out', 1.2]], rel: 1 });
    expect(scenarioMinutes({ ...bench, retSame: 30 }, S)).toMatchObject({ tonight: 21.1, parts: [['returns', -0.9]], rel: 0.963 });
  });
  test('a back-to-back at 32+, a heavy favourite’s starters, an underdog’s bench', () => {
    expect(scenarioMinutes({ ...base, minutes: 34, last: 34, dec: 34, b2b: true }, S)).toMatchObject({ tonight: 31.3, parts: [['b2b', -0.7]] });
    expect(scenarioMinutes({ ...base, b2b: true }, S).parts).toEqual([]);
    expect(scenarioMinutes({ ...base, spread: -11.5 }, S)).toMatchObject({ tonight: 22.5, parts: [['favourite', -1.5]], rel: 0.938 });
    expect(scenarioMinutes({ ...base, start: false, spread: -11.5 }, S).parts).toEqual([]);
    expect(scenarioMinutes({ ...base, start: false, spread: 12 }, S).parts).toEqual([['underdog', 0.6]]);
  });
  test('the projection’s move is the named parts less their average, clipped', () => {
    expect(scenarioMinutes({ ...base, missed: 5 }, { ...S, center: -0.5 }).rel).toBe(0.938);   // (24 − 2 + 0.5) / 24
    expect(scenarioMinutes({ ...base, minutes: 8, last: 8, dec: 8, missed: 12 }, S).rel).toBe(0.7);
    expect(scenarioMinutes({ ...base, missed: 5, spread: -12 }, { ...S, stats: null }).rel).toBe(0.854);   // every part
  });
  test('groups and the spread', () => {
    expect(groupOf('C')).toBe('B');
    expect(groupOf('PF', 0.25)).toBe('B');
    expect(groupOf('PF', 0.15)).toBe('W');
    expect(groupOf('SG', 0.3)).toBe('G');
    expect(groupOf('F', 0.1)).toBe('W');
    expect(spreadFor('CLE -3.5', 'CLE')).toBe(-3.5);
    expect(spreadFor('CLE -3.5', 'ORL')).toBe(3.5);
    expect(spreadFor('EVEN', 'ORL')).toBeNull();
    expect(spreadFor(null, 'ORL')).toBeNull();
  });
});

// His position group's absences (Vincent, 2026-12-07: "reverse engineer every single player this season when he outperformed
// the model"): the one condition known before the tip that both seasons' big games share.
describe('his group out', () => {
  const GO = { cap: 3, per: { B: { B: { pts: 0.03, reb: 0.03 } }, W: { B: { reb: 0.03 } }, G: { G: { pts: 0.02 } } } };
  test('a big with bigs out takes 3% a player on rebounds, to three players', () => {
    expect(groupOutFactor('B', { B: 1 }, 'reb', GO)).toBe(1.03);
    expect(groupOutFactor('B', { B: 3, G: 2 }, 'reb', GO)).toBe(1.09);
    expect(groupOutFactor('B', { B: 5 }, 'reb', GO)).toBe(1.09);
    expect(groupOutFactor('W', { B: 2 }, 'reb', GO)).toBe(1.06);
    expect(groupOutFactor('G', { G: 2 }, 'pts', GO)).toBe(1.04);
  });
  test('nothing for another group, another stat, or without the spec', () => {
    expect(groupOutFactor('B', { G: 3 }, 'reb', GO)).toBeNull();
    expect(groupOutFactor('G', { G: 2 }, 'reb', GO)).toBeNull();
    expect(groupOutFactor('B', {}, 'reb', GO)).toBeNull();
    expect(groupOutFactor('B', { B: 2 }, 'reb', null)).toBeNull();
  });
  test('in words', () => {
    expect(groupOutWords({ B: 3 })).toBe('3 bigs out');
    expect(groupOutWords({ G: 1, B: 2 })).toBe('a guard and 2 bigs out');
    expect(groupOutWords({})).toBe('');
  });
});
