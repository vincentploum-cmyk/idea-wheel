// The three experiments behind lib/model-flags.js (Vincent, 2026-12-05): the NHL 1+ point calibration, the NBA vacated
// minutes at half, PRA from its parts; the NBA pre-game log and its grading.
import { describe, expect, test, afterEach } from '@jest/globals';
import { modelFlags, flagMode } from '../lib/model-flags';
import { calibrateP1p, applyP1pCalibration, P1P_CALIBRATION } from '../lib/nhl-data/points-calibration';
import { compactRow, p1pExperiment, summarize } from '../lib/nhl-data/scorecard';
import { minutesTonight } from '../lib/picks/rotations';
import { nbaBoard, COCKTAIL } from '../lib/nba/picks';
import { mergeLog, gradeExperiments, experimentRowsOf, started } from '../lib/picks/experiments';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { P1pExperiment } from '../components/nhl/Scorecard';

const ENV_KEYS = ['NEXT_PUBLIC_NHL_P1P_CALIBRATION', 'NEXT_PUBLIC_NBA_VACATED_MINUTES_HALF', 'NEXT_PUBLIC_NBA_PRA_FROM_PARTS'];
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
afterEach(() => { for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

describe('the flags', () => {
  test('shadow by default, each read on its own, anything else is shadow', () => {
    for (const k of ENV_KEYS) delete process.env[k];
    expect(modelFlags()).toEqual({ nhlP1pCalibration: 'shadow', nbaVacatedMinutesHalf: 'shadow', nbaPraFromParts: 'shadow' });
    process.env.NEXT_PUBLIC_NHL_P1P_CALIBRATION = 'ON';
    process.env.NEXT_PUBLIC_NBA_VACATED_MINUTES_HALF = 'off';
    process.env.NEXT_PUBLIC_NBA_PRA_FROM_PARTS = 'yes';
    expect(modelFlags()).toEqual({ nhlP1pCalibration: 'on', nbaVacatedMinutesHalf: 'off', nbaPraFromParts: 'shadow' });
    expect(flagMode('on')).toBe('on');
    expect(flagMode(undefined)).toBe('off');   // a cocktail without the experiment: off
  });
});

describe('NHL: the 1+ point calibration', () => {
  test('sigmoid(−0.117 + 0.53 × logit p), held away from 0 and 1', () => {
    expect(P1P_CALIBRATION).toMatchObject({ a: -0.117, b: 0.53 });
    expect(calibrateP1p(0.5)).toBeCloseTo(1 / (1 + Math.exp(0.117)), 4);   // 0.4708
    expect(calibrateP1p(0.7)).toBeCloseTo(0.5822, 3);
    expect(calibrateP1p(0.3)).toBeCloseTo(0.3622, 3);
    // The ends: clamped before the logit, so 0.999 and 1 read the same; 0 is the model's no-figure and stays 0.
    expect(calibrateP1p(1)).toBe(calibrateP1p(0.999));
    expect(calibrateP1p(0)).toBe(0);
    expect(calibrateP1p(null)).toBeNull();
    expect(calibrateP1p('x')).toBeNull();
  });
  test('monotone, and over the model’s 2+ cap (48% of the 1+) everywhere: 2+ never passes the calibrated 1+', () => {
    let prev = -1;
    for (let p = 0.001; p < 1; p += 0.001) {
      const c = calibrateP1p(p);
      expect(c).toBeGreaterThanOrEqual(prev);
      expect(c).toBeGreaterThan(0.48 * p);
      prev = c;
    }
  });
  test('off leaves the rows; shadow keeps the model’s figure published; on publishes the calibrated one; once only', () => {
    const rows = () => [{ name: 'A', p1p: 0.7, p2p: 0.3 }, { name: 'B', p1p: 0.2, p2p: 0.05 }, { name: 'C', p1p: null }];
    const off = rows(); expect(applyP1pCalibration(off, 'off')).toEqual({ mode: 'off', rows: 0, capped: 0 }); expect(off).toEqual(rows());
    const sh = rows(); expect(applyP1pCalibration(sh, 'shadow')).toMatchObject({ rows: 2, capped: 0 });
    expect(sh[0]).toEqual({ name: 'A', p1p: 0.7, p2p: 0.3, p1pBase: 0.7, p1pCal: calibrateP1p(0.7) });
    const on = rows(); applyP1pCalibration(on, 'on');
    expect(on[0]).toMatchObject({ p1p: calibrateP1p(0.7), p1pBase: 0.7, p1pCal: calibrateP1p(0.7), p2p: 0.3 });
    expect(on[1].p1p).toBeGreaterThan(0.2);
    applyP1pCalibration(on, 'on');   // a saved run read back: not calibrated twice
    expect(on[0].p1p).toBe(calibrateP1p(0.7));
    // A 2+ over the calibrated 1+ (not one the model makes) comes down to it, the model's kept.
    const odd = [{ name: 'D', p1p: 0.9, p2p: 0.85 }];
    expect(applyP1pCalibration(odd, 'on').capped).toBe(1);
    expect(odd[0]).toMatchObject({ p2p: odd[0].p1p, p2pBase: 0.85 });
  });
  test('the scorecard grades both figures on the same player-games, older runs through the same curve', () => {
    const base = { team: 'EDM', pos: 'C', p3s: 0.4, p4s: 0.2, p5s: 0.1, p1g: 0.3, p2g: 0.05, playerIscf: 2.5, effectiveToi: 19 };
    const graded = [
      { p1p: 0.72, pts: 1 }, { p1p: 0.68, pts: 0 }, { p1p: 0.54, pts: 0 }, { p1p: 0.2, pts: 1 }, { p1p: 0.25, pts: 0 },
    ].map((x, i) => ({ date: '2026-12-01', gameId: 1, name: `P${i}`, team: 'EDM', actual: { sog: 2, g: 0, a: x.pts, pts: x.pts }, m: compactRow({ ...base, name: `P${i}`, p1p: x.p1p, p2p: 0.2 }) }));
    const x = p1pExperiment(graded);
    expect(x.n).toBe(5);
    expect(x.logged).toBe(0);   // no run carried the figure: the same curve here
    expect(x.base.avg).toBeCloseTo((0.72 + 0.68 + 0.54 + 0.2 + 0.25) / 5, 3);
    expect(x.cal.brier).toBeLessThan(x.base.brier);   // the over-confident highs pulled in
    expect(x.fire.base.n).toBe(3);                    // three flames at the model's figure …
    expect(x.fire.cal.n).toBe(2);                     // … the 54% call drops under 50% calibrated (49%)
    expect(x.twoOverOne).toBe(0);
    // A run saved with the flag: its own figures, counted as logged.
    const logged = compactRow({ ...base, name: 'Q', p1p: 0.7, p1pBase: 0.7, p1pCal: 0.58, p2p: 0.2 });
    expect(logged.p1pX).toMatchObject({ base: 0.7, cal: 0.58, logged: true });
    const on = compactRow({ ...base, name: 'R', p1p: 0.58, p1pBase: 0.7, p1pCal: 0.58, p2p: 0.2 });
    expect(on.p1pX).toMatchObject({ base: 0.7, cal: 0.58 });
    expect(summarize(graded).experiments.p1p.n).toBe(5);
    // The History tab's table renders both rows, the buckets and the picks that move.
    const html = renderToStaticMarkup(React.createElement(P1pExperiment, { x }));
    expect(html).toContain('Model’s figure');
    expect(html).toContain('Calibrated');
    expect(html).toContain('The best-bet market changes on');
    expect(renderToStaticMarkup(React.createElement(P1pExperiment, { x: { n: 0 } }))).toContain('No graded 1+ point calls');
  });
});

describe('NBA: the vacated minutes at half', () => {
  test('vacatedScale multiplies the minutes handed over; 1 is the rotation as it was', () => {
    const games = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ gameId: `g${i}`, season: 2026, type: 'REG' }));
    const star = { key: 'star', name: 'The Star', played: new Set(games.map((x) => x.gameId)), minutes: { l5: 36, l10: 36, season: 36 } };
    const active = [{ key: 'a', games, minutes: { l5: 30, l10: 30, season: 30 } }, { key: 'b', games, minutes: { l5: 20, l10: 20, season: 20 } }];
    const full = minutesTonight(active, [star], { season: 2026, share: 0.5, cap: 48 });
    expect(minutesTonight(active, [star], { season: 2026, share: 0.5, cap: 48, vacatedScale: 1 })).toEqual(full);
    const half = minutesTonight(active, [star], { season: 2026, share: 0.5, cap: 48, vacatedScale: 0.5 });
    expect(full.a.vacated).toBe(10.8);
    expect(half.a.vacated).toBe(5.4);
    expect(half.b.tonight).toBe(23.6);
  });
});

