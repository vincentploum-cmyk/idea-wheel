// What a player can reach tonight, read from his own stats and the environment: his rate for
// the stat (this season's average blended with his last ten games) scaled by what the opponent
// gives up to his position against the league's average for the window picked. The opponent's
// deviation counts at ENV_WEIGHT (a defense 20% over the league moves the read 12%): the NHL
// study found the per-position environment real but smaller than the raw ratio. Colour and a
// figure only; the chance stays the hit-rate read.
import { groupOutWords } from './minutes-scenario';

export const ENV_WEIGHT = 0.6;
export const OWN_WEIGHTS = { l10: 0.35, season: 0.65 };
/**
 * A sport's own blend of his windows rides on the windows object as `w` ({ season, l10, l5, l20 },
 * board.js logAverages, from the binding's cocktail): the NBA's, measured on two seasons of box
 * scores (docs/audits/2026-10-28-nba-cocktail.md), is season 0.4, last ten 0.2, last five 0.1,
 * last twenty 0.3. Without one the season with his last ten at OWN_WEIGHTS.
 */
export function blendWindows(win, weights = null) {
  if (!win) return null;
  const W = weights || win.w || null;
  if (!W) return win.l10 != null && win.season != null ? OWN_WEIGHTS.l10 * win.l10 + OWN_WEIGHTS.season * win.season : win.season ?? win.l10 ?? win.l5 ?? null;
  let sum = 0; let wsum = 0;
  for (const k of ['season', 'l10', 'l5', 'l20']) { const v = win[k]; const w = W[k] || 0; if (v != null && w > 0) { sum += w * v; wsum += w; } }
  return wsum > 0 ? sum / wsum : win.season ?? win.l10 ?? win.l5 ?? null;
}
/**
 * The without-teammate split's weight on a read: n / (n + WITHOUT_K) with n his games without the
 * teammates out tonight (PropFinder's Injury Splits, read from the logs: lib/picks/injuries.js).
 * Vincent, 2026-10-27: the split must drive the prediction — one game a fifth of the way, two a
 * third, four halfway, eight two thirds; it moves the whole rate and the whole hit rate, not the
 * season window alone (at 8 it moved the season window only: a +8 split moved a projection a point).
 */
export const WITHOUT_K = 4;
export const withoutWeight = (n, k = WITHOUT_K) => (n > 0 ? Math.round((n / (n + k)) * 1000) / 1000 : 0);

const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;

/** The standard normal's quantile, the z with P(Z < z) = p (Acklam's rational approximation, error under 1.2e-9). */
export function probit(p) {
  if (!(p > 0 && p < 1)) return p <= 0 ? -Infinity : Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - lo) return -probit(1 - p);
  const q = p - 0.5; const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * The spread a rung's tail reads at (the cocktail's `rungShape` { below, above }): his spread × `below` for a line under the
 * centre, × `above` for one at or over it; no shape = his spread. The NBA's rebounds, assists and threes read narrower than
 * their nights' spread (docs/audits/2026-12-02-nba-reb-ast-tpm-calibration.md).
 */
export function shapedSd(line, centre, sd, shape = null) {
  if (!shape) return sd;
  return sd * (Number(line) < Number(centre) ? shape.below ?? 1 : shape.above ?? 1);
}

/** The standard normal's upper tail, P(Z > z) (Abramowitz–Stegun 7.1.26, error under 1.5e-7). */
export function upperTail(z) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-x * x);
  const upper = 0.5 * (1 - erf);
  return z >= 0 ? upper : 1 - upper;
}

/**
 * A count's distribution with the board's centre and spread: the negative binomial with that mean and variance (sd²), the
 * Poisson where the spread is no wider than a Poisson's (√mean). The NBA's rebounds, assists, threes, steals and blocks
 * (the cocktail's `countTail`; Vincent, 2026-11-07: "a few players were projected by us to get 4 or 5 rebounds but they
 * actually got 10+ … that is where the money is"; docs/audits/2026-11-07-nba-outliers.md): a count leans right, so the
 * normal over the same spread put too little on the big nights (2025-26, threes at his centre + 3: said 2.4%, landed 3.5%;
 * rebounds + 6: 2.0% → 2.5%) and too much just over the centre. Returns P(X = 0 … kMax) as an array.
 */
