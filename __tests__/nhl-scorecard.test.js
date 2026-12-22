import { describe, expect, test } from '@jest/globals';
import { blendRates, project, positionAllowed, shotsAllowed } from '../lib/nhl-data/picks-pure';
import {
  BUCKETS, PREDICTORS, boardPicks, compactRow, defaultFrom, exportRows, gradeRow, indexRun, marketReport,
  ownWindows, predictorReport, predictorValue, runForGame, seasonOf, slateReport, summarize,
} from '../lib/nhl-data/scorecard';
import { modelKey } from '../lib/nhl-data/model-runs';
import { bestBetLabel, poissonAtLeast } from '../components/nhl/model-core';

const row = (over = {}) => ({
  name: 'Evan Bouchard', team: 'Oilers', pos: 'D', todayLine: 1, gateOpen: true, signalScore: 61, attackScore: 70,
  lambdaS: 3.1, lambdaG: 0.22, lambdaP: 0.9, p3s: 0.6, p4s: 0.4, p5s: 0.2, p1g: 0.2, p2g: 0.03, p1p: 0.55, p2p: 0.15,
  shotsL5: 3.4, goalsL5: 0.2, shotsSeason: 2.9, goalsSeason: 0.18, ...over,
});

describe('scorecard: which run grades a game', () => {
  const runs = [
    { id: 'a', createdAt: '2026-10-08T14:00:00Z' },
    { id: 'b', createdAt: '2026-10-08T22:30:00Z' },
    { id: 'c', createdAt: '2026-10-09T13:00:00Z' }, // the morning after
  ];
  test('the newest run saved before puck drop', () => {
    expect(runForGame(runs, '2026-10-08T23:00:00Z', '2026-10-08').id).toBe('b');
    expect(runForGame(runs, '2026-10-08T21:00:00Z', '2026-10-08').id).toBe('a');
    expect(runForGame(runs, '2026-10-08T13:00:00Z', '2026-10-08')).toBeNull();
  });
  test('without a start time, runs up to 1 am ET the next day count and the morning-after run does not', () => {
    expect(runForGame(runs, null, '2026-10-08').id).toBe('b');
    expect(runForGame([runs[2]], null, '2026-10-08')).toBeNull();
    expect(runForGame([{ id: 'd', createdAt: 'nope' }], null, '2026-10-08')).toBeNull();
  });
});

describe('scorecard: rows', () => {
  test('a run row is compacted with the best bet, PropFinder rates and the team abbreviation', () => {
    const c = compactRow(row());
    expect(c).toMatchObject({ team: 'EDM', pos: 'D', line: 1, gate: true, lambdaS: 3.1, p3s: 0.6, pf5: { sog: 3.4, g: 0.2 }, pfSeason: { sog: 2.9, g: 0.18 } });
    expect(c.best).toEqual({ market: 's3', label: '3+ shots', prob: 0.6 });
    expect(bestBetLabel(row()).key).toBe('shots3');
    // 0 means "not in the file", never a rate of zero.
    expect(compactRow(row({ shotsL5: 0, shotsSeason: undefined })).pf5.sog).toBeNull();
    expect(compactRow(row({ shotsSeason: undefined })).pfSeason.sog).toBeNull();
    expect(compactRow({ team: 'EDM' })).toBeNull();
  });
  test('a run is indexed by model key', () => {
    const idx = indexRun([row(), row({ name: 'Connor McDavid', pos: 'C' }), null]);
    expect(idx.size).toBe(2);
    expect(idx.get(modelKey('EDM', 'Evan Bouchard')).pos).toBe('D');
  });
  test('own windows need the full window, the season window three games this season', () => {
    const hist = [];
    for (let i = 1; i <= 12; i += 1) hist.push({ date: `2026-04-${String(i).padStart(2, '0')}`, sog: i % 4, g: i % 2 });
    hist.push({ date: '2026-10-08', sog: 5, g: 1 }, { date: '2026-10-10', sog: 1, g: 0 }, { date: '2026-10-12', sog: 3, g: 0 });
    const w = ownWindows(hist, '2026-10-11');
    expect(w.own5.n).toBe(5);
    expect(w.own5.sog).toBeCloseTo((2 + 3 + 0 + 5 + 1) / 5); // Apr 10–12, then the two October games
    expect(w.own10.n).toBe(10);
    expect(w.own15).toBeNull();
    expect(w.ownSeason).toBeNull(); // two games this season before the 11th
    expect(ownWindows(hist, '2026-10-13').ownSeason).toEqual({ sog: 3, g: 1 / 3, n: 3 });
    expect(ownWindows(hist, '2026-10-13').own15.n).toBe(15);
    expect(ownWindows(undefined, '2026-10-13')).toEqual({ own5: null, own10: null, own15: null, ownSeason: null });
    // games on or after the date never count
    expect(ownWindows(hist, '2026-10-08').own5.sog).toBe((0 + 1 + 2 + 3 + 0) / 5);
  });
  test('seasons run July to June', () => {
    expect(seasonOf('2026-10-05')).toBe('20262027');
    expect(seasonOf('2027-04-05')).toBe('20262027');
    expect(defaultFrom('2027-02-01')).toBe('2026-09-01');
  });
});