// A synthetic night: LAL at DET, eight players a side with 20 logs each, LAL's best player out.
function slate() {
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const logs = (min, rates, played) => {
    const g = [];
    for (let i = 0; i < 20; i++) if (played(i)) {
      const m = Math.max(8, min + (rnd() - 0.5) * 10);
      const x = { date: new Date(Date.UTC(2026, 10, 7 - i)).toISOString().slice(0, 10), gameId: `t${i + 1}`, season: 2026, type: 'REG', opp: i % 2 ? 'MIA' : 'BOS', min: Math.round(m * 10) / 10 };
      for (const [k, r] of Object.entries(rates)) x[k] = Math.max(0, Math.round(r * m * (0.6 + rnd() * 0.8)));
      x.pra = x.pts + x.reb + x.ast; g.push(x);
    }
    return g;
  };
  const prop = (market, line, odds = -115, under = -105, step = 1) => ({ market, line, odds, underOdds: under, lines: [line - 2 * step, line - step, line, line + step, line + 2 * step].map((l, i) => ({ line: l, odds: [-250, -160, odds, 130, 210][i], underOdds: [180, 125, under, -165, -270][i], books: 3, main: l === line })) });
  const players = [];
  for (const team of ['LAL', 'DET']) for (let i = 0; i < 8; i++) {
    const scale = [1.2, 1.0, 0.9, 0.85, 0.95, 0.8, 0.7, 0.75][i];
    const out = team === 'LAL' && i === 0;
    const g = logs([36, 34, 32, 30, 28, 22, 18, 14][i], { pts: 0.5 * scale, reb: 0.18 * scale, ast: 0.12 * scale, tpm: 0.05 * scale, stl: 0.03, blk: 0.02, tov: 0.05, fg3a: 0.12 }, out ? (k) => k >= 3 : () => true);
    const avg = (k) => g.slice(0, 10).reduce((s, x) => s + x[k], 0) / Math.max(1, Math.min(10, g.length));
    players.push({ id: `${team}${i}`, name: `${team} Player${i}`, key: `${team.toLowerCase()} player${i}`, team, pos: ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SF', 'C'][i], games: g, ...(out ? { injury: 'Out' } : {}),
      props: [prop('pts', Math.floor(avg('pts')) + 0.5), prop('reb', Math.floor(avg('reb')) + 0.5, -110, -110), prop('ast', Math.floor(avg('ast')) + 0.5, 105, -125), prop('pra', Math.floor(avg('pra')) + 0.5, -120, 100, 2)] });
  }
  const row = (o) => ({ gp: 10, season: 2026, pts: 113, reb: 44, ast: 26, tpm: 13, tpa: 35, stl: 7.5, blk: 5, tov: 14, ftm: 17, ...o });
  const totals = {};
  for (const t of ['BOS', 'MIA', 'DET', 'LAL', 'NY', 'PHI']) totals[t] = { for: row(), against: row({ pts: t === 'DET' ? 118 : 113 }) };
  const defense = { totals, leagueFor: row(), count: 6, league: {}, teams: {}, ranks: {}, windows: {} };
  const games = [{ id: 'g1', date: '2026-11-08T23:30Z', away: 'LAL', home: 'DET', final: false, state: 'pre' }];
  const pf = { at: '2026-11-08T14:00:00Z', data: { players, defense, injuries: { rows: [{ team: 'LAL', key: 'lal player0', name: 'LAL Player0', status: 'Out', pos: 'PG' }] } } };
  return { date: '2026-11-08', season: 2026, games, sheets: [], pf, results: {}, lineups: null };
}
const build = (experiments) => nbaBoard({ ...COCKTAIL, experiments }).buildBoard(slate());
// The board with the experiments' own fields taken off: what a page shows.
const published = (b) => JSON.parse(JSON.stringify(b, (k, v) => (k === 'x' && v && typeof v === 'object' && 'mode' in v ? undefined : v)));

