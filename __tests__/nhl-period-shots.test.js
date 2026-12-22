import { describe, expect, test } from '@jest/globals';
import { periodLabel, periodShots, togglePeriod, withPeriodShots } from '../lib/nhl-data/period-shots-pure';
import { playerProfile } from '../lib/nhl-data/profile';

const row = (date, sp, extra = {}) => ({ date, gameId: date, playerId: 1, opp: 'STL', venue: 'H', pos: 'LW', line: 1, toi: 15, g: 0, a: 0, sog: 4, icf: 5, ...(sp ? { sp1: sp[0], sp2: sp[1], sp3: sp[2] } : {}), ...extra });

describe('the card’s shots by period', () => {
  test('the periods ticked add up; a game stored without them is no zero', () => {
    const g = row('2026-12-19', [1, 2, 0]);
    expect(['1', '2', '3', '13', '123'].map((s) => periodShots(g, s))).toEqual([1, 2, 0, 1, 3]);
    expect(withPeriodShots([g, row('2026-12-17', null)], '2').map((x) => x.per)).toEqual([2]);
  });
  test('ticking and unticking keeps the set in order', () => {
    expect(togglePeriod('3', '1')).toBe('13');
    expect(togglePeriod('13', '3')).toBe('1');
    expect(togglePeriod('1', '1')).toBe('');
    expect(periodLabel('13')).toBe('P1 + P3');
  });
  test('the profile carries the periods on its games and the tiles’ rates per set', () => {
    const p = playerProfile([row('2026-12-15', [0, 1, 1]), row('2026-12-17', null), row('2026-12-19', [1, 2, 0])], { opp: 'STL', venue: 'H' });
    expect(p.games.map((g) => g.sp1)).toEqual([0, null, 1]);
    expect(p.periodHits['1'][0.5].l5).toEqual({ hits: 1, gp: 2, rate: 0.5 });
    expect(p.periodHits['12'][1.5].h2h).toEqual({ hits: 1, gp: 2, rate: 0.5 });
    expect(p.hits.shots[2.5].l5.gp).toBe(3);
  });
});