function countPmf(mean, sd, kMax) {
  const mu = Math.max(Number(mean) || 0, 0);
  const out = new Array(kMax + 1).fill(0);
  if (!(mu > 0)) { out[0] = 1; return out; }
  const v = Math.max(Number(sd) || 0, 0) ** 2;
  if (v <= mu * 1.0001) {
    // Poisson: P(0) = e^-μ, P(k+1) = P(k) · μ / (k + 1); in logs past μ ≈ 700 (no NBA count gets there).
    let p = Math.exp(-mu);
    for (let k = 0; k <= kMax; k++) { out[k] = p; p = (p * mu) / (k + 1); }
    return out;
  }
  // Negative binomial (n, q): q = μ / σ², n = μ q / (1 − q); P(0) = q^n, P(k+1) = P(k) · (k + n) / (k + 1) · (1 − q).
  const q = mu / v; const n = (mu * q) / (1 - q);
  let p = Math.exp(n * Math.log(q));
  for (let k = 0; k <= kMax; k++) { out[k] = p; p = (p * (k + n) * (1 - q)) / (k + 1); }
  return out;
}

/** P(X > line) for a count with this mean and spread (`countPmf`): a rung's over, line 4.5 → 5 or more, a whole line 4 → 5 or more. */
export function countTail(line, mean, sd) {
  const L = Math.floor(Number(line) + 1e-9);
  if (L < 0) return 1;
  const pmf = countPmf(mean, sd, L);
  const cdf = pmf.reduce((a, b) => a + b, 0);
  return Math.min(1, Math.max(0, 1 - cdf));
}

/** The count's q-quantile (`countPmf`): the least k with P(X ≤ k) ≥ q — the range's floor (0.25) and ceiling (0.75). */
export function countQuantile(q, mean, sd) {
  const mu = Math.max(Number(mean) || 0, 0);
  const kMax = Math.ceil(mu + 12 * Math.max(Number(sd) || 0, Math.sqrt(mu), 1)) + 5;
  const pmf = countPmf(mu, sd, kMax);
  let c = 0;
  for (let k = 0; k <= kMax; k++) { c += pmf[k]; if (c >= q - 1e-12) return k; }
  return kMax;
}

/**
 * The lineup factor's words for the hovers (board.js, the cocktail's `lineup`): "× 1.1 (starts tonight, RotoWire's expected
 * five, after 2 starts in his last 10)"; '' without one.
 */
export function lineupText(read) {
  if (!(read?.lineup > 0) || read.lineup === 1) return '';
  const five = read.lineupStatus ? `RotoWire's ${String(read.lineupStatus).toLowerCase()} five` : "RotoWire's five";
  const m = read.lineupMinutes;
  const mins = m?.tonight != null && m?.before != null ? `: ${m.tonight} minutes tonight against ${m.before} without the lineup` : '';
  return read.role === 'demoted' ? ` × ${read.lineup} (out of ${five} tonight after starting most of his last games${mins})` : ` × ${read.lineup} (starts tonight in ${five}, off the bench in most of his last games${mins})`;
}

