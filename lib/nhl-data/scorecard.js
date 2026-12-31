// The scorecard: what the model said before each game against what the box score
// says happened. Every saved run carries its projections per player (λ shots / goals,
// the 3+/4+/5+ SOG, 1+/2+ goal and 1+/2+ point probabilities, the gate, the best-bet
// market); every stored game carries each skater's shots, goals and assists. A game
// is graded against the newest run saved before its puck drop, so a run saved after
// the fact never counts. Beside the model, the same player-games score the plain
// "window" predictors the question keeps coming back to — a skater's own last 5 / 10 /
// 15 stored games and season to date, and PropFinder's L5 and season per-game rates
// as the run saw them — and the study's plain-rate read (docs/shots-goals-predictors.md
// section 13: the formula the Best bets board carries beside the model, built here leak-free
// from the stored rows before each game) with a half-and-half blend of the model's λ and the
// study's, so the model, the windows, the two sources and the blend can be compared on
// identical rows. Descriptive only: nothing here feeds the model; the blend reaches the board
// only through `NHL_PICKS_STUDY_WEIGHT` (lib/nhl-data/picks.js), once this table earns it.
import { listNames, isValidRunId, getRun, getRunResults, readJson, runsRevision } from '../nhl-store';
import { gamesPath } from './ingest';
import { positionsPath } from './positions';
import { loadRows } from './build';
import * as XLSX from 'xlsx';
import { seasonYearOf, blendRates, project, positionAllowed, shotsAllowed, isBackToBack, isShotLane, lineBook, linematesOf, matesShare } from './picks-pure';
import { readSlateFile } from './matchups';
import { parseMatchupWorkbook, seasonRanksOf } from './study-export';
import { modelKey } from './model-runs';
import { listedLine } from './listed-line';
import { teamAbbrFromText } from './teams';
import { addDays, todayET } from './util';
import { saveBestRead } from './best-read';
import { saveCalibration, loadCalibration, lambdaSNow } from './calibration';
import { boardWeightsOf } from './board-weights-pure';
import { skaterPropsPath, skaterPropFor } from './skater-props';
import { bookRecord, edgeReport } from './edge-pure';
import { saveEdge } from './edge';
import { scoresPath } from './scores-store';
import { tagsPath, gradeTags } from './tags-store';
import { tagReport } from './tags-pure';
import { gradeScores, winProbability } from './score';
import { bestBetLabel, boardPlays, isOnFire, poissonAtLeast } from '../../components/nhl/model-core';
import { calibrateP1p } from './points-calibration';
import { accuracyReport } from './accuracy-pure';
import { writeJson } from '../nhl-store';

/** The markets a run prices, with the box-score stat and threshold that settle them. */
export const MARKETS = [
  { key: 's3', label: '3+ SOG', prob: 'p3s', stat: 'sog', min: 3 },
  { key: 's4', label: '4+ SOG', prob: 'p4s', stat: 'sog', min: 4 },
  { key: 's5', label: '5+ SOG', prob: 'p5s', stat: 'sog', min: 5 },
  { key: 'g1', label: '1+ goal', prob: 'p1g', stat: 'g', min: 1 },
  { key: 'g2', label: '2+ goals', prob: 'p2g', stat: 'g', min: 2 },
  { key: 'p1', label: '1+ point', prob: 'p1p', stat: 'pts', min: 1 },
  { key: 'p2', label: '2+ points', prob: 'p2p', stat: 'pts', min: 2 },
];
const MARKET = Object.fromEntries(MARKETS.map((m) => [m.key, m]));
// bestBetLabel's keys → market keys.
const BEST_KEY = { shots3: 's3', shots4: 's4', shots5: 's5', goal: 'g1', goals2: 'g2', point1: 'p1', points2: 'p2' };

/** Probability buckets for the calibration table. */
export const BUCKETS = [
  { key: 'b0', label: 'under 20%', lo: 0, hi: 0.2 },
  { key: 'b20', label: '20–30%', lo: 0.2, hi: 0.3 },
  { key: 'b30', label: '30–40%', lo: 0.3, hi: 0.4 },
  { key: 'b40', label: '40–50%', lo: 0.4, hi: 0.5 },
  { key: 'b50', label: '50–60%', lo: 0.5, hi: 0.6 },
  { key: 'b60', label: '60–70%', lo: 0.6, hi: 0.7 },
  { key: 'b70', label: '70–80%', lo: 0.7, hi: 0.8 },
  { key: 'b80', label: '80% and up', lo: 0.8, hi: 1.01 },
];

/**
 * The predictors compared on shots and goals. `model` is the run's λ; `modelOpp` the run's goal λ
 * with the opponent in it (`goalOpportunityLambda`: his goal rate × the opponent's row at his
 * position, his last five, his line and the pace — the published λ goals is read off the points
 * step instead, so this says whether the matchup read predicts better; goals only); `study` the
 * study's plain-rate λ as it stood before the game (`studyRead`); `blend` the mean of the two;
 * `own*` are the skater's stored games before the game (L5 / L10 / L15 need the full
 * window, the season needs three games); `pf*` are PropFinder's per-game rates in the
 * run's inputs.
 */
