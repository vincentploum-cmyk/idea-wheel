// The pure half of tonight's picks (lib/nhl-data/picks.js): the fitted rates, the blend, the
// projection, the game-level selection and the notes. No storage imports, so the panel can
// use the odds helper in the browser.
import { memoByRows } from '../memo';
import { normName } from './model-key';
import { listedLine } from './listed-line';

// Poisson log-rates on log features, fitted on 2024-25 + 2025-26 (92,490 skater-games,
// tools/predictors/replay.py, docs/shots-goals-predictors.md section 13). Shots: the skater's
// rate and attempts, his TOI (last five games), home ice, what the opponent allows per skater at
// his position, back-to-back. Goals: his goals, chances and shots, home ice, the opponent's goals
// allowed per skater at his position, back-to-back. The fit read his rates and the opponent's
// table through the study's blends into last season; since 2026-10-27 (Vincent's call, twice over)
// the board reads this season's rate (`blendRates`, from his fifth game) and this season's table
// (`positionAllowed`); the blends stay in the study doc and in no number.
// The shots read, plain (Vincent, 2026-12-08: "3 shots for a line 1 player can never be +1300 ... just simplify").
// Burakovsky, posted on Ottawa's first line with Stutzle and Cozens, was read 0.64 shots and 4% for 3+: the formula
// below took his own 0.54 a game, his 0.54 attempts and his last five games' 11 minutes at face value, as if a first
// line's ice time and shots did not come with the line. Forwards promoted to line 1 on that profile shot 1.11 and
// reached 3+ 11% of the time (76 games of 2025-26 and 2026-27); he himself shot 1.45 a game on line 1 last season (57
// games, 3+ in 1 of 5). The expected shots are now a weighted average of three rates: this season's, last season's and
// what his line normally gets (`SLOT_SHOTS`, every forward and defenseman on that line over both seasons), then the
// opponent, home ice, back-to-back and aim factors as before. Fitted on 12,537 graded skater-games of 2026-27 (Poisson
// loss; this season 0.30, last season 0.48, the line 0.22 when the weights sum to 1): fitted on either half and
// tested on the other it matched the old formula with all its inputs (1.5417 / 1.5576 against 1.5402 / 1.5688), read
// the 0-1 shots a game skaters 7.4% for 3+ (they hit 7.9%; the old read said 5.3%) and the 3+ shots a game skaters 56.8%
// (54.5%; the old read 58.8%). Attempts, his last five games' minutes and the position cell's weight in his own rate
// are no longer read by the shots; the goals read keeps all of them. The old formula, kept for the study and the
// notes, is `SHOTS_FIT`.
// This season counts more as his games pile up, and his last five games' minutes over his season's nudge the read (Vincent,
// 2026-12-09, after Stankoven's 7 on NYR: "we were too conservative. That needs to stop"). At a flat 30% this season, a
// skater shooting 25%+ above last season was read 1.42 shots a game and took 1.53 (779 games, Nov 15 - Dec 7); one
// below it was read 1.52 and took 1.43. Weights relative to last season's (1): this season's 0.57 up to his fifth game,
// rising in a straight line to 1.80 at his 30th (held there), the line's 0.55; a skater without a last season gives its
// weight to this season's. Then (his last five games' minutes / his season's) ^ 0.29, the ratio held to 0.7 .. 1.3.
// Fitted on 5,253 graded skater-games of 2026-27 (Poisson loss, over the shipped matchup): fitted on either half of the
// dates and read on the other, 0.75470 / 0.77283 against the flat mix refitted the same way, 0.75551 / 0.77342. Where it
// raised a 4+ chance by 4 points or more the old read said 33.9%, the new 39.5%, and 39.3% landed (61 games; 5+: 23.1%,
// 28.4%, 27.0%). Stankoven (2.96 a game over 28, 2.21 last season, line 2) reads 2.42 against 2.27.
// What did not help, on the same test: the team's own shots for (already in each player's rate), the opponent's last five
// or ten games against its season (teams allowing 15%+ more over their last five gave up 0.87x the read the next night),
// and a stronger opponent weight (docs/claude/nhl.md, "The shots read weighs this season by games").
// This season only since 2026-12-14 (Vincent: "Forget about last season!!!!"): last season's weight (base, 1) goes to this
// season's, so this season reads at cur0 + 1 to his fifth game rising to cur30 + 1 at his 30th, against his line's `slot`.
// Refitted without last season on 12,538 graded skater-games (the site's study replayed, tools in docs/claude/nhl.md): the
// old weights with last season simply dropped lost 10.1 / 5.0 / 2.8 per 1,000 (NB loss, Oct 20 - Nov 21 / Nov 22 - Dec 12
// / Dec 1 - 12) against the read with it; these (0.30, 3.0, the line 1.1) lose 6.8 / 3.4 / 1.8.
export const SHOT_RATE_MIX = { cur0: 0.30, cur30: 3.0, base: 1, slot: 1.1, toi: 0.29 };
export const SLOT_SHOTS = { F: [2.32, 1.96, 1.47, 0.99], D: [1.59, 1.30, 0.93] };
/** What a skater's line normally gets: shots a game for the forward line / defense pair he is posted on, null without one. */
export function slotShots(pos, line) {
  const n = Math.round(Number(line));
  if (!(n >= 1)) return null;
  const t = pos === 'D' ? SLOT_SHOTS.D : SLOT_SHOTS.F;
  return t[Math.min(t.length, n) - 1];
}
/** This season's weight before last season's 1 joins it (SHOT_RATE_MIX): cur0 to his fifth game, cur30 from his 30th, a straight line between. */
export function curWeight(n) {
  const M = SHOT_RATE_MIX;
  const t = Math.min(1, Math.max(0, ((Number(n) || 0) - 5) / 25));
  return M.cur0 + (M.cur30 - M.cur0) * t;
}
/**
 * The skater's own shots a game before tonight's matchup: this season's (from his fifth game, weighted by his games) and
 * his line's, times his recent minutes over his season's. No last season since 2026-12-14.
 */
export function shotRate(rates, pos, line) {
  const slot = slotShots(pos, line);
  const M = SHOT_RATE_MIX;
  const wc = curWeight(rates.n);
  const parts = [[wc + M.base, rates.curSog ?? rates.sog]];   // this season only (2026-12-14): last season's weight is this season's
  if (slot != null) parts.push([M.slot, slot]);
  const w = parts.reduce((t, [x]) => t + x, 0);
  const rate = parts.reduce((t, [x, v]) => t + x * v, 0) / w;
  const toi = Number(rates.toi); const l5 = Number(rates.toiL5);
  const trend = !rates.held && toi > 0 && l5 > 0 ? Math.min(1.3, Math.max(0.7, l5 / toi)) ** M.toi : 1;
  return rate * trend;
}