const SCENARIO_PART = { back: 'back from an absence', rest: 'back after a game or two out', short: 'a short-handed team', deep: 'a full rotation', out: 'a rotation player at his spot newly out', returns: 'a rotation player at his spot back', b2b: 'a back-to-back', favourite: 'a heavy favourite', underdog: 'a heavy underdog' };
const signed = (v) => `${v > 0 ? '+' : '−'}${Math.abs(v)}`;
/** The scenario's minutes in words (the side player's `minutes.scenario`, lib/picks/minutes-scenario.js): "21.1 minutes tonight by the scenario (23.3 before: back from an absence −2.2)"; '' without one. */
export function scenarioMinutesText(sc) {
  if (!sc || sc.tonight == null) return '';
  const parts = (sc.parts || []).map(([k, v]) => `${SCENARIO_PART[k] || k} ${signed(v)}`).join(', ');
  return `${sc.tonight} minutes tonight by the scenario (${sc.before} from his recent games${parts ? `: ${parts}` : ''}; the rest is how the board's minutes land)`;
}
/** The scenario's part of a projection, for the hovers: " × 0.94 (back from an absence: 19.3 minutes tonight against 23.5)"; '' when it does not move it. */
export function scenarioText(read) {
  if (!(read?.scenario > 0) || read.scenario === 1) return '';
  const m = read.scenarioMinutes;
  return ` × ${read.scenario} (back from an absence${m?.tonight != null ? `: ${m.tonight} minutes tonight against ${m.before}` : ''})`;
}

/** His group's absences in a projection, for the hovers: " × 1.09 (3 bigs out: a big's rebounds run higher than the out lift says)"; '' without one. */
export function groupOutText(read) {
  if (!(read?.groupOut > 0) || read.groupOut === 1) return '';
  const who = groupOutWords(read.groupOutFrom?.out);
  return ` × ${read.groupOut} (${who || 'his position short'}: his position's share runs past the out lift)`;
}

/**
 * The high lines' fit (the cocktail's `highLines[market]` { a, b, from, full }; the NBA's rebounds, Vincent, 2026-11-07: "fix
 * the rebounds and assists chances too"; docs/audits/2026-11-07-nba-outliers.md, section 7): a line at `full` × the centre and
 * up reads σ(a + b · logit(chance)), fitted on 2025-26's rungs there (they said 13.6% where 12.2% landed); from `from` × the
 * centre the fit comes in by the line's height, so the ladder stays smooth. Returns the chance as it was without a spec.
 */
export function highLineFit(p, line, centre, spec) {
  if (!spec || p == null || !(centre > 0)) return p;
  const w = Math.min(1, Math.max(0, (line / centre - spec.from) / (spec.full - spec.from)));
  if (!(w > 0)) return p;
  const q = Math.min(1 - 1e-4, Math.max(1e-4, p));
  const fit = 1 / (1 + Math.exp(-(spec.a + spec.b * Math.log(q / (1 - q)))));
  return Math.round(((1 - w) * p + w * fit) * 1000) / 1000;
}

/** The opponent's factor at a position for a stat: allowed per game over the league's average, damped. */
export function envFactor(allowed, league) {
  if (allowed == null || league == null || !(league > 0)) return null;
  return r3(1 + ENV_WEIGHT * (allowed / league - 1));
}

/**
 * The cheat sheet's tile as a factor on its own: its rank (1 = gives up the most) placed on a
 * standard spread, the most permissive defense SHEET_SPREAD / 2 over the league, the stingiest as
 * far under, damped as the table's factor. Used when PropFinder has no value to place the rank on.
 */
export const SHEET_SPREAD = 0.3;
export function sheetFactor(rank, count = 30) {
  if (rank == null || !(count > 1)) return null;
  const where = 1 - (2 * (rank - 1)) / (count - 1);   // 1 at rank 1, −1 at the last rank
  return r3(1 + ENV_WEIGHT * (SHEET_SPREAD / 2) * where);
}

/**
 * The matchup for a cell of the opponent's table ({ value, rank, sheet, sheetValue }) against the
 * league's average: the cheat sheet first, PropFinder next, both blended (Vincent, 2026-10-28: the
 * sheets say how the matchups look, PropFinder adds the player stats, everything combined into one
 * figure). The sheet's read is its tile's rank placed on PropFinder's own spread for the position
 * and stat (`sheetValue`, the value the defense of that rank allows, board.js tableOf) — a rank 3
 * tile reads as what a rank 3 defense allows — or on the standard spread without a table; PropFinder's
 * read is its value over the league. { factor, pf, sheet, from: 'blend' | 'propfinder' | 'sheet' | null }.
 */