/** A small graded sample: two slates, four player-games. */
function sample() {
  const own = { own5: { sog: 3, g: 0.2, n: 5 }, own10: { sog: 2.8, g: 0.3, n: 10 }, own15: { sog: 2.5, g: 0.2, n: 15 }, ownSeason: { sog: 2.6, g: 0.25, n: 4 } };
  const mk = (date, gameId, m, s, o = own) => gradeRow({ date, gameId, m: compactRow(row(m)), s: { id: 1, name: m.name || 'Evan Bouchard', team: 'EDM', opp: 'CGY', venue: 'H', pos: m.pos || 'D', line: m.todayLine ?? 1, toi: 22, ...s }, own: o });
  return [
    mk('2026-10-08', 1, { p3s: 0.7, p4s: 0.5, gateOpen: true }, { sog: 4, g: 1, a: 0 }),
    mk('2026-10-08', 1, { name: 'Connor McDavid', pos: 'C', p3s: 0.5, p4s: 0.3, p1g: 0.45, gateOpen: true, attackScore: 90 }, { sog: 2, g: 0, a: 2 }),
    mk('2026-10-09', 2, { p3s: 0.3, p4s: 0.1, gateOpen: false }, { sog: 3, g: 0, a: 0 }, { own5: null, own10: null, own15: null, ownSeason: null }),
    mk('2026-10-09', 2, { name: 'Zach Hyman', pos: 'LW', todayLine: 2, p3s: 0.9, p4s: 0.7, p1g: 0.35, shotsL5: 0, gateOpen: true }, { sog: 1, g: 0, a: 0 }),
  ];
}