export const SHOTS_FIT = { const: -1.4391, sog: 0.3923, icf: 0.4484, toi: 0.297, home: 0.0341, pos: 0.6869, b2b: -0.026 };
// Aim (Vincent, 2026-12-06: "a player that had a great matchup but was not able to aim right is still a good read";
// docs/audits/2026-12-06-nhl-shots-outperformers.md sections 7-10): the share of a skater's unblocked attempts that
// reach the net goes back to the league's, and the formula read his shots rate as if it would not. Regulars under 60%
// on net ran 1.08x the read (1,408 games this season; 1.08x their own average over 2025-26, 2,542), 74%+ ran 0.97x
// (0.86x in 2025-26). So the read is multiplied by (his on-net share / the league's) ^ b, the share held to
// lo .. hi of the league's (1.15x .. 0.89x at the ends). Fitted over the shipped read on 12,622 skater-games of
// 2026-27; walked forward a week at a time from Nov 1 the loss went 0.7559 -> 0.7541 (no shrink toward the league
// scored best). A rate with no attempts on record (`iff` missing or 0) is read as before.
export const SHOTS_AIM = { b: -0.4, league: 0.655, lo: 0.7, hi: 1.35 };
export function aimTerm(rates) {
  const iff = Number(rates?.iff); const sog = Number(rates?.sog);
  if (!(iff > 0) || !(sog >= 0)) return 0;
  return SHOTS_AIM.b * Math.log(Math.min(SHOTS_AIM.hi, Math.max(SHOTS_AIM.lo, sog / iff / SHOTS_AIM.league)));
}
// Blocked attempts (Vincent, 2026-12-14: "for shots, we need to look at ICF, not just shots"). The aim term reads his
// unblocked attempts (iFF); his attempts that were blocked never reached the read. A skater whose share of attempts
// blocked runs above his position's (iCF over iFF: forwards 1.28, defensemen 1.57 this season) shoots more than his
// shots on goal show, and the blocks do not hold: on 12,534 graded skater-games of 2026-27 (his fifth game on) the top
// fifth by that ratio took 1.085x / 1.097x the read (Oct 20 - Nov 21 / Nov 22 - Dec 12), the bottom fifth 0.91x / 0.94x,
// forwards and defensemen alike. So the read is multiplied by (his iCF / iFF over his position's) ^ b, held to lo .. hi
// (0.88x .. 1.14x at the ends). Fitted on either half and read on the other it saved 2.19 per 1,000 (NB loss; b 0.62 /
// 0.50), walked forward a week at a time from Nov 22 1.17. Read on 2025-26 (36,210 skater-games from Nov 15, never
// fitted) it held at half the strength: b 0.45 saved 0.75 per 1,000 there (0.56: 0.65) and 2.19 on 2026-27 (0.56: 2.30),
// both halves of each season ahead, so b is 0.45. The opponent's attempts allowed to the position added nothing over its
// shots allowed (-0.01 / +0.08), nor did his attempts read as shots at the league's rate (+1.74 on the halves, +0.25
// walked forward). A rate with no attempts on record reads as before.
export const SHOT_BLOCK_FIT = { b: 0.45, league: { F: 1.28, D: 1.57 }, lo: 0.75, hi: 1.35 };
/** The blocked-attempts factor's exponent: his iCF over his iFF against his position's league ratio. */
export function blockTerm(rates, pos) {
  const icf = Number(rates?.icf); const iff = Number(rates?.iff);
  if (!(icf > 0) || !(iff > 0)) return 0;
  const league = pos === 'D' ? SHOT_BLOCK_FIT.league.D : SHOT_BLOCK_FIT.league.F;
  return SHOT_BLOCK_FIT.b * Math.log(Math.min(SHOT_BLOCK_FIT.hi, Math.max(SHOT_BLOCK_FIT.lo, icf / iff / league)));
}
// Role (Vincent, 2026-12-14, after Carlsson's 7 and Ehlers' 6: "If I see them, you should see them ... think like a
// professional nhl data analyst"). The read leans on his line's shots (`SLOT_SHOTS`), and the posted line understates the
// role of a skater who plays more than that line does (Ehlers, posted LW3, plays 16.1 minutes a game, a second line's) and
// overstates it the other way. Over the read, 12,538 graded skater-games of 2026-27 (his fifth game on): his minutes a game
// this season over his line's (`SLOT_TOI`, this season's stored rows), held to 0.6 .. 1.6, at ^0.22, and a defenseman on
// RotoWire's first power-play unit at x1.10 (8,197 games with a posted unit, Nov 8 - Dec 12). Fitted on either half and
// read on the other the pair saved 0.94 / 1.91 per 1,000 (NB loss), walked forward a week at a time from Nov 22 0.80; the
// minutes alone, over the whole season, 0.60 / 1.03 (fitted 0.27 and 0.20 on the halves). PP1 defensemen were read 1.87
// and took 2.11 (491 games; 3+ said 29.0%, 33.6% landed; the new read 2.11 and 34.8%); skaters at 1.15x their line's
// minutes or more read 1.78, took 1.85 (new 1.88); at 0.85x or less read 1.23, took 1.14 (new 1.17). What did not help on
// the same test (docs/claude/nhl.md, "The shots read: role"): forwards on PP1, the opponent on a back-to-back, either
// team's last ten games against its season, his attempts over his last five, his last game, days of rest, PropFinder's
// last-five and season shots, the rink head's slot with a head-to-head, and a wider or narrower shots tail.
export const SHOT_ROLE_FIT = { minutes: 0.22, pp1D: 0.1, lo: 0.6, hi: 1.6 };
export const SLOT_TOI = { F: [18.38, 16.55, 14.39, 11.21], D: [22.28, 19.97, 15.54] };
// On a power-play unit tonight or off both (Vincent, 2026-12-27: "increased the expected time of a player and if he is on a pp,
// then his % of getting shots is higher. It's a simple as that"). Over 11,652 graded skater-games with posted units (Nov 8 -
// Dec 26) skaters on RotoWire's first or second unit took 1.01x the read and those off both 0.96x, the same way in both halves
// (docs/claude/nhl.md, "On the power play"). Shots only; nothing moves until both units are posted.
export const PP_UNIT_SHOTS = { on: 1.01, off: 0.96 };
/** Tonight's unit for a skater: 1, 2, 0 on neither; null until both of his team's units are posted. */
export function ppUnitOf(ppUnits, name, sideNames = []) {
  if (!ppUnits?.pp1?.length || !ppUnits?.pp2?.length) return null;
  return onPowerPlayUnit(ppUnits.pp1, name, sideNames) ? 1 : onPowerPlayUnit(ppUnits.pp2, name, sideNames) ? 2 : 0;
}
/** The role factor's exponent: his minutes over his posted line's (from his fifth game this season), and PP1 for a defenseman. */
export function roleTerm(rates, pos, line, pp1 = false) {
  let t = 0;
  const n = Math.round(Number(line)); const toi = Number(rates?.toi);
  if (rates && !rates.held && n >= 1 && toi > 0) {
    const tab = pos === 'D' ? SLOT_TOI.D : SLOT_TOI.F;
    const ratio = toi / tab[Math.min(tab.length, n) - 1];
    t += SHOT_ROLE_FIT.minutes * Math.log(Math.min(SHOT_ROLE_FIT.hi, Math.max(SHOT_ROLE_FIT.lo, ratio)));
  }
  if (pp1 && pos === 'D') t += SHOT_ROLE_FIT.pp1D;
  return t;
}
/**
 * Whether a skater is on a power-play unit as RotoWire lists it (`unit`: names). His full name, else a surname that only
 * one name on the unit and only one skater of his side (`sideNames`) carries ("Matt" against "Matthew").
 */
export function onPowerPlayUnit(unit, name, sideNames = []) {
  if (!unit?.length || !name) return false;
  const want = normName(name); const names = unit.map(normName);
  if (names.includes(want)) return true;
  const sur = (s) => s.split(' ').pop();
  const last = sur(want);
  return names.filter((s) => sur(s) === last).length === 1 && sideNames.map(normName).filter((s) => sur(s) === last).length === 1;
}
// Goals, refitted on this season alone (Vincent, 2026-12-04, after NYR's 10 on SJS, every LW and C of the top two lines
// scoring, Miller at 27% and Zibanejad at 23%: "our predictions are off ... I knew they would have a higher than normal
// chance against SJS who has been terrible lately"; "I don't care about last season"). 12,415 skater-games of 2026-27
// (his fifth game on), tools/predictors/refit_goals.py, docs/audits/2026-12-04-nhl-goals-refit.md: his goals (shrunk as
// before), chances and shots a game, his minutes (last five and season), his power-play shots a game, home, back-to-back,
// a defenseman's level, and what the opponent gives up in scoring chances (iSCF) per skater at his position this season
// over the league's, shrunk at games / (games + 5) (`iscfRatio` from positionAllowed) — the matchup at 0.79 (z 3.8),
// where the old formula read the goals allowed at the position (noise: 0.44 on a table of a dozen goals). Walked forward a
// week at a time from Nov 1: top 10 a night scored 37.7% against 35.2%, top 20 32.9% against 31.8%, log loss 0.3992 against 0.3998.
export const GOALS_FIT = { const: -4.5892, g: 0.1745, iscf: 0.2945, sog: 0.0833, toiL5: 0.6753, toi: 0.4834, pp: 0.0694, home: 0.039, b2b: -0.0713, opp: 0.7917, d: -0.7741 };
// The formula it replaced (2024-25 + 2025-26, the opponent's goals allowed at the position), kept for the audit tools.
export const GOALS_FIT_V1 = { const: -1.0539, g: 0.3735, iscf: 0.4356, sog: 0.4007, home: 0.0682, pos: 0.4448, b2b: -0.0677 };
// The opponent's chances read: its ratio to the league's at the position, games shrunk at games / (games + OPP_ISCF_K), within 0.6 .. 1.6.
export const OPP_ISCF_K = 5;
// Power-play shots on goal a skater-game by position (2026-27 to Dec 3): his own read until five of his rows carry one.
export const LEAGUE_PP_SOG = { C: 0.328, LW: 0.25, RW: 0.307, D: 0.117 };
export const SHOTS_FLOOR = 0.5;   // list every skater at or above P(3+ SOG) = 50%
export const GOALS_FLOOR = 0.35;  // and P(1+ goal) = 35%
export const MIN_ROWS = 3;        // never fewer than three a table (the fill-ins are marked as under the floor)
export const MAX_ROWS = 4;        // and never more than four: the rest go to the "next" line
const BASE_MIN_GAMES = 10;        // the opponent's table: last season's stands in for a team with no game yet this season (positionAllowed)
const ALONE_MIN_GAMES = 5;        // this season's rate alone from this many games
const POS = ['C', 'LW', 'RW', 'D'];
// League figures per skater-game by position (2025-26), the read for an opponent with no record at all.
export const LEAGUE_POS = { C: { sog: 1.73, g: 0.23 }, LW: { sog: 1.63, g: 0.21 }, RW: { sog: 1.69, g: 0.215 }, D: { sog: 1.27, g: 0.077 } };

const r2 = (v) => +v.toFixed(2);
const r3 = (v) => +v.toFixed(3);
const lg = (v) => Math.log(Math.max(v, 0.05));
const mean = (xs, k) => (xs.length ? xs.reduce((s, r) => s + (Number(r[k]) || 0), 0) / xs.length : 0);

/** The season (start year) a date belongs to: seasons run July to June. */
export function seasonYearOf(date) {
  const y = Number(date.slice(0, 4));
  return Number(date.slice(5, 7)) >= 7 ? y : y - 1;
}

