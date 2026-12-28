import { describe, expect, test } from '@jest/globals';
import { studyWeight, studyWeightGoals, blendRates, shotRate, curWeight, project, TEAM_SHOTS_FIT, GOALS_FIT, LEAGUE_PP_SOG, fromModel, blendProjection, formOf, isSoftThird, FORM, poissonAtLeast, shotsAtLeast, fairOdds, shotsAllowed, positionAllowed, isBackToBack, pickGame, notesFor, seasonYearOf, SHOTS_FLOOR, LEAGUE_POS, withActuals, hitOf } from '../lib/nhl-data/picks';
import { dRecentMatchup, D_RECENT, ppUnitOf, PP_UNIT_SHOTS, roleTerm, onPowerPlayUnit, SHOT_ROLE_FIT, SLOT_TOI, SHOT_RATE_MIX, blockTerm, SHOT_BLOCK_FIT, usualLine, promotedGoalsBump, GOALS_PROMOTED, NEW_MATES, lineBook, linematesOf, matesShare, newMatesBump, SHOT_LANE, isShotLane, D_SHOOTER, GOALS_SPIKE, goalsSpikeCut } from '../lib/nhl-data/picks-pure';

const game = (sog, icf = sog * 1.8, g = 0.3, iscf = 1.5, toi = 17) => ({ sog, icf, g, iscf, toi });