describe('scorecard: the report', () => {
  test('a market: calls, said, hit, Brier, buckets, gate, position, slot, best bets', () => {
    const m = marketReport(sample(), 's3');
    expect(m.n).toBe(4);
    expect(m.hit).toBe(0.5); // 4 and 3 reached, 2 and 1 did not
    expect(m.avg).toBeCloseTo((0.7 + 0.5 + 0.3 + 0.9) / 4);
    expect(m.brier).toBeCloseTo(((0.3) ** 2 + 0.5 ** 2 + 0.7 ** 2 + 0.9 ** 2) / 4, 4);
    expect(m.buckets.find((b) => b.key === 'b70')).toMatchObject({ n: 1, hit: 1 });
    expect(m.buckets.find((b) => b.key === 'b80')).toMatchObject({ n: 1, hit: 0 });
    expect(m.gate.open.n).toBe(3);
    expect(m.gate.closed).toMatchObject({ n: 1, hit: 1 });
    expect(m.byPos.D).toMatchObject({ n: 2, hit: 1 });
    expect(m.bySlot.LW2).toMatchObject({ n: 1, hit: 0 });
    expect(m.best.n).toBeGreaterThan(0);
    expect(BUCKETS[BUCKETS.length - 1].hi).toBeGreaterThan(1);
  });
  test('the boards are replayed per slate', () => {
    const p = boardPicks(sample());
    // Shots board: gate open and (4+ ≥ 40% or 3+ ≥ 60%): Bouchard on the 8th, Hyman on the 9th.
    expect(p.shots.n).toBe(2);
    expect(p.shots.s3).toMatchObject({ n: 2, hit: 0.5 });
    expect(p.shots.s4).toMatchObject({ n: 2, hit: 0.5 });
    // Goals board: 1+ G ≥ 18%: everyone but the 0.2 default rows... all four rows have p1g ≥ 0.18.
    expect(p.goals.n).toBe(4);
    expect(p.goals.g1).toMatchObject({ n: 4, hit: 0.25 });
  });
  test('the predictors score on their own rows and on the rows all of them cover', () => {
    const r = predictorReport(sample(), 'sog');
    const each = Object.fromEntries(r.each.map((p) => [p.key, p]));
    expect(each.model.n).toBe(4);
    expect(each.model.mae).toBeCloseTo((Math.abs(3.1 - 4) + Math.abs(3.1 - 2) + Math.abs(3.1 - 3) + Math.abs(3.1 - 1)) / 4);
    expect(each.own5.n).toBe(3);
    expect(each.pf5.n).toBe(3); // Hyman's 0 is "not in the file"
    expect(each.pfSeason.n).toBe(4);
    expect(r.common.n).toBe(2);
    const common = Object.fromEntries(r.common.predictors.map((p) => [p.key, p]));
    expect(common.own5).toMatchObject({ n: 2, avg: 3, actual: 3, bias: 0 });
    expect(common.model.prob).toBeCloseTo(poissonAtLeast(3.1, 3), 2);
    expect(common.model.hit).toBe(0.5);
    expect(PREDICTORS.map((p) => p.key)).toEqual(['model', 'modelOpp', 'study', 'blend', 'own5', 'own10', 'own15', 'ownSeason', 'pf5', 'pfSeason']);
    // The run's matchup goal λ (goalOpportunityLambda) scores on goals only, on the rows whose run carries it.
    expect(compactRow(row({ goalOpportunityLambda: 0.41 })).lambdaGOpp).toBe(0.41);
    expect(compactRow(row()).lambdaGOpp).toBeNull();
    const withOpp = { ...sample()[0], m: { ...sample()[0].m, lambdaGOpp: 0.41 } };
    expect(predictorValue(withOpp, 'modelOpp', 'g')).toBe(0.41);
    expect(predictorValue(withOpp, 'modelOpp', 'sog')).toBeNull();
    expect(predictorValue(sample()[0], 'modelOpp', 'g')).toBeNull();
    expect(exportRows([withOpp])[0].lambdaGOpp).toBe(0.41);
    expect(exportRows(sample())[0].lambdaGOpp).toBeNull();
    const g = predictorReport([withOpp, ...sample().slice(1)], 'g');
    expect(g.each.find((p) => p.key === 'modelOpp')).toMatchObject({ n: 1, avg: 0.41 });
    expect(g.common.covered).toContain('modelOpp');
    expect(g.common.n).toBe(1);
    expect(predictorReport([withOpp], 'sog').common.covered).not.toContain('modelOpp');
    // The study's λ rides on the row; the blend is the mean of the model's λ and the study's, null when either is missing.
    const withStudy = { ...sample()[0], study: { lamS: 2.5, lamG: 0.2 } };
    expect(predictorValue(withStudy, 'study', 'sog')).toBe(2.5);
    expect(predictorValue(withStudy, 'blend', 'sog')).toBeCloseTo((3.1 + 2.5) / 2);
    expect(predictorValue(withStudy, 'blend', 'g')).toBeCloseTo((withStudy.m.lambdaG + 0.2) / 2);
    expect(predictorValue(sample()[0], 'study', 'sog')).toBeNull();
    expect(predictorValue(sample()[0], 'blend', 'g')).toBeNull();
    expect(exportRows([withStudy])[0]).toMatchObject({ studyS: 2.5, studyG: 0.2 });
    expect(exportRows(sample())[0]).toMatchObject({ studyS: null, studyG: null });
    expect(predictorValue(sample()[0], 'pfSeason', 'g')).toBe(0.18);
    expect(predictorReport([], 'g').common.predictors[0]).toMatchObject({ n: 0, mae: null });
    // A predictor nobody has yet (own season in October) does not empty the common set.
    const early = sample().map((r) => ({ ...r, own: r.own && { ...r.own, ownSeason: null } }));
    const e = predictorReport(early, 'sog');
    expect(e.common.n).toBe(2);
    expect(e.common.covered).toEqual(['model', 'own5', 'own10', 'own15', 'pf5', 'pfSeason']);
    expect(e.common.predictors.find((p) => p.key === 'ownSeason').n).toBe(0);
  });
  test('per slate and the whole report', () => {
    const meta = { '2026-10-08': { games: 3, missing: 2, runs: ['a'] }, '2026-10-09': { games: 1, missing: 0, runs: ['b'] }, '2026-10-10': { games: 2, missing: 0, runs: [] } };
    const slates = slateReport(sample(), meta);
    expect(slates.map((s) => s.date)).toEqual(['2026-10-10', '2026-10-09', '2026-10-08']);
    expect(slates[2]).toMatchObject({ games: 3, graded: 1, players: 2, missing: 2, runs: ['a'] });
    expect(slates[2].s3).toMatchObject({ n: 2, hit: 0.5 });
    expect(slates[0]).toMatchObject({ games: 2, graded: 0, players: 0 });
    const card = summarize(sample(), meta, { from: '2026-09-01', to: '2026-10-10' });
    expect(card).toMatchObject({ slates: 2, games: 2, players: 4, missing: 2, from: '2026-09-01' });
    expect(card.markets).toHaveLength(7);
    expect(card.predictors.g.stat).toBe('g');
    expect(exportRows(sample())[0]).toMatchObject({ date: '2026-10-08', name: 'Evan Bouchard', sog: 4, pts: 1, lambdaS: 3.1, own5: 3, pf5: 3.4, best: '3+ shots' });
  });
});