/** P(X >= k) for a Poisson rate. */
export function poissonAtLeast(lambda, k) {
  let term = Math.exp(-lambda);
  let below = 0;
  for (let i = 0; i < k; i++) { below += term; term *= lambda / (i + 1); }
  return Math.max(0, Math.min(1, 1 - below));
}

// The shots tail is wider than a Poisson's (Vincent, 2026-12-09: "Goal is to improve our accuracy"): a skater's shots spread
// a little more than a Poisson with his read for a mean allows, so the 4+ and 5+ read short. Over 5,253 graded skater-games
// of 2026-27 on the shots read of 2026-12-09 the Poisson said 483 games of 4+ and 189 of 5+; 511 and 204 landed. A negative
// binomial with the same mean and size 25 (variance λ + λ² / 25) says 505 and 209, the 3+ unchanged (1,129 against 1,131);
// fitted by likelihood the early half of the dates took 15, the late half 30. Goals stay Poisson (1+ / 2+ / 3+ landed as it said).
export const SHOTS_NB_SIZE = 25;
/** P(X >= k) for a skater's shots: negative binomial with mean λ and size SHOTS_NB_SIZE. */
export function shotsAtLeast(lambda, k) {
  if (!(lambda > 0)) return k <= 0 ? 1 : 0;
  const r = SHOTS_NB_SIZE; const q = lambda / (r + lambda);
  let term = Math.pow(r / (r + lambda), r);
  let below = 0;
  for (let i = 0; i < k; i++) { below += term; term *= ((i + r) / (i + 1)) * q; }
  return Math.max(0, Math.min(1, 1 - below));
}
/** The tail for a stat: shots through `shotsAtLeast`, goals (and anything else) through `poissonAtLeast`. */
export function tailAtLeast(stat, lambda, k) {
  return stat === 'sog' ? shotsAtLeast(lambda, k) : poissonAtLeast(lambda, k);
}

/** The break-even price for a probability, as American odds ("-212", "+134"). */
export function fairOdds(p) {
  if (!(p > 0) || p >= 1) return '—';
  return p >= 0.5 ? `-${Math.round((100 * p) / (1 - p))}` : `+${Math.round((100 * (1 - p)) / p)}`;
}

/**
 * A skater's rates (the name kept for the callers): `cur` = his stored games this season (date
 * order), `prev` = last season's regular season. This season's alone from his fifth game
 * (`ALONE_MIN_GAMES`; Vincent's call, 2026-10-27: this season's rate, no blend — the study's
 * n / (n + 18), n / (n + 40) shrinkage stays in docs/shots-goals-predictors.md section 3 and in no
 * number); under five games last season's stands in when it has 10+ (`held: true`); null without
 * either. `toiL5` is his last five games this season (his rate's TOI before he has one).
 */
/** His power-play shots on goal a game over the rows that carry the column (stored from 2026-11-12, backfilled since), null under five. */
function ppRate(rows) {
  const has = rows.filter((r) => r.ppSog != null);
  return has.length >= 5 ? mean(has, 'ppSog') : null;
}

// This season only (Vincent, 2026-12-14: "Forget about last season!!!! Get rid of last season's shots and scoring rate
// immediately"). Last season's games no longer enter a skater's rates: the shots mix drops last season's average (it
// read as weight 1 beside this season's 0.57 .. 1.80 and the line's 0.55, SHOT_RATE_MIX) and nothing stands in under
// five games this season (last season's 10+ did, `held`). A skater reads from his fifth game this season, as a rookie
// always has; under five he has no read (the predicted score counts the league's figure for him). `prev` is still taken
// for the callers and read by nothing here; `held` stays false and `base` / `baseSog` / `baseG` empty.
export function blendRates(cur, prev) {
  const n = cur.length;
  if (n < ALONE_MIN_GAMES) return null;
  const read = (k) => mean(cur, k);
  const toi = read('toi');
  return {
    n, base: 0, held: false,
    sog: read('sog'), icf: read('icf'), iff: read('iff'), g: read('g'), iscf: read('iscf'),
    toi, toiL5: mean(cur.slice(-5), 'toi'),
    ppSog: ppRate(cur),
    curSog: mean(cur, 'sog'), curG: mean(cur, 'g'),
    baseSog: null, baseG: null,
    usualLine: usualLine(cur),   // the goals read's promotions (GOALS_PROMOTED)
  };
}

// A hot start regresses within the season: his goal rate goes into the goals read shrunk toward the
// league's at his position at n / (n + 8), this season's games only (never last season's; a rate
// standing in from last season, `held`, is not shrunk). Replay of 2026-10-27 (tools/predictors
// rows, the formula on raw this-season rates): skaters at 0.6+ goals a game going in were said
// .395 and hit .311 over 2025-26 (.394 / .345 this season); at k = 8 said .366 / .349, and the
// Brier improves on both seasons; up to 40% the raw read was already what happened.
export const GOAL_RATE_SHRINK = 8;