export function matchupOf(cell, league, count = 30, damp = null) {
  if (!cell) return { factor: null, pf: null, sheet: null, from: null };
  const pf = envFactor(cell.value, league);
  const sheet = cell.sheet == null ? null : cell.sheetValue != null ? envFactor(cell.sheetValue, league) : sheetFactor(cell.sheet, count);
  const from = pf != null && sheet != null ? 'blend' : pf != null ? 'propfinder' : sheet != null ? 'sheet' : null;
  // PropFinder's table counts by the games behind it (`damp` = { gp, k }, the binding's cocktail): its
  // distance from 1 at gp / (gp + k). A table of four games reads mostly noise (a defense allowing a
  // 28% edge to centres after four games allows its season's 5%), so the NBA's counts at a tenth of
  // itself in the first week and two thirds over a season (k = 40, measured on two seasons of box
  // scores: undamped, it cost every projection a tenth of its accuracy this season). The cheat
  // sheet's tile counts in full, beside it or alone (Vincent, 2026-10-29: "the cheat sheets and the
  // data from PropFinder should be the start of everything in basketball"; the damping was measured on
  // PropFinder's tables, never on the sheets, and from 2026-10-28 to -29 it cut the sheet's tile too).
  // With both, the sheet's tile counts at 1 and PropFinder's at its weight: the sheet's read in the first
  // weeks, PropFinder's coming in as its games pile up (undamped, the two halves at 1 each: their mean).
  const k = damp?.k || 0; const gp = damp?.gp;
  const weight = pf != null && k > 0 && gp != null && Number.isFinite(Number(gp)) ? Number(gp) / (Number(gp) + k) : null;
  const w = weight ?? 1;
  const factor = pf != null && sheet != null ? r3(1 + ((sheet - 1) + w * (pf - 1)) / (1 + w)) : pf != null ? r3(1 + (pf - 1) * w) : sheet;
  if (weight == null) return { factor, pf, sheet, from };
  return { factor, raw: pf != null && sheet != null ? r3((pf + sheet) / 2) : pf, weight: r3(weight), gp: Number(gp), pf, sheet, from };
}
/**
 * His window blend in words, for the hovers ({ season, l10, l5, l20 } weights, and the games they read as `scope`
 * when not every game — board.js windowGames; none = the season with his last ten).
 */
/** The recipe's read in words, for the hovers (`own[stat]` with `dec`, board.js logAverages): "0.52 a minute over his games (each weighing half every 15) × 32.7 minutes". */
export function recipeText(own) {
  if (own?.dec == null) return '';
  return `${own.decRate} a minute over his games (each one's weight halving every ${own.decHl}) × ${own.decMin} minutes (this season's last few games)`;
}
/** The recipe's fields off a stat's windows (null when the board does not read the recipe for it). */
export const recipeOf = (own) => (own?.dec != null ? { dec: own.dec, decRate: own.decRate, decMin: own.decMin, decHl: own.decHl } : null);
export function blendText(w) {
  if (!w) return 'the season blended with his last ten';
  const name = { season: 'the season', l10: 'last ten', l5: 'last five', l20: 'last twenty' };
  const keys = ['season', 'l10', 'l5', 'l20'].filter((k) => w[k] > 0);
  const text = keys.length === 2 && w.season > 0 && w.l10 > 0 ? `the season blended with his last ten at ${w.season} / ${w.l10}` : `his windows blended: ${keys.map((k) => `${name[k]} ${w[k]}`).join(', ')}`;
  return w.scope === 'season' ? `${text}, this season's games alone` : w.scope === 'regular' ? `${text}, regular-season games` : text;
}
/** The damping on PropFinder's half in words, for the hovers: ", PropFinder's table counted at 0.11 of × 1.28 for the 5 games behind it". */
export function dampText(mf) {
  return mf?.weight != null && mf.weight < 1 && mf.pf != null ? `, PropFinder's table counted at ${mf.weight} of × ${mf.pf} for the ${mf.gp} game${mf.gp === 1 ? '' : 's'} behind it` : '';
}
/** The damping a side's table carries ({ gp, k } for matchupOf): its row's games at the spot, its own k. */
export const dampOf = (allowed, pos) => (allowed?.k ? { gp: allowed?.rows?.[pos]?.gp ?? null, k: allowed.k } : null);

