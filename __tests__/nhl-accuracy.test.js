import { describe, expect, test } from '@jest/globals';
import { accuracyReport, accuracyCell, ACCURACY_MARKETS, ACCURACY } from '../lib/nhl-data/accuracy-pure';

// Vincent, 2026-12-09: "These are things you should see earlier and suggest to me. Goal is to improve our accuracy."
const row = (i, extra = {}) => ({
  date: `2026-11-${String(10 + (i % 20)).padStart(2, '0')}`, pos: 'C', line: 2, venue: i % 2 ? 'H' : 'A', team: 'CAR', opp: `T${i % 8}`,
  study: { lamS: 2, lamG: 0.3, cur: 2, base: 2, n: 20 }, own: { own5: { sog: 2 } }, actual: { sog: i % 5, g: i % 4 === 0 ? 1 : 0 }, ...extra,
});

describe('the accuracy check', () => {
  test('a group read right is not flagged', () => {
    const rows = Array.from({ length: 1000 }, (_, i) => row(i));
    const a = accuracyReport(rows, { to: '2026-11-29' });
    expect(a.n).toBe(1000);
    expect(a.overall.sog).toMatchObject({ n: 1000, expected: 2, actual: 2, ratio: 1 });
    expect(a.flags.filter((f) => f.market === 'sog')).toEqual([]);
  });
  test('the Stankoven kind of miss: skaters well above last season shooting more than the read are flagged', () => {
    const hot = Array.from({ length: 900 }, (_, i) => row(i, { study: { lamS: 2, lamG: 0.3, cur: 2.8, base: 2, n: 25 }, actual: { sog: [2, 3, 2, 3, 2][i % 5] + (i % 3 === 0 ? 1 : 0), g: 0 } }));
    const calm = Array.from({ length: 600 }, (_, i) => row(i + 400));
    const a = accuracyReport([...hot, ...calm], { to: '2026-11-29' });
    const f = a.flags.find((x) => x.group === 'season' && x.value === '25%+ above last season' && x.market === 'sog');
    expect(f).toBeTruthy();
    expect(f.ratio).toBeGreaterThan(1.05);
    expect(f.text).toMatch(/This season against last season/);
    // flags are ordered by how many standard errors out
    for (let i = 1; i < a.flags.length; i++) expect(Math.abs(a.flags[i].z)).toBeLessThanOrEqual(Math.abs(a.flags[i - 1].z));
  });
  test('only the trailing three weeks count, groups under the game floor are left out', () => {
    const old = Array.from({ length: 500 }, (_, i) => ({ ...row(i), date: '2026-10-01' }));
    const recent = Array.from({ length: 200 }, (_, i) => row(i));
    const a = accuracyReport([...old, ...recent], { to: '2026-11-29' });
    expect(a.n).toBe(200);
    expect(a.from).toBe('2026-11-09');
    expect(a.groups.find((g) => g.key === 'slot').rows).toEqual([]);   // 200 < ACCURACY.minN
    expect(ACCURACY.minN).toBe(300);
  });
  test('a tail cell counts the games that reached the height', () => {
    const rows = [row(0, { actual: { sog: 5, g: 0 } }), row(1, { actual: { sog: 1, g: 0 } })];
    const c = accuracyCell(rows, ACCURACY_MARKETS.find((m) => m[0] === 's4'));
    expect(c.actual).toBe(1); expect(c.n).toBe(2); expect(c.expected).toBeGreaterThan(0.2);
    expect(accuracyReport([])).toBeNull();
  });
});