// The opponent's scoring chances allowed over its last 15 games, as a team, on the goals (Vincent, 2026-12-09, after
// Stenberg, Toffoli and Wennberg scored on SEA, the league's #1 at chances allowed over its last 15 on PropFinder's table:
// "the most!"). The goals read already took what the opponent allows at his position this season (GOALS_FIT.opp); over
// 11,452 graded skater-games (Oct 20 - Dec 7) skaters facing the top third by last-15 chances allowed scored 1.06x the
// read, the bottom third 0.94x. Its ratio to the league's (every team's last-15 figure averaged), held to 0.6 .. 1.6, to
// the power 0.40: fitted on the early half of the dates 0.34, the late half 0.46, each better than the read on the other
// half (Poisson loss -0.00012 / -0.00011); the season's table in its place helped one half only, goals allowed neither.
// From the opponent's 8th game. SEA on 2026-12-08 (16% over the league): 1.06x on every skater's goals.
export const RECENT_CHANCES = { games: 15, min: 8, w: 0.40 };
// Vincent's goals rule (2026-12-09: "go in my head and think how I'm getting all these plays"; Toffoli, Wennberg and
// Stenberg on SEA, Amadio on ANA): a first- or second-line forward whose opponent is top 3 in the league at giving up
// scoring chances (iSCF) to his position over BOTH its last 10 and its last 15 games. Over 11,452 graded skater-games
// (Oct 20 - Dec 7) those 273 games scored 1.24x the goals read as it stood with RECENT_CHANCES (1+ goal said 30.7%,
// 35.5% landed; 1.23x the early half, 1.40x the late half of the old read). Walked forward a week at a time from Nov 1,
// the bump fitted on the weeks before: Poisson loss 0.44894 -> 0.44875, 1+ goal Brier 0.12330 -> 0.12327. Top 5 in
// both helped less (0.44881); one window alone, or every skater, did not help. His shots rule (opponent #1 over its
// last 5 and top 5 over its last 10) the read already prices: 40% said, 40% landed for 3+.
export const MATCHUP_GOALS = { top: 3, bump: 1.24, windows: [10, 15] };
// The opponent's recent goal spike (Vincent, 2026-12-17: "Build the goals fix", after the last-10 check from the Matchups
// tab's "Cs vs SEA" table). Where the opponent gave a skater at his position 30%+ more goals over its last 10 games than
// over its season, the read said 15.1% and 12.2% scored (1,194 graded games, Oct 20 - Dec 16; short by 15%, 17% and 23% in
// three windows; D 8.2% / 4.5%, line 3-4 forwards 14.8% / 11.5%, line 1-2 forwards 26.3% / 25.0%), while 30%+ fewer read
// right (16.2% / 16.5%): a leaky stretch does not carry into the next game. So the goals read is multiplied by that ratio
// (goals a skater at his position over the opponent's last 10 games + k, over its season's + k), held to 1 .. 1.6, to the
// power b. Fitted one-sided on either half, b -0.73 / -0.34 (the first not better on the other half, +0.7); -0.3, under
// both, was better on each half (-3.0 / -4.0 Poisson deviance) and walked forward a week at a time from Nov 10 (-6.0). The
// spike's 15.1% reads 13.8%; 2% of goal chances move 2 points or more. From the opponent's 10th game; shots untouched.
export const GOALS_SPIKE = { games: 10, k: 0.02, cap: 1.6, b: -0.3 };
/** The cut on his goals for the opponent's recent goal spike at his position (GOALS_SPIKE): 1 without one. */
export function goalsSpikeCut(oppTeam, pos) {
  const ratio = Number(oppTeam?.goalsRecent?.[pos]);
  if (!(ratio > 1)) return 1;
  return Math.min(GOALS_SPIKE.cap, ratio) ** GOALS_SPIKE.b;
}
/** The bump on his goals: MATCHUP_GOALS.bump for a line 1-2 forward when the opponent is top 3 at his position on both windows, else 1. */
export function matchupGoalsBump(oppTeam, pos, line) {
  if (pos === 'D' || !(Number(line) >= 1 && Number(line) <= 2)) return 1;
  const r = oppTeam?.iscfRanks?.[pos];
  if (!r) return 1;
  return MATCHUP_GOALS.windows.every((n) => r[n] != null && r[n] <= MATCHUP_GOALS.top) ? MATCHUP_GOALS.bump : 1;
}
// Promotions (Vincent, 2026-12-14, after Kapanen scored from RW2 at 12%, a fourth-liner all season posted on Montreal's
// second line). The goals read takes his own minutes (season and last five) and never the line he is posted on tonight,
// so a forward posted two or more lines above his usual line (`usualLine`: the median of his last ten stored games'
// lines, from his fifth game with one) scored more than it said: 83 goals against 58.2 over 323 forward-games of 2026-27
// (x1.42, Oct 20 - Dec 12, mostly 3 -> 1 and 4 -> 2) and 180 against 152.3 over 763 of 2025-26 (x1.18, from Nov 15,
// never fitted). Fitted on either half of this season x1.42 / x1.44, each better than the read on the other half
// (Poisson loss +0.65 / +0.47 per 1,000); last season's own x1.18 read on this season +0.33 / +0.45 by half. x1.25 holds
// on both (+0.46 per 1,000 this season, +0.09 on 2025-26, where x1.42 loses 0.04), as the blocked-attempts b did. On the
// stored pre-game lineups up one line scored the read (x0.98 / x1.01) and is left alone; down a line scored under it
// (x0.88 / x0.84) but a factor for it lost on this season's halves (-0.34 / -0.63); a sliding factor by the posted
// line's minutes over his own (or his usual line's) cut the one-line moves the read had right. Shots take the posted
// line already (SLOT_SHOTS, SHOT_ROLE_FIT): promoted forwards shot x1.09 / x1.01. Defensemen are left out.
export const GOALS_PROMOTED = { lines: 2, bump: 1.25, games: 10, min: 5 };
/** His usual line: the median line slot of his last `GOALS_PROMOTED.games` stored games that carry one (date order), null under `min`. */
export function usualLine(rows) {
  const lines = (rows || []).map((r) => Math.round(Number(listedLine(r)))).filter((n) => n >= 1);
  if (lines.length < GOALS_PROMOTED.min) return null;
  const last = lines.slice(-GOALS_PROMOTED.games).sort((a, b) => a - b);
  return last[Math.floor(last.length / 2)];
}
/** The bump on his goals: GOALS_PROMOTED.bump for a forward posted `lines`+ lines above his usual line tonight, else 1. */
export function promotedGoalsBump(rates, pos, line) {
  if (pos === 'D') return 1;
  const n = Math.round(Number(line)); const u = Number(rates?.usualLine);
  if (!(n >= 1) || !(u >= 1)) return 1;
  return n <= u - GOALS_PROMOTED.lines ? GOALS_PROMOTED.bump : 1;
}
// New linemates (Vincent, 2026-12-22: "Implement the new linemates logic"). A forward whose two linemates tonight were on his
// line in a quarter or less of his last five games (each mate counted per game, posted lines) scores over the goals read:
// 331 against 298.5 over 1,363 forward-games of 2026-27 (x1.11, z 1.6). x1.10 is what either half of the season fits and it
// gains on both (docs/audits/2026-12-22-nhl-new-linemates.md); learned week by week it did not, so the History tab grades it.
// On top of GOALS_PROMOTED: the promoted among them scored 54 on 41.6 with their x1.25 in. Shots landed x1.01 and are left
// alone, as are defensemen (x0.93).
export const NEW_MATES = { share: 0.25, games: 5, min: 3, bump: 1.1 };
const lineKey = (r) => `${r.gameId}|${r.team}|${Math.round(Number(r.line))}`;
const hasLine = (r) => Math.round(Number(r?.line)) >= 1;
/** Who shared each forward line, per stored game: Map of game, team and line → the set of player ids. */
export function lineBook(rows) {
  const book = new Map();
  for (const r of rows || []) {
    if (r.pos === 'D' || !hasLine(r)) continue;
    const k = lineKey(r);
    if (!book.has(k)) book.set(k, new Set());
    book.get(k).add(Number(r.playerId));
  }
  return book;
}
/** The ids of a forward's two linemates in tonight's lineup ([{ id, pos, line }]); null for a defenseman or a line that is not three known men. */
export function linematesOf(p, lineup) {
  if (p?.pos === 'D' || !hasLine(p)) return null;
  const n = Math.round(Number(p.line));
  const line = (lineup || []).filter((x) => x.pos !== 'D' && hasLine(x) && Math.round(Number(x.line)) === n);
  const ids = new Set(line.map((x) => Number(x.id)));
  if (line.length !== 3 || line.some((x) => x.id == null) || !ids.delete(Number(p.id)) || ids.size !== 2) return null;
  return [...ids];
}
/** The part of his last five games (with a line) he shared one with tonight's `mates`, each mate counted; null under three games or without mates. */
export function matesShare(games, mates, book) {
  if (!mates?.length) return null;
  const last = (games || []).filter(hasLine).slice(-NEW_MATES.games);
  if (last.length < NEW_MATES.min) return null;
  const together = last.reduce((a, r) => a + mates.filter((id) => book.get(lineKey(r))?.has(id)).length, 0);
  return together / (last.length * mates.length);
}
/** The bump on his goals: NEW_MATES.bump for a forward at `share` or under with tonight's linemates, else 1. */
export function newMatesBump(share, pos) {
  return pos !== 'D' && share != null && share <= NEW_MATES.share ? NEW_MATES.bump : 1;
}
export function recentChancesTerm(oppTeam) {
  const v = Number(oppTeam?.iscf15); const lg = Number(oppTeam?.iscf15League);
  if (!(v > 0) || !(lg > 0)) return 0;
  return RECENT_CHANCES.w * Math.log(Math.min(1.6, Math.max(0.6, v / lg)));
}

// The opponent as a team, beside its position cell (2026-11-13, docs/audits/2026-11-13-nhl-formula-refit.md,
// tools/predictors/formula_refit.py): the position cell alone at 0.687 over-read a thin table (skaters facing the
// tightest fifth of cells shot 1.18x what the formula said this season, the loosest fifth 0.96x). Fitted on 2024-25
// and 2025-26 over the shipped formula and read on 2026-27: the opponent's shots allowed a game over the league's,
// to the power 0.63, its games shrunk to the league at games / (games + 5) within the season; and 0.53 comes off the
// position cell's weight (its ratio to the league's at the position, to the power -0.53). Shots only: the goals read
// took nothing from the environment. Without `oppTeam` the formula is as it was.
export const TEAM_SHOTS_FIT = { team: 0.63, cell: -0.53, k: 5 };
/** The opponent-as-a-team term in its two parts (`team`, the team's shots allowed; `cell`, off the position cell), 0 / 0 without a team read. */
function teamShotsParts(oppTeam, posSog, leagueSog) {
  const lg = Number(oppTeam?.league); const sog = Number(oppTeam?.sog);
  if (!(lg > 0) || !(sog > 0)) return { team: 0, cell: 0 };
  const g = Math.max(0, Number(oppTeam.games) || 0);
  const ratio = Math.min(1.6, Math.max(0.6, ((sog * g + lg * TEAM_SHOTS_FIT.k) / (g + TEAM_SHOTS_FIT.k)) / lg));
  return { team: TEAM_SHOTS_FIT.team * Math.log(ratio), cell: TEAM_SHOTS_FIT.cell * Math.log(Math.max(posSog, 0.05) / leagueSog) };
}

// The shooting defenseman (Vincent, 2026-12-17: "Yes build the shots/ goals fixes to improve the accuracy"). Every
// scenario on this season's graded games (14,697 skater-games, each found on one half and checked on the other) held
// for D only: a D the read put at 1.6+ shots against a team that allows few shots (the team part of TEAM_SHOTS_FIT
// below neutral) was read at 1.94 and took 2.25; the team cut him to 0.85 of his own average and he shot 0.99 of it.
// A D at 1.6+ no longer takes the team's cut below neutral (a team that allows many still lifts him), and reads x1.05.
// Learned on one half and scored on the other: shots deviance -5.3 and -7.9; the D 1.6+ read 1.98 -> 2.12 (took 2.10)
// and 1.97 -> 2.10 (took 2.11). The 1.6 is on the read before the rule.
export const D_SHOOTER = { min: 1.6, mult: 1.05 };

// A defenseman's last-15 matchup (Vincent, 2026-12-28: "Look at the l5, l10 and l15 matchup for each of them ... our model is
// way too conservative"). The shots the opponent gave up to defensemen a game over its last 15, over the league's, at ^0.2 on
// the finished read (docs/claude/nhl.md, "The last-15 matchup for defensemen"). Forwards showed nothing on any window.
export const D_RECENT = { games: 15, pow: 0.2, lo: 0.5, hi: 2 };
/** The factor for a defenseman against `oppTeam` (`dSog15`: that ratio, from its 15th game); 1 without it. */
export function dRecentMatchup(oppTeam, pos) {
  const v = Number(oppTeam?.dSog15);
  return pos === 'D' && v > 0 ? Math.min(D_RECENT.hi, Math.max(D_RECENT.lo, v)) ** D_RECENT.pow : 1;
}