describe('scorecard: the study read', () => {
  const { studyRead } = require('../lib/nhl-data/scorecard');
  const row = (date, gameId, playerId, team, opp, venue, pos, sog, g, icf, iscf, toi) => ({ date, gameId, playerId, name: `P${playerId}`, team, opp, venue, pos, sog, g, icf, iscf, toi });
  test('rebuilds the board\'s read as it stood that morning, from the rows before the date', () => {
    const rows = [];
    // last season: player 1 (EDM C) 12 games, player 2 (CGY D) 12 games; CGY and EDM each defend 12 games
    for (let k = 0; k < 12; k += 1) {
      const d = `2026-01-${String(k + 1).padStart(2, '0')}`;
      rows.push(row(d, 100 + k, 1, 'EDM', 'CGY', 'H', 'C', 3, 0, 5, 2, 20));
      rows.push(row(d, 100 + k, 2, 'CGY', 'EDM', 'A', 'D', 1, 0, 2, 1, 22));
    }
    // this season: player 1 and player 2 on the 3rd .. 9th (seven games), player 1 again on the 10th; player 4 (12 games
    // last season) three games this season
    for (let k = 3; k <= 9; k += 1) {
      const d = `2026-10-0${k}`;
      rows.push(row(d, 200 + k, 1, 'EDM', 'CGY', 'H', 'C', 3 + (k % 3), k === 5 ? 1 : 0, 6, 2, 20 + (k % 2)), row(d, 200 + k, 2, 'CGY', 'EDM', 'A', 'D', k % 2, 0, 2, 1, 22));
    }
    for (let k = 0; k < 12; k += 1) rows.push(row(`2026-02-${String(k + 1).padStart(2, '0')}`, 300 + k, 4, 'EDM', 'CGY', 'H', 'C', 4, 1, 7, 3, 20));
    for (let k = 3; k <= 5; k += 1) rows.push(row(`2026-10-0${k}`, 200 + k, 4, 'EDM', 'CGY', 'H', 'C', 4, 0, 7, 3, 20));
    rows.push(row('2026-10-10', 210, 1, 'EDM', 'CGY', 'H', 'C', 6, 2, 8, 4, 22));
    const study = studyRead(rows, 2026);
    const last = (r) => r.date < '2026-07-01';
    const read8 = study.at('2026-10-08');
    const a = read8({ id: 1, team: 'EDM', opp: 'CGY', venue: 'A', pos: 'C' });
    expect(a.lamS).toBeGreaterThan(1); expect(a.lamG).toBeGreaterThan(0);
    // the same skater through the board's own pieces: his five games this season before the 8th, last season read by nothing
    const prev = rows.filter((r) => r.playerId === 1 && last(r));
    const before = (d) => rows.filter((r) => r.date >= '2026-10-01' && r.date < d);
    const team = (d) => { const t = shotsAllowed(before(d)); return { sog: t.teams.CGY.sog, games: t.teams.CGY.games, league: t.league }; };
    const rates = blendRates(before('2026-10-08').filter((r) => r.playerId === 1), prev);
    expect(rates.n).toBe(5); expect(rates.baseSog).toBeNull();
    expect(rates).toEqual(blendRates(before('2026-10-08').filter((r) => r.playerId === 1), []));
    expect(a).toEqual({ ...(({ lamS, lamG }) => ({ lamS, lamG }))(project(rates, { home: false, oppPos: positionAllowed(before('2026-10-08'), rows.filter(last)).read('CGY', 'C'), pos: 'C', b2b: true, oppTeam: team('2026-10-08') })), cur: rates.curSog, base: null, n: 5 });
    // the 10th sees the seven games before it (player 1 on a back-to-back after the 9th) and nothing from the 10th itself
    const read10 = study.at('2026-10-10');
    const b = read10({ id: 1, team: 'EDM', opp: 'CGY', venue: 'H', pos: 'C' });
    const oppTeam = team('2026-10-10');
    expect(oppTeam.games).toBe(7);
    const rates10 = blendRates(before('2026-10-10').filter((r) => r.playerId === 1), prev);
    expect(rates10.n).toBe(7);
    expect(b).toEqual({ ...(({ lamS, lamG }) => ({ lamS, lamG }))(project(rates10, { home: true, oppPos: positionAllowed(before('2026-10-10'), rows.filter(last)).read('CGY', 'C'), pos: 'C', b2b: true, oppTeam })), cur: rates10.curSog, base: null, n: 7 });
    expect(b.lamS).not.toBe(a.lamS);
    // three games this season and twelve last season: no read (last season no longer stands in, 2026-12-14)
    expect(read10({ id: 4, team: 'EDM', opp: 'CGY', venue: 'H', pos: 'C' })).toBeNull();
    // no base, under five games: no read; a goalie-ish position: no read; dates must be asked in order
    expect(read10({ id: 3, team: 'EDM', opp: 'CGY', venue: 'H', pos: 'C' })).toBeNull();
    expect(read10({ id: 1, team: 'EDM', opp: 'CGY', venue: 'H', pos: 'G' })).toBeNull();
    expect(() => study.at('2026-10-09')).toThrow();
  });
  test('the replay takes the new linemates bump as the board does, off games before the night only', () => {
    const rows = [];
    for (let k = 1; k <= 7; k += 1) for (const id of [1, 2, 3, 4, 5]) rows.push({ date: `2026-10-0${k}`, gameId: k, playerId: id, name: `P${id}`, team: 'EDM', opp: 'CGY', venue: 'H', pos: 'C', toi: 18, g: 1, a: 0, sog: 3, icf: 6, iff: 4, iscf: 3, line: id <= 3 || k === 7 ? 1 : 2 });
    const read = studyRead(rows, 2026).at('2026-10-07');
    const of = (mates) => read({ id: 1, team: 'EDM', opp: 'CGY', venue: 'H', pos: 'C', line: 1, mates });
    expect(of([4, 5]).lamG).toBeGreaterThan(of([2, 3]).lamG);   // 4 and 5 joined his line on the 7th only
    expect(of([4, 5]).lamS).toBe(of([2, 3]).lamS); expect(of(null)).toEqual(of([2, 3]));
  });
  test('reads the green shots lane off that night\'s PropFinder season table, as the board does', () => {
    const { isShotLane } = require('../lib/nhl-data/picks-pure');
    const rows = [];
    for (let k = 1; k <= 9; k += 1) rows.push(row(`2026-10-0${k}`, 400 + k, 7, 'EDM', 'CGY', 'H', 'C', 3, 0, 6, 2, 19), row(`2026-10-0${k}`, 400 + k, 8, 'CGY', 'EDM', 'A', 'C', 2, 0, 4, 1, 17));
    const green = { CGY: { C: { g: 20, sog: 2, icf: 3, iff: 3, iscf: 4 } } };
    const at = (lanes, line) => studyRead(rows, 2026).at('2026-10-12', lanes)({ id: 7, team: 'EDM', opp: 'CGY', venue: 'H', pos: 'C', line });
    expect(isShotLane(green.CGY.C)).toBe(true);
    expect(at(green, 1).lamS / at(null, 1).lamS).toBeCloseTo(1.04, 2);
    expect(at(green, 1).lamG).toBe(at(null, 1).lamG);
    expect(at(green, 3)).toEqual(at(null, 3));
    expect(at({ CGY: { C: { sog: 2, icf: 3, iff: 15, iscf: 4 } } }, 1)).toEqual(at(null, 1));
  });
});