/** A quantile of a list (linear between the order statistics): q(vals, 0.75) his upper quartile. */
export function quantile(vals, q) {
  if (!vals?.length) return null;
  const s = [...vals].sort((a, b) => a - b);
  const i = (s.length - 1) * q; const lo = Math.floor(i); const hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}
/** Where a rank sits in the league: 1 at rank 1 (gives up the most), 0 in the middle, −1 at the last rank. */
export function whereOf(rank, count = 30) {
  if (rank == null || !(count > 1)) return null;
  return Math.max(-1, Math.min(1, 1 - (2 * (rank - 1)) / (count - 1)));
}
/**
 * How good the matchup is at a cell of the opponent's table, for the ceiling read (board.js ladderOf, the cocktail's
 * `reach`; Vincent, 2026-10-31: "look at what a player is capable of and then determine the ceiling … Dosunmu has a great
 * matchup today, his line is over 3.5 rebounds but he is capable of getting more when the matchup is good"): the cell's
 * rank placed in the league (`whereOf`: 1 = the softest defense at the position for the stat, −1 the stingiest), the cheat
 * sheet's tile in full and PropFinder's rank counted by the games behind the table at gp / (gp + k) (`damp` = { gp, k },
 * the cocktail's `reachK`), blended as the matchup factor is (projection.js matchupOf). { where, rank, sheet, pf, weight,
 * gp, from }; `where` null without a rank.
 */
export function reachOf(cell, count = 30, damp = null) {
  if (!cell) return { where: null, rank: null, sheet: null, pf: null, weight: null, gp: null, from: null };
  // PropFinder's rank rides with its value; a table built from the sheets' tiles alone (board.js defenseFromSheets) carries the
  // tile as both, so a cell without a value is the sheet's read.
  const pf = cell.value != null ? whereOf(cell.rank, count) : null;
  const sheet = whereOf(cell.sheet, count);
  const from = pf != null && sheet != null ? 'blend' : pf != null ? 'propfinder' : sheet != null ? 'sheet' : null;
  const k = damp?.k || 0; const gp = damp?.gp;
  const weight = pf != null && k > 0 && gp != null && Number.isFinite(Number(gp)) ? Number(gp) / (Number(gp) + k) : null;
  const w = weight ?? 1;
  const where = pf != null && sheet != null ? r3((sheet + w * pf) / (1 + w)) : pf != null ? r3(pf * w) : sheet == null ? null : r3(sheet);
  return { where, rank: cell.rankBlend ?? cell.rank ?? cell.sheet ?? null, sheet, pf, weight: weight == null ? null : r3(weight), gp: gp == null ? null : Number(gp), from };
}
/**
 * The ceiling read in words, for the hovers (`reach` on a range or a shuffle row: { add, ceiling, up, where, rank, count,
 * weight, gp }): ", +1.2 toward his ceiling of 6.3 (the top quarter of his nights runs 1.43× his rate) for the #2 matchup
 * at SG, counted at 0.11 for the 5 games behind the table" — or the floor's pull in a tough spot.
 */
export function reachText(reach, pos = null) {
  if (!reach || !reach.add) return '';
  const up = reach.add > 0;
  const n1 = (v) => (v == null ? '—' : Math.round(v * 10) / 10);
  const edge = up ? `toward his ceiling of ${n1(reach.ceiling)} (the top quarter of his nights runs ${n1(reach.up * 100) / 100}× his rate)` : `toward his floor of ${n1(reach.floorAt)} (the bottom quarter of his nights runs ${n1(reach.down * 100) / 100}× his rate)`;
  const spot = reach.rank != null ? ` for the #${reach.rank}${reach.count ? ` of ${reach.count}` : ''} matchup${pos ? ` at ${pos}` : ''}` : '';
  const damp = reach.weight != null && reach.weight < 1 && reach.gp != null ? `, PropFinder's rank counted at ${reach.weight} for the ${reach.gp} game${reach.gp === 1 ? '' : 's'} behind the table` : '';
  return `, ${up ? '+' : '−'}${n1(Math.abs(reach.add))} ${edge}${spot}${damp}`;
}