// The green shots lane (Vincent, 2026-12-17, after Lehkonen, Gauthier and Connelly): a line 1-2 forward whose
// opponent sits in the top 11 (rank 1 = allows the most) of PropFinder's season table at his position on all four
// shots cells (Shots/G, ICF/G, IFF/G, iSCF/G) reads x1.04 shots. Fitted on the board's read as a term over this
// season's games with PropFinder's pre-game season table (study export, Oct 20 - Dec 16): Oct 20 - Nov 17, 469 lane
// games, took 2.39 shots against a read of 2.32 (-> 2.41), 3+ 42.2% against 39.7% (-> 41.8%), deviance -1.1, 3+ Brier
// -0.24; Nov 18 - Dec 16, 543 games, took 2.25 against 2.19 (-> 2.28), 3+ 38.9% against 36.9% (-> 38.9%), deviance
// -0.4, Brier -0.23. About 22% of line 1-2 forward games (18 a night). Line 3-4 and D showed nothing; a goals term on
// the lane did not hold out of sample, so goals are as they were. `shotLane` is true when the four ranks are in.
export const SHOT_LANE = { mult: 1.04, rank: 11, lines: [1, 2], keys: ['sog', 'icf', 'iff', 'iscf'] };
/** Whether a PropFinder season row's ranks (`{ sog, icf, iff, iscf }`, 1 = allows the most) make the green shots lane. */
export function isShotLane(ranks) {
  return !!ranks && SHOT_LANE.keys.every((k) => { const v = Number(ranks[k]); return ranks[k] != null && v >= 1 && v <= SHOT_LANE.rank; });
}

// Continuous correction for high-volume shooters, measured on the
// unblended study. See docs/audits/2026-12-17-nhl-propfinder.md.
export const highVolumeShots = (mean) => mean - 0.15 * Math.max(0, mean - 2.4);

/**
 * The projection for one skater: Poisson rates and the market probabilities. `oppPos` is what
 * the opponent allows per skater at his position (`positionAllowed(...).read(opp, pos)`: `sog`
 * and `g`, this season's table); without one the league figure for the position stands in.
 * `oppTeam` is what the opponent allows a game as a team this season (`shotsAllowed(rows)`:
 * `{ sog, games, league }`), read beside the cell (`TEAM_SHOTS_FIT`). `shotLane`: the opponent's PropFinder season
 * table at his position is green on all four shots cells (`isShotLane`; x1.04 for a line 1-2 forward, `SHOT_LANE`).
 * `mates`: the part of his last five games spent with tonight's linemates (`matesShare`; `NEW_MATES`, goals only).
 * A defenseman read at 1.6+ shots takes no team cut below neutral and reads x1.05 (`D_SHOOTER`).
 */
export function project(rates, { home, oppPos = null, pos = 'C', b2b = false, oppTeam = null, line = null, pp1 = false, ppUnit = null, shotLane = false, mates = null }) {
  const league = LEAGUE_POS[pos] || LEAGUE_POS.C;
  const posSog = oppPos?.sog ?? league.sog;
  const h = home ? 1 : 0; const b = b2b ? 1 : 0;
  const n = rates.n ?? 0; const wG = rates.held || !(n > 0) ? 1 : n / (n + GOAL_RATE_SHRINK);
  const gRate = wG * Math.max(rates.g, 0) + (1 - wG) * league.g;
  const sr = rates.shots || rates;   // his shots and attempts shrunk into last season (SHOT_RATE_PRIOR)
  // The expected shots: his rate (shotRate) × the matchup, as ratios to the league's cell so an average skater stays at his own rate.
  const team = teamShotsParts(oppTeam, posSog, league.sog);
  let lamS = shotRate(rates, pos, line) * Math.exp(SHOTS_FIT.home * (h - 0.5) + SHOTS_FIT.pos * (lg(posSog) - lg(league.sog)) + SHOTS_FIT.b2b * b + team.team + team.cell + aimTerm(rates) + blockTerm(rates, pos) + roleTerm(rates, pos, line, pp1));
  if (pos === 'D' && lamS >= D_SHOOTER.min) lamS *= Math.exp(Math.max(0, team.team) - team.team) * D_SHOOTER.mult;
  // Only damp the excess. Preserve the multiplicative green lane on top.
  lamS = highVolumeShots(lamS);
  if (shotLane && pos !== 'D' && SHOT_LANE.lines.includes(Number(line))) lamS *= SHOT_LANE.mult;
  lamS *= dRecentMatchup(oppTeam, pos);
  // Last, on the finished read, as it was measured: before D_SHOOTER's floor it would cost a defenseman that step too.
  if (ppUnit != null) lamS *= ppUnit > 0 ? PP_UNIT_SHOTS.on : PP_UNIT_SHOTS.off;
  const pp = rates.ppSog ?? LEAGUE_PP_SOG[pos] ?? LEAGUE_PP_SOG.C;
  const oppIscf = Math.min(1.6, Math.max(0.6, Number(oppPos?.iscfRatio) || 1));
  const lamG = promotedGoalsBump(rates, pos, line) * newMatesBump(mates, pos) * matchupGoalsBump(oppTeam, pos, line) * goalsSpikeCut(oppTeam, pos) * Math.exp(GOALS_FIT.const + GOALS_FIT.g * Math.log(gRate + 0.05) + GOALS_FIT.iscf * lg(rates.iscf) + GOALS_FIT.sog * lg(rates.sog)
    + GOALS_FIT.toiL5 * lg(rates.toiL5 ?? rates.toi) + GOALS_FIT.toi * lg(rates.toi) + GOALS_FIT.pp * lg(pp)
    + GOALS_FIT.home * h + GOALS_FIT.b2b * b + GOALS_FIT.opp * Math.log(oppIscf) + (pos === 'D' ? GOALS_FIT.d : 0) + recentChancesTerm(oppTeam));
  return {
    lamS: r2(lamS), lamG: r2(lamG),
    p2: r2(shotsAtLeast(lamS, 2)), p3: r2(shotsAtLeast(lamS, 3)), p4: r2(shotsAtLeast(lamS, 4)),
    p1g: r2(1 - Math.exp(-lamG)),
  };
}

/**
 * The market numbers from the model's saved run for a skater (`m` is the slate's model row:
 * λ shots / goals and its 2+ / 3+ / 4+ SOG and 1+ goal probabilities), with the study's
 * projection kept beside it as `study`. Null when the run has no shots rate for him. A
 * probability the run did not carry is read off its λ. The λ keep the run's three decimals, so
 * the shuffle's Poisson tail at 1+ is the run's own 1+ G figure (rounded to two, a 0.564 λ goals
 * read 42.9% against the Model tab's 43.1%). `lamGOpp` is the run's goal λ with the opponent in
 * it (`goalOpportunityLambda`, `gOpp` on the slate's model row); no board number reads it — the
 * shuffle's "Model · matchup" read and the scorecard grade it against `lamG`.
 */
export function fromModel(m, study = null) {
  if (!m || !(m.sog > 0)) return null;
  const lamS = m.sog; const lamG = m.g > 0 ? m.g : 0;
  // The run's 3+ and 4+ when they hang together (3+ ≥ 4+); an inverted pair is read off the λ.
  // The run carries no 2+ figure: it is read off the λ and never shown below the 3+.
  const p3r = m.p3s == null ? null : Number(m.p3s); const p4r = m.p4s == null ? null : Number(m.p4s);
  const sound = Number.isFinite(p3r) && Number.isFinite(p4r) && p3r >= p4r;
  const [p3, p4] = sound ? [p3r, p4r] : [3, 4].map((k) => shotsAtLeast(lamS, k));
  const p2 = Math.max(p3, m.p2s != null && Number.isFinite(Number(m.p2s)) ? Number(m.p2s) : shotsAtLeast(lamS, 2));
  return {
    lamS: r3(lamS), lamG: r3(lamG),
    p2: r2(p2), p3: r2(p3), p4: r2(p4), ladder: sound ? 'run' : 'lambda',
    p1g: r2(m.p1g ?? (1 - Math.exp(-lamG))),
    lamGOpp: m.gOpp > 0 ? r3(m.gOpp) : null,
    study: study ? { lamS: study.lamS, p3: study.p3, p4: study.p4, p1g: study.p1g } : null,
  };
}

/**
 * Form going into the game, for the board's flame / snowflake (colour only: the study found no
 * carry-over from a streak once the rate is in, so nothing here touches a number). `cur` / `prev`
 * are his stored games this season and last (date order); the last five run across the season
 * boundary. Shots: his last five against his blended rate (hot at 1.4×, cold at 0.7×, five games
 * needed). Goals: hot at 3+ in his last five; cold = no goal in his last ten when his rate says he
 * should have one and a half (a 0.07 defenseman is never "cold"). Null without games or rates.
 */
/**
 * Soft spots (Vincent, 2026-11-10, after Marchment's 4+ shots at a soft NYI: "the simple line that NYI allows shots to
 * Marchment and the L10 PropFinder stats said that the left wing of the Sharks was vulnerable ... do 1 but the top 5
 * worst defenses"): a skater whose opponent ranks in the top SOFT_TOP at his position for the stat — the read his flag
 * and the rink's ice read (PropFinder's table above the rink, the tab it opens on: `spot`), the study's per-skater
 * table (`oppPos`) for a team without one. Measured on 2024-25 to 2026-27's box scores (docs/audits/2026-11-10-nhl-soft-spots.md):
 * against a top-3 position defense over its last ten a skater shot 4–10% over his own rate, against the bottom five
 * 5–8% under — a nudge the board's λ already carries through the season table, not a favourite's chance.
 */