describe('scorecard: the predicted scores graded', () => {
  const { scoresReport, MIN_GRADED } = require('../lib/nhl-data/scorecard');
  // Two graded games: 16 skaters a side with the run's λ goals 0.2 each (Σ 3.2) and the study's 0.18 (Σ 2.88); the home side of the first at 0.25 (Σ 4.0).
  const rows = [];
  const add = (date, gameId, team, lamG, studyG, n = 16) => { for (let i = 0; i < n; i++) rows.push({ date, gameId, team, m: { lambdaG: lamG }, study: studyG == null ? null : { lamG: studyG } }); };
  add('2026-10-20', 1, 'AWY', 0.2, 0.18); add('2026-10-20', 1, 'HOM', 0.25, 0.18);
  add('2026-10-21', 2, 'AAA', 0.2, 0.18); add('2026-10-21', 2, 'BBB', 0.2, null, 10); // too few graded skaters on the home side
  const finals = { 1: { away: 'AWY', home: 'HOM', score: { away: 2, home: 5 } }, 2: { away: 'AAA', home: 'BBB', score: { away: 3, home: 1 } }, 3: { away: 'X', home: 'Y', score: { away: 1, home: 1 } } };
  const stored = { 1: { at: '2026-10-20T20:00:00Z', exp: { AWY: 2.9, HOM: 3.4 }, total: 6.3, win: { HOM: 0.56 } }, 2: { at: '2026-10-21T20:00:00Z', exp: { AAA: 3.3, BBB: 2.6 } } };
  test('the run’s and the study’s sums per side need MIN_GRADED graded skaters; the stored projection grades on its own', () => {
    const r = scoresReport(rows, stored, finals);
    expect(MIN_GRADED).toBe(14);
    expect(r.run.n).toBe(1); expect(r.study.n).toBe(1); expect(r.stored.n).toBe(2);
    // Game 1: run says 3.2 – 4.0 against 2 – 5: biases +1.2 and −1.0.
    expect(r.run.team.bias).toBeCloseTo((1.2 - 1.0) / 2, 3); expect(r.run.team.mae).toBeCloseTo(1.1, 3);
    expect(r.run.total).toMatchObject({ projected: 7.2, actual: 7 });
    expect(r.run.winner).toMatchObject({ n: 1, called: 1 });
    expect(r.study.team.bias).toBeCloseTo((0.88 - 2.12) / 2, 2);
    // Stored: game 1 called (home favoured, won 5–2), game 2 called (away favoured, won 3–1).
    expect(r.stored.winner).toMatchObject({ n: 2, called: 1 });
    expect(r.stored.total.projected).toBeCloseTo((6.3 + 5.9) / 2, 2);
    // The games list, newest first, each read beside the final; the home chance off the stored projection, the run's without one.
    expect(r.games.map((g) => g.gameId)).toEqual([2, 1]);
    expect(r.games[1]).toMatchObject({ away: 'AWY', home: 'HOM', final: { away: 2, home: 5 }, run: { AWY: 3.2, HOM: 4 }, study: { AWY: 2.88, HOM: 2.88 }, stored: { AWY: 2.9, HOM: 3.4 } });
    expect(r.games[0].run).toBeNull(); expect(r.games[0].stored).toMatchObject({ AAA: 3.3, BBB: 2.6 });
    expect(r.games[1].homeWin).toBeGreaterThan(0.5); expect(r.games[0].homeWin).toBeLessThan(0.5);
    // Nothing graded: empty reads.
    expect(scoresReport([], {}, {})).toMatchObject({ stored: { n: 0 }, run: { n: 0 }, study: { n: 0 }, games: [] });
  });
});