export const PREDICTORS = [
  { key: 'model', label: 'Model λ', source: 'model' },
  { key: 'modelOpp', label: 'Model matchup λ', source: 'modelOpp' },
  { key: 'study', label: 'Study λ', source: 'study' },
  { key: 'blend', label: 'Model + study', source: 'blend' },
  { key: 'own5', label: 'Own L5', source: 'own', n: 5 },
  { key: 'own10', label: 'Own L10', source: 'own', n: 10 },
  { key: 'own15', label: 'Own L15', source: 'own', n: 15 },
  { key: 'ownSeason', label: 'Own season', source: 'own', n: null },
  { key: 'pf5', label: 'PropFinder L5', source: 'propfinder' },
  { key: 'pfSeason', label: 'PropFinder season', source: 'propfinder' },
];
const OWN_SEASON_MIN = 3;
const STUDY_POS = ['C', 'LW', 'RW', 'D'];

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const pos = (v) => (num(v) > 0 ? Number(v) : null);
const round = (v, d = 3) => (v == null || !Number.isFinite(v) ? null : +v.toFixed(d));
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** The season id (20252026) a date belongs to: seasons run July → June. */
export const ACCURACY_PATH = 'data/scorecard/accuracy.json';

export function seasonOf(date) {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const start = m >= 7 ? y : y - 1;
  return `${start}${start + 1}`;
}

/**
 * The 1+ point calibration experiment on one run row (lib/nhl-data/points-calibration.js): the model's figure, the
 * calibrated one (the run's own when it carried one, else the same fixed curve on the model's figure: a run saved before
 * the flag, or with it off), and the best bet and flame each would give (2+ points held to the 1+ as the flag's `on` does).
 */
function p1pVariants(r) {
  const base = num(r.p1pBase ?? r.p1p);
  if (base == null) return null;
  const cal = num(r.p1pCal) ?? calibrateP1p(base);
  const p2 = num(r.p2pBase ?? r.p2p);
  const asBase = { ...r, p1p: base, p2p: p2 };
  const asCal = { ...r, p1p: cal, p2p: p2 == null ? p2 : Math.min(p2, cal) };
  const bestKey = (row) => BEST_KEY[bestBetLabel(row)?.key] || null;
  return {
    base, cal, logged: r.p1pCal != null, p2,
    best: { base: bestKey(asBase), cal: bestKey(asCal) },
    fire: { base: isOnFire(asBase), cal: isOnFire(asCal) },
  };
}

/** What a graded row keeps of a run's result row. */
export function compactRow(r) {
  if (!r || !r.name) return null;
  const best = bestBetLabel(r);
  return {
    name: r.name,
    team: teamAbbrFromText(r.team) || String(r.team || '').toUpperCase(),
    pos: r.pos || null,
    line: num(r.todayLine),
    pregamePP1: r.pregamePP1 ?? null, pregamePPUnit: r.pregamePPUnit ?? null,
    pfPointsVersion: r.pfPointsVersion ?? null, pfPointsMode: r.pfPointsMode ?? null,
    pfPoint1: num(r.pfPoint1), pfPoint2: num(r.pfPoint2),
    gate: r.gateOpen == null ? null : !!r.gateOpen,
    signal: num(r.signalScore),
    attack: num(r.attackScore),
    lambdaS: num(r.lambdaS),
    lambdaG: num(r.lambdaG),
    lambdaGOpp: num(r.goalOpportunityLambda),
    lambdaP: num(r.lambdaP),
    p3s: num(r.p3s), p4s: num(r.p4s), p5s: num(r.p5s),
    p1g: num(r.p1g), p2g: num(r.p2g),
    p1p: num(r.p1p), p2p: num(r.p2p),
    p1pX: p1pVariants(r),
    best: best?.key ? { market: BEST_KEY[best.key] || null, label: best.label, prob: num(best.prob) } : null,
    // PropFinder's rates as the run saw them (0 means "not in the file": a skater with
    // no shots over five games is not a rate we can score).
    pf5: { sog: pos(r.shotsL5), g: pos(r.goalsL5) },
    pfSeason: { sog: pos(r.shotsSeason), g: pos(r.goalsSeason) },
    // λ shots' opponent read and the skater's shot tier (the audits replay changes to defMult from these).
    defMult: num(r.defMult), shotLevel: r.shotFloorLevel || null,
    // λ shots before the spread (shotSpreadLambda, 2026-11-27): only the runs made since carry it.
    lambdaSRaw: num(r.lambdaSRaw),
  };
}

/** A run's result rows → Map(modelKey → compact row). */
export function indexRun(rows) {
  const out = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    const c = compactRow(r);
    if (c) out.set(modelKey(c.team, c.name), c);
  }
  return out;
}

/**
 * The run that stood when the puck dropped: the newest of `runs` (one slate date,
 * any order) created before `startTimeUTC`. Without a start time the game is taken
 * to start before 1 am ET the next day, so a run saved the morning after never counts.
 */
export function runForGame(runs, startTimeUTC, date) {
  const cutoff = Date.parse(startTimeUTC || '') || Date.parse(`${addDays(date, 1)}T05:00:00Z`);
  let best = null;
  for (const r of runs || []) {
    const at = Date.parse(r?.createdAt || '');
    if (!Number.isFinite(at) || at >= cutoff) continue;
    if (!best || at > Date.parse(best.createdAt)) best = r;
  }
  return best;
}

/**
 * A skater's own windows before `date`: `history` is his stored games in date order
 * ({ date, sog, g }). L5 / L10 / L15 are the last N games (across seasons: "last
 * five games" in October are last season's); the season window is this season only.
 */
export function ownWindows(history, date) {
  const before = (history || []).filter((h) => h.date < date);
  const avg = (list) => (list.length ? { sog: mean(list.map((h) => h.sog || 0)), g: mean(list.map((h) => h.g || 0)), n: list.length } : null);
  const last = (n) => (before.length >= n ? avg(before.slice(-n)) : null);
  const season = seasonOf(date);
  const thisSeason = before.filter((h) => seasonOf(h.date) === season);
  return {
    own5: last(5),
    own10: last(10),
    own15: last(15),
    ownSeason: thisSeason.length >= OWN_SEASON_MIN ? avg(thisSeason) : null,
  };
}

