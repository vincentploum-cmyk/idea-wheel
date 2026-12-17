import { test, expect } from '@jest/globals';
import { skaterPoints } from '../lib/nhl-data/skater-points';
import { applyP1pCalibration } from '../lib/nhl-data/points-calibration';
import { highVolumeShots, pointsOf } from '../lib/nhl-data/picks-pure';
import { compactRow, skaterPointsReport } from '../lib/nhl-data/scorecard';
import { chanceAt } from '../lib/nhl-data/shuffle-pure';
import { indexModelRows } from '../lib/nhl-data/model-runs';

const s = {
  pos: 'RW', gp: 28, gpL5: 5, shotsSeason: 1.54, shotsL5: 2.2, icfSeason: 3.21, icfL5: 4.2,
  iffSeason: 2.61, iffL5: 3.6, iscfSeason: 1.54, iscfL5: 2, goalsSeason: 0.14, goalsL5: 0,
  astSeason: 0.21, astL5: 0.2, toiSeason: 12.42, toiL5: 13.85,
};
const fit = (over = {}, mode = 'on') => skaterPoints({ ...s, ...over }, false, 0.2056, 0.0215, 0.0628, 0.002, mode);

test('December holdout parity, missing input fallback and shadow mode', () => {
  expect(fit()).toMatchObject({ pfPoint1: 0.322, pfPoint2: 0.0633, p1pBase: 0.2056, p2pBase: 0.0215 });
  expect(fit({}, 'off')).toBeNull();
  expect(fit({}, 'shadow').p1pBase).toBeUndefined();
  for (const invalid of [{ gpL5: 0 }, { pos: 'G' }, { toiSeason: 0 }, { astL5: null }, { iffSeason: NaN }]) {
    expect(fit(invalid)).toBeNull();
  }
  for (const pos of ['C', 'LW', 'RW', 'D']) {
    const r = skaterPoints({ ...s, pos }, true, 0.3, 0.03, 0.9, 0.5, 'on');
    expect(r.pfPoint1).toBeGreaterThanOrEqual(0.9);
    expect(r.pfPoint2).toBeGreaterThanOrEqual(0.5);
    expect(r.pfPoint2).toBeLessThanOrEqual(r.pfPoint1);
  }
});

test('new runs retain both forecasts, skip double calibration and use fitted shuffle probabilities', () => {
  const r = { name: 'Test Player', team: 'CGY', ...fit(), p1p: 0.322, p2p: 0.0633, lambdaP: 1.3 };
  applyP1pCalibration([r], 'on');
  expect(r.p1p).toBe(0.322);
  const points = pointsOf(Object.values(indexModelRows([r]))[0]);
  expect(chanceAt({ points }, 'pts', 1)).toBe(0.322);
  expect(chanceAt({ points }, 'pts', 2)).toBe(0.063);
  expect(chanceAt({ points }, 'pts', 3)).toBeLessThanOrEqual(0.063);
  const result = skaterPointsReport([{ m: compactRow(r), actual: { pts: 1 } }, { m: {}, actual: { pts: 0 } }]);
  expect(result[0].base.n).toBe(1);
  expect(result[0].fit.brier).toBeLessThan(result[0].base.brier);
  expect(result[1].base.hit).toBe(0);
});

test('shots adjustment has no jump, keeps order and does not change low-volume reads', () => {
  expect(highVolumeShots(1.5)).toBe(1.5);
  expect(highVolumeShots(2.4)).toBe(2.4);
  expect(highVolumeShots(2.41)).toBeCloseTo(2.4085, 6);
  expect(highVolumeShots(3.4)).toBeCloseTo(3.25, 6);
});