export const SOFT_TOP = 5;
/** The Soft spots list's regulars: this many shots a game (his blended rate) and a line slot this high or better (top six forwards, top four defence). */
export const SOFT_SPOT_MIN_SOG = 1.5;
export const SOFT_SPOT_MAX_LINE = 2;

/** The skater's opponent in the top SOFT_TOP at his position for `stat` ('sog' | 'g'): { rank, value, teams, source, tab } or null. */
export function topSpot(c, stat = 'sog') {
  const o = c?.spot || c?.oppPos;
  if (!o) return null;
  const rank = stat === 'sog' ? o.rankSog : o.rankG;
  if (!rank || rank > SOFT_TOP) return null;
  return { rank, value: stat === 'sog' ? o.sog : o.g, teams: o.teams ?? null, source: c.spot ? 'propfinder' : 'games', tab: (stat === 'g' ? c.spot?.tabG : null) || c.spot?.tab || null };
}

/** The soft spot in words: "NYI allows the 3rd most shots to LW over its last 10 games (6.20 a game, of 32) · PropFinder's table above the rink, its L10 tab". */
export function topSpotText(c, stat = 'sog') {
  const t = topSpot(c, stat);
  if (!t) return '';
  const word = stat === 'sog' ? 'shots' : 'goals';
  const nth = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
  const v = t.value == null ? '' : ` (${Number(t.value).toFixed(stat === 'sog' ? 2 : 3)} a game${t.teams ? `, of ${t.teams}` : ''})`;
  return t.source === 'propfinder'
    ? `${c.opp} allows the ${t.rank === 1 ? '' : `${nth(t.rank)} `}most ${word} to ${c.pos} over ${t.tab?.text || 'its table'}${v} · PropFinder’s table above the rink${t.tab?.label ? `, its ${t.tab.label} tab` : ''}`
    : `${c.opp} allows the ${t.rank === 1 ? '' : `${nth(t.rank)} `}most ${word} per ${c.pos}${v} · the stored box scores, no PropFinder table for ${c.opp}`;
}

/**
 * The slate's Soft spots list for shots: every candidate facing a top-SOFT_TOP defense at his position, a regular
 * (SOFT_SPOT_MIN_SOG shots a game or more, line slot SOFT_SPOT_MAX_LINE or better; no slot read lets him in), with
 * `softSpot` (topSpot) on the row, the board's 3+ chance first. The figures are the board's own: nothing moves.
 */
export function softSpotPlays(cands) {
  return (cands || [])
    .filter((c) => c && c.p3 != null && topSpot(c, 'sog') && (Number(c.rates?.sog) || 0) >= SOFT_SPOT_MIN_SOG && (c.line == null || Number(c.line) <= SOFT_SPOT_MAX_LINE))
    .map((c) => ({ ...c, softSpot: topSpot(c, 'sog') }))
    .sort((a, b) => b.p3 - a.p3 || (b.lamS || 0) - (a.lamS || 0));
}

/**
 * The slate's goal value list (Vincent, 2026-12-07: Parayko scored twice at +1300 and no table could show him, the
 * Goals tables starting at GOALS_FLOOR): every skater a sportsbook prices to score whose price pays more than the
 * board's chance asks, whatever the chance — a defenseman at 9% is a play at +1300 and none at +600. `book.goal.ret`
 * (a unit's return at the price on the board's chance) first; a pick'em product's figure is no price and is left out.
 * The chances are the board's own: nothing moves.
 */
export const GOAL_VALUE = { minRet: 0.03 };
export function goalValuePlays(cands) {
  return (cands || [])
    .filter((c) => c && c.book?.goal && !c.book.goal.dfs && c.book.goal.p != null && c.book.goal.ret != null && c.book.goal.ret >= GOAL_VALUE.minRet)
    .sort((a, b) => b.book.goal.ret - a.book.goal.ret || b.book.goal.p - a.book.goal.p);
}

export const FORM = { hotShots: 1.4, coldShots: 0.7, hotGoals: 3, coldGoalsGames: 10, coldGoalsExpected: 1.5 };
export function formOf(cur, prev, rates) {
  const hist = [...(prev || []), ...(cur || [])];
  if (!hist.length || !rates) return null;
  const l5 = hist.slice(-5); const l10 = hist.slice(-FORM.coldGoalsGames);
  const sogL5 = mean(l5, 'sog'); const gL5 = l5.reduce((t, r) => t + (Number(r.g) || 0), 0); const gL10 = l10.reduce((t, r) => t + (Number(r.g) || 0), 0);
  const ratio = l5.length >= 5 && rates.sog > 0 ? sogL5 / rates.sog : null;
  const tenGames = l10.length >= FORM.coldGoalsGames;
  return {
    games: l5.length, sogL5: r2(sogL5), sogRatio: ratio == null ? null : r2(ratio), gL5, gL10: tenGames ? gL10 : null,
    hotS: ratio != null && ratio >= FORM.hotShots, coldS: ratio != null && ratio <= FORM.coldShots,
    hotG: gL5 >= FORM.hotGoals, coldG: tenGames && gL10 === 0 && rates.g * FORM.coldGoalsGames >= FORM.coldGoalsExpected,
  };
}

/** The soft third of a ranked table (rank 1 = allows the most): the Defense tab's green. */
export function isSoftThird(rank, teams) {
  return !!rank && !!teams && rank <= Math.ceil(teams / 3);
}

/**
 * The study's share in the board's shots as the server env sets it: `NHL_PICKS_STUDY_WEIGHT` (0 < w ≤ 1; 0.5 = half
 * model λ, half study λ), 0 when unset. Since 2026-10-31 the board no longer waits for this: the share is learned from
 * the graded nights (`learnWeights` in board-weights-pure.js, `boardWeightsOf` reads the env over the verdict); this
 * stays as the override's reader.
 */
export function studyWeight(env = process.env) {
  const w = Number(env.NHL_PICKS_STUDY_WEIGHT);
  return Number.isFinite(w) && w > 0 ? Math.min(1, w) : 0;
}

/**
 * The study's share in the board's goals as the server env sets it: `NHL_PICKS_STUDY_WEIGHT_GOALS` (0 … 1, 0 = the
 * run's goal λ back), else 1. Since 2026-10-27 the goals read the study's λ — his goal rate, chances and shots this
 * season, home ice, the opponent's row at his position — because the run's published goal λ is built from his points
 * rate: Connor on nine goals in eleven games read 28%, Reinhart fell from 28% to 21% on the same goal rate as his
 * assists dropped (Vincent's call). Since 2026-10-31 the share is learned from the graded nights (board-weights-pure.js),
 * the env over it when set; this stays as the override's reader.
 */
export function studyWeightGoals(env = process.env) {
  const w = Number(env.NHL_PICKS_STUDY_WEIGHT_GOALS);
  return Number.isFinite(w) && w >= 0 ? Math.min(1, w) : 1;
}

/**
 * The model's projection blended with the study's: λ shots = (1 − w) × model + w × study, λ goals
 * the same at `wG` (the study's share per market, 0 … 1; `wG` defaults to `w`). A market at share 0
 * keeps the run's λ and odds; one over 0 takes the Poisson tails of the blended λ. Since 2026-10-27
 * the board's goals read the study's λ alone (`studyWeightGoals` in picks.js; Vincent's call: the
 * run's published goal λ is built from his points rate, so Connor on nine goals in eleven games
 * read 28% and Reinhart fell with his assists). The run's row back when there is nothing to blend.
 * The model's and the study's own figures ride along as `model` and `study`. Returns `proj`
 * unchanged when either side is missing or `w` is 0.
 */
export function blendProjection(proj, study, w, wG = w) {
  const kS = Math.min(1, Math.max(0, Number(w) || 0));
  const kG = Math.min(1, Math.max(0, Number(wG) || 0));
  if (!proj || !study || !(proj.lamS > 0) || !(study.lamS > 0) || (!(kS > 0) && !(kG > 0))) return proj;
  const lamS = (1 - kS) * proj.lamS + kS * study.lamS;
  const lamG = (1 - kG) * (proj.lamG || 0) + kG * (study.lamG || 0);
  const shots = kS > 0 ? { lamS: r2(lamS), p2: r2(shotsAtLeast(lamS, 2)), p3: r2(shotsAtLeast(lamS, 3)), p4: r2(shotsAtLeast(lamS, 4)), ladder: 'blend' } : {};
  const goals = kG > 0 ? { lamG: r3(lamG), p1g: r2(1 - Math.exp(-lamG)) } : {};
  return {
    ...proj, ...shots, ...goals,
    blend: kS, blendG: kG,
    model: { lamS: proj.lamS, lamG: proj.lamG, p3: proj.p3, p4: proj.p4, p1g: proj.p1g },
    study: { lamS: study.lamS, lamG: study.lamG, p3: study.p3, p4: study.p4, p1g: study.p1g },
  };
}

/**
 * What each team allows per skater at each position, this season (Vincent's call, 2026-10-27: the
 * teams on the ice are this season's; the blend into last season's table the study fitted,
 * games / (games + 15) for shots and games / (games + 40) for goals, stays on record in
 * docs/shots-goals-predictors.md sections 13 and 15 and in no number). Last season's regular season
 * stands in only for a team with no game yet this season (`held: true`). `read(opp, pos)` gives
 * { sog, g, games, prevGames, curSog, curG, prevSog, prevG, held, rankSog, rankG } (rank 1 = allows
 * the most to that position, among the teams with a figure), or null for a team with no record at all.
 */