/**
 * His own rate for a stat from his windows ({ l5, l10, season }): the season blended with his last
 * ten (threes and free throws: his attempts × his percentage, board.js volumeOf), moved toward his
 * average in the games without the teammates out tonight (`without`, over `n` games, at
 * `withoutWeight`), × `minFactor` when the windows carry one (his minutes tonight over the minutes
 * behind the rate, lib/picks/rotations.js), plus `lift` (the share of an out teammate's production
 * handed to him tonight, lib/picks/injuries.js vacatedLifts, net of the split's weight and of what
 * the minutes already give him).
 */
export function ownRate(own) {
  if (!own) return null;
  const blend = (w) => blendWindows(w, own.w || null);
  // The per-stat recipe (the cocktail's `recipe`, board.js logAverages: his rate a minute over a decayed memory × this
  // season's minutes, docs/audits/2026-11-03-nba-stat-drivers.md) stands in for the windows' blend and the volume read.
  let base = own.dec != null ? own.dec : blend(own);
  const att = own.dec == null && own.volume?.pct != null ? blend(own.volume.att) : null;
  if (att != null && att > 0) base = att * own.volume.pct;
  if (base == null) return null;
  if (own.without != null && own.n > 0) { const w = withoutWeight(own.n); base = w * own.without + (1 - w) * base; }
  // His first games pulled toward his role (the cocktail's `pull`, board.js sidesOf): the league's rate a minute at his
  // position × the minutes behind his rate, his own read counting at n / (n + K) of the way.
  if (own.pull?.prior != null && own.pull.w != null) base = own.pull.prior + own.pull.w * (base - own.pull.prior);
  return r1(base * (own.minFactor || 1) + (own.lift || 0));
}
/**
 * The pull toward his role in words, for the hovers: ", pulled toward 9.8 (his role: 20 minutes at a forward's rate)
 * with his own games at 0.5 of the way, 1 game in", or his own opportunity (usage, rebound chances, potential assists).
 */
export function pullText(pull) {
  if (pull?.prior == null || pull.w == null) return '';
  const role = { G: "a guard's", F: "a forward's", C: "a centre's" }[pull.group] || 'his position';
  const basis = {
    usage: `his ${pull.opp}% usage over ${pull.min} minutes`,
    reboundChances: `his ${pull.opp} rebound chances a game, ${pull.min} minutes`,
    potentialAssists: `his ${pull.opp} potential assists a game, ${pull.min} minutes`,
    parts: 'his points, rebounds and assists roles added up',
  }[pull.basis] || `${pull.min} minutes at ${role} rate`;
  return `, pulled toward ${pull.prior} (his role: ${basis}) with his own games at ${pull.w} of the way, ${pull.n} game${pull.n === 1 ? '' : 's'} in`;
}

/** The projection: his rate × the environment (1 without a table). */
export function projectionOf(own, factor) {
  const rate = typeof own === 'number' ? own : ownRate(own);
  if (rate == null) return null;
  return r1(rate * (factor ?? 1));
}

/**
 * The board's projection for a side player and stat, with its arithmetic, as every view shows it:
 * `ranges[stat]` on the player (lib/picks/board.js sidesOf: rate × matchup × team = exp, `env`
 * their product, the season table behind the matchup), else the same read off his windows and the
 * season table (`projectFor`) for a stat without a ladder. `pos` is the spot his environment is
 * read at (the court's envPos, the card's). The season table's cell at his spot rides along for
 * the hover (allowed, rank, league, count, held = last season's alone so far).
 */
