/**
 * The shuffle's points bar (Vincent, 2026-12-12: "add the points to the shuffle"): the run's λ points read as its
 * Poisson tail (the run's own 1+ figure ran high at the top), his own windows counting goals + assists, the board's
 * calibration not applied, and the board standing in for the study and the matchup read, which have no points.
 */
import { NHL_BARS, HEIGHTS, skaterRow, chanceAt, readAt, survivorsAt, lambdaOf } from '@/lib/nhl-data/shuffle-pure';
import { poissonAtLeast } from '@/lib/nhl-data/picks-pure';

const games = (list) => list.map(([g, a], i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, sog: 2, g, a }));
const cur = games([[1, 0], [0, 2], [0, 0], [1, 1], [0, 0], [0, 1], [0, 0], [2, 0], [0, 0], [0, 1]]);
const row = (lam, extra = {}) => ({ ...skaterRow({ id: 1, name: 'A', team: 'NJD', opp: 'BOS', pos: 'C', lamS: 3, lamG: 0.4, points: { lam, p1: 0.97, p2: 0.44 }, ...extra }, { cur }), cal: { sog: {}, g: {} } });

test('a points bar 1+ to 3+, floor 50%', () => {
  expect(NHL_BARS.find((b) => b.market === 'pts')).toMatchObject({ label: 'Points', unit: 'PTS', min: 1, max: 3, start: 1, floor: 0.5 });
  expect(HEIGHTS.pts).toEqual([1, 2, 3]);
});

test('the chance is the λ points\' Poisson tail, not the run\'s own 1+ figure, and no calibration', () => {
  const r = row(1.273);
  expect(chanceAt(r, 'pts', 1)).toBeCloseTo(poissonAtLeast(1.273, 1), 3);
  expect(chanceAt(r, 'pts', 1)).toBeLessThan(0.75);
  const read = readAt(r, 'pts', 2);
  expect(read.raw).toBeNull();
  expect(read.p).toBeCloseTo(poissonAtLeast(1.273, 2), 3);
});

test('his windows count goals + assists; the study and the matchup read fall back to the board', () => {
  const r = row(0.9);
  expect(r.own.l10.pts).toBe(0.9);   // 9 points in 10 games
  expect(r.own.cleared.l10.pts).toEqual([6, 3, 0]);
  expect(lambdaOf(r, 'pts', 'study')).toBeNull();
  expect(readAt(r, 'pts', 1, 'study')).toMatchObject({ from: 'model', fellBack: true });
  expect(chanceAt(r, 'pts', 1, 'l10')).toBeCloseTo(poissonAtLeast(0.9, 1), 3);
});

test('graded with goals + assists once final; a skater without a run is left off', () => {
  const done = { ...row(1.1), actual: { sog: 3, g: 0, pts: 2 } };
  expect(readAt(done, 'pts', 2)).toMatchObject({ got: 2, hit: true });
  const none = { ...row(null), points: null };
  expect(survivorsAt([done, none], 'pts', 1, 0.5).map((x) => x.row.id)).toEqual([1]);
});