describe('NBA: the board with the experiments', () => {
  const off = build({ vacatedMinutesHalf: 'off', praFromParts: 'off' });
  const shadow = build({ vacatedMinutesHalf: 'shadow', praFromParts: 'shadow' });
  const lal = (b) => b.games[0].sides.LAL.players.filter((p) => !p.out);
  test('off is the board as it was; shadow publishes the same board, the variants beside it', () => {
    expect(JSON.stringify(published(shadow))).toBe(JSON.stringify(off));
    expect(lal(off).some((p) => p.minutes?.x || p.ranges?.pra?.x)).toBe(false);
    const p = lal(shadow).find((x) => x.minutes?.x?.model.vacated > 0);
    expect(p.minutes.x.half.vacated).toBeLessThan(p.minutes.x.model.vacated);
    // The minutes shown are the scenario's since 2026-12-07 (lib/picks/minutes-scenario.js): the experiment's read is the one before it.
    expect(p.minutes.scenario?.before ?? p.minutes.tonight).toBe(p.minutes.x.model.tonight);
    // PRA from the parts: the final points + rebounds + assists centres, the ladder rebuilt on it.
    for (const q of lal(shadow)) {
      const x = q.ranges.pra.x;
      expect(x.target).toBeCloseTo(q.ranges.pts.exp + q.ranges.reb.exp + q.ranges.ast.exp, 5);
      expect(Math.abs(x.parts.exp - x.target)).toBeLessThan(0.05);
      expect(x.model.exp).toBe(q.ranges.pra.exp);
    }
  });
  test('the half minutes, on: the minutes shown and the thin gate move, no projection does', () => {
    const on = build({ vacatedMinutesHalf: 'on', praFromParts: 'off' });
    for (const [a, b] of lal(off).map((p, i) => [p, lal(on)[i]])) {
      for (const m of Object.keys(a.ranges)) expect(b.ranges[m].exp).toBe(a.ranges[m].exp);
      const shown = (q) => q.minutes?.scenario?.before ?? q.minutes?.tonight ?? null;   // before the scenario's part
      expect(shown(b)).toBe(b.minutes?.x ? b.minutes.x.half.tonight : shown(a));
      expect(b.thin).toBe(b.minutes?.x ? b.minutes.x.half.thin : a.thin);
    }
    expect(lal(on).some((p, i) => p.minutes?.tonight < lal(off)[i].minutes?.tonight)).toBe(true);
  });
  test('PRA from its parts, on: PRA’s centre and ladder are the parts’, nothing else moves', () => {
    const on = build({ vacatedMinutesHalf: 'off', praFromParts: 'on' });
    for (const [a, b] of lal(off).map((p, i) => [p, lal(on)[i]])) {
      for (const m of ['pts', 'reb', 'ast', 'tpm']) expect(b.ranges[m]).toEqual(a.ranges[m]);
      expect(b.ranges.pra.exp).toBe(b.ranges.pra.x.parts.exp);
      expect(b.ladders.pra[0].proj).toBe(b.ranges.pra.exp);
      expect(b.ranges.pra.x.model.exp).toBe(a.ranges.pra.exp);
      expect(b.edgeLadders?.pra).toBeUndefined();   // no line blend on it: the edge reads its own ladder
      expect(b.ranges.pra.lineRead).toBeUndefined();
    }
  });
});