export function boardRead(p, stat, seasonAllowed, pos) {
  const row = seasonAllowed?.rows?.[pos] || null;
  const cell = row?.[stat] || null;
  const league = seasonAllowed?.league?.[pos]?.[stat] ?? null;
  const spot = { pos, allowed: cell?.value ?? null, rank: cell?.rank ?? null, sheetRank: cell?.sheet ?? null, rankBlend: cell?.rankBlend ?? cell?.rank ?? null, league, count: seasonAllowed?.count || null, held: !!row?.held, matchupFrom: matchupOf(cell, league, seasonAllowed?.count || 30, dampOf(seasonAllowed, pos)) };
  const r = p?.ranges?.[stat];
  if (r?.exp != null) return { value: r.exp, weights: r.w || p?.own?.[stat]?.w || null, pull: r.pull || p?.own?.[stat]?.pull || null, rate: r.rate ?? null, matchup: r.matchup ?? null, team: r.team ?? null, env: r.env ?? null, floor: r.floor ?? null, ceiling: r.ceiling ?? null, reach: r.reach || null, lift: r.lift ?? null, liftFrom: r.liftFrom || null, out: r.out ?? null, outFrom: r.outFrom || null, lineup: r.lineup ?? null, role: p?.lineup?.role || null, lineupStatus: p?.lineup?.status || null, lineupMinutes: p?.lineup?.minutes || null, groupOut: r.groupOut ?? null, groupOutFrom: r.groupOutFrom || null, scenario: r.scenario ?? null, scenarioMinutes: p?.minutes?.scenario || null, ownDec: recipeOf(p?.own?.[stat]), minutes: r.minutes || null, volume: r.volume || null, from: 'board', ...spot, ...(r.matchupFrom ? { matchupFrom: r.matchupFrom } : {}) };
  const f = projectFor(p?.own?.[stat], seasonAllowed, pos, stat, p?.scale || null);
  const env = f.factor == null && f.team == null ? null : r3((f.factor ?? 1) * (f.team ?? 1));
  return { value: f.value, weights: p?.own?.[stat]?.w || null, pull: p?.own?.[stat]?.pull || null, rate: f.rate, matchup: f.factor, team: f.team, env, floor: null, ceiling: null, reach: null, lift: p?.own?.[stat]?.lift ?? null, liftFrom: p?.own?.[stat]?.liftFrom || null, minutes: p?.minutes || null, volume: p?.own?.[stat]?.volume ? { att: ownRate(p.own[stat].volume.att), pct: p.own[stat].volume.pct } : null, from: 'own', ...spot };
}

/**
 * What a picked window of the opponent's table would read in place of the season table, for the
 * hover beside the board's figure (the window tints and fills the table, it moves no figure): its
 * cell and factor at his spot, his rate × that × the side's factor; null without a cell or a rate.
 */
export function windowRead(read, allowed, stat) {
  if (read?.rate == null) return null;
  const cell = allowed?.rows?.[read.pos]?.[stat];
  const league = allowed?.league?.[read.pos]?.[stat];
  const factor = matchupOf(cell, league, allowed?.count || 30, dampOf(allowed, read.pos)).factor;
  if (factor == null) return null;
  return { value: r1(read.rate * factor * (read.team ?? 1)), factor, allowed: cell.value, rank: cell?.rank ?? null, league };
}

/** Both at once for a player, position and stat against a side's allowed table ({ rows, league }). */
export function projectFor(own, allowed, pos, stat, scale = null) {
  const cell = allowed?.rows?.[pos]?.[stat];
  const league = allowed?.league?.[pos]?.[stat];
  const factor = matchupOf(cell, league, allowed?.count || 30, dampOf(allowed, pos)).factor;
  const rate = ownRate(own);
  const team = scale?.[stat] ?? null;   // the side's factor so its projections add up to the team's expected total
  return { rate, factor, team, value: projectionOf(rate, (factor ?? 1) * (team ?? 1)), allowed: cell?.value ?? null, league: league ?? null, rank: cell?.rank ?? null };
}