describe('tonight’s picks', () => {
  test('seasons run July to June', () => {
    expect(seasonYearOf('2026-10-08')).toBe(2026);
    expect(seasonYearOf('2027-04-01')).toBe(2026);
  });
  test('rates are this season’s alone, from his fifth game; last season is read by nothing (Vincent, 2026-12-14)', () => {
    const prev = Array.from({ length: 82 }, () => game(3));
    const cur = [game(5), game(6), game(4)];
    // Three games this season: no read, whatever last season holds (it stood in until 2026-12-14).
    expect(blendRates(cur, prev)).toBeNull();
    expect(blendRates(cur, [])).toBeNull();
    expect(blendRates([], prev)).toBeNull();
    // Five games this season: his own rate alone, the same with or without a last season.
    const five = blendRates([...cur, game(2), game(3)], prev);
    expect(five.sog).toBe(4); expect(five.held).toBe(false); expect(five.baseSog).toBeNull(); expect(five.baseG).toBeNull(); expect(five.base).toBe(0);
    expect(five).toEqual(blendRates([...cur, game(2), game(3)], []));
    // TOI is this season's; the last five games this season are the ice-time read.
    const t = blendRates([game(3, 5, 0, 1, 18), game(3, 5, 0, 1, 20), game(3, 5, 0, 1, 20), game(3, 5, 0, 1, 20), game(3, 5, 0, 1, 22), game(3, 5, 0, 1, 22)], Array.from({ length: 82 }, () => game(3, 5, 0.3, 1.5, 15)));
    expect(t.toi).toBeCloseTo(20.333, 3);
    expect(t.toiL5).toBeCloseTo(20.8, 9);
  });
  test('the projection is a multiplicative Poisson rate and the tails follow it', () => {
    const r = blendRates(Array.from({ length: 82 }, () => game(3.4, 6.5, 0.45, 2.3, 19)), []);
    const soft = { sog: 1.95, g: 0.26, iscfRatio: 1.2 }; const tough = { sog: 1.45, g: 0.17, iscfRatio: 0.8 };
    const p = project(r, { home: false, oppPos: soft, pos: 'C' });
    expect(p.lamS).toBeGreaterThan(3.1);
    expect(p.lamS).toBeLessThan(3.7);
    expect(p.p3).toBeCloseTo(shotsAtLeast(p.lamS, 3), 2);
    expect(p.p2).toBeGreaterThan(p.p3);
    expect(p.p3).toBeGreaterThan(p.p4);
    // A softer opponent, home ice and more ice time lift the rate; a back-to-back trims it; the top end does not run away.
    expect(project(r, { home: true, oppPos: soft, pos: 'C' }).lamS).toBeGreaterThan(p.lamS);
    expect(project(r, { home: false, oppPos: tough, pos: 'C' }).lamS).toBeLessThan(p.lamS);
    expect(project(r, { home: false, oppPos: tough, pos: 'C' }).p1g).toBeLessThan(p.p1g);
    expect(project(r, { home: false, oppPos: soft, pos: 'C', b2b: true }).lamS).toBeLessThan(p.lamS);
    expect(project(r, { home: false, oppPos: soft, pos: 'C', b2b: true }).lamG).toBeLessThan(p.lamG);
    // …and so does a better line: the shots read takes his line's normal shots, not his last five games' minutes (2026-12-08).
    expect(shotRate(r, 'C', 1)).toBeGreaterThan(shotRate(r, 'C', 4));
    // The minutes term (SHOT_ROLE_FIT, 2026-12-14) is nil when his minutes are his line's: same shooting, a first line's
    // minutes on line 1 reads above a second line's minutes on line 2.
    const at = (toi) => blendRates(Array.from({ length: 30 }, () => game(3.4, 6.5, 0.45, 2.3, toi)), Array.from({ length: 82 }, () => game(3.4, 6.5, 0.45, 2.3, toi)));
    expect(project(at(18.38), { home: false, oppPos: soft, pos: 'C', line: 1 }).lamS).toBeGreaterThan(project(at(16.55), { home: false, oppPos: soft, pos: 'C', line: 2 }).lamS);
    // One standard deviation of the position read (~0.25 shots per skater) is worth about 10% of the rate.
    expect(project(r, { home: false, oppPos: { sog: 1.95, g: 0.2 }, pos: 'C' }).lamS / project(r, { home: false, oppPos: { sog: 1.7, g: 0.2 }, pos: 'C' }).lamS).toBeCloseTo(1.1, 1);
    // Without a read for the opponent the league figure for the position stands in.
    expect(project(r, { home: false, pos: 'RW' }).lamS).toBeCloseTo(project(r, { home: false, oppPos: LEAGUE_POS.RW, pos: 'RW' }).lamS, 6);
    const star = blendRates(Array.from({ length: 80 }, () => game(4.4, 8, 0.66, 3.6, 21)), []);
    expect(project(star, { home: false, oppPos: LEAGUE_POS.C, pos: 'C' }).lamS).toBeLessThan(4.6);
    expect(project(star, { home: false, oppPos: LEAGUE_POS.C, pos: 'C' }).lamS).toBeGreaterThan(3.8);
    expect(project(star, { home: false, oppPos: LEAGUE_POS.C, pos: 'C' }).p1g).toBeGreaterThan(0.35);   // no power-play read of his own: the league's for a C
    // A hot start regresses within the season: eleven games at 0.82 goals read about 5% under the same rate over 82 (GOAL_RATE_SHRINK = 8, on the refit's 0.17 weight for his goals); last season is not read.
    const hot = blendRates(Array.from({ length: 11 }, () => game(4.4, 8, 0.82, 4.3, 21)), Array.from({ length: 82 }, () => game(3.4, 6.5, 0.48, 3.3, 21)));
    const full = blendRates(Array.from({ length: 82 }, () => game(4.4, 8, 0.82, 4.3, 21)), []);
    expect(project(hot, { home: true, pos: 'LW' }).lamG / project(full, { home: true, pos: 'LW' }).lamG).toBeCloseTo(0.945, 2);
    // His shots a game are a weighted average of this season's (weighted by his games, plus the 1 last season had) and his
    // line's (SHOT_RATE_MIX, refitted without last season on 2026-12-14); goals read as before.
    const M = SHOT_RATE_MIX;
    expect(M).toMatchObject({ cur0: 0.30, cur30: 3.0, base: 1, slot: 1.1 });
    const wc11 = M.cur0 + (M.cur30 - M.cur0) * 6 / 25;
    expect(curWeight(3)).toBeCloseTo(M.cur0, 9);
    expect(curWeight(30)).toBeCloseTo(M.cur30, 9);
    expect(curWeight(60)).toBeCloseTo(M.cur30, 9);
    expect(shotRate(hot, 'LW', 2)).toBeCloseTo(((wc11 + 1) * 4.4 + M.slot * 1.96) / (wc11 + 1 + M.slot), 6);
    expect(shotRate(hot, 'LW', null)).toBeCloseTo(4.4, 6);                  // no line: this season's alone (last season's 3.4 not read)
    expect(shotRate(full, 'LW', null)).toBeCloseTo(4.4, 6);
    // More minutes lately lift the read (his last five over his season, ^0.29, held to 0.7 .. 1.3).
    expect(shotRate({ ...hot, toiL5: 23.1, toi: 21 }, 'LW', null) / shotRate(hot, 'LW', null)).toBeCloseTo(1.1 ** 0.29, 6);
    expect(shotRate({ ...hot, toiL5: 40, toi: 20 }, 'LW', null) / shotRate(hot, 'LW', null)).toBeCloseTo(1.3 ** 0.29, 6);
    // Stankoven, 2026-12-08: 2.96 a game over 28, 2.21 last season, line 2 — this season now carries more than last season's.
    const stank = blendRates(Array.from({ length: 28 }, () => game(2.96, 5.4, 0.3, 2.0, 16.6)), Array.from({ length: 82 }, () => game(2.21, 4.1, 0.25, 1.6, 15.8)));
    expect(shotRate(stank, 'C', 2)).toBeGreaterThan(2.5);
    expect(shotRate(stank, 'C', 2)).toBeLessThan(2.96);
    expect(hot.sog).toBeCloseTo(4.4, 9);                                  // every other reader keeps this season's rate
    // Burakovsky, 2026-12-08: 0.54 a game over 13, 1.07 last season, posted on line 1: a first-line forward's shots, not a fourth-liner's 0.64.
    const quiet = blendRates(Array.from({ length: 13 }, () => game(0.54, 1.2, 0.05, 0.4, 11.2)), Array.from({ length: 82 }, () => game(1.07, 2.2, 0.15, 0.9, 15.6)));
    // Since 2026-12-14 his 11.2 minutes against a first line's 18.4 trim that x0.89 (SHOT_ROLE_FIT): forwards on line 1 at
    // 0.8x its minutes or less were read 1.65 and took 1.53 (210 games of 2026-27; the role read 1.54).
    const onOne = project(quiet, { home: true, pos: 'LW', line: 1 });
    expect(onOne.lamS).toBeGreaterThan(1.0);
    expect(onOne.lamS).toBeLessThan(1.1);
    expect(onOne.p3).toBeGreaterThan(0.08);
    expect(onOne.lamS).toBeGreaterThan(project(quiet, { home: true, pos: 'LW', line: 4 }).lamS * 1.1);
    expect(onOne.lamG).toBe(project(quiet, { home: true, pos: 'LW' }).lamG);   // goals do not read the line
    // A league-average top-six forward lands near the league's figures.
    const avg = blendRates(Array.from({ length: 82 }, () => game(1.73, 3.1, 0.23, 1.2, 16.3)), []);
    expect(project(avg, { home: false, oppPos: LEAGUE_POS.C, pos: 'C' }).lamS).toBeCloseTo(1.73, 0);
    expect(project(avg, { home: false, oppPos: LEAGUE_POS.C, pos: 'C' }).lamG).toBeCloseTo(0.23, 0);
  });
  test('goals read the chances the opponent gives up at his position, his minutes and his power-play shots (GOALS_FIT, 2026-12-04)', () => {
    const r = { n: 20, sog: 2.5, icf: 4.6, g: 0.3, iscf: 2.2, toi: 19, toiL5: 19, ppSog: 0.5 };
    const at = (oppPos, extra = {}) => project({ ...r, ...extra }, { home: false, oppPos, pos: 'C' }).lamG;
    // the matchup: the chances ratio to the power GOALS_FIT.opp; the goals allowed at the position no longer move it
    expect(at({ sog: 1.7, g: 0.23, iscfRatio: 1.3 }) / at({ sog: 1.7, g: 0.23, iscfRatio: 1 })).toBeCloseTo(Math.pow(1.3, GOALS_FIT.opp), 1);
    expect(at({ sog: 1.7, g: 0.4, iscfRatio: 1 })).toBe(at({ sog: 1.7, g: 0.1, iscfRatio: 1 }));
    expect(at(null)).toBe(at({ sog: 1.7, g: 0.23, iscfRatio: 1 }));
    // more minutes lately and more power-play shots lift his goals; without his own power-play read the position's league figure stands in
    expect(at(null, { toiL5: 22 })).toBeGreaterThan(at(null));
    expect(at(null, { ppSog: 1.2 })).toBeGreaterThan(at(null));
    expect(at(null, { ppSog: null })).toBe(at(null, { ppSog: LEAGUE_PP_SOG.C }));
    // the table carries the shrunk chances ratio per cell: a cell over two games barely moves off the league
    const row = (opp, pos, iscf, gameId) => ({ opp, pos, iscf, sog: 2, g: 0, gameId });
    const rows = [];
    for (let i = 0; i < 20; i++) for (const [team, v] of [['SJS', 3.5], ['BOS', 1], ['NYR', 2], ['DAL', 2]]) rows.push(row(team, 'C', v, `${team}${i}`));
    rows.push(row('UTA', 'C', 4, 'u1'));   // one game at 1.6x the league's 2.5
    const t = positionAllowed(rows, []);
    expect(t.read('SJS', 'C').iscfRatio).toBeCloseTo(((3.5 * 20 + 2.5 * 5) / 25) / 2.5, 2);
    expect(t.read('BOS', 'C').iscfRatio).toBe(0.6);   // floored
    expect(t.read('UTA', 'C').iscfRatio).toBeCloseTo(((4 + 2.5 * 5) / 6) / 2.5, 2);
    // his power-play shots: the rows that carry the column, five of them at least
    const g = (ppSog) => ({ sog: 2, icf: 4, g: 0.3, iscf: 2, toi: 18, ppSog });
    expect(blendRates([g(1), g(1), g(0), g(0), g(1), g(null)], []).ppSog).toBe(0.6);
    expect(blendRates([g(1), g(null), g(null), g(null), g(null)], []).ppSog).toBeNull();
  });
  test('the opponent as a team beside its position cell (TEAM_SHOTS_FIT, 2026-11-13)', () => {
    const r = { n: 20, sog: 2.5, icf: 4.6, g: 0.3, iscf: 2.2, toi: 18, toiL5: 18 };
    const at = (oppPos, oppTeam) => project(r, { home: false, oppPos, pos: 'C', oppTeam });
    const lg = 28;
    // a league-average team and cell: the formula as it was; and so without a team read
    expect(at(LEAGUE_POS.C, { sog: lg, games: 15, league: lg }).lamS).toBe(at(LEAGUE_POS.C, null).lamS);
    expect(at({ sog: 2.1, g: 0.2 }, null).lamS).toBe(project(r, { home: false, oppPos: { sog: 2.1, g: 0.2 }, pos: 'C' }).lamS);
    // a loose team lifts, a tight one lowers; goals untouched
    expect(at(LEAGUE_POS.C, { sog: 31, games: 15, league: lg }).lamS).toBeGreaterThan(at(LEAGUE_POS.C, null).lamS);
    expect(at(LEAGUE_POS.C, { sog: 25, games: 15, league: lg }).lamS).toBeLessThan(at(LEAGUE_POS.C, null).lamS);
    expect(at(LEAGUE_POS.C, { sog: 31, games: 15, league: lg }).lamG).toBe(at(LEAGUE_POS.C, null).lamG);
    // the team's ratio to the power 0.63, its games shrunk to the league at games / (games + 5)
    const raw = (oppPos, oppTeam) => {
      const ratio = ((oppTeam.sog * oppTeam.games + lg * 5) / (oppTeam.games + 5)) / lg;
      return Math.pow(ratio, TEAM_SHOTS_FIT.team) * Math.pow(oppPos.sog / LEAGUE_POS.C.sog, TEAM_SHOTS_FIT.cell);
    };
    const loose = { sog: 31, games: 15, league: lg };
    expect(at(LEAGUE_POS.C, loose).lamS / at(LEAGUE_POS.C, null).lamS).toBeCloseTo(raw(LEAGUE_POS.C, loose), 1);
    expect(at(LEAGUE_POS.C, { sog: 31, games: 2, league: lg }).lamS).toBeLessThan(at(LEAGUE_POS.C, loose).lamS);   // two games say less
    // the cell keeps 0.687 - 0.53 of its say once the team is read: a soft cell on an average team lifts less than before
    const soft = { sog: 2.1, g: 0.2 }; const avgTeam = { sog: lg, games: 15, league: lg };
    expect(at(soft, avgTeam).lamS).toBeGreaterThan(at(LEAGUE_POS.C, avgTeam).lamS);
    expect(at(soft, avgTeam).lamS).toBeLessThan(at(soft, null).lamS);
    expect(TEAM_SHOTS_FIT).toEqual({ team: 0.63, cell: -0.53, k: 5 });
  });
  test('the green shots lane: x1.04 for a line 1-2 forward when all four shots cells are top 11 (SHOT_LANE, 2026-12-17)', () => {
    expect(SHOT_LANE).toEqual({ mult: 1.04, rank: 11, lines: [1, 2], keys: ['sog', 'icf', 'iff', 'iscf'] });
    // Lehkonen on Dec 16: Shots #2, ICF #3, IFF #3, iSCF #4
    expect(isShotLane({ g: 20, sog: 2, icf: 3, iff: 3, iscf: 4 })).toBe(true);
    expect(isShotLane({ sog: 11, icf: 11, iff: 11, iscf: 11 })).toBe(true);
    expect(isShotLane({ sog: 2, icf: 3, iff: 12, iscf: 4 })).toBe(false);   // one cell out
    expect(isShotLane({ sog: 2, icf: 3, iff: 3 })).toBe(false);             // a cell missing
    expect(isShotLane(null)).toBe(false);
    const r = { n: 20, sog: 2.5, icf: 4.6, g: 0.3, iscf: 2.2, toi: 18, toiL5: 18 };
    const at = (pos, line, shotLane) => project(r, { home: true, oppPos: LEAGUE_POS[pos], pos, line, shotLane });
    for (const pos of ['C', 'LW', 'RW']) {
      for (const line of [1, 2]) {
        const off = at(pos, line, false); const on = at(pos, line, true);
        expect(on.lamS / off.lamS).toBeCloseTo(1.04, 2);
        expect(on.p3).toBeGreaterThan(off.p3);
        expect(on.lamG).toBe(off.lamG);   // goals as they were
      }
      expect(at(pos, 3, true)).toEqual(at(pos, 3, false));
      expect(at(pos, null, true)).toEqual(at(pos, null, false));
    }
    expect(at('D', 1, true)).toEqual(at('D', 1, false));
  });
  test('the shooting D: at 1.6+ shots no team cut below neutral, and x1.05 (D_SHOOTER, 2026-12-17)', () => {
    expect(D_SHOOTER).toEqual({ min: 1.6, mult: 1.05 });
    const lg = 28;
    const tight = { sog: 24, games: 30, league: lg }; const avg = { sog: lg, games: 30, league: lg }; const loose = { sog: 32, games: 30, league: lg };
    const ratio = (t) => ((t.sog * t.games + lg * 5) / (t.games + 5)) / lg;
    const shooter = { n: 30, sog: 2.4, icf: 5.2, g: 0.15, iscf: 1.0, toi: 23, toiL5: 23 };
    const quiet = { n: 30, sog: 1.0, icf: 2.2, g: 0.05, iscf: 0.4, toi: 18, toiL5: 18 };
    const at = (rates, oppTeam, pos = 'D') => project(rates, { home: true, oppPos: LEAGUE_POS[pos], pos, line: 1, oppTeam });
    // the formula as it was, for the comparison: a skater read without the rule is the C read's shape; here, by hand
    const base = at(shooter, avg).lamS / D_SHOOTER.mult;   // an average team: no team part, so only the x1.05
    expect(base).toBeGreaterThan(D_SHOOTER.min);
    // a tight team no longer cuts him: the same read as an average team
    expect(at(shooter, tight).lamS).toBeCloseTo(at(shooter, avg).lamS, 1);
    // a loose team still lifts him, at its usual 0.63 power, x1.05
    expect(at(shooter, loose).lamS / at(shooter, avg).lamS).toBeCloseTo(Math.pow(ratio(loose), 0.63), 1);
    // a D under 1.6: as it was, the tight team's cut kept and no x1.05
    expect(at(quiet, tight).lamS / at(quiet, avg).lamS).toBeCloseTo(Math.pow(ratio(tight), 0.63), 1);
    expect(at(quiet, avg).lamS).toBeLessThan(D_SHOOTER.min);
    // forwards: as they were
    const fwd = { n: 30, sog: 3.2, icf: 6.0, g: 0.3, iscf: 2.4, toi: 19, toiL5: 19 };
    expect(at(fwd, tight, 'C').lamS / at(fwd, avg, 'C').lamS).toBeCloseTo(Math.pow(ratio(tight), 0.63), 1);
  });
  test('the opponent\'s recent goal spike at his position trims his goals (GOALS_SPIKE, 2026-12-17)', () => {
    expect(GOALS_SPIKE).toEqual({ games: 10, k: 0.02, cap: 1.6, b: -0.3 });
    expect(goalsSpikeCut(null, 'C')).toBe(1);
    expect(goalsSpikeCut({ goalsRecent: { C: 0.6 } }, 'C')).toBe(1);   // fewer lately: as it was
    expect(goalsSpikeCut({ goalsRecent: { C: 1 } }, 'C')).toBe(1);
    expect(goalsSpikeCut({ goalsRecent: { C: 1.3 } }, 'C')).toBeCloseTo(Math.pow(1.3, -0.3), 6);
    expect(goalsSpikeCut({ goalsRecent: { C: 3 } }, 'C')).toBeCloseTo(Math.pow(1.6, -0.3), 6);   // held to 1.6
    expect(goalsSpikeCut({ goalsRecent: { C: 1.3 } }, 'D')).toBe(1);   // another position's cell
    // the table: goals a skater at the position over the team's last 10 games against its season, from its 10th game
    const rows = [];
    const add = (k, goalsAtC) => {
      const d = `2026-10-${String(k + 1).padStart(2, '0')}`;
      for (let i = 0; i < 4; i++) rows.push({ opp: 'SEA', gameId: 2026020000 + k, date: d, pos: 'C', sog: 2, g: i < goalsAtC ? 1 : 0, iscf: 1 });
      for (let i = 0; i < 6; i++) rows.push({ opp: 'SEA', gameId: 2026020000 + k, date: d, pos: 'D', sog: 1, g: 0, iscf: 0 });
    };
    for (let k = 0; k < 10; k++) add(k, 0);
    for (let k = 10; k < 20; k++) add(k, 1);
    const t = shotsAllowed(rows).teams.SEA;
    // season: 10 goals over 80 C skater-games (0.125); last 10: 10 over 40 (0.25)
    expect(t.goalsRecent.C).toBeCloseTo((0.25 + 0.02) / (0.125 + 0.02), 3);
    expect(t.goalsRecent.D).toBe(1);
    expect(shotsAllowed(rows.filter((r) => r.gameId < 2026020009)).teams.SEA.goalsRecent).toBeUndefined();   // nine games: none
    // through the read: goals trimmed by the cut, shots untouched
    const r = { n: 20, sog: 2.5, icf: 4.6, g: 0.3, iscf: 2.2, toi: 18, toiL5: 18 };
    const lg = 28;
    const at = (goalsRecent) => project(r, { home: true, oppPos: LEAGUE_POS.C, pos: 'C', line: 2, oppTeam: { sog: lg, games: 20, league: lg, goalsRecent } });
    expect(at({ C: 1.5 }).lamG / at(null).lamG).toBeCloseTo(Math.pow(1.5, -0.3), 1);
    expect(at({ C: 1.5 }).p1g).toBeLessThan(at(null).p1g);
    expect(at({ C: 1.5 }).lamS).toBe(at(null).lamS);
    expect(at({ C: 0.7 })).toEqual(at(null));
  });
  test('with a saved run the row carries the model’s own numbers, the study’s beside them', () => {
    const study = { lamS: 3.08, p3: 0.59, p4: 0.37, p1g: 0.4 };
    const row = fromModel({ sog: 4.1, g: 0.7, p2s: 0.93, p3s: 0.85, p4s: 0.78, p1g: 0.5 }, study);
    expect(row).toMatchObject({ lamS: 4.1, lamG: 0.7, p2: 0.93, p3: 0.85, p4: 0.78, p1g: 0.5, ladder: 'run', study: { p3: 0.59, p4: 0.37, p1g: 0.4 } });
    // The run's matchup goal λ rides along for the shuffle and the scorecard; null when the run lacks it.
    expect(row.lamGOpp).toBeNull();
    expect(fromModel({ sog: 4.1, g: 0.7, gOpp: 0.8124 }).lamGOpp).toBe(0.812);   // three decimals, like the λ
    // The run carries no 2+: it comes off the λ and never sits below the run's 3+.
    const noP2 = fromModel({ sog: 4.1, g: 0.7, p3s: 0.85, p4s: 0.78, p1g: 0.5 });
    expect(noP2).toMatchObject({ p3: 0.85, p4: 0.78, ladder: 'run' });
    expect(noP2.p2).toBeGreaterThanOrEqual(0.85);
    // An inverted pair (4+ above 3+) is read off the λ instead.
    const odd = fromModel({ sog: 0.16, g: 0.1, p3s: 0.2, p4s: 0.25, p1g: 0.1 });
    expect(odd.ladder).toBe('lambda');
    expect(odd.p3).toBeLessThan(0.01);
    expect(odd.p2).toBeGreaterThanOrEqual(odd.p3);
    // A probability the run did not carry is read off its λ; no shots rate, no row.
    expect(fromModel({ sog: 3, g: 0.4 }).p3).toBeCloseTo(shotsAtLeast(3, 3), 2);
    expect(fromModel({ sog: 3, g: 0.4 }).p1g).toBeCloseTo(1 - Math.exp(-0.4), 2);
    // The run's λ keep their three decimals, so the shuffle's tail at 1+ is the run's own 1+ G figure.
    expect(fromModel({ sog: 3.94, g: 0.564 })).toMatchObject({ lamS: 3.94, lamG: 0.564 });
    expect(poissonAtLeast(fromModel({ sog: 3.94, g: 0.564 }).lamG, 1)).toBeCloseTo(0.431, 3);
    expect(fromModel({ sog: 3, g: 0.4 }).study).toBeNull();
    expect(fromModel(null, study)).toBeNull();
    expect(fromModel({ sog: null, p3s: 0.6 }, study)).toBeNull();
  });
  test('poisson tails and break-even prices', () => {
    expect(poissonAtLeast(3, 3)).toBeCloseTo(0.5768, 3);
    expect(poissonAtLeast(1, 1)).toBeCloseTo(0.6321, 3);
    expect(fairOdds(0.68)).toBe('-213');
    expect(fairOdds(0.43)).toBe('+133');
    expect(fairOdds(0.5)).toBe('-100');
    expect(fairOdds(0)).toBe('—');
  });
  test('shots allowed per game and the rank, 1 = allows the most', () => {
    const rows = [
      { opp: 'BUF', gameId: 1, sog: 20 }, { opp: 'BUF', gameId: 1, sog: 15 }, { opp: 'BUF', gameId: 2, sog: 30 },
      { opp: 'CAR', gameId: 3, sog: 10 }, { opp: 'CAR', gameId: 3, sog: 12 },
    ];
    const a = shotsAllowed(rows);
    expect(a.teams.BUF).toEqual({ games: 2, sog: 32.5, rank: 1, iscf15: null });
    expect(a.teams.CAR).toEqual({ games: 1, sog: 22, rank: 2, iscf15: null });
    expect(a.league).toBe(27.25);
    expect(a.teamCount).toBe(2);
  });
  test('what each team allows per skater at a position, this season’s table, with ranks', () => {
    const row = (opp, pos, sog, g, gameId) => ({ opp, pos, sog, g, gameId });
    // This season: BUF has given C skaters 2.5 shots a game over two games, CAR 1.0 over one.
    const cur = [row('BUF', 'C', 3, 1, 1), row('BUF', 'C', 2, 0, 1), row('BUF', 'C', 3, 0, 2), row('BUF', 'C', 2, 0, 2), row('CAR', 'C', 1, 0, 3), row('CAR', 'C', 1, 0, 3), row('BUF', 'D', 1, 0, 1)];
    // Last season: BUF 1.5 to C over 20 games, CAR 2.0 over 20; TOR only last season.
    const prev = [];
    for (let i = 0; i < 20; i++) { prev.push(row('BUF', 'C', 1.5, 0.2, 100 + i), row('CAR', 'C', 2, 0.3, 200 + i), row('TOR', 'C', 1.7, 0.25, 300 + i)); }
    const a = positionAllowed(cur, prev);
    // This season's table alone (Vincent's call, 2026-10-27): BUF C 2.5 over two games, last season's 1.5 kept beside it for the record.
    expect(a.read('BUF', 'C').sog).toBe(2.5);
    expect(a.read('BUF', 'C').g).toBe(0.25);
    expect(a.read('BUF', 'C')).toMatchObject({ games: 2, prevGames: 20, curSog: 2.5, prevSog: 1.5, held: false });
    expect(a.read('CAR', 'C').sog).toBe(1);
    // TOR: no game yet this season, last season's regular season stands in (held); BUF D: this season only (no 10-game base last season).
    expect(a.read('TOR', 'C')).toMatchObject({ games: 0, sog: 1.7, prevSog: 1.7, held: true });
    expect(a.read('BUF', 'D')).toMatchObject({ games: 1, sog: 1, prevSog: null, held: false });
    expect(a.read('BUF', 'LW')).toBeNull();
    expect(a.read('NYR', 'C')).toBeNull();
    // Ranks: 1 = allows the most to the position. BUF 2.5 > TOR 1.7 (held) > CAR 1.0.
    expect(a.read('BUF', 'C').rankSog).toBe(1);
    expect(a.read('TOR', 'C').rankSog).toBe(2);
    expect(a.read('CAR', 'C').rankSog).toBe(3);
    expect(a.read('BUF', 'C').rankG).toBe(1);
    expect(a.read('CAR', 'C').rankG).toBe(3);
    expect(a.teamCount).toBe(3);
  });
  test('a team is on a back-to-back when its last stored game was the day before', () => {
    const last = { BUF: '2026-10-14', CAR: '2026-10-13' };
    expect(isBackToBack(last, 'BUF', '2026-10-15')).toBe(true);
    expect(isBackToBack(last, 'CAR', '2026-10-15')).toBe(false);
    expect(isBackToBack(last, 'TOR', '2026-10-15')).toBe(false);
    expect(isBackToBack(last, 'BUF', '2026-11-01')).toBe(false);
  });
  test('every skater over the floor is a pick; below it the best one is marked as a fallback', () => {
    const c = (name, p3, p1g) => ({ id: name, name, p3, p1g, lamS: p3 * 5, lamG: p1g });
    const g = pickGame([c('A', 0.7, 0.2), c('B', 0.55, 0.4), c('C', 0.4, 0.36), c('D', 0.3, 0.1), c('E', 0.2, 0.05), c('F', 0.1, 0.02)]);
    // Two over the floor, filled to three with the next best, marked under; then the next three.
    expect(g.shots.map((x) => [x.name, x.under])).toEqual([['A', false], ['B', false], ['C', true]]);
    expect(g.shotsFallback).toBe(false);
    expect(g.nextShots.map((x) => x.name)).toEqual(['D', 'E', 'F']);
    expect(g.goals.map((x) => [x.name, x.under])).toEqual([['B', false], ['C', false], ['A', true]]);
    expect(g.nextGoals.map((x) => x.name)).toEqual(['D', 'E', 'F']);
    // Five over the floor: the top four, the fifth on the next line.
    const five = pickGame([c('A', 0.7, 0.5), c('B', 0.6, 0.5), c('C', 0.55, 0.5), c('D', 0.52, 0.5), c('E', 0.5, 0.5), c('F', 0.2, 0.1)]);
    expect(five.shots.map((x) => x.name)).toEqual(['A', 'B', 'C', 'D']);
    expect(five.shots.every((x) => !x.under)).toBe(true);
    expect(five.nextShots.map((x) => x.name)).toEqual(['E', 'F']);
    // Nobody over the floor: three rows, all under, and the fallback flag for the notes.
    const thin = pickGame([c('A', 0.43, 0.28), c('B', 0.4, 0.2), c('C', 0.3, 0.1), c('D', 0.2, 0.1)]);
    expect(thin.shots.map((x) => x.name)).toEqual(['A', 'B', 'C']);
    expect(thin.shots.every((x) => x.under)).toBe(true);
    expect(thin.shotsFallback).toBe(true);
    expect(thin.goalsFallback).toBe(true);
    expect(thin.nextShots.map((x) => x.name)).toEqual(['D']);
    // Fewer than three skaters: what there is.
    expect(pickGame([c('A', 0.43, 0.28)]).shots.map((x) => x.name)).toEqual(['A']);
    expect(SHOTS_FLOOR).toBe(0.5);
  });
  test('the notes read the picks: soft spots, the richest game, environment plays, near-ties, thin games, lineups', () => {
    const c = (name, opp, p3, p1g, sog, oppRank, under = false) => ({ name, opp, p3, p1g, rates: { sog }, oppRank, under });
    // Rank 1 = allows the most, as every table on the site ranks (PropFinder's All row, shotsAllowed): STL, #32, is the stingiest and never a soft spot.
    const allowed = { teamCount: 32, teams: { BUF: { sog: 33.1, rank: 1 }, PHI: { sog: 32, rank: 2 }, STL: { sog: 25, rank: 32 }, TBL: { sog: 29, rank: 8 } } };
    const games = [
      { away: 'DAL', home: 'BUF', shots: [c('Tage Thompson', 'BUF', 0.74, 0.48, 3.4, 1), c('Jason Robertson', 'BUF', 0.57, 0.49, 3.6, 1)], goals: [c('Jason Robertson', 'BUF', 0.57, 0.49, 3.6, 1), c('Tage Thompson', 'BUF', 0.74, 0.48, 3.4, 1)], shotsFallback: false, goalsFallback: false },
      // A fill-in under the floor (Eklund) is neither an environment play nor part of a near-tie.
      { away: 'PHI', home: 'OTT', shots: [c('Dylan Cozens', 'PHI', 0.56, 0.27, 2.5, 2), c('Tim Stutzle', 'PHI', 0.54, 0.36, 2.42, 2), c('William Eklund', 'PHI', 0.49, 0.2, 2.3, 2, true)], goals: [c('Tim Stutzle', 'PHI', 0.54, 0.36, 2.42, 2)], shotsFallback: false, goalsFallback: false },
      { away: 'SJS', home: 'STL', shots: [c('Dylan Holloway', 'SJS', 0.43, 0.28, 2.75, 20)], goals: [c('Dylan Holloway', 'SJS', 0.43, 0.28, 2.75, 20)], shotsFallback: true, goalsFallback: true },
      { away: 'MIN', home: 'TBL', shots: [c('A', 'TBL', 0.71, 0.48, 3, 8), c('B', 'MIN', 0.7, 0.46, 3.3, 31), c('C', 'MIN', 0.63, 0.56, 3.4, 31)], goals: [c('C', 'MIN', 0.63, 0.56, 3.4, 31), c('D', 'TBL', 0.5, 0.5, 3, 8), c('A', 'TBL', 0.71, 0.48, 3, 8)], shotsFallback: false, goalsFallback: false },
    ];
    const notes = notesFor(games, allowed, { total: 8, gamedaytweets: 6, roster: 2, carried: 1 });
    const kinds = notes.map((n) => n.kind);
    expect(kinds).toEqual(['soft', 'rich', 'env', 'tie', 'thin', 'lineups']);
    expect(notes[0].text).toContain('BUF has allowed the most shots in the league so far (33.1 a game, #1 of 32): Thompson and Robertson get that matchup.');
    expect(notes[0].text).toContain('PHI has allowed the second most shots');
    expect(notes[0].text).not.toContain('STL');
    expect(notes[1].text).toBe('MIN @ TBL is the richest game: 3 shooters over 55% for 3+ and 3 scorers over 40%.');
    expect(notes[2].text).toContain('Cozens and Stutzle are environment plays: PHI allows the #2 most shots in the league');
    // The table named when it is PropFinder's (the All row on the tab the rink opens on).
    expect(notesFor(games, { ...allowed, source: 'propfinder' }, null)[0].text).toContain('(33.1 a game, #1 of 32, PropFinder’s table)');
    expect(notes[3].text).toContain('A and B (3+ shots)');
    expect(notes[3].text).toContain('Robertson and Thompson (1+ goal)');
    expect(notes[4].text).toContain('SJS @ STL has no real pick either way: nobody is over 50% for 3+ shots or 35% for a goal, so the rows there are the best available.');
    expect(notes[5].text).toBe("Lineups: beat writers' lines for 6, the roster for 2 of 8 teams, with 1 slot carried from an earlier game. Check scratches before puck drop.");
    // An exact two-point gap is a near-tie, whatever the floating point makes of 0.56 - 0.54 or 0.5 - 0.48.
    expect(notes[3].text).toContain('Cozens and Stutzle (3+ shots)');
    expect(notes[3].text).toContain('D and A (1+ goal)');
    expect(notes[3].text).not.toContain('B and C');   // seven points apart
  });
  test('the environment note: one sentence per opponent, each with its rank; no rank is no environment play', () => {
    const c = (name, opp, p3, p1g, sog, oppRank) => ({ name, opp, p3, p1g, rates: { sog }, oppRank, under: false });
    const allowed = { teamCount: 32, teams: {} };
    const env = (games) => notesFor(games, allowed, null).filter((n) => n.kind === 'env').map((n) => n.text);
    // Both sides face a top-five defense: each shooter is named with his own opponent.
    const both = env([{ away: 'DAL', home: 'BUF', shots: [c('Mavrik Bourque', 'BUF', 0.56, 0.2, 2.5, 2), c('Jack Quinn', 'DAL', 0.52, 0.2, 2.4, 4)], goals: [], shotsFallback: false, goalsFallback: false }]);
    expect(both).toHaveLength(2);
    expect(both[0]).toMatch(/^Bourque is an environment play: BUF allows the #2 most shots/);
    expect(both[1]).toMatch(/^Quinn is an environment play: DAL allows the #4 most shots/);
    // The opponent's first game, no PropFinder table: no rank, no "#null".
    const none = notesFor([{ away: 'TOR', home: 'MTL', shots: [c('Auston Matthews', 'MTL', 0.56, 0.2, 2.4, null), c('William Nylander', 'MTL', 0.52, 0.2, 2.4, null)], goals: [], shotsFallback: false, goalsFallback: false }], allowed, null);
    expect(none.filter((n) => n.kind === 'env')).toEqual([]);
    expect(none.some((n) => n.text.includes('#null'))).toBe(false);
  });
  test("the lineups note names Daily Faceoff's lines, the counts adding up to the teams", () => {
    expect(notesFor([], { teams: {} }, { total: 4, carried: 0, dailyfaceoff: 4 }).at(-1).text).toBe("Lineups: Daily Faceoff's lines for 4 of 4 teams. Check scratches before puck drop.");
    expect(notesFor([], { teams: {} }, { total: 6, carried: 0, gamedaytweets: 2, lineup: 1, dailyfaceoff: 3 }).at(-1).text).toBe("Lineups: beat writers' lines for 2, NHL.com for 1, Daily Faceoff's lines for 3 of 6 teams. Check scratches before puck drop.");
  });
});

describe('grading the picks on the box score', () => {
  const cands = [{ id: 1, name: 'A', p3: 0.6 }, { id: 2, name: 'B', p3: 0.55 }, { id: 3, name: 'C', p3: 0.5 }];
  test('a stored game puts each skater’s shots and goals on his row; a missing row is DNP (null); before the game nothing is set', () => {
    const graded = withActuals(cands, [{ id: 1, sog: 4, g: 1 }, { id: 2, sog: '2', g: 0 }, { id: 99, sog: 7, g: 0 }]);
    expect(graded[0].actual).toEqual({ sog: 4, g: 1 });
    expect(graded[1].actual).toEqual({ sog: 2, g: 0 });
    expect(graded[2].actual).toBeNull();
    expect(withActuals(cands, undefined)[0].actual).toBeUndefined();
  });
  test('hitOf reads the market floor off the box score', () => {
    const [a, b, c] = withActuals(cands, [{ id: 1, sog: 4, g: 1 }, { id: 2, sog: 2, g: 0 }]);
    expect(hitOf(a, 'sog', 3)).toBe(true);
    expect(hitOf(a, 'sog', 4)).toBe(true);
    expect(hitOf(b, 'sog', 3)).toBe(false);
    expect(hitOf(b, 'sog', 2)).toBe(true);
    expect(hitOf(b, 'g', 1)).toBe(false);
    expect(hitOf(c, 'sog', 3)).toBeNull();
    expect(hitOf(cands[0], 'sog', 3)).toBeNull();
  });
  test('pickGame keeps the grade on the rows it picks', () => {
    const picked = pickGame(withActuals(cands.map((c) => ({ ...c, lamS: 3, p1g: 0.3, lamG: 0.3 })), [{ id: 1, sog: 3, g: 0 }]));
    expect(picked.shots[0]).toMatchObject({ id: 1, actual: { sog: 3, g: 0 } });
    expect(picked.shots[1].actual).toBeNull();
  });
});

describe('picks: blending the model with the study', () => {
  const model = fromModel({ sog: 3.0, g: 0.4, p3s: 0.6, p4s: 0.35, p1g: 0.33 });
  const study = { lamS: 2.0, lamG: 0.2, p3: 0.32, p4: 0.14, p1g: 0.18 };
  test('λ is the weighted mean, the odds its Poisson tails, both sides kept', () => {
    const b = blendProjection(model, study, 0.5);
    expect(b.lamS).toBe(2.5); expect(b.lamG).toBe(0.3); expect(b.blend).toBe(0.5); expect(b.ladder).toBe('blend');
    expect(b.p3).toBeCloseTo(shotsAtLeast(2.5, 3), 2); expect(b.p4).toBeCloseTo(shotsAtLeast(2.5, 4), 2); expect(b.p1g).toBeCloseTo(1 - Math.exp(-0.3), 2);
    expect(b.p2).toBeGreaterThanOrEqual(b.p3); expect(b.p3).toBeGreaterThanOrEqual(b.p4);
    expect(b.model).toMatchObject({ lamS: 3, p3: 0.6 }); expect(b.study).toMatchObject({ lamS: 2, p3: 0.32 });
    expect(blendProjection(model, study, 1).lamS).toBe(2); expect(blendProjection(model, study, 2).lamS).toBe(2);
    expect(blendProjection(fromModel({ sog: 3.0, g: 0.4, gOpp: 0.5 }), study, 0.5).lamGOpp).toBe(0.5);   // the matchup λ rides through the blend untouched
  });
  test('a goals-only share: shots stay the run’s, goals take the study’s λ (the board since 2026-10-27)', () => {
    const g = blendProjection(model, study, 0, 1);
    expect(g.lamS).toBe(3); expect(g.p3).toBe(0.6); expect(g.p4).toBe(0.35); expect(g.ladder).toBe('run'); expect(g.blend).toBe(0);
    expect(g.lamG).toBe(0.2); expect(g.p1g).toBeCloseTo(1 - Math.exp(-0.2), 2); expect(g.blendG).toBe(1);
    expect(g.model).toMatchObject({ lamG: 0.4, p1g: 0.33 }); expect(g.study).toMatchObject({ lamG: 0.2 });
    expect(blendProjection(model, study, 0, 0)).toBe(model);
    expect(blendProjection(model, study, 0.5, 0).lamG).toBe(0.4);   // a goals share of 0 keeps the run's goal λ
    expect(studyWeightGoals({})).toBe(1); expect(studyWeightGoals({ NHL_PICKS_STUDY_WEIGHT_GOALS: '0' })).toBe(0);
    expect(studyWeightGoals({ NHL_PICKS_STUDY_WEIGHT_GOALS: '0.5' })).toBe(0.5); expect(studyWeightGoals({ NHL_PICKS_STUDY_WEIGHT_GOALS: '2' })).toBe(1);
    expect(studyWeight({})).toBe(0); expect(studyWeight({ NHL_PICKS_STUDY_WEIGHT: '0.5' })).toBe(0.5);
  });
  test('off without a weight, a study read or a model row', () => {
    expect(blendProjection(model, study, 0)).toBe(model);
    expect(blendProjection(model, null, 0.5)).toBe(model);
    expect(blendProjection(null, study, 0.5)).toBeNull();
  });
});

describe('picks: form flags and the soft third', () => {
  const g = (sog, goals) => ({ sog, g: goals, icf: sog + 2, iscf: 1, toi: 18 });
  test('shots: hot at 1.4x his rate over the last five, cold at 0.7x, five games needed', () => {
    const prev = Array.from({ length: 20 }, () => g(2, 0));
    // His rate is this season's: five quiet games at one shot, then 3 / 4 / 3 / 3 / 4 (rate 2.2, last five 3.4).
    const quiet = Array.from({ length: 5 }, () => g(1, 0)); const burst = [g(3, 0), g(4, 0), g(3, 0), g(3, 0), g(4, 0)];
    const rates = blendRates([...quiet, ...burst], prev);
    const f = formOf([...quiet, ...burst], prev, rates);
    expect(f.sogL5).toBe(3.4); expect(f.sogRatio).toBeGreaterThanOrEqual(FORM.hotShots); expect(f.hotS).toBe(true); expect(f.coldS).toBe(false);
    const busy = Array.from({ length: 5 }, () => g(3, 0)); const dip = [g(1, 0), g(0, 0), g(1, 0), g(1, 0), g(0, 0)];
    const cold = formOf([...busy, ...dip], prev, blendRates([...busy, ...dip], prev));
    expect(cold.coldS).toBe(true); expect(cold.hotS).toBe(false);
    // under five games this season there is no rate (no last season since 2026-12-14), so no flag
    expect(blendRates([g(5, 0)], prev)).toBeNull();
    expect(formOf([], [], rates)).toBeNull();
    expect(formOf([g(2, 0)], [], rates).sogRatio).toBeNull();
  });
  test('goals: hot at three in the last five; cold = none in ten when his rate owed him one and a half', () => {
    const prev = Array.from({ length: 20 }, () => g(2, 0.3));
    const hot = formOf([g(2, 1), g(3, 0), g(2, 2), g(1, 0), g(2, 1)], prev, blendRates([g(2, 1), g(3, 0), g(2, 2), g(1, 0), g(2, 1)], prev));
    expect(hot.gL5).toBe(4); expect(hot.hotG).toBe(true); expect(hot.coldG).toBe(false);
    // Three goals in his first five, then ten dry: his rate (0.2 a game) owed him two.
    const dry = [g(2, 1), g(2, 1), g(2, 1), g(2, 0), g(2, 0), ...Array.from({ length: 10 }, () => g(2, 0))];
    const cold = formOf(dry, prev, blendRates(dry, prev));
    expect(cold.gL10).toBe(0); expect(cold.coldG).toBe(true); expect(cold.hotG).toBe(false);
    // a 0.07-a-game defenseman is never cold
    const dprev = Array.from({ length: 20 }, () => g(1, 0.07));
    const ddry = [g(1, 1), ...Array.from({ length: 14 }, () => g(1, 0))];   // one goal in fifteen: 0.07 a game
    expect(formOf(ddry, dprev, blendRates(ddry, dprev)).coldG).toBe(false);
  });
  test('the soft third of a ranked table', () => {
    expect(isSoftThird(1, 32)).toBe(true); expect(isSoftThird(11, 32)).toBe(true); expect(isSoftThird(12, 32)).toBe(false);
    expect(isSoftThird(null, 32)).toBe(false); expect(isSoftThird(3, 0)).toBe(false);
  });
});

describe('the shots tail is wider than a Poisson (SHOTS_NB_SIZE, 2026-12-09)', () => {
  test('same mean, more weight at 4+ and 5+, the 3+ about where it was; goals stay Poisson', async () => {
    const { shotsAtLeast, tailAtLeast, SHOTS_NB_SIZE } = await import('../lib/nhl-data/picks-pure');
    expect(SHOTS_NB_SIZE).toBe(25);
    // mean check: sum of P(X >= k) over k >= 1 is the mean
    let mean = 0; for (let k = 1; k < 60; k++) mean += shotsAtLeast(2.3, k);
    expect(mean).toBeCloseTo(2.3, 4);
    expect(shotsAtLeast(2.3, 5)).toBeGreaterThan(poissonAtLeast(2.3, 5));
    expect(shotsAtLeast(2.3, 4)).toBeGreaterThan(poissonAtLeast(2.3, 4));
    expect(Math.abs(shotsAtLeast(2.3, 3) - poissonAtLeast(2.3, 3))).toBeLessThan(0.01);
    expect(shotsAtLeast(2.3, 0)).toBe(1);
    expect(tailAtLeast('g', 0.4, 2)).toBe(poissonAtLeast(0.4, 2));
    expect(tailAtLeast('sog', 2.3, 5)).toBe(shotsAtLeast(2.3, 5));
  });
});

describe('goals read the opponent\'s chances allowed over its last 15 (RECENT_CHANCES, 2026-12-09)', () => {
  test('a team leaking chances lately lifts every skater\'s goals, a tight one trims them; shots do not move', async () => {
    const { recentChancesTerm, RECENT_CHANCES } = await import('../lib/nhl-data/picks-pure');
    expect(RECENT_CHANCES).toMatchObject({ games: 15, min: 8, w: 0.4 });
    const r = { n: 20, sog: 2.5, icf: 4.6, iff: 3.8, g: 0.3, iscf: 2.2, toi: 19, toiL5: 19, ppSog: 0.5 };
    const base = { sog: 28, games: 20, league: 28 };
    const leaky = project(r, { home: false, pos: 'C', oppTeam: { ...base, iscf15: 30.6, iscf15League: 26.5 } });
    const plain = project(r, { home: false, pos: 'C', oppTeam: base });
    const tight = project(r, { home: false, pos: 'C', oppTeam: { ...base, iscf15: 22, iscf15League: 26.5 } });
    expect(leaky.lamG / plain.lamG).toBeCloseTo((30.6 / 26.5) ** 0.4, 2);   // SEA on 2026-12-08: about 1.06x
    expect(tight.lamG).toBeLessThan(plain.lamG);
    expect(leaky.lamS).toBe(plain.lamS);
    expect(recentChancesTerm({ iscf15: 99, iscf15League: 20 })).toBeCloseTo(0.4 * Math.log(1.6), 9);   // held to 1.6
    expect(recentChancesTerm({ iscf15: null, iscf15League: 26 })).toBe(0);
  });
  test('shotsAllowed carries each team\'s last-15 chances allowed from its 8th game, and the league\'s', () => {
    const rows = [];
    for (let g = 1; g <= 20; g++) {
      rows.push({ date: `2026-11-${String(g).padStart(2, '0')}`, gameId: g, team: 'X', opp: 'SEA', sog: 30, iscf: g > 5 ? 30 : 10 });
      rows.push({ date: `2026-11-${String(g).padStart(2, '0')}`, gameId: 100 + g, team: 'Y', opp: 'NYI', sog: 25, iscf: 20 });
    }
    rows.push({ date: '2026-11-01', gameId: 500, team: 'Z', opp: 'NEW', sog: 20, iscf: 20 });
    const a = shotsAllowed(rows);
    expect(a.teams.SEA.iscf15).toBe(30);       // games 6..20 only
    expect(a.teams.NEW.iscf15).toBeNull();     // one game: under 8
    expect(a.iscf15League).toBe(25);
  });
});

describe('Vincent\'s goals rule (MATCHUP_GOALS, 2026-12-09)', () => {
  test('a line 1-2 forward facing a top-3 team at his position on both L10 and L15 chances allowed gets 1.24x his goals', async () => {
    const { matchupGoalsBump, MATCHUP_GOALS } = await import('../lib/nhl-data/picks-pure');
    expect(MATCHUP_GOALS).toEqual({ top: 3, bump: 1.24, windows: [10, 15] });
    const opp = { sog: 28, games: 20, league: 28, iscfRanks: { C: { 10: 2, 15: 3 }, LW: { 10: 1, 15: 6 }, D: { 10: 1, 15: 1 } } };
    expect(matchupGoalsBump(opp, 'C', 2)).toBe(1.24);
    expect(matchupGoalsBump(opp, 'C', 3)).toBe(1);      // third line: no
    expect(matchupGoalsBump(opp, 'LW', 1)).toBe(1);     // one window only: no
    expect(matchupGoalsBump(opp, 'D', 1)).toBe(1);      // defensemen: no
    expect(matchupGoalsBump(opp, 'RW', 1)).toBe(1);     // no ranks: no
    const r = { n: 20, sog: 2.5, icf: 4.6, iff: 3.8, g: 0.3, iscf: 2.2, toi: 19, toiL5: 19, ppSog: 0.5 };
    const on = project(r, { home: false, pos: 'C', line: 2, oppTeam: opp });
    const off = project(r, { home: false, pos: 'C', line: 3, oppTeam: opp });
    const offNoRule = project(r, { home: false, pos: 'C', line: 3, oppTeam: { ...opp, iscfRanks: null } });
    expect(off.lamG).toBe(offNoRule.lamG);
    expect(on.lamS).toBe(project(r, { home: false, pos: 'C', line: 2, oppTeam: { ...opp, iscfRanks: null } }).lamS);   // shots untouched
    expect(on.lamG / project(r, { home: false, pos: 'C', line: 2, oppTeam: { ...opp, iscfRanks: null } }).lamG).toBeCloseTo(1.24, 1);
  });
  test('shotsAllowed ranks every team at giving up chances to each position over its last 10 and 15', () => {
    const rows = [];
    const teams = ['SEA', 'ANA', 'NYR', 'BOS'];
    teams.forEach((opp, i) => { for (let g = 1; g <= 16; g++) rows.push({ date: `2026-11-${String(g).padStart(2, '0')}`, gameId: i * 100 + g, team: 'X', opp, pos: 'C', sog: 2, iscf: 10 - i }); });
    const a = shotsAllowed(rows);
    expect(a.teams.SEA.iscfRanks.C).toEqual({ 10: 1, 15: 1 });
    expect(a.teams.BOS.iscfRanks.C).toEqual({ 10: 4, 15: 4 });
  });
});

describe('the shots read: blocked attempts (SHOT_BLOCK_FIT, 2026-12-14)', () => {
  test('his iCF over his iFF against his position\'s, held to 0.75 .. 1.35, at ^0.45', () => {
    const b = SHOT_BLOCK_FIT.b;
    // A forward with 4 attempts a game, 2.8 unblocked: 1.43 against the forwards' 1.28, read x1.05.
    expect(blockTerm({ icf: 4, iff: 2.8 }, 'C')).toBeCloseTo(b * Math.log(4 / 2.8 / 1.28), 6);
    expect(Math.exp(blockTerm({ icf: 4, iff: 2.8 }, 'LW'))).toBeCloseTo(1.05, 2);
    // A defenseman is read against the defensemen's 1.57: the same ratio is about average for him.
    expect(blockTerm({ icf: 1.57, iff: 1 }, 'D')).toBeCloseTo(0, 6);
    expect(blockTerm({ icf: 1.57, iff: 1 }, 'RW')).toBeGreaterThan(0);
    // Held at the ends.
    expect(blockTerm({ icf: 6, iff: 2 }, 'C')).toBeCloseTo(b * Math.log(SHOT_BLOCK_FIT.hi), 6);
    expect(blockTerm({ icf: 2, iff: 2 }, 'D')).toBeCloseTo(b * Math.log(SHOT_BLOCK_FIT.lo), 6);
    // No attempts on record: no term.
    expect(blockTerm({ icf: 3 }, 'C')).toBe(0);
    expect(blockTerm({ icf: 0, iff: 0 }, 'C')).toBe(0);
    expect(blockTerm(null, 'C')).toBe(0);
  });
  test('it moves the shots read and leaves the goals read alone', () => {
    const rows = (icf, iff) => Array.from({ length: 20 }, () => ({ ...game(2.2, icf), iff }));
    const blocked = blendRates(rows(4.4, 2.8), []); const clean = blendRates(rows(4.4, 3.6), []);
    const a = project(blocked, { home: true, pos: 'C', line: 2 }); const c = project(clean, { home: true, pos: 'C', line: 2 });
    expect(a.lamS).toBeGreaterThan(c.lamS);
    expect(a.p3).toBeGreaterThan(c.p3);
    expect(a.lamG).toBe(c.lamG);
  });
});

describe('the goals read: promotions (GOALS_PROMOTED, 2026-12-14)', () => {
  const lined = (lines) => lines.map((line) => ({ ...game(1.1, 2, 0.15, 1.4, 11.1), line }));
  test('his usual line is the median of his last ten stored games that carry one, from his fifth', () => {
    expect(usualLine(lined([4, 4, 4, 4, 4]))).toBe(4);
    expect(usualLine(lined([4, 4, 4, 4]))).toBe(null);
    expect(usualLine(lined([4, null, 4, 4, null, 4]))).toBe(null);   // four games with a line
    // Kapanen on Dec 14: a fourth-liner all season, posted on line 2 on Dec 12.
    expect(usualLine(lined([4, 4, 4, 4, 4, 4, 4, 4, 4, 2]))).toBe(4);
    // The last ten only: a forward who moved up for good reads his new line.
    expect(usualLine(lined([4, 4, 4, 4, 4, 4, 2, 2, 2, 2, 2, 2, 2, 2]))).toBe(2);
    // An even count takes the upper middle.
    expect(usualLine(lined([1, 1, 1, 2, 2, 2]))).toBe(2);
    expect(usualLine([])).toBe(null);
    expect(usualLine(null)).toBe(null);
  });
  test('a forward posted two or more lines above his usual line reads x1.25 goals', () => {
    const r = { usualLine: 4 };
    expect(promotedGoalsBump(r, 'RW', 2)).toBe(GOALS_PROMOTED.bump);
    expect(promotedGoalsBump(r, 'C', 1)).toBe(GOALS_PROMOTED.bump);
    expect(promotedGoalsBump({ usualLine: 3 }, 'LW', 1)).toBe(GOALS_PROMOTED.bump);
    // One line up, his own line, or down: nothing.
    expect(promotedGoalsBump(r, 'RW', 3)).toBe(1);
    expect(promotedGoalsBump({ usualLine: 2 }, 'RW', 2)).toBe(1);
    expect(promotedGoalsBump({ usualLine: 1 }, 'RW', 3)).toBe(1);
    // Defensemen, no posted line, or no usual line: nothing.
    expect(promotedGoalsBump({ usualLine: 3 }, 'D', 1)).toBe(1);
    expect(promotedGoalsBump(r, 'RW', null)).toBe(1);
    expect(promotedGoalsBump({ usualLine: null }, 'RW', 1)).toBe(1);
    expect(promotedGoalsBump(null, 'RW', 1)).toBe(1);
  });
  test('it moves the goals read and leaves the shots read alone', () => {
    const rates = blendRates(lined([4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4]), []);
    expect(rates.usualLine).toBe(4);
    const up = project(rates, { home: true, pos: 'RW', line: 2 });
    const same = project({ ...rates, usualLine: 2 }, { home: true, pos: 'RW', line: 2 });
    expect(up.lamS).toBe(same.lamS);
    expect(up.p3).toBe(same.p3);
    expect(up.lamG / same.lamG).toBeCloseTo(GOALS_PROMOTED.bump, 1);
    expect(up.p1g).toBeGreaterThan(same.p1g);
  });
});

describe('the goals read: new linemates (NEW_MATES, 2026-12-22)', () => {
  // Man 1 on line 2 with 2 and 3 in games 1-4, with 8 and 9 in game 5.
  const row = (gameId, playerId, line, pos = 'LW') => ({ ...game(1.1, 2, 0.15, 1.4, 16), gameId, playerId, team: 'EDM', pos, line });
  const rows = [1, 2, 3, 4, 5].flatMap((g) => [row(g, 1, 2), row(g, 2, g < 5 ? 2 : 3), row(g, 3, g < 5 ? 2 : 3), row(g, 8, g < 5 ? 3 : 2), row(g, 9, g < 5 ? 1 : 2), row(g, 20, 2, 'D')]);
  const book = lineBook(rows); const his = rows.filter((r) => r.playerId === 1);
  const men = (...ids) => ids.map((id) => ({ id, pos: 'LW', line: 2 }));
  test('the part of his last five games with tonight\'s two linemates', () => {
    expect(matesShare(his, [2, 3], book)).toBeCloseTo(0.8, 6);
    expect(matesShare(his, [8, 9], book)).toBeCloseTo(0.2, 6);
    expect(matesShare(his, [2, 9], book)).toBeCloseTo(0.5, 6);
    expect(matesShare(his, [20, 77], book)).toBe(0);             // a defenseman on "2" is no linemate
    expect(matesShare(his.slice(0, 2), [8, 9], book)).toBeNull(); // under three games with a line
    expect(matesShare(his, null, book)).toBeNull();
  });
  test('linemates are the two other forwards of a full, known line', () => {
    expect(linematesOf({ id: 1, pos: 'LW', line: 2 }, [...men(1, 2, 3), { id: 20, pos: 'D', line: 2 }, { id: 7, pos: 'C', line: 1 }])).toEqual([2, 3]);
    expect(linematesOf({ id: 1, pos: 'LW', line: 2 }, men(1, 2))).toBeNull();
    expect(linematesOf({ id: 1, pos: 'LW', line: 2 }, men(1, 2, null))).toBeNull();
    expect(linematesOf({ id: 20, pos: 'D', line: 2 }, men(1, 2, 3))).toBeNull();
    expect(linematesOf({ id: 1, pos: 'LW', line: null }, men(1, 2, 3))).toBeNull();
  });
  test('a quarter or less reads x1.10 goals; shots, defensemen and settled lines stay', () => {
    const rates = { ...blendRates(his, []), g: 0.6 };
    const at = (mates, pos = 'LW') => project(rates, { home: true, pos, line: 2, mates });
    expect(newMatesBump(0.25, 'C')).toBe(NEW_MATES.bump); expect(newMatesBump(0.3, 'C')).toBe(1); expect(newMatesBump(null, 'C')).toBe(1); expect(newMatesBump(0, 'D')).toBe(1);
    expect(at(0).lamG / at(0.8).lamG).toBeCloseTo(NEW_MATES.bump, 1);
    expect(at(0).lamG).toBeGreaterThan(at(0.8).lamG);
    expect(at(0).lamS).toBe(at(0.8).lamS);
    expect(at(null)).toEqual(at(0.8)); expect(at(0, 'D')).toEqual(at(null, 'D'));
  });
});

describe('the shots read: role (SHOT_ROLE_FIT, 2026-12-14)', () => {
  const rates = (toi, extra = {}) => ({ n: 23, held: false, toi, ...extra });
  test('his minutes over his posted line\'s, held to 0.6 .. 1.6, at ^0.22', () => {
    // Ehlers on Dec 13: LW3 at 16.1 minutes a game against a third line's 14.39.
    expect(roleTerm(rates(16.1), 'LW', 3)).toBeCloseTo(0.22 * Math.log(16.1 / SLOT_TOI.F[2]), 6);
    expect(Math.exp(roleTerm(rates(16.1), 'LW', 3))).toBeCloseTo(1.025, 3);
    expect(roleTerm(rates(SLOT_TOI.D[0]), 'D', 1)).toBeCloseTo(0, 6);
    expect(roleTerm(rates(30), 'C', 4)).toBeCloseTo(SHOT_ROLE_FIT.minutes * Math.log(SHOT_ROLE_FIT.hi), 6);
    expect(roleTerm(rates(5), 'C', 1)).toBeCloseTo(SHOT_ROLE_FIT.minutes * Math.log(SHOT_ROLE_FIT.lo), 6);
    expect(roleTerm(rates(20), 'D', 5)).toBeCloseTo(0.22 * Math.log(20 / SLOT_TOI.D[2]), 6);   // past the last pair reads as the last pair
    // No posted line, no minutes, or a rate standing in from last season: no minutes term.
    expect(roleTerm(rates(16), 'C', null)).toBe(0);
    expect(roleTerm(rates(0), 'C', 2)).toBe(0);
    expect(roleTerm(rates(16, { held: true }), 'C', 4)).toBe(0);
    expect(roleTerm(null, 'C', 2)).toBe(0);
  });
  test('a defenseman reads higher against a team soft on defensemen over its last 15; a forward does not', () => {
    const rows = Array.from({ length: 15 }, (_, i) => [['STL', 12], ['OTT', 6]].map(([opp, sog]) => ({ opp, gameId: i * 2 + (opp === 'STL' ? 1 : 2), date: `2026-11-${10 + i}`, pos: 'D', sog, iscf: 1, g: 0 }))).flat();
    const t = shotsAllowed(rows).teams;
    expect([t.STL.dSog15, t.OTT.dSog15]).toEqual([1.333, 0.667]);
    expect(shotsAllowed(rows.slice(0, 20)).teams.STL.dSog15).toBeUndefined();   // ten games: none yet
    expect(dRecentMatchup({ dSog15: 1.333 }, 'D')).toBeCloseTo(1.333 ** D_RECENT.pow, 6);
    expect([dRecentMatchup({ dSog15: 1.333 }, 'C'), dRecentMatchup(null, 'D'), dRecentMatchup({ dSog15: null }, 'D')]).toEqual([1, 1, 1]);
    const r = blendRates(Array.from({ length: 20 }, () => game(2, 4, 0.1, 1, 20)), []);
    const at = (dSog15) => project(r, { home: true, pos: 'D', line: 2, oppTeam: { dSog15 } });
    expect(at(1.333).p3).toBeGreaterThan(at(0.667).p3); expect(at(1.333).lamG).toBe(at(0.667).lamG);
  });
  test('on a posted power-play unit he reads higher, off both lower; nothing until both are posted, and goals untouched', () => {
    const units = { pp1: ['A One'], pp2: ['B Two'] };
    expect([ppUnitOf(units, 'A One'), ppUnitOf(units, 'B Two'), ppUnitOf(units, 'C Three')]).toEqual([1, 2, 0]);
    expect(ppUnitOf({ pp1: ['A One'], pp2: [] }, 'C Three')).toBeNull(); expect(ppUnitOf(null, 'A One')).toBeNull();
    const r = blendRates(Array.from({ length: 20 }, () => game(3, 6, 0.4, 3, 18)), []);
    const at = (ppUnit) => project(r, { home: true, pos: 'C', line: 2, ppUnit });
    expect(at(1).lamS).toBeGreaterThan(at(null).lamS); expect(at(2).lamS).toBe(at(1).lamS); expect(at(0).lamS).toBeLessThan(at(null).lamS);
    expect(at(0).lamS / at(null).lamS).toBeCloseTo(PP_UNIT_SHOTS.off, 2);
    expect(at(0).lamG).toBe(at(1).lamG);
  });
  test('a defenseman on the first power-play unit reads x1.10; a forward on it does not', () => {
    expect(roleTerm(rates(SLOT_TOI.D[1]), 'D', 2, true)).toBeCloseTo(SHOT_ROLE_FIT.pp1D, 6);
    expect(roleTerm(rates(SLOT_TOI.F[0]), 'C', 1, true)).toBeCloseTo(0, 6);
    expect(roleTerm(rates(10, { held: true }), 'D', 3, true)).toBeCloseTo(SHOT_ROLE_FIT.pp1D, 6);
    const d = blendRates(Array.from({ length: 20 }, () => game(2, 4, 0.1, 1, 19.97)), Array.from({ length: 82 }, () => game(2, 4, 0.1, 1, 19.97)));
    const on = project(d, { home: true, pos: 'D', line: 2, pp1: true }); const off = project(d, { home: true, pos: 'D', line: 2 });
    expect(on.lamS / off.lamS).toBeCloseTo(Math.exp(0.1), 2);
    expect(on.p3).toBeGreaterThan(off.p3);
    expect(on.lamG).toBe(off.lamG);   // the goals read is untouched
  });
  test('RotoWire names: the full name, else a surname only one on the unit and one on the side carry', () => {
    const unit = ['Charlie McAvoy', 'Pavel Zacha', 'Morgan Geekie', 'JJ Peterka', 'Casey Mittelstadt'];
    expect(onPowerPlayUnit(unit, 'Charlie McAvoy')).toBe(true);
    expect(onPowerPlayUnit(unit, 'Pavel Zácha')).toBe(true);
    expect(onPowerPlayUnit(unit, 'J.J. Peterka')).toBe(true);
    expect(onPowerPlayUnit(unit, 'Charles McAvoy', ['Charles McAvoy', 'Hampus Lindholm'])).toBe(true);
    expect(onPowerPlayUnit(unit, 'Mason Lohrei', ['Mason Lohrei'])).toBe(false);
    expect(onPowerPlayUnit(['Jack Hughes', 'Luke Hughes'], 'Quinn Hughes', ['Jack Hughes', 'Luke Hughes', 'Quinn Hughes'])).toBe(false);
    expect(onPowerPlayUnit(null, 'Charlie McAvoy')).toBe(false);
    expect(onPowerPlayUnit([], 'Charlie McAvoy')).toBe(false);
  });
});