/**
 * The study's read for every graded game, leak-free: `rows` are the stored rowObj() records
 * (both seasons, date order, nothing on or after the last date to grade), `season` the start
 * year under test. `at(date)` moves the read to the morning of `date` (dates must be asked
 * in order) and returns `(s) => { lamS, lamG } | null` for a box-score skater `s` ({ id, team,
 * opp, venue, pos, mates: his linemates' ids (linematesOf) }): his rates (blendRates: this season's from his fifth game),
 * what the opponent allows per skater at his position that morning (positionAllowed), home
 * ice and a back-to-back, through the shipped formula (project). Null for a skater without
 * a base (under 10 games last season and under 5 this season) or a position off the board.
 * `at(date, lanes)`: `lanes` is PropFinder's season table that morning (`seasonLanes`), for the green shots lane.
 */
export function studyRead(rows, season) {
  const sorted = [...(rows || [])].filter((r) => r.playerId != null && STUDY_POS.includes(r.pos)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const cur = {}; const prev = {}; const curRows = []; const prevRows = []; const lastGame = {};
  let i = 0; let table = null; let teams = null; let tableAt = null; let book = null;
  const lines = () => (book ||= lineBook(curRows));   // who shared a line, for the new linemates (NEW_MATES)
  const absorb = (date) => {
    while (i < sorted.length && sorted[i].date < date) {
      const r = sorted[i]; i += 1;
      const thisSeason = seasonYearOf(r.date) === season;
      ((thisSeason ? cur : prev)[r.playerId] ||= []).push(r);
      (thisSeason ? curRows : prevRows).push(r);
      if (thisSeason && r.team && (!lastGame[r.team] || r.date > lastGame[r.team])) lastGame[r.team] = r.date;
      table = null; teams = null; book = null;
    }
  };
  return {
    at(date, lanes = null) {
      if (tableAt && date < tableAt) throw new Error('studyRead: dates must be asked in order');
      absorb(date); tableAt = date;
      if (!table) table = positionAllowed(curRows, prevRows);
      if (!teams) teams = shotsAllowed(curRows);
      return (s) => {
        if (!s || s.id == null || !STUDY_POS.includes(s.pos)) return null;
        const rates = blendRates(cur[s.id] || [], prev[s.id] || []);
        if (!rates) return null;
        const mates = s.mates ? matesShare(cur[s.id], s.mates, lines()) : null;
        const t = teams.teams[s.opp];
        const p = project(rates, { home: s.venue === 'H', oppPos: table.read(s.opp, s.pos), pos: s.pos, line: s.line ?? null, pp1: s.pregamePP1 === true, ppUnit: s.pregamePPUnit ?? null, b2b: isBackToBack(lastGame, s.team, date), oppTeam: t ? { sog: t.sog, games: t.games, league: teams.league, iscf15: t.iscf15 ?? null, iscf15League: teams.iscf15League ?? null, iscfRanks: t.iscfRanks ?? null, goalsRecent: t.goalsRecent ?? null, dSog15: t.dSog15 ?? null } : null, shotLane: isShotLane(lanes?.[s.opp]?.[s.pos]), mates });
        // cur / base / n: his shots this season and last going in, for the accuracy check's groups (accuracy-pure.js).
        return { lamS: p.lamS, lamG: p.lamG, cur: rates.curSog ?? null, base: rates.baseSog ?? null, n: rates.n ?? null };
      };
    },
  };
}

// PropFinder's season ranks per stored slate (data/slates/<date>/season.xlsx, seasonRanksOf), kept for a past date:
// its workbook is the one the board read that night and does not change.
const laneMemo = new Map();
/** PropFinder's season table on a stored slate, as ranks per team and position ({ [team]: { [pos]: ranks } }), null without one. */
export async function seasonLanes(date) {
  if (laneMemo.has(date)) return laneMemo.get(date);
  let ranks = null;
  try {
    const blob = await readSlateFile(date, 'season');
    if (blob) ranks = seasonRanksOf(parseMatchupWorkbook(XLSX.read(Buffer.from(await blob.arrayBuffer()), { type: 'buffer' })).defense);
  } catch { ranks = null; }
  if (date < todayET()) laneMemo.set(date, ranks);
  return ranks;
}

/** Value of a predictor on a graded row for `stat` ('sog' | 'g'), or null. */
export function predictorValue(row, key, stat) {
  const lam = stat === 'sog' ? 'lamS' : 'lamG';
  if (key === 'model') return stat === 'sog' ? row.m.lambdaS : row.m.lambdaG;
  if (key === 'modelOpp') return stat === 'g' ? row.m.lambdaGOpp ?? null : null;
  if (key === 'study') return row.study?.[lam] ?? null;
  if (key === 'blend') {
    const m = stat === 'sog' ? row.m.lambdaS : row.m.lambdaG; const st = row.study?.[lam];
    return m == null || st == null ? null : (m + st) / 2;
  }
  if (key === 'pf5' || key === 'pfSeason') return row.m[key]?.[stat] ?? null;
  return row.own?.[key]?.[stat] ?? null;
}

/** One graded player-game (`book`: the book's lines on him that morning with the board's chance at them, lib/nhl-data/edge-pure.js). */
export function gradeRow({ date, gameId, m, s, own, study = null, book = null }) {
  const pts = (s.g || 0) + (s.a || 0);
  return {
    date, gameId,
    name: s.name, id: s.id ?? null, team: s.team, opp: s.opp, venue: s.venue,
    pos: s.pos || m.pos || null,
    line: listedLine(s),   // the line he was listed on: the line as played is read off the game's own ice time
    slot: s.pos && listedLine(s) ? `${s.pos}${listedLine(s)}` : null,
    actual: { sog: s.sog || 0, g: s.g || 0, a: s.a || 0, pts, toi: s.toi ?? null },
    m,
    own,
    study,
    book,
  };
}

function calls(rows, market) {
  const def = MARKET[market];
  const out = [];
  for (const r of rows) {
    const p = r.m[def.prob];
    if (p == null) continue;
    out.push({ p, hit: r.actual[def.stat] >= def.min ? 1 : 0, r });
  }
  return out;
}

function score(list) {
  if (!list.length) return { n: 0, avg: null, hit: null, brier: null, logLoss: null };
  const n = list.length;
  const clampP = (p) => Math.min(0.999, Math.max(0.001, p));
  return {
    n,
    avg: round(mean(list.map((c) => c.p))),
    hit: round(mean(list.map((c) => c.hit))),
    brier: round(mean(list.map((c) => (c.p - c.hit) ** 2)), 4),
    logLoss: round(mean(list.map((c) => -(c.hit ? Math.log(clampP(c.p)) : Math.log(1 - clampP(c.p))))), 4),
  };
}

function groupScore(list, keyOf) {
  const groups = {};
  for (const c of list) {
    const k = keyOf(c.r);
    if (!k) continue;
    (groups[k] ||= []).push(c);
  }
  return Object.fromEntries(Object.entries(groups).map(([k, l]) => [k, score(l)]));
}

/** One market over the graded rows: overall, by bucket, by gate, by position, by line slot, best-bet calls. */
export function marketReport(rows, market) {
  const list = calls(rows, market);
  return {
    ...MARKET[market],
    ...score(list),
    buckets: BUCKETS.map((b) => ({ ...b, ...score(list.filter((c) => c.p >= b.lo && c.p < b.hi)) })),
    gate: { open: score(list.filter((c) => c.r.m.gate === true)), closed: score(list.filter((c) => c.r.m.gate === false)) },
    byPos: groupScore(list, (r) => r.pos),
    bySlot: groupScore(list, (r) => r.slot),
    best: score(list.filter((c) => c.r.m.best?.market === market)),
  };
}

/**
 * The 1+ point calibration experiment, graded (lib/nhl-data/points-calibration.js): the model's figure and the calibrated
 * one on the same player-games — Brier, log loss and the buckets for each —, whether 2+ points stays under the
 * calibrated 1+, and the picks that move: the best-bet market (graded on its own stat line) and the flame (1+ point ≥
 * 50%, graded on 1+ point). `logged` counts the rows whose run carried the calibrated figure itself (saved with the flag
 * on shadow or on); the rest are the same curve applied here to the model's figure, which is identical by construction.
 */
export function p1pExperiment(rows) {
  const list = rows.filter((r) => r.m.p1pX && r.actual?.pts != null);
  const hit = (r) => (r.actual.pts >= 1 ? 1 : 0);
  const as = (k) => list.map((r) => ({ p: r.m.p1pX[k], hit: hit(r), r }));
  const base = as('base');
  const cal = as('cal');
  const inB = (l, b) => l.filter((c) => c.p >= b.lo && c.p < b.hi);
  const marketHit = (r, key) => {
    const def = MARKET[key];
    return def ? (r.actual[def.stat] >= def.min ? 1 : 0) : null;
  };
  const moved = list.filter((r) => r.m.p1pX.best.base !== r.m.p1pX.best.cal);
  const hitRate = (l, side) => {
    const hs = l.map((r) => marketHit(r, r.m.p1pX.best[side])).filter((h) => h != null);
    return { n: hs.length, hit: round(mean(hs)) };
  };
  const fire = (side) => score(list.filter((r) => r.m.p1pX.fire[side]).map((r) => ({ p: r.m.p1pX[side], hit: hit(r), r })));
  const shift = list.map((r) => r.m.p1pX.cal - r.m.p1pX.base);
  return {
    n: list.length,
    logged: list.filter((r) => r.m.p1pX.logged).length,
    base: score(base),
    cal: score(cal),
    meanShift: round(mean(shift)),
    buckets: BUCKETS.map((b) => ({ key: b.key, label: b.label, base: score(inB(base, b)), cal: score(inB(cal, b)) })),
    // 2+ points against the calibrated 1+: rows where it would sit above (the flag's `on` cuts it to the 1+).
    twoOverOne: list.filter((r) => r.m.p1pX.p2 != null && r.m.p1pX.p2 > r.m.p1pX.cal).length,
    best: {
      changed: moved.length,
      toPoint: moved.filter((r) => r.m.p1pX.best.cal === 'p1').length,
      fromPoint: moved.filter((r) => r.m.p1pX.best.base === 'p1').length,
      base: hitRate(moved, 'base'),
      cal: hitRate(moved, 'cal'),
    },
    fire: { base: fire('base'), cal: fire('cal') },
  };
}

/**
 * The Model tab's boards, replayed per slate: the five shots plays (gate open, 4+ SOG ≥ 40%
 * or 3+ SOG ≥ 60%, by 4+/5+ odds and play score) and the five goal plays (1+ G ≥ 18%,
 * by 1+/2+ odds), graded on 3+ SOG, 4+ SOG and 1+ G.
 */
export function boardPicks(rows) {
  const byDate = {};
  for (const r of rows) (byDate[r.date] ||= []).push(r);
  const shots = [];
  const goals = [];
  // The same rule as the Model tab's boards (boardPlays in model-core), on the compact rows.
  const asResult = (r) => ({ r, gateOpen: r.m.gate, p3s: r.m.p3s, p4s: r.m.p4s, p5s: r.m.p5s, p1g: r.m.p1g, p2g: r.m.p2g, attackScore: r.m.attack });
  for (const list of Object.values(byDate)) {
    const picks = boardPlays(list.map(asResult), 5);
    shots.push(...picks.shots.map((x) => x.r));
    goals.push(...picks.goals.map((x) => x.r));
  }
  const on = (list, market) => score(calls(list, market));
  return {
    shots: { n: shots.length, s3: on(shots, 's3'), s4: on(shots, 's4') },
    goals: { n: goals.length, g1: on(goals, 'g1') },
  };
}

/**
 * The predictors on one stat, each on its own rows and all on the rows every predictor
 * covers (the fair comparison; a predictor with no rows yet — the season windows in
 * October — is left out of that requirement rather than emptying the table). MAE and
 * bias are in shots / goals per game; `brier` scores the Poisson odds each predictor
 * implies for 3+ SOG (shots) or 1+ goal (goals).
 */
export function predictorReport(rows, stat) {
  const min = stat === 'sog' ? 3 : 1;
  const one = (list, key) => {
    const pairs = list.map((r) => ({ v: predictorValue(r, key, stat), a: r.actual[stat] })).filter((x) => x.v != null);
    if (!pairs.length) return { key, n: 0, mae: null, bias: null, rmse: null, avg: null, actual: null, brier: null, hit: null, prob: null };
    const hits = pairs.map((x) => (x.a >= min ? 1 : 0));
    const probs = pairs.map((x) => poissonAtLeast(x.v, min));
    return {
      key,
      n: pairs.length,
      mae: round(mean(pairs.map((x) => Math.abs(x.v - x.a)))),
      bias: round(mean(pairs.map((x) => x.v - x.a))),
      rmse: round(Math.sqrt(mean(pairs.map((x) => (x.v - x.a) ** 2)))),
      avg: round(mean(pairs.map((x) => x.v))),
      actual: round(mean(pairs.map((x) => x.a))),
      brier: round(mean(probs.map((p, i) => (p - hits[i]) ** 2)), 4),
      prob: round(mean(probs)),
      hit: round(mean(hits)),
    };
  };
  const each = PREDICTORS.map((p) => ({ ...p, ...one(rows, p.key) }));
  const active = PREDICTORS.filter((p) => each.find((e) => e.key === p.key).n > 0);
  const common = rows.filter((r) => active.every((p) => predictorValue(r, p.key, stat) != null));
  return {
    stat,
    market: stat === 'sog' ? '3+ SOG' : '1+ goal',
    each,
    common: { n: common.length, covered: active.map((p) => p.key), predictors: PREDICTORS.map((p) => ({ ...p, ...one(common, p.key) })) },
  };
}

/**
 * The predicted scores, graded (lib/nhl-data/score.js). Three reads per game: the stored pre-game projection (`stored`,
 * data/scores/<date>.json, written by the lineup reads before puck drop: the board's blend as it stood), the run's Σ λ goals
 * over the graded skaters of each side (`run`: the model's own goals read, leak-free since the run was saved before the
 * game) and the study's Σ λ the same way (`study`). A side needs `MIN_GRADED` graded skaters for the sums to stand for the
 * team. `stored` is per game ({ gameId → projection }), `finals` per game { away, home, score }. Returns { stored, run, study:
 * gradeScores() each, games: the last 30 graded games with every read beside the final }.
 */
export const MIN_GRADED = 14;
export function scoresReport(rows, stored = {}, finals = {}) {
  const byGame = {};
  for (const r of rows) {
    const g = (byGame[`${r.date}|${r.gameId}`] ||= { date: r.date, gameId: r.gameId, teams: {} });
    const t = (g.teams[r.team] ||= { n: 0, run: 0, study: 0, studyN: 0 });
    t.n += 1; t.run += Number(r.m.lambdaG) || 0;
    if (r.study?.lamG != null) { t.study += r.study.lamG; t.studyN += 1; }
  }
  const run = []; const study = []; const stor = []; const games = [];
  for (const g of Object.values(byGame).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    const fin = finals[g.gameId];
    if (!fin) continue;
    const { away, home } = fin;
    const ta = g.teams[away]; const th = g.teams[home];
    const final = { away: fin.score.away, home: fin.score.home };
    const row = { date: g.date, gameId: g.gameId, away, home, final, run: null, study: null, stored: null };
    if (ta?.n >= MIN_GRADED && th?.n >= MIN_GRADED) {
      row.run = { [away]: round(ta.run, 2), [home]: round(th.run, 2) };
      run.push({ away, home, exp: row.run, final });
      if (ta.studyN >= MIN_GRADED && th.studyN >= MIN_GRADED) { row.study = { [away]: round(ta.study, 2), [home]: round(th.study, 2) }; study.push({ away, home, exp: row.study, final }); }
    }
    const st = stored[g.gameId];
    if (st?.exp?.[away] != null && st?.exp?.[home] != null) { row.stored = { [away]: st.exp[away], [home]: st.exp[home], at: st.at }; stor.push({ away, home, exp: st.exp, final }); }
    if (row.run || row.stored) {
      const p = row.stored || row.run;
      row.homeWin = round(winProbability(p[home], p[away]), 3);
      games.push(row);
    }
  }
  return { stored: gradeScores(stor), run: gradeScores(run), study: gradeScores(study), games: games.slice(-30).reverse(), minGraded: MIN_GRADED };
}

/** Per slate: what was graded and how the headline markets did. */
export function slateReport(rows, meta) {
  const byDate = {};
  for (const r of rows) (byDate[r.date] ||= []).push(r);
  return Object.keys({ ...meta, ...byDate }).sort().reverse().map((date) => {
    const list = byDate[date] || [];
    const m = meta[date] || {};
    const sog = predictorReport(list, 'sog').each.find((p) => p.key === 'model');
    return {
      date,
      games: m.games ?? new Set(list.map((r) => r.gameId)).size,
      graded: new Set(list.map((r) => r.gameId)).size,
      players: list.length,
      missing: m.missing || 0,
      runs: m.runs || [],
      s3: score(calls(list, 's3')),
      s4: score(calls(list, 's4')),
      g1: score(calls(list, 'g1')),
      p1: score(calls(list, 'p1')),
      sogMae: sog?.mae ?? null,
      sogBias: sog?.bias ?? null,
    };
  });
}

// Matched pairs only. A pre-fit run has no candidate, never a zero.
export function skaterPointsReport(rows) {
  return [1, 2].map((min) => {
    const pairs = rows.filter((r) => r.m.pfPointsVersion && r.m['pfPoint' + min] != null
      && r.m.p1pX?.[min === 1 ? 'base' : 'p2'] != null && r.actual?.pts != null);
    const grade = (value) => score(pairs.map((r) => ({ p: value(r.m), hit: Number(r.actual.pts >= min) })));
    return { min, base: grade((m) => min === 1 ? m.p1pX.base : m.p1pX.p2), fit: grade((m) => m['pfPoint' + min]) };
  }).filter((x) => x.base.n);
}

/** The whole report over graded rows (+ per-date meta from the loader). */
export function summarize(rows, meta = {}, range = {}) {
  const dates = new Set(rows.map((r) => r.date));
  return {
    from: range.from || null,
    to: range.to || null,
    builtAt: new Date().toISOString(),
    slates: dates.size,
    games: new Set(rows.map((r) => `${r.date}|${r.gameId}`)).size,
    players: rows.length,
    unverified: Object.values(meta).reduce((s, m) => s + (m.unverified || 0), 0),
    missing: Object.values(meta).reduce((s, m) => s + (m.missing || 0), 0),
    markets: MARKETS.map((m) => marketReport(rows, m.key)),
    picks: boardPicks(rows),
    predictors: { sog: predictorReport(rows, 'sog'), g: predictorReport(rows, 'g') },
    // The experiments behind lib/model-flags.js that the scorecard grades.
    experiments: { p1p: p1pExperiment(rows), points: skaterPointsReport(rows) },
    scores: scoresReport(rows, range.stored || {}, range.finals || {}),
    // The edge over the book, graded on every priced skater-game (lib/nhl-data/edge-pure.js).
    edges: edgeReport(rows),
    // The board's read graded by group over the last three weeks of the range, the misses flagged (lib/nhl-data/accuracy-pure.js).
    accuracy: accuracyReport(rows),
    // The watch tags (PP boost and the moves) against the rest of the board, from the day they went live (tags-pure.js).
    tags: tagReport(range.tagRows || []),
    bySlate: slateReport(rows, meta),
  };
}

/** Compact rows for an export (`?rows=1`). */
export function exportRows(rows) {
  return rows.map((r) => ({
    date: r.date, game: r.gameId, name: r.name, team: r.team, opp: r.opp, venue: r.venue, pos: r.pos, slot: r.slot,
    sog: r.actual.sog, g: r.actual.g, a: r.actual.a, pts: r.actual.pts,
    lambdaS: r.m.lambdaS, lambdaG: r.m.lambdaG, lambdaGOpp: r.m.lambdaGOpp ?? null, p3s: r.m.p3s, p4s: r.m.p4s, p5s: r.m.p5s, p1g: r.m.p1g, p2g: r.m.p2g, p1p: r.m.p1p, p2p: r.m.p2p,
    runAt: r.runAt ?? null, startTime: r.startTime ?? null,
    runPosition: r.m.pos ?? null, runLine: r.m.line ?? null, pregamePP1: r.m.pregamePP1 ?? null, pregamePPUnit: r.m.pregamePPUnit ?? null,
    pfPointsVersion: r.m.pfPointsVersion ?? null, pfPointsMode: r.m.pfPointsMode ?? null,
    pfPoint1: r.m.pfPoint1 ?? null, pfPoint2: r.m.pfPoint2 ?? null, p2pModel: r.m.p1pX?.p2 ?? null,
    p1pModel: r.m.p1pX?.base ?? null, p1pCal: r.m.p1pX?.cal ?? null,
    gate: r.m.gate, signal: r.m.signal, attack: r.m.attack, best: r.m.best?.label || null, bestProb: r.m.best?.prob ?? null,
    own5: round(r.own?.own5?.sog, 2), own10: round(r.own?.own10?.sog, 2), own15: round(r.own?.own15?.sog, 2), ownSeason: round(r.own?.ownSeason?.sog, 2),
    own5G: round(r.own?.own5?.g, 2), own10G: round(r.own?.own10?.g, 2), own15G: round(r.own?.own15?.g, 2), ownSeasonG: round(r.own?.ownSeason?.g, 2),
    pf5: r.m.pf5.sog, pf5G: r.m.pf5.g, pfSeason: r.m.pfSeason.sog, pfSeasonG: r.m.pfSeason.g,
    studyS: r.study?.lamS ?? null, studyG: r.study?.lamG ?? null,
    defMult: r.m.defMult ?? null, shotLevel: r.m.shotLevel ?? null, lambdaSRaw: r.m.lambdaSRaw ?? null,
    // The book's lines that morning and the board's chance at them: the edge audit's inputs.
    sogLine: r.book?.sog?.line ?? null, sogOdds: r.book?.sog?.odds ?? null, sogImplied: r.book?.sog?.implied ?? null, sogBoard: r.book?.sog?.p ?? null,
    goalOdds: r.book?.goal?.odds ?? null, goalImplied: r.book?.goal?.implied ?? null, goalBoard: r.book?.goal?.p ?? null,
  }));
}

/** Where a month's graded player-games are stored: data/scorecard/graded-2026-12.json. */
export const gradedPath = (month) => `data/scorecard/graded-${month}.json`;

/**
 * The export rows by month, compact ({ [month]: { month, updatedAt, fields, rows: [[...]] } }): a season of them opens
 * every graded game's saved run (2.6 MB each), too long for a request through the proxy, so the season build keeps
 * what it graded and `/api/nhl/data/store?path=` serves it (Vincent, 2026-12-31: "it times out as usual").
 */
export function gradedMonths(rows, updatedAt = new Date().toISOString()) {
  const months = {};
  for (const r of exportRows(rows)) {
    const month = String(r.date).slice(0, 7);
    const file = (months[month] ||= { month, updatedAt, fields: Object.keys(r), rows: [] });
    file.rows.push(file.fields.map((k) => r[k] ?? null));
  }
  return months;
}

/** Stores the season's graded rows a month a file, gzipped, one at a time; a failed month is logged and keeps the file before. */
async function saveGraded(rows) {
  for (const [month, file] of Object.entries(gradedMonths(rows))) {
    await writeJson(gradedPath(month), file, { gzip: true }).catch((err) => console.error(`[nhl] graded rows of ${month} not stored:`, err));
  }
}

/** Default range: the season `to` belongs to, from September 1. */
export function defaultFrom(to) {
  return `${seasonOf(to).slice(0, 4)}-09-01`;
}

const MEMO_MS = 10 * 60 * 1000;
const MEMO_MAX = 4;
const memo = new Map(); // from|to → { at, rev, value }
/** The ranges held, for the tests. */
export const _memoSize = () => memo.size;

/**
 * The runs whose id stamp (their UTC day) falls from `from` to `to`, the manifests read 50 at a time. By the date, not
 * the newest N: a slate gets a run whenever a team's lines change, so 400 runs were four weeks and the season's build
 * lost its first nights (the calibration, the learned weights, the best read and the edge audit with them).
 */
async function runsStamped(from, to) {
  const lo = from.replace(/-/g, ''); const hi = to.replace(/-/g, '');
  const ids = (await listNames('runs')).filter((id) => isValidRunId(id) && id.slice(0, 8) >= lo && id.slice(0, 8) <= hi);
  const out = [];
  // A manifest that cannot be read fails the build (getRun throws after its retries): a season graded on part of its runs
  // would store a calibration, learned weights and a best read fitted on that part. A missing one is null and left out.
  for (let i = 0; i < ids.length; i += 50) out.push(...await Promise.all(ids.slice(i, i + 50).map((id) => getRun(id))));
  return out.filter(Boolean);
}

/**
 * Grade every stored game in [from, to] that has a run saved before its puck drop.
 * Returns { rows, meta, from, to } — `rows` are gradeRow() records, `meta` per date
 * { games, missing, runs }. Memoised ten minutes per range, dropped when a run is
 * saved or deleted on this server.
 */
export async function gradeRange({ from, to } = {}) {
  const end = to || todayET();
  const start = from || defaultFrom(end);
  const key = `${start}|${end}`;
  const hit = memo.get(key);
  if (hit && hit.rev === runsRevision() && Date.now() - hit.at < MEMO_MS) return hit.value;

  // Stamped from three days before the range (a run saved ahead for a coming slate) to the day after (ids are UTC: a
  // run at 9:45 PM ET for a 10 PM game is the next day's).
  const manifests = (await runsStamped(addDays(start, -3), addDays(end, 1))).filter((r) => r?.hasResults && r.slateDate && r.slateDate >= start && r.slateDate <= end);
  const byDate = {};
  for (const r of manifests) (byDate[r.slateDate] ||= []).push(r);
  const dates = Object.keys(byDate).sort();

  // Every skater's stored games up to `end`, in date order, for the own-window baselines and
  // the study's read (rebuilt a date at a time from the rows before it).
  const history = {};
  let study = null;
  if (dates.length) {
    const stored = await loadRows(addDays(end, 1));
    for (const r of stored) (history[r.playerId] ||= []).push({ date: r.date, sog: r.sog || 0, g: r.g || 0 });
    study = studyRead(stored, seasonYearOf(end));
  }
  // PropFinder's season table on each graded night, for the green shots lane in the study's read (six at a time).
  const lanesBy = new Map();
  if (study) for (let i = 0; i < dates.length; i += 6) await Promise.all(dates.slice(i, i + 6).map(async (d) => lanesBy.set(d, await seasonLanes(d))));

  // The board's read as it prints it now, for the book's chances: the λ at the board's weights through the calibration.
  const cal = await loadCalibration().catch(() => null);
  const weights = boardWeightsOf(cal);
  const rows = [];
  const meta = {};
  const finals = {};   // gameId → { away, home, score } for every stored game in the range (the predicted scores' grade)
  const stored = {};   // gameId → the pre-game projection stored before puck drop (data/scores/<date>.json)
  const tagRows = [];  // every skater stored with his tags before puck drop, with his box score (data/tags/<date>.json)
  const indexes = new Map(); // run id → Map(modelKey → compact row)
  for (const date of dates) {
    const file = await readJson(gamesPath(date));
    if (!file?.games?.length) continue;
    const positions = await readJson(positionsPath(date));
    const scores = await readJson(scoresPath(date)).catch(() => null);
    const tags = await readJson(tagsPath(date)).catch(() => null);
    // The book's lines stored for the slate (lib/nhl-data/skater-props.js), read on a game only when stored before its puck drop.
    const props = await readJson(skaterPropsPath(date)).catch(() => null);
    const propsAt = Date.parse(props?.at || '') || null;
    for (const game of file.games) {
      if (game.away?.abbrev && game.home?.abbrev && game.away.score != null && game.home.score != null) finals[game.id] = { away: game.away.abbrev, home: game.home.abbrev, score: { away: game.away.score, home: game.home.score } };
      if (scores?.games?.[game.id]) stored[game.id] = scores.games[game.id];
      if (tags?.games?.[game.id]) tagRows.push(...gradeTags(date, tags.games[game.id], game));
    }
    const m = { games: file.games.length, missing: 0, runs: [] };
    const studyFor = study ? study.at(date, lanesBy.get(date) || null) : () => null;
    for (const game of file.games) {
      const startTime = positions?.games?.[game.id]?.startTimeUTC || game.startTimeUTC;
      if (!Number.isFinite(Date.parse(startTime))) {
        m.unverified = (m.unverified || 0) + 1;
        continue;
      }
      const run = runForGame(byDate[date], startTime, date);
      if (!run) continue;
      if (!m.runs.includes(run.id)) m.runs.push(run.id);
      let idx = indexes.get(run.id);
      if (!idx) {
        idx = indexRun(await getRunResults(run.id));
        indexes.set(run.id, idx);
      }
      const teams = [game.away?.abbrev, game.home?.abbrev];
      const box = new Map();
      for (const s of game.skaters || []) box.set(modelKey(s.team, s.name), s);
      const start = Date.parse(startTime);
      const priced = props?.skaters?.length && (!propsAt || !start || propsAt < start) ? props : null;
      // Each side's lineup as the run had it, for the linemates.
      const lineups = {};
      for (const [k, c] of idx) if (teams.includes(c.team)) (lineups[c.team] ||= []).push({ id: box.get(k)?.id ?? null, pos: c.pos, line: c.line });
      for (const [k, c] of idx) {
        if (!teams.includes(c.team)) continue;
        const s = box.get(k);
        if (!s) { m.missing += 1; continue; }
        // Use the saved role, never a line inferred from this game's final ice time.
        const study = studyFor({ ...s, pos: c.pos, line: c.line, pregamePP1: c.pregamePP1, pregamePPUnit: c.pregamePPUnit, mates: linematesOf({ id: s.id, pos: c.pos, line: c.line }, lineups[c.team]) });
        const prop = priced ? skaterPropFor(priced, s.name, s.team) : null;
        // The board's chance as it prints now: the run's λ shots as the model makes it now (`lambdaSNow`, what the
        // calibration is learned on), its stored λ kept for the run's own figure at a mark it states no chance for.
        const book = prop ? bookRecord({ lamS: lambdaSNow(c, date), rawLamS: c.lambdaS, lamG: c.lambdaG, studyS: study?.lamS ?? null, studyG: study?.lamG ?? null, p3s: c.p3s, p4s: c.p4s, p5s: c.p5s, p1g: c.p1g }, prop, cal, weights) : null;
        rows.push({ ...gradeRow({ date, gameId: game.id, m: c, s, own: ownWindows(history[s.id], date), study, book }),
          runAt: run.createdAt, startTime });
      }
    }
    meta[date] = m;
  }
  const value = { rows, meta, from: start, to: end, finals, stored, tagRows };
  // The key carries the dates, and the default `to` is today: without this every day (and every range the History tab
  // asked for) kept its graded rows for the life of the process. The expired go, then the oldest past four.
  const now = Date.now(); const rev = runsRevision();
  for (const [k, v] of memo) if (now - v.at >= MEMO_MS || v.rev !== rev) memo.delete(k);
  memo.delete(key);
  while (memo.size >= MEMO_MAX) memo.delete(memo.keys().next().value);
  memo.set(key, { at: now, rev, value });
  return value;
}

/** The report for a range. */
export async function buildScorecard(opts = {}) {
  const { rows, meta, from, to, finals, stored, tagRows } = await gradeRange(opts);
  const out = summarize(rows, meta, { from, to, finals, stored, tagRows });
  if (opts.rows) out.rows = exportRows(rows);
  // The season's build (no custom range: the History tab's first grade, the morning refresh) stores
  // the shuffle's "Read from" verdict (lib/nhl-data/best-read.js); a custom range never does.
  if (!opts.from && !opts.to) await saveBestRead(out).catch((err) => console.error('[nhl] best read not stored:', err));
  // … and the calibration Best bets and the shuffle print their chances through (lib/nhl-data/calibration.js).
  if (!opts.from && !opts.to) await saveCalibration(rows, { from, to }).catch((err) => console.error('[nhl] calibration not stored:', err));
  // … and the edge audit the board's head reads its reliable chances from (lib/nhl-data/edge.js).
  if (!opts.from && !opts.to) await saveEdge(out.edges, { from, to }).catch((err) => console.error('[nhl] edge audit not stored:', err));
  // … and the accuracy check, kept so a session can read the morning's flags without grading again.
  if (!opts.from && !opts.to && out.accuracy) await writeJson(ACCURACY_PATH, { ...out.accuracy, ...(out.tags ? { tags: out.tags } : {}) }).catch((err) => console.error('[nhl] accuracy check not stored:', err));
  // … and the graded player-games themselves, a month a file, for a study to read without grading again.
  if (!opts.from && !opts.to) await saveGraded(rows);
  return out;
}
