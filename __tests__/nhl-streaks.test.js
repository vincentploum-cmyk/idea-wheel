import { describe, expect, test } from '@jest/globals';
import { hotGoalsGoingIn, seasonLinesGoingIn, skaterStreaks, seasonStart } from '../lib/nhl-data/streaks';

const row = (date, gameId, playerId, name, team, opp, venue, pos, g, a, sog, line = 1) => ({ date, gameId, playerId, name, team, opp, venue, pos, g, a, sog, line });
const rows = [
  // Connor: goals in his last three, points in all four, 3+ SOG in all four.
  row('2026-10-01', 1, 1, 'Kyle Connor', 'WPG', 'DAL', 'H', 'LW', 0, 1, 5),
  row('2026-10-04', 2, 1, 'Kyle Connor', 'WPG', 'LAK', 'A', 'LW', 1, 0, 4),
  row('2026-10-08', 3, 1, 'Kyle Connor', 'WPG', 'VGK', 'H', 'LW', 2, 0, 6),
  row('2026-10-11', 4, 1, 'Kyle Connor', 'WPG', 'MIN', 'H', 'LW', 1, 1, 3),
  // Hagel: scored in game one only; blanked in game two; an assist in game three; shots fall off.
  row('2026-10-01', 5, 2, 'Brandon Hagel', 'TBL', 'BOS', 'A', 'LW', 1, 0, 3, 2),
  row('2026-10-05', 6, 2, 'Brandon Hagel', 'TBL', 'MTL', 'H', 'LW', 0, 0, 2, 2),
  row('2026-10-09', 7, 2, 'Brandon Hagel', 'TBL', 'DET', 'H', 'LW', 0, 1, 1, 2),
  // Larkin: no goal, no point, but 4+ shots in his last two games.
  row('2026-10-06', 11, 4, 'Dylan Larkin', 'DET', 'BUF', 'H', 'C', 0, 0, 2),
  row('2026-10-09', 12, 4, 'Dylan Larkin', 'DET', 'TOR', 'A', 'C', 0, 0, 4),
  row('2026-10-12', 13, 4, 'Dylan Larkin', 'DET', 'NYR', 'H', 'C', 0, 0, 5),
  // A quiet skater, and last season's games that never count.
  row('2026-10-01', 1, 3, 'Neal Pionk', 'WPG', 'DAL', 'H', 'D', 0, 0, 1),
  row('2026-04-10', 9, 3, 'Neal Pionk', 'WPG', 'CHI', 'H', 'D', 1, 0, 3),
  row('2026-04-12', 10, 3, 'Neal Pionk', 'WPG', 'STL', 'A', 'D', 1, 0, 3),
];

describe('skater streaks', () => {
  test('the season starts the previous July', () => {
    expect(seasonStart('2026-10-13')).toBe('2026-07-01');
    expect(seasonStart('2027-03-01')).toBe('2026-07-01');
  });
  test('counts current goal, point and 3+ SOG streaks from this season only, with tonight\'s opponent', () => {
    const s = skaterStreaks(rows, { date: '2026-10-13', games: [{ away: 'MIN', home: 'WPG' }] });
    expect(s.map((p) => p.name)).toEqual(['Kyle Connor', 'Dylan Larkin']); // Hagel's one goal and one-game point run fall under the floors; Pionk's streak was last season
    const c = s[0];
    expect(c).toMatchObject({ team: 'WPG', pos: 'LW', line: 1, gp: 4, goals: { streak: 3, l5: 4, l10: 4 }, points: { streak: 4, l5: 6 }, sog3: { streak: 4, l5: 18 }, sog4: { streak: 0, l5: 3 } }); // 3 shots last game ends the 4+ run
    expect(s[1]).toMatchObject({ name: 'Dylan Larkin', goals: { streak: 0 }, sog3: { streak: 2 }, sog4: { streak: 2, l5: 2 } }); // in on the 4+ SOG streak alone
    expect(c.last).toMatchObject({ date: '2026-10-11', opp: 'MIN', g: 1, a: 1, sog: 3 });
    expect(c.tonight).toEqual({ opp: 'MIN', venue: 'H' });
  });
  test('lower floors bring in a skater on goals over his last five, sorted by goal streak then those goals', () => {
    const s = skaterStreaks(rows, { date: '2026-10-13', min: { goals: 9, points: 9, sog3: 9, goalsL5: 1 } });
    expect(s.map((p) => p.name)).toEqual(['Kyle Connor', 'Brandon Hagel']); // no sog4 floor given: the 4+ run alone keeps nobody
    expect(s[1]).toMatchObject({ goals: { streak: 0, l5: 1 }, points: { streak: 1 }, sog3: { streak: 0 }, sog4: { streak: 0, l5: 0 }, tonight: null });
  });
});

describe('hotGoalsGoingIn', () => {
  test('a goal over the last three games played before the date, with the run of straight scoring games', () => {
    // Connor: 0, 1, 2, 1 goals. Into 10-13: 1 + 2 + 1 = 4 over three, a run of 3. Into 10-11 (that game left out): 3, a run of 2.
    expect(hotGoalsGoingIn(rows, '2026-10-13')).toMatchObject({ 1: { goals: 4, streak: 3 } });
    expect(hotGoalsGoingIn(rows, '2026-10-11')).toMatchObject({ 1: { goals: 3, streak: 2 } });
    // Into 10-05: Connor scored on 10-04, Hagel on 10-01; Pionk's three are 10-01 (blank) and last April's two goals,
    // last season filling in under three games, so hot without a run.
    expect(hotGoalsGoingIn(rows, '2026-10-05')).toEqual({ 1: { goals: 1, streak: 1 }, 2: { goals: 1, streak: 1 }, 3: { goals: 2, streak: 0 } });
    expect(hotGoalsGoingIn(rows, '2026-10-13', 5)).toEqual({});
  });
  test('a blank game inside the three does not break it; a goal four back no longer counts', () => {
    const r = (date, g) => ({ date, playerId: 9, g });
    const games = [r('2026-11-01', 3), r('2026-11-02', 0), r('2026-11-03', 0), r('2026-11-04', 0), r('2026-11-05', 1), r('2026-11-06', 0)];
    expect(hotGoalsGoingIn(games, '2026-11-07')).toEqual({ 9: { goals: 1, streak: 0 } }); // 0 + 1 + 0, blanked last game: hot without a run
    expect(hotGoalsGoingIn(games, '2026-11-05')).toEqual({}); // 0 + 0 + 0: the 3-goal night is four back
  });
});

describe('seasonLinesGoingIn', () => {
  test('goals, shots and games this season before the date; last season and the date itself left out', () => {
    // Connor into 10-11: 10-01, 10-04, 10-08 → 3 games, 0 + 1 + 2 goals, 5 + 4 + 6 shots. Pionk: last April does not count.
    const s = seasonLinesGoingIn(rows, '2026-10-11');
    expect(s[1]).toEqual({ gp: 3, g: 3, sog: 15 });
    expect(s[3]).toEqual({ gp: 1, g: 0, sog: 1 });
  });
});
