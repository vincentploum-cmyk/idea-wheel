import { describe, expect, test } from '@jest/globals';
import { project, blendRates, aimTerm, SHOTS_AIM, SHOT_BLOCK_FIT } from '@/lib/nhl-data/picks-pure';

// The shots read's aim term: a skater who puts a small share of his unblocked attempts on net is read up, a sharp
// one down, the league's share left alone, and a rate with no attempts on record is read as before.
// His attempts at the forwards' blocked share, so the blocked-attempts term (blockTerm) stays at 0 and the aim term reads alone.
const rates = (sog, iff) => ({ n: 20, sog, icf: iff > 0 ? iff * SHOT_BLOCK_FIT.league.F : 4, iff, g: 0.3, iscf: 2, toi: 17, toiL5: 17 });
const lam = (r) => project(r, { home: true, pos: 'RW' }).lamS;

describe('the aim term of the shots read', () => {
  test('the league share changes nothing; no attempts on record reads as before', () => {
    expect(aimTerm(rates(2, 2 / SHOTS_AIM.league))).toBeCloseTo(0, 6);
    expect(aimTerm({ sog: 2 })).toBe(0);
    expect(aimTerm({ sog: 2, iff: 0 })).toBe(0);
    expect(lam({ ...rates(2, 0), iff: undefined })).toBe(lam(rates(2, 2 / SHOTS_AIM.league)));
  });

  test('wild shooters read up, sharp ones down, held at the ends', () => {
    const wild = lam(rates(2, 3.6)); const even = lam(rates(2, 2 / SHOTS_AIM.league)); const sharp = lam(rates(2, 2.5));
    expect(wild).toBeGreaterThan(even);
    expect(sharp).toBeLessThan(even);
    expect(wild / even).toBeCloseTo((2 / 3.6 / SHOTS_AIM.league) ** SHOTS_AIM.b, 1);
    expect(Math.exp(aimTerm(rates(1, 10)))).toBeCloseTo(SHOTS_AIM.lo ** SHOTS_AIM.b, 6);
    expect(Math.exp(aimTerm(rates(3, 3)))).toBeCloseTo(SHOTS_AIM.hi ** SHOTS_AIM.b, 6);
  });

  test('blendRates carries his unblocked attempts', () => {
    const rows = Array.from({ length: 6 }, () => ({ sog: 2, icf: 5, iff: 4, g: 0, iscf: 1, toi: 16 }));
    expect(blendRates(rows, []).iff).toBe(4);
  });
});