describe('NBA: the pre-game log and its grading', () => {
  const board = build({ vacatedMinutesHalf: 'shadow', praFromParts: 'shadow' });
  const pre = Date.parse('2026-11-08T20:00:00Z'); const after = Date.parse('2026-11-09T02:00:00Z');
  test('a game takes the newest board until its tip and is frozen after; one first read after the tip stays out', () => {
    expect(started(board.games[0], pre)).toBe(false);
    expect(started(board.games[0], after)).toBe(true);
    expect(started({ state: 'in' }, pre)).toBe(true);
    const rows = experimentRowsOf(board.games[0]);
    expect(rows.length).toBe(15);   // the active players of both sides (LAL's star is out)
    expect(rows[0]).toHaveProperty('min.half');
    expect(rows[0]).toHaveProperty('pra.parts.exp');
    const first = mergeLog(null, board, { now: pre, modes: { vacatedMinutesHalf: 'shadow' }, pullAt: 'x' });
    expect(first).toMatchObject({ logged: 1, frozen: 0, late: 0 });
    const kept = mergeLog(first.log, board, { now: after });
    expect(kept).toMatchObject({ logged: 0, frozen: 1 });
    expect(kept.log.games.g1.at).toBe(first.log.games.g1.at);
    expect(mergeLog(null, board, { now: after })).toMatchObject({ logged: 0, late: 1 });
  });
  test('graded: minutes error each way, the thin gate, PRA’s error, Brier and the edge picks that change', () => {
    const row = (key, min, pra) => ({ key, player: key, team: 'LAL', min, pra });
    const praRead = (exp, p, pick) => ({ exp, line: 20.5, p, raw: null, own: p, odds: -110, underOdds: -110, pick });
    const entries = [
      { date: 'd1', game: 'g', row: row('a', { model: 30, half: 28, vacModel: 4, vacHalf: 2, thinModel: false, thinHalf: false }, { model: praRead(24, 0.7, { side: 'over', p: 0.7, edge: 0.18 }), parts: praRead(22, 0.6, null) }), line: { min: 27, pts: 12, reb: 5, ast: 4 } },
      { date: 'd1', game: 'g', row: row('b', { model: 21, half: 19.5, vacModel: 3, vacHalf: 1.5, thinModel: false, thinHalf: true }, { model: praRead(18, 0.35, null), parts: praRead(19, 0.4, null) }), line: { min: 16, pts: 10, reb: 4, ast: 1 } },
      { date: 'd1', game: 'g', row: row('c', { model: 25, half: 25, vacModel: 0, vacHalf: 0, thinModel: false, thinHalf: false }, null), line: null },   // a late scratch
    ];
    const g = gradeExperiments(entries);
    expect(g.rows).toBe(2);
    expect(g.minutes.model.mae).toBe(4);       // |30 − 27| and |21 − 16|
    expect(g.minutes.half.mae).toBe(2.25);     // |28 − 27| and |19.5 − 16|
    expect(g.minutes.thin.model).toMatchObject({ flagged: 0, short: 1, missed: 1 });
    expect(g.minutes.thin.half).toMatchObject({ flagged: 1, flaggedShort: 1, missed: 0 });
    expect(g.minutes.thin).toMatchObject({ changed: 1, changedShort: 1 });
    expect(g.pra.model.mae).toBe(3);           // |24 − 21| and |18 − 15|
    expect(g.pra.parts.mae).toBe(2.5);         // |22 − 21| and |19 − 15|
    expect(g.pra.chance.model.printed.brier).toBeCloseTo((0.3 ** 2 + 0.35 ** 2) / 2, 3);   // 21 over 20.5, 15 under it
    expect(g.pra.chance.parts.printed.brier).toBeCloseTo((0.4 ** 2 + 0.4 ** 2) / 2, 3);   // 60% on a hit, 40% on a miss
    expect(g.pra.picks.model).toMatchObject({ n: 1, hits: 1, roi: 0.909 });   // the over at −110 came in
    expect(g.pra.picks.parts).toMatchObject({ n: 0 });
    expect(g.pra.picks).toMatchObject({ changed: 1, dropped: 1, added: 0 });
    expect(g.byDate[0]).toMatchObject({ date: 'd1', minMaeModel: 4, minMaeHalf: 2.25 });
  });
});