export function positionAllowed(cur, prev) {
  const tally = (rows) => {
    const t = {};
    for (const r of rows) {
      if (!r.opp || !POS.includes(r.pos) || !r.gameId) continue;
      const k = (t[r.opp] = t[r.opp] || {}); const p = (k[r.pos] = k[r.pos] || { sog: 0, g: 0, iscf: 0, n: 0, games: new Set() });
      p.sog += Number(r.sog) || 0; p.g += Number(r.g) || 0; p.iscf += Number(r.iscf) || 0; p.n += 1; p.games.add(r.gameId);
    }
    return t;
  };
  const tc = tally(cur); const tp = tally(prev);
  const teams = {};
  for (const abbr of new Set([...Object.keys(tc), ...Object.keys(tp)])) {
    teams[abbr] = {};
    for (const pos of POS) {
      const c = tc[abbr]?.[pos]; const p = tp[abbr]?.[pos];
      const games = c ? c.games.size : 0; const prevGames = p ? p.games.size : 0;
      const curSog = c && c.n ? c.sog / c.n : null; const curG = c && c.n ? c.g / c.n : null;
      const prevSog = p && p.n && prevGames >= BASE_MIN_GAMES ? p.sog / p.n : null; const prevG = p && p.n && prevGames >= BASE_MIN_GAMES ? p.g / p.n : null;
      if (curSog == null && prevSog == null) continue;
      const held = curSog == null;   // no game yet this season: last season's regular season stands in
      teams[abbr][pos] = { games, prevGames, curSog: curSog == null ? null : r2(curSog), curG: curG == null ? null : r2(curG), prevSog: prevSog == null ? null : r2(prevSog), prevG: prevG == null ? null : r2(prevG), held,
        sog: r2(held ? prevSog : curSog), g: +(held ? prevG : curG).toFixed(3), iscf: c && c.n ? r3(c.iscf / c.n) : null };
    }
  }
  for (const pos of POS) {
    const list = Object.keys(teams).filter((a) => teams[a][pos]);
    list.sort((a, b) => teams[b][pos].sog - teams[a][pos].sog).forEach((a, i) => { teams[a][pos].rankSog = i + 1; });
    list.sort((a, b) => teams[b][pos].g - teams[a][pos].g).forEach((a, i) => { teams[a][pos].rankG = i + 1; });
    // The chances it gives up per skater at the position over the league's this season, shrunk at games / (games + OPP_ISCF_K):
    // the goals formula's matchup (GOALS_FIT.opp). A cell with no game this season reads the league (1).
    const withIscf = list.filter((a) => teams[a][pos].games > 0 && teams[a][pos].iscf != null);
    const lgIscf = withIscf.length ? withIscf.reduce((t, a) => t + teams[a][pos].iscf, 0) / withIscf.length : null;
    for (const a of list) {
      const c = teams[a][pos];
      c.iscfRatio = lgIscf > 0 && c.iscf != null && c.games > 0 ? r3(Math.min(1.6, Math.max(0.6, ((c.iscf * c.games + lgIscf * OPP_ISCF_K) / (c.games + OPP_ISCF_K)) / lgIscf))) : 1;
    }
  }
  return { teams, teamCount: Object.keys(teams).length, read: (opp, pos) => teams[opp]?.[pos] || null };
}

/**
 * The rows split by season for the boards' reads: this season's and last season's games per
 * player (`cur` / `prev`: skaters with an id at the four positions), the same as flat lists,
 * each team's latest stored game date this season (the back-to-back read) and the two tables
 * over them (shotsAllowed, positionAllowed). Kept per rows array: the slate, the picks and
 * the first-goal board read it off the same loadRows() result, so it is built once a store state.
 */
export function seasonSplit(rows, season) {
  return memoByRows(rows, `split|${season}`, () => {
    const cur = {}; const prev = {}; const curRows = []; const prevRows = []; const lastGame = {};
    for (const r of rows) {
      if (r.playerId == null || !POS.includes(r.pos)) continue;
      const thisSeason = seasonYearOf(r.date) === season;
      ((thisSeason ? cur : prev)[r.playerId] ||= []).push(r);
      (thisSeason ? curRows : prevRows).push(r);
      if (thisSeason && r.team && (!lastGame[r.team] || r.date > lastGame[r.team])) lastGame[r.team] = r.date;
    }
    return { cur, prev, curRows, prevRows, lastGame, lines: lineBook(curRows), allowed: shotsAllowed(curRows), posAllowed: positionAllowed(curRows, prevRows) };
  });
}

/** The teams playing their second game in two days on `date`: `lastGame` maps team → its latest stored game date before `date`. */
export function isBackToBack(lastGame, team, date) {
  const last = lastGame[team];
  if (!last) return false;
  const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1);
  return last === d.toISOString().slice(0, 10);
}

/** What each team has allowed a game this season: { ABBR: { games, sog } } and ranks (1 = allows the most). */
export function shotsAllowed(rows) {
  const perGame = {};
  for (const r of rows) {
    if (!r.opp || !r.gameId) continue;
    const t = (perGame[r.opp] = perGame[r.opp] || {});
    const g = (t[r.gameId] ||= { date: r.date || '', sog: 0, iscf: 0 });
    g.sog += Number(r.sog) || 0; g.iscf += Number(r.iscf) || 0;
  }
  const teams = {};
  for (const [abbr, games] of Object.entries(perGame)) {
    const list = Object.values(games).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const recent = list.slice(-RECENT_CHANCES.games);
    teams[abbr] = {
      games: list.length, sog: r2(list.reduce((s, v) => s + v.sog, 0) / list.length),
      // the scoring chances it allowed a game over its last 15 (RECENT_CHANCES), from its 8th game
      iscf15: list.length >= RECENT_CHANCES.min ? r2(recent.reduce((s, v) => s + v.iscf, 0) / recent.length) : null,
    };
  }
  const sorted = Object.keys(teams).sort((a, b) => teams[b].sog - teams[a].sog);
  sorted.forEach((abbr, i) => { teams[abbr].rank = i + 1; });
  const league = sorted.length ? r2(sorted.reduce((s, a) => s + teams[a].sog, 0) / sorted.length) : null;
  // Each team's rank at giving up scoring chances to each position over its last 10 and 15 games (MATCHUP_GOALS).
  const byPos = {};
  for (const r of rows) {
    if (!r.opp || !r.gameId || !r.pos) continue;
    const pos = r.pos;
    const g = ((byPos[pos] ||= {})[r.opp] ||= {})[r.gameId] ||= { date: r.date || '', iscf: 0 };
    g.iscf += Number(r.iscf) || 0;
  }
  for (const [pos, byTeam] of Object.entries(byPos)) {
    for (const n of MATCHUP_GOALS.windows) {
      const vals = [];
      for (const [abbr, games] of Object.entries(byTeam)) {
        const list = Object.values(games).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).slice(-n);
        if (list.length >= Math.min(n, 5)) vals.push([abbr, list.reduce((s, v) => s + v.iscf, 0) / list.length]);
      }
      vals.sort((a, b) => b[1] - a[1]);
      vals.forEach(([abbr], i) => { if (teams[abbr]) ((teams[abbr].iscfRanks ||= {})[pos] ||= {})[n] = i + 1; });
    }
  }
  // The shots each team gave up to defensemen a game over its last 15 against the league's (D_RECENT), from its 15th game.
  const dGames = {};
  for (const r of rows) {
    if (!r.opp || !r.gameId || r.pos !== 'D') continue;
    const g = ((dGames[r.opp] ||= {})[r.gameId] ||= { date: r.date || '', sog: 0 });
    g.sog += Number(r.sog) || 0;
  }
  const dVals = Object.entries(dGames).flatMap(([abbr, games]) => {
    const list = Object.values(games).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).slice(-D_RECENT.games);
    return list.length >= D_RECENT.games && teams[abbr] ? [[abbr, list.reduce((s, v) => s + v.sog, 0) / list.length]] : [];
  });
  const dMean = dVals.reduce((s, [, v]) => s + v, 0) / (dVals.length || 1);
  if (dMean > 0) for (const [abbr, v] of dVals) teams[abbr].dSog15 = Math.round((v / dMean) * 1000) / 1000;
  // The goals each team gave up a skater at each position over its last 10 games against its season (GOALS_SPIKE), from its 10th game.
  const goalsPos = {};
  for (const r of rows) {
    if (!r.opp || !r.gameId || !r.pos) continue;
    const g = ((goalsPos[r.opp] ||= {})[r.gameId] ||= { date: r.date || '', pos: {} });
    const c = (g.pos[r.pos] ||= { n: 0, g: 0 });
    c.n += 1; c.g += Number(r.g) || 0;
  }
  for (const [abbr, games] of Object.entries(goalsPos)) {
    const list = Object.values(games).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    if (!teams[abbr] || list.length < GOALS_SPIKE.games) continue;
    const recent = list.slice(-GOALS_SPIKE.games);
    const cell = (ls, pos) => { let n = 0; let g = 0; for (const x of ls) { const c = x.pos[pos]; if (c) { n += c.n; g += c.g; } } return n ? g / n : null; };
    const out = {};
    for (const pos of ['C', 'LW', 'RW', 'D']) {
      const season = cell(list, pos); const last = cell(recent, pos);
      if (season != null && last != null) out[pos] = Math.round(((last + GOALS_SPIKE.k) / (season + GOALS_SPIKE.k)) * 1000) / 1000;
    }
    teams[abbr].goalsRecent = out;
  }
  const withChances = sorted.filter((a) => teams[a].iscf15 != null);
  const iscf15League = withChances.length ? r2(withChances.reduce((s, a) => s + teams[a].iscf15, 0) / withChances.length) : null;
  return { teams, league, iscf15League, teamCount: sorted.length };
}

/**
 * The picks for one game from its projected skaters: everyone over the floor up to four,
 * filled to at least three with the next best (marked `under`), then the next three after those.
 * `shotsFallback` / `goalsFallback` say nobody cleared the floor.
 */
export function pickGame(cands) {
  const byShots = [...cands].sort((a, b) => b.p3 - a.p3 || b.lamS - a.lamS);
  const byGoals = [...cands].sort((a, b) => b.p1g - a.p1g || b.lamG - a.lamG);
  const over = (list, key, floor) => list.filter((c) => c[key] >= floor).length;
  const take = (list, key, floor) => list.slice(0, Math.min(MAX_ROWS, Math.max(MIN_ROWS, over(list, key, floor)))).map((c) => ({ ...c, under: c[key] < floor }));
  const shots = take(byShots, 'p3', SHOTS_FLOOR);
  const goals = take(byGoals, 'p1g', GOALS_FLOOR);
  return {
    shots, shotsFallback: !over(byShots, 'p3', SHOTS_FLOOR), nextShots: byShots.slice(shots.length, shots.length + 3),
    goals, goalsFallback: !over(byGoals, 'p1g', GOALS_FLOOR), nextGoals: byGoals.slice(goals.length, goals.length + 3),
  };
}

const last = (name) => String(name || '').split(' ').slice(-1)[0];
const join = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const pct = (v) => `${Math.round(v * 100)}%`;

/** The notes under the list, written from the picks themselves. */
export function notesFor(games, allowed, lineups) {
  const notes = [];
  const n = allowed.teamCount || 32;
  // The softest spots: the three opponents allowing the most shots a game (rank 1 = the most, as every
  // table on the site ranks), and who gets them. `allowed.source` names the table (PropFinder's All row
  // on the tab the rink opens on, or the stored team totals).
  const soft = [];
  const from = allowed.source === 'propfinder' ? ', PropFinder’s table' : '';
  for (const g of games) {
    for (const abbr of [g.away, g.home]) {
      const t = allowed.teams[abbr];
      if (!t || !(t.rank >= 1 && t.rank <= 3)) continue;
      const beneficiaries = g.shots.filter((c) => c.opp === abbr).map((c) => last(c.name));
      soft.push(`${abbr} has allowed ${t.rank === 1 ? 'the most shots in the league' : `the ${t.rank === 2 ? 'second' : 'third'} most shots`} so far (${t.sog} a game, #${t.rank} of ${n}${from})${beneficiaries.length ? `: ${join(beneficiaries)} get${beneficiaries.length === 1 ? 's' : ''} that matchup` : ''}.`);
    }
  }
  if (soft.length) notes.push({ kind: 'soft', text: `${soft.length === 1 ? 'The softest spot on the board' : 'The softest spots on the board'}. ${soft.join(' ')}` });
  // The richest game: most shooters over 55% and scorers over 40%.
  const rich = games.map((g) => ({ g, k: g.shots.filter((c) => c.p3 >= 0.55).length + g.goals.filter((c) => c.p1g >= 0.4).length })).sort((a, b) => b.k - a.k)[0];
  if (rich && rich.k >= 4) {
    const s = rich.g.shots.filter((c) => c.p3 >= 0.55).length; const go = rich.g.goals.filter((c) => c.p1g >= 0.4).length;
    notes.push({ kind: 'rich', text: `${rich.g.away} @ ${rich.g.home} is the richest game: ${s} shooter${s === 1 ? '' : 's'} over 55% for 3+ and ${go} scorer${go === 1 ? '' : 's'} over 40%.` });
  }
  // Environment plays: a modest shooter who clears the floor because the opponent leaks. One sentence per opponent
  // (a game's shooters face two teams); a candidate without a rank (no table on the opponent yet) is none.
  for (const g of games) {
    const byOpp = new Map();
    for (const c of g.shots) if (!c.under && c.rates && c.rates.sog < 2.75 && c.oppRank >= 1 && c.oppRank <= 5) byOpp.set(c.opp, [...(byOpp.get(c.opp) || []), c]);
    for (const [opp, env] of byOpp) notes.push({ kind: 'env', text: `${join(env.map((c) => last(c.name)))} ${env.length === 1 ? 'is an environment play' : 'are environment plays'}: ${opp} allows the ${env[0].oppRank === 1 ? 'most' : `#${env[0].oppRank} most`} shots in the league, and ${env.length === 1 ? 'he is' : 'each is'} about a coin flip at 3+ with that lift, not a volume shooter.` });
  }
  // Near-ties: take the better price.
  const ties = [];
  for (const g of games) {
    for (const [all, key] of [[g.shots, 'p3'], [g.goals, 'p1g']]) {
      const list = all.filter((c) => !c.under);
      // In whole points: the chances are two-decimal, and 0.56 - 0.54 is a hair over 0.02 in floating point.
      for (let i = 0; i + 1 < list.length; i++) if (Math.round((list[i][key] - list[i + 1][key]) * 100) <= 2) ties.push(`${last(list[i].name)} and ${last(list[i + 1].name)} (${key === 'p3' ? '3+ shots' : '1+ goal'})`);
    }
  }
  if (ties.length) notes.push({ kind: 'tie', text: `Near-ties, take whichever price is better: ${join(ties)}.` });
  // Games with nothing over either floor.
  const thin = games.filter((g) => g.shotsFallback && g.goalsFallback);
  if (thin.length) notes.push({ kind: 'thin', text: `${join(thin.map((g) => `${g.away} @ ${g.home}`))} ${thin.length === 1 ? 'has' : 'have'} no real pick either way: nobody is over ${pct(SHOTS_FLOOR)} for 3+ shots or ${pct(GOALS_FLOOR)} for a goal, so the rows there are the best available.` });
  // Where the lineups came from.
  if (lineups) {
    const parts = [];
    if (lineups.gamedaytweets) parts.push(`beat writers' lines for ${lineups.gamedaytweets}`);
    if (lineups.lineup) parts.push(`NHL.com for ${lineups.lineup}`);
    if (lineups.dailyfaceoff) parts.push(`Daily Faceoff's lines for ${lineups.dailyfaceoff}`);
    if (lineups.propfinder) parts.push(`PropFinder's depth chart for ${lineups.propfinder}`);
    if (lineups.roster) parts.push(`the roster for ${lineups.roster}`);
    notes.push({ kind: 'lineups', text: `Lineups: ${parts.join(', ')} of ${lineups.total} teams${lineups.carried ? `, with ${lineups.carried} slot${lineups.carried === 1 ? '' : 's'} carried from an earlier game` : ''}. Check scratches before puck drop.` });
  }
  return notes;
}


/**
 * Finished game: each candidate gets his box-score shots and goals (`actual`, matched by player
 * id on the game's stored skater rows), or `actual: null` when he has no row (did not play).
 * Before the game `actual` is left undefined, so the board can tell "not graded" from "DNP".
 */
/**
 * The run's points read for a skater off his model row (`pts` λ points, `p1p` / `p2p` the run's 1+ / 2+ point figures):
 * { lam, p1, p2 }, a figure the run lacks read off the λ's Poisson tail, never 2+ over 1+; null without either.
 */
export function pointsOf(m) {
  if (!m) return null;
  const lam = Number(m.pts) > 0 ? Number(m.pts) : null;
  const num = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  const p1 = num(m.p1p) ?? (lam ? poissonAtLeast(lam, 1) : null);
  if (p1 == null) return null;
  const p2raw = num(m.p2p) ?? (lam ? poissonAtLeast(lam, 2) : null);
  return { ...(m.pfPointsVersion ? { version: m.pfPointsVersion } : {}), lam: lam == null ? null : r3(lam), p1: r3(p1), p2: p2raw == null ? null : r3(Math.min(p2raw, p1)) };
}

export function withActuals(cands, logSkaters) {
  if (!Array.isArray(logSkaters)) return cands;
  const by = {};
  // Points (goals + assists) ride along when the box row carries the assists (the parlay builder's points legs).
  for (const s of logSkaters) if (s.id != null) by[s.id] = { sog: Number(s.sog) || 0, g: Number(s.g) || 0, ...(s.a == null ? {} : { pts: (Number(s.g) || 0) + (Number(s.a) || 0) }) };
  return cands.map((c) => ({ ...c, actual: by[c.id] || null }));
}

/** true / false once the box score is in (hit when the skater reached `min` of `stat`), null before it or without a row. */
export function hitOf(c, stat, min) {
  return c?.actual ? (c.actual[stat] ?? 0) >= min : null;
}
