// The week's projections (Vincent, 2026-11-01: "I don't care about edge. I want us to write a script based on the data
// from propfinder and the cheat sheet. That is how we can come to the projected yards / TD candidates per game"): per
// game and per player, what the board expects him to gain and how likely he is to score — no price, no edge. Pure: the
// NFL binding runs it on every built board (lib/nfl/picks.js `projections`), `tools/nfl-projections.mjs` prints it.
//
// Yards (passing, rushing, receiving): the board's projection — his rate from PropFinder's logs (the season blended with
// his last ten, the without-teammate split and the vacated lift in) × the opponent's table at his depth-chart slot (the
// cheat sheet's tile beside PropFinder's when the sheet has one) — `ranges[market]` on the side player, with the quartiles
// × tonight's game script (`scriptOf`: the book's total against the team's usual scoring, the spread's lean to the run or
// the pass), read as a floor, a projection and a ceiling (his 20th and 80th percentile tonight, his own spread scaled with
// the script). The book's main line and the cheat sheet's line ride beside it, never into it.
//
// Touchdowns, from the team down:
//   1. the team's touchdowns tonight (`teamTd`): its own touchdowns a game this season (PropFinder's team row) through the
//      opponent's touchdowns allowed (the league's average as the base, damped as every matchup is, envFactor), and the
//      book's game total and spread (ESPN's line: the team's implied points × TD_PER_POINT), the two averaged when both
//      exist; `teamFactor` = that over its own touchdowns a game (TEAM_CLAMP);
//   2. his own scoring rate: his touchdowns a game (rushing + receiving + returns; season 0.6, last five 0.4), pulled
//      toward his volume — his projected carries + targets tonight × his position's touchdowns per touch across the pull —
//      at n / (n + RATE_K) on his games this season, so a touchdown-heavy start on little volume reads short of its rate
//      and a role that grew tonight (an out teammate's carries) reads in;
//   3. where the defense gives them up (`posShift`): the opponent's touchdowns allowed at his spot over what it allows in
//      all (POS_CLAMP), so a run defense leaking to backs moves the backs, not the team twice.
//   λ = rate × teamFactor × posShift; P(anytime) = 1 − e^(−λ); P(first half) = 1 − e^(−H1_SHARE · λ).
// A player out tonight is left off; "if active" / "if role confirmed" ride beside a name (roleOf).
import { matchupOf, envFactor } from '../picks/projection';
import { matchupFactor } from './matchups';
import { modelFeatures, teamFigures, modelRead, modelBlend } from './model';
import { backFactor } from './returns';
import { activeForecast, opportunityYards, opportunityTd, coherentFirst } from './forecast-v2';

// The constants below were searched on 2025's weeks 4–18 and checked unchanged on 2026's weeks 1–7 (tools/audit/nfl-audit.mjs,
// docs/audits/2026-11-01-nfl-backtest.md; Vincent, 2026-11-01: "yes do the backtest and optimize it").
export const TD_PER_POINT = 0.105;   // offensive touchdowns per point scored (NFL: about 2.4 a team-game on 23 points)
export const H1_SHARE = 0.48;        // the share of his expected touchdowns before the half (searched: 0.48, 1H Brier 0.0865 → 0.0852)
export const RATE_K = 16;            // his games this season before his own touchdown rate counts half (4 before: his volume knows more)
export const RATE_WEIGHTS = { season: 0.6, l5: 0.4 };
export const TEAM_CLAMP = [0.6, 1.6];
// Where the defense gives its touchdowns up (the position against its overall) read nothing on top of the team's figure:
// off ([1, 1]; [0.7, 1.4] before).
export const POS_CLAMP = [1, 1];
export const SKILL = ['QB', 'RB', 'WR', 'TE'];
/** The weak spots a side's card names, with the players each opens up. */
export const ATTACK_MAX = 4;

/**
 * A defense's weak and strong spots from PropFinder's table, for a game without the cheat sheet's snapshot (Vincent,
 * 2026-11-04: "I will not get the cheat sheet anymore"): what it gives up per game at each position and depth slot (the
 * side's `allowed`, the opponent's season table, rank 1 = the most of `count`) — the pass to quarterbacks, the run to
 * backs, receiving yards to the WR1, the WR2, the slot (WR3), the tight end and the backs; the receivers as one when the
 * table has no slot rows. Weak = the third that gives up the most, strong = the third that gives up the least, the
 * weakest (strongest) first; the snapshot's shape ({ key, word, rank }), so the card, the attack lists and the script read
 * it as they read the sheet's.
 */
export const PF_SPOTS = [
  ['passYds', 'the pass', ['QB'], 'passYds'],
  ['rushYds', 'the run', ['RB'], 'rushYds'],
  ['recWR1', 'the WR1', ['WR1'], 'recYds'],
  ['recWR2', 'the WR2', ['WR2'], 'recYds'],
  ['recWR3', 'the slot receiver', ['WR3'], 'recYds'],
  ['recTE', 'the tight end', ['TE1', 'TE'], 'recYds'],
  ['recRB', 'passes to the backs', ['RB'], 'recYds'],
];
export function pfSpots(allowed) {
  const rows = allowed?.rows || null;
  const count = allowed?.count || null;
  if (!rows || !(count > 2)) return null;
  const third = Math.ceil(count / 3);
  const slotted = !!(rows.WR1 || rows.WR2);
  const specs = slotted ? PF_SPOTS : PF_SPOTS.filter(([k]) => !/^recWR\d$/.test(k)).concat([['recWR', 'the receivers', ['WR'], 'recYds']]);
  const items = [];
  for (const [key, word, at, stat] of specs) {
    const pos = at.find((x) => rows[x]?.[stat]?.rank != null);
    if (!pos) continue;
    const c = rows[pos][stat];
    items.push({ key, word, rank: c.rank, value: c.value ?? null, pos });
  }
  if (!items.length) return null;
  return {
    weak: items.filter((x) => x.rank <= third).sort((a, b) => a.rank - b.rank),
    strong: items.filter((x) => x.rank > count - third).sort((a, b) => b.rank - a.rank),
    count,
  };
}

const r1 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
const r3 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000);
const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
// His last name for the hovers, a trailing suffix off ("Kenneth Walker III" → Walker; the injury feed's display names carry them).
const SUFFIX = /^(?:jr|sr|ii|iii|iv|v)\.?$/i;
const surname = (name) => {
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  while (w.length > 1 && SUFFIX.test(w[w.length - 1])) w.pop();
  return w[w.length - 1] || String(name || '');
};

/** "100+" for o99.5, "o100" for a whole line. */
export const markOf = (line) => (line == null ? '—' : Number.isInteger(line) ? `o${line}` : `${Math.ceil(line)}+`);

/** The spread's favourite and points as ESPN writes it ("KC -2.5", "EVEN", "PK"): { team, pts } or null. */
export function spreadOf(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  if (/^(even|pk|pick)/i.test(s)) return { team: null, pts: 0 };
  const m = s.match(/^([A-Z]{2,4})\s*([+-]?\d+(?:\.\d+)?)$/i);
  if (!m) return null;
  const pts = Math.abs(Number(m[2]));
  return Number.isFinite(pts) ? { team: m[1].toUpperCase(), pts } : null;
}

/** A team's implied points from the game total and the spread (the favourite total/2 + spread/2), null without a total. */
export function impliedPoints(odds, team) {
  const total = Number(odds?.total);
  if (!(total > 0)) return null;
  const sp = spreadOf(odds?.spread);
  if (!sp) return r1(total / 2);
  if (!sp.team) return r1(total / 2);
  return r1(total / 2 + (sp.team === team ? 1 : -1) * (sp.pts / 2));
}

/**
 * The words beside a name: [{ kind: 'active' | 'role', word, why }]. 'active' when he is a game-time decision; 'role'
 * when his read leans on a teammate out — his without-teammate split, else the production the out players left him
 * (`own[stat].lift`).
 */
/**
 * A position's group for the role word: a quarterback's role moves when a quarterback is out, a back's when a back is,
 * a receiver's or a tight end's when one of them is (Vincent, 2026-11-01: every Raven read "if role confirmed" because a
 * rookie receiver was inactive).
 */
export const ROLE_GROUP = { QB: 'QB', RB: 'RB', FB: 'RB', WR: 'REC', TE: 'REC' };
const nameOf = (n) => (typeof n === 'string' ? n : n?.name || '');

/** A name for matching across feeds: accents, punctuation and suffixes off, lower case ("Odell Beckham Jr." = "odell beckham"). */
export function normPlayer(name) {
  return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\b(?:jr|sr|ii|iii|iv|v)\b\.?/gi, '')
    .replace(/[-]/g, ' ').replace(/[.,'’‘`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function roleOf(sp, stats = [], posOf = null, regularsOut = []) {
  const out = [];
  if (sp?.health === 'DTD') out.push({ kind: 'active', word: 'if active', why: `${sp.injury || 'Listed'}${sp.injuryDetail ? `: ${sp.injuryDetail}` : ''} — a game-time decision` });
  // Only a teammate out at his own position group counts (posOf(name) → his position; a name it does not know counts).
  const group = ROLE_GROUP[sp?.pos] || null;
  const mine = (names) => (names || []).filter((n) => { if (!posOf || !group) return true; const pos = posOf(nameOf(n)); return !pos || ROLE_GROUP[pos] === group; });
  const wo = sp?.without || null;
  const woNames = mine(wo?.names);
  if (woNames.length) {
    out.push({ kind: 'role', word: 'if role confirmed', why: `${woNames.join(', ')} out: his read leans on his ${wo.n} game${wo.n === 1 ? '' : 's'} without ${woNames.length > 1 ? 'them' : 'him'} (${Math.round((wo.weight || 0) * 100)}% of the way)` });
    return out;
  }
  for (const stat of stats) {
    const lift = sp?.own?.[stat]?.lift;
    if (!(lift > 0)) continue;
    const from = sp.own[stat].liftFrom || [];
    const who = mine(from);
    if (from.length && !who.length) continue;
    out.push({ kind: 'role', word: 'if role confirmed', why: `${who.map((n) => surname(nameOf(n))).join(', ') || 'A teammate'} out: the production left behind lifts his rate (+${r1(lift)} ${stat} a game)` });
    return out;
  }
  // No hand-over on the board (the NFL's cocktail since 2026-11-03): a regular at his position group out tonight is a word,
  // never a number — measured, his own last games read his volume closer than any hand-over did.
  const regs = mine(regularsOut);
  if (regs.length) out.push({ kind: 'role', word: 'if role confirmed', why: `${regs.map((n) => surname(nameOf(n))).join(', ')} out: his role may grow; the projection reads his own last games (a teammate out moved no read for the better when measured)` });
  return out;
}

/**
 * The quarterbacks of a side in ESPN's depth-chart order (`chart` = [{ id, name }], starter first; lib/nfl/espn.js
 * parseDepthChart): each row gets `slot: 'QB'` and `depth` = his place on the chart, the first on the chart among the
 * rows (the ones out are not rows) is the starter and every other quarterback `backup: true`, off every list. Without a
 * chart, or with none of the rows on it, the rows stand as they were. Mutates the rows; returns the starter's id.
 */
export function markQuarterbacks(rows, chart, active = null) {
  const qbs = rows.filter((r) => r.pos === 'QB');
  if (!qbs.length || !chart?.length) return null;
  const at = new Map();
  chart.forEach((a, i) => { if (a.id) at.set(`id:${a.id}`, i); const n = normPlayer(a.name); if (n && !at.has(`n:${n}`)) at.set(`n:${n}`, i); });
  const placeOf = (x) => (x.espnId && at.has(`id:${x.espnId}`) ? at.get(`id:${x.espnId}`) : at.get(`n:${normPlayer(x.player)}`) ?? null);
  const placed = new Map();
  for (const r of qbs) { const i = placeOf(r); if (i != null) { r.slot = 'QB'; r.depth = i + 1; placed.set(r, i); } }
  // The starter: the highest on the chart among the quarterbacks who play (`active`: the side's players not out, so a
  // starter without a log yet — no row — still makes the others backups), else among the rows.
  const places = (active?.length ? active : qbs).map(placeOf).filter((i) => i != null);
  if (!places.length) return null;
  const top = Math.min(...places);
  let starter = null;
  for (const r of qbs) if (!starter && placed.get(r) === top) starter = r; else r.backup = true;
  return starter?.id || null;
}

/** A touchdown chance's word (Vincent, 2026-11-01): strong from 45%, lean from 30%, thin under that. */
export const TD_TIERS = { strong: 0.45, lean: 0.3 };
export const tdTier = (p) => (p == null ? null : p >= TD_TIERS.strong ? 'strong' : p >= TD_TIERS.lean ? 'lean' : 'thin');
/** A touchdown chance under this is no candidate on the lists. */
export const LIST_TD_MIN = 0.05;

/**
 * Tonight's game script on a side's yards (Vincent, 2026-11-01: "based on today's matchup and the player's skill, and
 * today's script, this is the floor and this is the ceiling"), from the book's total and spread as ESPN carries them:
 *   volume — the points the book expects of the team over its own scoring this season (its touchdowns a game over
 *            TD_PER_POINT), at `volume` = half the way (yards follow points less than one for one), 0.85–1.15;
 *   run / pass — the favourite leans on the run as the game goes, the underdog throws: + `rush` a point of spread on the
 *            run and − `pass` on the pass for the favourite, the other way for the underdog, 0.9–1.1.
 * Set by hand, not measured (no NFL season has been replayed here); the hovers spell each factor out.
 */
// Measured: on top of his rate and the matchup the book's total and spread move no yards projection for the better (2025:
// the pooled miss 0.9825 of the shipped read with no script, 0.9916 at the first cut's 0.5 / 0.012 / 0.008; 2026 weeks
// 1–7: 0.9626 against 0.9739), so the script carries no weight on the yards; the line still feeds the touchdowns.
export const SCRIPT = { volume: 0, rush: 0, pass: 0, volumeClamp: [0.85, 1.15], splitClamp: [0.9, 1.1] };
export function scriptOf(odds, team, ownTd, { SCRIPT: S = SCRIPT, TD_PER_POINT: TPP = TD_PER_POINT } = {}) {
  const pts = impliedPoints(odds, team);
  const sp = spreadOf(odds?.spread);
  const signed = sp ? (sp.team == null ? 0 : sp.team === team ? sp.pts : -sp.pts) : null;
  const usual = ownTd > 0 ? ownTd / TPP : null;
  const volume = pts != null && usual ? r3(clamp(1 + S.volume * (pts / usual - 1), S.volumeClamp)) : 1;
  const rush = signed != null ? r3(clamp(1 + S.rush * signed, S.splitClamp)) : 1;
  const pass = signed != null ? r3(clamp(1 - S.pass * signed, S.splitClamp)) : 1;
  const words = [];
  if (pts != null) words.push(`${r1(pts)} points implied${usual ? ` against its usual ${r1(usual)}` : ''}`);
  if (signed) words.push(signed > 0 ? `favoured by ${Math.abs(signed)}` : `${Math.abs(signed)}-point underdog`);
  return { points: pts, usual: usual ? r1(usual) : null, spread: signed, volume, rush, pass, from: pts != null || signed != null ? 'line' : null, words };
}

/** The script's factor on a market: the volume, then the run or the pass (receptions and receiving yards ride the pass). */
export const scriptFactor = (script, market) => (script ? r3(script.volume * (market === 'rush_yds' ? script.rush : script.pass)) : 1);

/** The floor and the ceiling read off his distribution tonight: his 20th and 80th percentile (a bad day, a good day). */
export const RANGE_Z = 0.8416;
/** Per market the floor's and the ceiling's distance from the projection in his spreads ([below, above]). */
// Fitted: the distances that put a fifth of 2025's games under the floor and a fifth over the ceiling (a game's yards run
// longer above the projection than below it, so the floor sits further down than the ceiling sits up).
// The receiving yards' and the receptions' refitted with the target share's read (TGT_SHARE, 2026-11-08): the 20th and 80th
// percentiles of RESID below.
export const RANGE = { pass_yds: [0.828, 0.746], rush_yds: [0.644, 1.037], rec_yds: [0.703, 1.034], receptions: [0.794, 0.953] };

/**
 * The ladder (Vincent, 2026-11-01: "per game, players listed with their ladders: strong - 50+ yards (60%), lean - 60+ yards,
 * thin 70+ yards"): his chance of reaching each round mark tonight, and per tier the highest mark he reaches at that
 * chance — strong from 60%, lean from 45%, thin from 30%; a mark two tiers share is listed once, at the stronger.
 * The chance is read off how far games actually land from the projection (`RESID`: (got − projection) / his spread at
 * 5% steps, per market, on 2025's games with PropFinder's logs, a zero included): a game's yards run skewed — the middle
 * game lands a third of a spread under the projection, the good ones run long — so a symmetric curve said 67% where the
 * strong rungs landed 59% (docs/audits/2026-11-01-nfl-propfinder-backtest.md).
 */
export const LADDER_TIERS = [['strong', 0.6], ['lean', 0.45], ['thin', 0.3]];
export const LADDER_STEP = { rec_yds: 10, rush_yds: 10, pass_yds: 25, receptions: 1 };
/** Yards projected under this climb by 5 (15+, 20+, 25+), so a short-yardage player's rungs do not jump 10 to 20. */
export const SMALL_YDS = 40;
/** The receiving and rushing curves before the shrink (YARDS_SHRINK): the big games' models were fitted on them. */
export const RESID_UNSHRUNK = {
  rec_yds: [-1.413, -1.174, -1.052, -0.947, -0.834, -0.729, -0.633, -0.53, -0.426, -0.312, -0.184, -0.039, 0.1, 0.284, 0.484, 0.735, 1.051, 1.446, 2.149],
  rush_yds: [-1.535, -1.234, -0.996, -0.866, -0.75, -0.648, -0.552, -0.424, -0.312, -0.208, -0.093, 0.066, 0.221, 0.371, 0.56, 0.829, 1.164, 1.63, 2.325],
};
/**
 * The shrink on a receiver's and a back's yards (2026-11-03, docs/audits/2026-11-03-nfl-engines.md, tools/audit/nfl_engines.py):
 * the board over-projected the top of its own list — the top 5% of receiving projections got 11.4 yards fewer than said,
 * rushing 18.2, each week's top 2 17.8 / 19.5 — so the projection is read as c + b × the board's (least absolute deviation on
 * 2025's weeks 4–18: the game he is likeliest to have). On 2026's weeks 1–7 (fitted on nothing), within ±10 of what he got:
 * receiving 32.1% → 36.5% of the games (+4.3 points, 95% interval +2.5 to +6.2), way off (> 30) 26.1% → 23.5%; rushing 25.9%
 * → 28.7% (+2.8, +0.2 to +5.4). Backs' rushing only (a quarterback's reads QB_RUSH); the receptions are not shrunk.
 */
export const YARDS_SHRINK = { rec_yds: { c: 2.07, b: 0.7721 }, rush_yds: { c: 1.29, b: 0.8872 } };
export const RESID = {
  // Refitted on 2024's and 2025's games against the projection with the target share in (TGT_SHARE, 2026-11-08; the ladder's
  // curve on the number the page prints). On 2026's weeks 1–8 the rungs said 65.8 / 50.3 / 33.7% and landed 64.9 / 49.6 / 33.4%.
  rec_yds: [-1.17, -0.95, -0.817, -0.703, -0.588, -0.472, -0.358, -0.245, -0.115, -0.002, 0.116, 0.271, 0.425, 0.604, 0.803, 1.034, 1.353, 1.809, 2.484],
  rush_yds: [-1.212, -0.91, -0.746, -0.644, -0.519, -0.4, -0.3, -0.213, -0.11, 0.0, 0.13, 0.271, 0.422, 0.558, 0.754, 1.037, 1.373, 1.923, 2.798],
  // The quarterbacks' (PASS below): the starters of 2025's weeks 4–18 against the passing read, in its flat spread.
  pass_yds: [-1.428, -1.167, -0.957, -0.828, -0.715, -0.563, -0.415, -0.235, -0.111, -0.008, 0.088, 0.22, 0.335, 0.414, 0.557, 0.746, 1.009, 1.236, 1.584],
  // The receptions' with the target share in (TGT_SHARE): the board's curve had the rungs landing 3–5 points over what they
  // said (strong 70.6 / 74.0%); refitted, 71.6 / 72.5%, lean 51.6 / 53.9%, thin 37.0 / 37.6% on 2026's weeks 1–8.
  receptions: [-1.481, -1.155, -0.97, -0.794, -0.655, -0.496, -0.374, -0.259, -0.156, -0.052, 0.088, 0.246, 0.399, 0.57, 0.755, 0.953, 1.254, 1.649, 2.317],
};
/**
 * The rungs on a curve of their own where a position lands unlike the market's pool (Vincent, 2026-11-08: "work on the pick
 * rules"; docs/audits/2026-11-08-nfl-picks.md, tools/audit/nfl_picks.py). The receiving curve is mostly the wide receivers',
 * a quarterback's rushing borrowed the backs': a back's receiving rungs said 67 / 51 / 34% and landed 55–57 / 42–44 / 25–30%
 * in each of 2024, 2025 and 2026, a quarterback's rushing 68 / 51 / 35% and 54–62 / 37–48 / 27–32%, a back's rushing 67.5 /
 * 50 / 35% and 58–65 / 45–49 / 32–35%. Each group's misses in his spread at 5% steps, fitted on 2024–25 (the games he
 * played, the list's population), scored on 2026's weeks 1–8 (said → landed, strong / lean / thin):
 *   a back's receiving   67→55, 51→42, 34→29  →  66→61, 50→51, 34→34
 *   a back's rushing     68→58, 50→47, 35→33  →  66→62, 50→49, 35→34
 *   a quarterback's run  69→54, 52→37, 36→27  →  67→59, 51→42, 34.5→30.5 (closer, still over on 2026; 2024–25 land as said)
 * The wide receivers', the tight ends' and the backs' receptions read no better on their own and keep the pool's. The floor
 * and the ceiling (RANGE_POS) are the same curve's 20th and 80th percentiles. The outliers keep the pool's curve (their own
 * calibration was fitted on it); the big games read theirs.
 */
export const RESID_POS = {
  rec_yds: { RB: [-1.249,  -1.09,  -0.967,  -0.877,  -0.773,  -0.675,  -0.595,  -0.466,  -0.342,  -0.24,  -0.107,  0.037,  0.185,  0.377,  0.558,  0.757,  1.014,  1.448,  2.259] },
  rush_yds: {
    RB: [-1.325,  -1.028,  -0.883,  -0.741,  -0.641,  -0.541,  -0.425,  -0.305,  -0.181,  -0.062,  0.073,  0.235,  0.395,  0.532,  0.749,  1.036,  1.373,  1.793,  2.544],
    QB: [-1.302,  -1.111,  -0.973,  -0.811,  -0.718,  -0.619,  -0.514,  -0.409,  -0.276,  -0.162,  -0.045,  0.107,  0.262,  0.427,  0.65,  0.936,  1.155,  1.604,  2.043],
  },
};
export const RANGE_POS = { rec_yds: { RB: [0.877,  0.757] }, rush_yds: { RB: [0.741,  1.036], QB: [0.811,  0.936] } };
/** The curves a position's rungs read: the pool's with his group's in place where it has one. */
export const residFor = (market, pos, resid = RESID, byPos = RESID_POS) => (byPos?.[market]?.[pos] ? { ...resid, [market]: byPos[market][pos] } : resid);
/**
 * PropFinder's Team Share on the receiving read (Vincent, 2026-11-08: "now we have added several new data sources from NFL,
 * analyze and redo our logic"; docs/audits/2026-11-08-nfl-sources.md, tools/audit/nfl_sources.py). Every page PropFinder's NFL
 * cheat sheets added was rebuilt week by week from the game rows behind it and fitted on top of the board (2024's weeks 6–18
 * and 2025's 4–18), scored on 2026's weeks 1–8: only his share of the team's targets moved a number for the better. Who the
 * ball goes to says what his yards a game do not: a receiver whose share grew reads up before his yards caught up, one whose
 * share fell reads down. The projection is c + b × the board's read (after the shrink) + share × his target share over his
 * last `last` games with a touch (PropFinder's `tgtShare` on each row, the number Team Share sums; games without it left
 * out; none → the board's read), from the board's `min` (the fit's population: the lists' floor).
 *   receiving yards: miss 22.36 → 22.04 a game (−0.32, 95% interval −0.51 to −0.14), within ±10 32.1% → 34.4%
 *   receptions:      miss 1.61 → 1.56 (−0.04, −0.06 to −0.02)
 * Rushing (his share of the carries: −0.31, −0.79 to +0.14), passing (attempts, air yards, sacks, the defense's yards a pass)
 * and the touchdowns (red-zone share, touchdowns allowed by position) read nothing the board did not.
 */
export const TGT_SHARE = {
  last: 5,
  rec_yds: { c: -5.479, b: 0.7828, share: 81.477, min: 10 },
  receptions: { c: 0.05, b: 0.61, share: 6.059, min: 1 },
};
/** His target share over his last `last` games with a touch before `before` (PropFinder's per-game `tgtShare`), or null. */
export function tgtShareRead(logs, before = null, last = TGT_SHARE.last) {
  const day = before ? String(before).slice(0, 10) : null;
  const xs = [...(logs || [])].filter((g) => !day || !g.date || String(g.date).slice(0, 10) < day)
    .filter((g) => (Number(g.rushAtt) || 0) + (Number(g.tgt) || 0) + (Number(g.passAtt) || 0) + (Number(g.rec) || 0) > 0)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, last)
    .map((g) => g.tgtShare).filter((v) => typeof v === 'number' && Number.isFinite(v));
  return xs.length ? r3(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
}
/** The target share in words, for the hovers: "28% of his team's targets over his last five (his read 64 without it)". */
export function shareText(y, market = 'rec_yds') {
  if (!y || y.tgtShare == null || y.board == null) return '';
  const v = market === 'receptions' ? Number(y.board).toFixed(1) : Math.round(y.board);
  return `${Math.round(y.tgtShare * 100)}% of his team's targets over his last ${TGT_SHARE.last} games (PropFinder's Team Share); ${v} on his rate and the matchup without it`;
}
/** The receiving read with the target share in ({ proj, share } | null when the market or the share does not apply). */
export function shareRead(market, pos, read, share, T = TGT_SHARE) {
  const k = T?.[market];
  if (!k || !['WR', 'TE', 'RB'].includes(pos) || read == null || !(read >= k.min) || share == null) return null;
  return { proj: Math.max(0, k.c + k.b * read + k.share * share), share };
}
/** The share of games landing under z spreads from the projection (the market's RESID, linear between the 5% steps). */
function residCdf(q, z) {
  if (z <= q[0]) return Math.max(0.01, 0.05 - (0.05 * (q[0] - z)) / Math.max(1e-6, q[1] - q[0]));
  if (z >= q[18]) return Math.min(0.99, 0.95 + (0.05 * (z - q[18])) / Math.max(1e-6, q[18] - q[17]));
  for (let i = 0; i < 18; i++) if (z <= q[i + 1]) return 0.05 * (i + 1) + (0.05 * (z - q[i])) / Math.max(1e-6, q[i + 1] - q[i]);
  return 0.95;
}
/** His chance of reaching `mark` (a whole figure: 50+ yards = more than 49.5) off a yards read { proj, sd }. */
export function chanceAtMark(y, mark, market, resid = RESID) {
  const q = resid[market];
  if (y?.proj == null || !(y.sd > 0) || !q) return null;
  return r3(1 - residCdf(q, (mark - 0.5 - y.proj) / y.sd));
}
/**
 * The big games (Vincent, 2026-11-01: "how can I find the super matchups that result in the big wins … 150 rushing yards",
 * then "find out what the best cocktail is … by looking for patterns in the box scores of players that reached these";
 * docs/audits/2026-11-01-nfl-big-games.md, tools/audit/nfl_big.py): his chance of 100+ / 150+ rushing or receiving yards and
 * 300+ / 350+ passing = σ(a + b · logit(the board's chance at the mark) + the one context that held up on both checks):
 * rushing his team's points implied by the line (the favourite expected to score runs the ball), receiving his share of
 * the team's targets over his last five (the board's rate reads yards; the share says who the ball goes to), passing the
 * game's total (shootouts). Fitted on 2024 (weeks 6–18), 2025 (4–18) and 2026 (1–7) after checking each on the season after
 * the fit; the opponent's defense table and his own past big games were tried and added nothing.
 */
export const BIG = {
  rush_yds: { pos: ['RB', 'QB'], min: 15, marks: { 100: { a: -1.4451, b: 0.8667, w: { points: 0.046 } }, 150: { a: -2.0436, b: 1.1422, w: { points: 0.0712 } } } },
  rec_yds: { pos: ['WR', 'TE', 'RB'], min: 15, marks: { 100: { a: -3.3473, b: 0.4203, w: { tgtShare: 8.9235 } }, 150: { a: -5.8955, b: 0.415, w: { tgtShare: 12.9588 } } } },
  // Passing reads the ladder's own chance (a 0, b 1): the passing read carries the total already, and on 2026's weeks 1–8
  // a refit on top of it (logit + total) scored the same Brier as the chance alone (300+ 0.1349 / 0.1349, 350+ 0.0558 / 0.0560).
  pass_yds: { pos: ['QB'], min: 100, marks: { 300: { a: 0, b: 1, w: {} }, 350: { a: 0, b: 1, w: {} } } },
};

/**
 * The passing read (Vincent, 2026-11-02, after week 8: "we need to work on the passing yards … our predictions are not even
 * close to the actual"; docs/audits/2026-11-02-nfl-passing.md). The board's generic read averaged every game in a
 * quarterback's log — the games he sat as the backup, a two-throw relief, an early exit — so a starter read 15–18 yards
 * under what starters throw (2025: 206 said, 224 thrown; 2026: 216 / 230) and missed by more than the league's average
 * would (64.6 against 59.4 a start on 2026's weeks 1–8). The read for a quarterback:
 *   own   = his passing yards a start over his last `starts` games of `minAtt` attempts or more (any season, playoffs in),
 *           pulled toward `league` at n / (n + K);
 *   total = the book's game total over `totalFill`; fav = his team's implied points over half the total (the favourite's
 *           half spread, + for the favourite); def = the opponent's passing yards allowed to quarterbacks a game over the
 *           league's (PropFinder's season table, at gp / (gp + defK), from `defMin` games, last season's table never);
 *   proj  = c + own · b.own + total · b.total + fav · b.fav + def · b.def, the spread flat at `sd` (his own game-to-game
 *           spread read no better: log loss 0.5200 against 0.5121 at the rungs).
 * Fitted by least squares on 2025's weeks 4–18 (430 starts, att ≥ 15), checked unchanged on 2026's weeks 1–8 (233): the
 * miss 55.8 (64.6 as it was), the strong / lean / thin rungs said 65 / 53 / 38% and landed 67 / 51 / 42%. The line and the
 * defense are small on their own (−1.3 and −0.4 yards on the check, both inside the noise of one season, both the same way
 * on 2025); the starts are the fix (−7.2, 95% interval −12.0 to −2.4).
 */
export const PASS = {
  starts: 17, minAtt: 10, league: 225, K: 6, totalFill: 44.5, defK: 8, defMin: 3, sd: 70,
  b: { c: 131.44, own: 0.4064, total: 3.9336, fav: 3.6077, def: 0.4828 },
};
/**
 * A quarterback's rushing read (2026-11-02, with the passing read; docs/audits/2026-11-02-nfl-rushing.md): his rushing yards a
 * start over the same last 17 starts, pulled toward `league` at n / (n + K) — fitted on every 2025 start (10+ attempts; a
 * first fit on the rushing list alone, the board's 10+, chose 15 / 10 and read worse on every start than the board). On
 * 2026's weeks 1–7: every start 11.46 → 11.16 (the gain's 95% interval −1.0 to +0.4), the listed ones 14.39 → 13.35 (−2.1 to
 * 0.0); the rungs land closer (strong said 66% landed 65%, the board's 67 → 59; log loss 0.3823 → 0.3672, 2025 0.4627 →
 * 0.4468). The line and the defense added nothing. The spread stays the ladder's (his own), the curve RESID.rush_yds.
 */
export const QB_RUSH = { starts: 17, minAtt: 10, league: 8, K: 3 };
export function qbRushRead(logs, { before = null } = {}, P = QB_RUSH) {
  const day = before ? String(before).slice(0, 10) : null;
  const newest = [...(logs || [])].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const ys = [];
  for (const g of newest) {
    if (day && g.date && String(g.date).slice(0, 10) >= day) continue;
    if ((Number(g.passAtt) || 0) >= P.minAtt) ys.push(Number(g.rushYds) || 0);
    if (ys.length >= P.starts) break;
  }
  if (!ys.length) return null;
  const avg = ys.reduce((a, b) => a + b, 0) / ys.length;
  return { proj: r1((ys.length * avg + P.K * P.league) / (ys.length + P.K)), n: ys.length, avg: r1(avg) };
}
/** The passing read in words, for the hovers: "His last 17 starts: 298 a start (279 pulled toward the league) · total 45.5 · …". */
export function passText(pass) {
  if (!pass) return '';
  const parts = [`His last ${pass.n} start${pass.n === 1 ? '' : 's'}: ${Math.round(pass.avg)} yards a start (${Math.round(pass.own)} pulled toward the league's ${PASS.league})`];
  parts.push(pass.total != null ? `game total ${pass.total}` : 'no line yet (the league\'s usual total)');
  // `fav` is half the spread at one decimal (2.5 → 1.3, −1.2): doubled and snapped back to the half point the line is in.
  if (pass.fav) parts.push(`${pass.fav > 0 ? 'favourite' : 'underdog'} by ${Math.round(Math.abs(pass.fav) * 4) / 2}`);
  if (pass.allowed != null && pass.league != null) parts.push(`the defense allows ${Math.round(pass.allowed)} to quarterbacks (league ${Math.round(pass.league)}${pass.def ? '' : ', too few games to count'})`);
  return parts.join(' · ');
}
/**
 * A quarterback's passing read tonight, or null when his log holds no start (a backup who never started keeps the board's
 * read). `logs` his PropFinder rows (newest first), `before` the game's date (rows on or after it are left out), `odds`
 * the game's line as ESPN carries it, `cell` / `league` / `gp` / `held` PropFinder's QB passing-yards cell for the opponent.
 */
export function passRead(logs, { before = null, odds = null, team = null, cell = null, league = null, gp = null, held = false } = {}, P = PASS) {
  const day = before ? String(before).slice(0, 10) : null;
  const starts = [];
  const newest = [...(logs || [])].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  for (const g of newest) {
    if (day && g.date && String(g.date).slice(0, 10) >= day) continue;
    if ((Number(g.passAtt) || 0) >= P.minAtt) starts.push(Number(g.passYds) || 0);
    if (starts.length >= P.starts) break;
  }
  if (!starts.length) return null;
  const n = starts.length;
  const avg = starts.reduce((a, b) => a + b, 0) / n;
  const own = (n * avg + P.K * P.league) / (n + P.K);
  const lineTotal = Number(odds?.total) > 0 ? Number(odds.total) : null;
  const total = lineTotal ?? P.totalFill;
  // His team's implied points over half the total: half the spread, + for the favourite (impliedPoints, unrounded).
  const sp = lineTotal != null ? spreadOf(odds?.spread) : null;
  const fav = sp?.team && team ? (sp.team === team ? 1 : -1) * (sp.pts / 2) : 0;
  const allowed = cell?.value ?? null;
  const def = !held && allowed != null && league > 0 && gp >= P.defMin ? (allowed - league) * (gp / (gp + P.defK)) : 0;
  const base = P.b.c + P.b.own * own + P.b.total * (total - P.totalFill) + P.b.fav * fav;
  const proj = Math.max(0, base + P.b.def * def);
  return {
    proj: r1(proj), sd: P.sd, own: r1(own), avg: r1(avg), n, total: lineTotal, fav: r1(fav), def: r1(def), allowed, league: league ?? null, gp: gp ?? null,
    // The defense as a factor on the read without it, for the matchup cell ("×1.04").
    matchup: base > 0 ? r3(proj / base) : null,
  };
}
/** A game counts toward a receiver's target share when the pull holds 20+ targets of his side's (a team throws 30–40). */
export const SIDE_TGT_MIN = 20;
/** The context a model reads when the game has none (no line yet): the league's usual. */
export const BIG_FILL = { points: 22, total: 44.5, tgtShare: 0 };
/** His chance of the big mark tonight (null without a read or under the market's projection floor). */
export function bigChance(y, market, mark, ctx = {}) {
  const spec = BIG[market]?.marks?.[mark];
  if (!spec || y?.proj == null || (y.unshrunk ?? y.proj) < BIG[market].min) return null;
  // The models were fitted on the projection before the shrink (YARDS_SHRINK) and its curve: read them on those.
  const base = y.unshrunk != null ? { ...y, proj: y.unshrunk } : y;
  const p0 = chanceAtMark(base, mark, market, y.unshrunk != null ? { ...RESID, ...RESID_UNSHRUNK } : RESID);
  if (p0 == null) return null;
  const q = Math.min(1 - 1e-4, Math.max(1e-4, p0));
  let z = spec.a + spec.b * Math.log(q / (1 - q));
  for (const [k, w] of Object.entries(spec.w)) z += w * (ctx[k] ?? BIG_FILL[k]);
  return r3(1 / (1 + Math.exp(-z)));
}

/**
 * The outliers (Vincent, 2026-11-08: "Build the same outlier functionality for NFL"; the NBA's, lib/nba/big.js NBA_OUTLIERS;
 * docs/audits/2026-11-08-nfl-outliers.md, tools/audit/nfl_outliers.py on nfl-audit.mjs --yards): his chance of double his
 * projection and at least `add` over it this week. The board's chance there (chanceAtMark on his own spread) is right by the
 * size of the projection (receivers projected 80+ said 3.9%, landed 3.7%; 35–45 said 13.5%, landed 17%) and too sure of
 * each player's own spread: the week's top ten by it said 21% and landed 13% (2025, receiving; 10% for everyone). Read half
 * on his own spread and half on the spread typical of his projection (`typical`: c · projection^e, fitted on 2025), the top
 * ten said 16.7% and landed 16.0% over 2025's weeks 4–18, 16.1% / 21.3% over 2026's weeks 1–9; rushing 15.0 / 12.7% and
 * 14.4 / 20.0%, receptions 10.2 / 8.0% and 9.5 / 7.9%. A flat fit on the chance alone (σ(a + b · logit)) put a star's 209+ at
 * 8% and was dropped; his position and the projection's size beside it added nothing on the check. Passing has none
 * (double a quarterback's projection never lands; the big games read 300+ / 350+).
 */
export const NFL_OUTLIERS = {
  rec_yds: { label: 'Receiving', add: 40, min: 15, pos: ['WR', 'TE', 'RB'], typical: { c: 3.7, e: 0.548 } },
  rush_yds: { label: 'Rushing', add: 40, min: 15, pos: ['RB', 'QB'], typical: { c: 2.8, e: 0.604 } },
  receptions: { label: 'Receptions', add: 3, min: 1.5, pos: ['WR', 'TE', 'RB'], typical: { c: 0.958, e: 0.494 } },
};
/** An outlier chance under this is no candidate on the list. */
export const NFL_OUTLIER_LIST_MIN = 0.05;
/** The outlier mark: double his projection and `add` over it, a whole figure (35 receiving yards → 75+). */
export function nflOutlierMark(proj, market) {
  const spec = NFL_OUTLIERS[market];
  if (!spec || proj == null) return null;
  return Math.max(Math.ceil(2 * proj - 1e-9), Math.ceil(proj + spec.add - 1e-9), 1);
}
/** His chance of the outlier: { mark, p, raw (his own spread's), typical (the projection's usual spread's) }; null under the floor. */
export function nflOutlierChance(y, market, resid = RESID) {
  const spec = NFL_OUTLIERS[market];
  if (!spec || y?.proj == null || y.proj < spec.min || !(y.sd > 0)) return null;
  const mark = nflOutlierMark(y.proj, market);
  const raw = chanceAtMark(y, mark, market, resid);
  const typical = chanceAtMark({ proj: y.proj, sd: spec.typical.c * y.proj ** spec.typical.e }, mark, market, resid);
  if (raw == null || typical == null) return null;
  return { mark, raw, typical, p: r3((raw + typical) / 2) };
}

/** { strong, lean, thin } = { mark, p } | null for a yards read; the round marks are the market's step. */
export function ladderTiers(y, market, resid = RESID) {
  if (y?.proj == null || !(y.sd > 0)) return { strong: null, lean: null, thin: null };
  const step = (market === 'rec_yds' || market === 'rush_yds') && y.proj < SMALL_YDS ? 5 : LADDER_STEP[market] || 10;
  const marks = [];
  for (let m = step; m <= y.proj + 3 * y.sd; m += step) marks.push({ mark: m, p: chanceAtMark(y, m, market, resid) });
  const out = {}; const used = new Set();
  for (const [tier, at] of LADDER_TIERS) {
    const best = marks.filter((x) => x.p >= at).pop() || null;
    out[tier] = best && !used.has(best.mark) ? best : null;
    if (best) used.add(best.mark);
  }
  return out;
}
/** An American price's implied chance (the book's margin in it). */
export const impliedOf = (odds) => (odds == null || !Number.isFinite(Number(odds)) || Number(odds) === 0 ? null : Number(odds) > 0 ? r3(100 / (Number(odds) + 100)) : r3(-Number(odds) / (-Number(odds) + 100)));
/**
 * The book's price at a line of his ladder (the board's `ladders[market]`: PropFinder's lines across the books, the best over
 * price at each with the count of books listing it, `noVig` where a book prices both sides): { line, odds, books, implied,
 * noVig }; null where no sportsbook prices that line (a DFS multiplier is no price). Vincent, 2026-12-06: "add the odds for nfl".
 */
export function priceAt(ladder, line) {
  const r = (ladder || []).find((x) => x.line === line && x.odds != null && !x.dfs);
  return r ? { line: r.line, odds: r.odds, books: r.books || null, implied: impliedOf(r.odds), noVig: r.noVig ?? null } : null;
}
/** The best price on a touchdown market (his `plays`: the yes side, the book that pays most): { odds, book, implied }; null without one. */
export function tdPriceOf(plays, market) {
  const x = (plays || []).find((y) => y.market === market && (y.side === 'yes' || y.side === 'over') && y.odds != null);
  return x ? { odds: x.odds, book: x.book || null, implied: impliedOf(x.odds) } : null;
}
/** The book's implied points' share in the team's touchdowns tonight (the rest its own rate through the defense; 0.5 before). */
export const LINE_WEIGHT = 0.25;
/** The touchdown chance recalibrated to what the same stated chance landed: σ(a + b · logit(p)); identity by default. */
// Fitted on 2025 (the stated chance ran high at the top, low at the bottom): 45%+ said 54%, landed 45% before.
export const TD_CAL = { a: -0.1671, b: 0.8573 };
const logit = (p) => Math.log(p / (1 - p));
/**
 * The touchdown engine (2026-11-03, the two-engine spec's Engine 2; docs/audits/2026-11-03-nfl-engines.md): the board's chance
 * (after TD_CAL) read again with his red-zone looks — carries and targets inside the 20, a game over his last five games
 * with a touch (PropFinder's `rzAtt` + `rzTgt`) — and his team's implied points: σ(c + b · logit(p) + rz · looks + implied ·
 * (points − 22)), fitted on 2025's weeks 4–18. On 2026's weeks 1–7: Brier 0.1841 → 0.1807 (−0.0034, 95% interval −0.0053 to
 * −0.0015), each week's six likeliest scored 27 of 42 (23 of 42 before); a player in the week's top tenth by red-zone share
 * the board left off its six scored 44.8% against the 37.0% it gave him, and 34 of them make the six now (26 before),
 * 70.6% of whom scored. The red-zone share alone × the implied total (the spec as written) read no better than the board.
 */
export const TD_ENGINE = { c: -0.2844, b: 0.8527, rz: 0.117, implied: 0.0449, points: 22 };
export const tdEngine = (p, rzLooks, points, E = TD_ENGINE) => {
  if (p == null || !E) return p;
  const q = Math.min(0.999, Math.max(0.001, p));
  return 1 / (1 + Math.exp(-(E.c + E.b * Math.log(q / (1 - q)) + E.rz * (rzLooks || 0) + E.implied * ((points ?? E.points) - E.points))));
};
/** His red-zone looks a game (carries + targets inside the 20) over his last five games with a touch before `before`. */
export function rzLooksOf(logs, before = null) {
  const day = before ? String(before).slice(0, 10) : null;
  const xs = [...(logs || [])].filter((g) => !day || !g.date || String(g.date).slice(0, 10) < day)
    .filter((g) => (Number(g.rushAtt) || 0) + (Number(g.tgt) || 0) + (Number(g.rec) || 0) > 0)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 5);
  return xs.length ? xs.reduce((a, g) => a + (Number(g.rzAtt) || 0) + (Number(g.rzTgt) || 0), 0) / xs.length : 0;
}
export const tdCalibrated = (p, cal = TD_CAL) => (p == null || !cal || (cal.a === 0 && cal.b === 1) ? p : 1 / (1 + Math.exp(-(cal.a + cal.b * logit(Math.min(0.999, Math.max(0.001, p)))))));
/**
 * PropFinder's matchup pages feed the numbers (lib/nfl/matchups.js; Vincent, 2026-11-08: "we need them to feed our numbers",
 * then "into the projection, hand-set"): the factor on every yards projection and on the expected touchdowns, capped ±12%.
 * Not fitted — the backtests gave the pages no weight (docs/audits/2026-11-08-nfl-matchup-pages.md). false = the tested read.
 */
export const MATCHUP_PAGES = true;
/** The receivers named on a quarterback's passing read (`to`), the largest parts first. */
export const PASS_TO = 5;
/** Every constant `nflProjections` reads; the audit (tools/audit/nfl-audit.mjs) passes others as `params`. */
/** The share of a game's touchdowns no listed player scores (defense, returns): the first touchdown's denominator. */
export const FIRST_OTHER = 0.06;
export const PARAMS = { TD_PER_POINT, H1_SHARE, RATE_K, RATE_WEIGHTS, TEAM_CLAMP, POS_CLAMP, SCRIPT, RANGE, LINE_WEIGHT, TD_CAL, FIRST_OTHER, RESID, YARDS_SHRINK, TD_ENGINE, TGT_SHARE, RESID_POS, RANGE_POS, MATCHUP_PAGES, MODEL: null, MODEL_FEATURES: false, ROLE_BACK: null, FORECAST_V2: null };

/**
 * The projections for a built board.
 *   board: lib/picks/board.js buildBoard's output (games with `sides`, `odds`)
 *   pf: the slate's PropFinder file ({ data: { players, defense } }), results: the stored box scores by game id
 *   helpers: { logAverages, actualFor, statOf } from the NFL binding (board.js stays out of this file: it reaches the store)
 * → { rows (by id), games: [{ …, teams: { ABBR: { teamTd, defense } }, lists }], lists: { td, receiving, rushing }, perTouch,
 *     sheetDirection, constants }
 */
export function nflProjections(board, { pf = null, results = {}, season, sheetDefense = null, helpers, params = null, sidePlayers = null }) {
  const P = { ...PARAMS, ...(params || {}) };
  const { logAverages, actualFor, statOf } = helpers;
  const slateWeek = board?.week;
  const players = pf?.data?.players || [];
  const defense = pf?.data?.defense || null;
  // PropFinder's cheat-sheet pages, digested (lib/nfl/matchups.js digestPages; the store attaches it as `matchups`).
  const digest = pf?.matchups || null;
  const byKey = new Map();
  for (const p of players) { const list = byKey.get(p.key) || []; list.push(p); byKey.set(p.key, list); }
  const pfpOf = (key, team) => { const list = byKey.get(key) || []; return list.find((p) => p.team === team) || list[0] || null; };
  const thisSeason = (g) => g.season === season && (g.type === 'REG' || !g.type);
  // Each side's targets a game across the pull, for a receiver's share of them: keyed by the game and the opponent the side
  // faced, so a player's games with his former team count among that team's targets (keyed by his team now, a traded
  // receiver read as 80% of his new team's targets in the games he played elsewhere). Summed over the pull before the roster
  // filter (`sidePlayers`, lib/nfl/picks.js makeBuild): a teammate since put on IR or off the roster had his targets in those
  // games, and the fit (tools/audit/nfl_big.py) and the replays count them.
  const sideTgt = new Map();
  for (const p of sidePlayers || players) for (const g of p.games || []) if (g.gameId && g.opp) { const k = `${g.gameId}|${g.opp}`; sideTgt.set(k, (sideTgt.get(k) || 0) + (Number(g.tgt) || 0)); }
  const tgtShareOf = (pfp) => {
    const xs = [];
    for (const g of pfp?.games || []) {
      if (!g.gameId || !g.opp) continue;
      const tot = sideTgt.get(`${g.gameId}|${g.opp}`);
      // A side whose targets the pull does not cover (its other receivers since gone from every roster) is no share.
      if (tot >= SIDE_TGT_MIN) xs.push((Number(g.tgt) || 0) / tot);
      if (xs.length === 5) break;
    }
    return xs.length ? r3(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  };

  // Touchdowns per touch by position across the pull's skill players this season: the volume prior behind every rate.
  const perTouch = {};
  for (const pos of SKILL) {
    let td = 0; let touches = 0;
    for (const p of players) {
      if (p.pos !== pos) continue;
      for (const g of p.games || []) if (thisSeason(g)) { td += Number(g.td) || 0; touches += (Number(g.rushAtt) || 0) + (pos === 'QB' ? 0 : Number(g.tgt) || 0); }
    }
    perTouch[pos] = touches >= 50 ? r3(td / touches) : null;
  }

  const leagueTd = defense?.leagueFor?.td ?? null;
  const teamTdOf = (g, team, opp) => {
    const own = defense?.totals?.[team]?.for?.td ?? null;
    const oppAgainst = defense?.totals?.[opp]?.against?.td ?? null;
    const fromTable = own != null ? r2(own * (envFactor(oppAgainst, leagueTd) ?? 1)) : null;
    const pts = impliedPoints(g.odds, team);
    const fromLine = pts != null ? r2(pts * P.TD_PER_POINT) : null;
    const tonight = fromTable != null && fromLine != null ? r2((1 - P.LINE_WEIGHT) * fromTable + P.LINE_WEIGHT * fromLine) : fromTable ?? fromLine;
    const factor = own > 0 && tonight != null ? r3(clamp(tonight / own, P.TEAM_CLAMP)) : 1;
    return { tonight, own, oppAgainst, fromTable, fromLine, points: pts, factor, from: fromTable != null && fromLine != null ? 'both' : fromTable != null ? 'propfinder' : fromLine != null ? 'line' : null };
  };

  const games = [];
  const all = [];
  for (const g of board?.games || []) {
    const result = results?.[g.id] || null;
    const teams = {};
    for (const team of [g.away, g.home]) {
      const side = g.sides?.[team];
      if (!side) continue;
      const opp = side.opp;
      const teamTd = teamTdOf(g, team, opp);
      const script = scriptOf(g.odds, team, teamTd.own, P);
      const allowed = side.allowed || null;
      // The opponent's touchdowns allowed in all as a factor: what posShift divides by.
      const allFactor = envFactor(teamTd.oppAgainst, leagueTd);
      const rows = [];
      // His teammates' positions by name (the out ones too), so the role word reads only an absence at his own spot.
      const posBy = new Map();
      for (const x of [...(side.players || []), ...(side.out || [])]) if (x?.pos && (x.player || x.name)) posBy.set(normPlayer(x.player || x.name), x.pos);
      const posOf = (name) => posBy.get(normPlayer(name)) || null;
      // The side's out players who were regulars: a touch in 3 of the player's own last five games (their dates).
      const outLogs = (side.out || []).map((o) => ({ name: o.name || o.player, games: pfpOf(o.key, team)?.games || [] })).filter((o) => o.name && o.games.length);
      const touched = (g) => (Number(g.rushAtt) || 0) + (Number(g.tgt) || 0) + (Number(g.passAtt) || 0) > 0;
      const regularsOutFor = (logs) => {
        const dates = new Set([...(logs || [])].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 5).map((g) => g.date));
        return outLogs.filter((o) => o.games.filter((g) => dates.has(g.date) && touched(g)).length >= 3).map((o) => o.name);
      };
      // The backups on ESPN's chart before the rows are built (the same rule markQuarterbacks applies to them after), so a
      // backup's passing yards stay the board's read and only the starter's take the passing read.
      const qbActive = (side.players || []).filter((x) => x.pos === 'QB' && !x.out).map((x) => ({ pos: 'QB', key: x.key, espnId: x.espnId || null, player: x.player }));
      markQuarterbacks(qbActive, pf?.espnDepth?.[team]?.qb || null, qbActive);
      const qbBackups = new Set(qbActive.filter((x) => x.backup).map((x) => x.key));
      // No chart: the quarterback whose latest start (PASS.minAtt attempts) is the most recent is the starter for the read,
      // so a backup with a start somewhere in his log is not projected a starter's yards (the replay without a chart had
      // every such backup read ~200 and throw nothing: a −21-yard bias on 2026's weeks 1–7).
      if (!qbBackups.size && qbActive.length > 1) {
        const day = g.date ? String(g.date).slice(0, 10) : '9999';
        const lastStart = (x) => (pfpOf(x.key, team)?.games || []).filter((r) => (Number(r.passAtt) || 0) >= PASS.minAtt && String(r.date || '') < day).map((r) => String(r.date)).sort().pop() || '';
        const ranked = qbActive.map((x) => [x.key, lastStart(x)]).sort((a, b) => b[1].localeCompare(a[1]));
        for (const [k] of ranked.slice(1)) qbBackups.add(k);
      }
      // His position's other players on the side tonight (the out ones are not on it), for the teammate-back read.
      const matesOf = (sp) => (side.players || []).filter((x) => !x.out && x.pos === sp.pos && x.key !== sp.key).map((x) => ({ name: x.player, games: pfpOf(x.key, team)?.games || [], doubt: x.health === 'DTD', depth: Number(x.depth) || null }));
      const teamFig = P.MODEL || P.MODEL_FEATURES ? teamFigures((side.players || []).filter((x) => !x.out && SKILL.includes(x.pos)).map((x) => ({ pos: x.pos, games: pfpOf(x.key, team)?.games || [], backup: qbBackups.has(x.key) })), g.date) : null;
      for (const sp of side.players || []) {
        if (sp.out || !SKILL.includes(sp.pos)) continue;
        const pfp = pfpOf(sp.key, team);
        const logs = pfp?.games || [];
        if (!logs.length) continue;
        const got = result ? actualFor(result, { key: sp.key, player: sp.player, team }) : undefined;
        const gotOf = (market) => (got === undefined ? undefined : got && got.played !== false ? statOf(got, market) : null);
        // Touchdowns.
        const tdAvg = logAverages(logs, { season, field: 'td' });
        const parts = Object.entries(P.RATE_WEIGHTS).filter(([w]) => tdAvg[w] != null);
        const rate = parts.length ? parts.reduce((s, [w, x]) => s + tdAvg[w] * x, 0) / parts.reduce((s, [, x]) => s + x, 0) : null;
        const n = logs.filter(thisSeason).length;
        const carries = sp.ranges?.rush_att?.exp ?? logAverages(logs, { season, field: 'rushAtt' }).season ?? 0;
        const targets = sp.pos === 'QB' ? 0 : sp.ranges?.targets?.exp ?? logAverages(logs, { season, field: 'tgt' }).season ?? 0;
        const touches = r1((carries || 0) + (targets || 0));
        const prior = perTouch[sp.pos] != null ? perTouch[sp.pos] * touches : null;
        const own = rate == null ? prior : prior == null ? rate : (n * rate + P.RATE_K * prior) / (n + P.RATE_K);
        const cellPos = sp.envPos && allowed?.rows?.[sp.envPos]?.td ? sp.envPos : allowed?.rows?.[sp.pos]?.td ? sp.pos : null;
        const cell = cellPos ? allowed.rows[cellPos].td : null;
        const mf = cell ? matchupOf(cell, allowed?.league?.[cellPos]?.td ?? null, allowed?.count || 32).factor : null;
        const shiftRaw = mf != null ? (allFactor ? mf / allFactor : mf) : null;
        const posShift = shiftRaw != null ? r3(clamp(shiftRaw, P.POS_CLAMP)) : 1;
        const stated = own != null ? own * teamTd.factor * posShift : null;
        // The chance through the touchdown calibration, the expected touchdowns read back off it, the first half's share of them.
        const pBoard = stated != null ? tdCalibrated(1 - Math.exp(-stated), P.TD_CAL) : null;
        // Engine 2: the red-zone looks and the team's implied points on top (TD_ENGINE).
        const rzLooks = sp.pos === 'QB' ? null : rzLooksOf(logs, g.date);
        const tdPoints = impliedPoints(g.odds, team);
        const pEngine = pBoard != null ? r3(sp.pos === 'QB' || !P.TD_ENGINE ? pBoard : tdEngine(pBoard, rzLooks, tdPoints, P.TD_ENGINE)) : null;
        // Yards: the board's tested read of each market first (the learned read's features read them), the rows after.
        const pre = {};
        const share = sp.pos === 'QB' ? null : tgtShareRead(logs, g.date, P.TGT_SHARE?.last);
        for (const market of ['pass_yds', 'rush_yds', 'rec_yds', 'receptions']) {
          const range = sp.ranges?.[market];
          if (range?.exp == null || !(range.exp > 0)) continue;
          const stat = { pass_yds: 'passYds', rush_yds: 'rushYds', rec_yds: 'recYds', receptions: 'rec' }[market];
          const c = sp.envPos ? allowed?.rows?.[sp.envPos]?.[stat] : null;
          const sheet = (sp.plays || []).find((x) => x.market === market && x.onSheet) || null;
          const actual = gotOf(market);
          // Tonight: his skill × the matchup (the board's projection) × the game script, his spread scaled with it.
          // A starting quarterback's passing yards: the passing read (PASS), his starts with the line and the defense; a
          // backup on ESPN's chart, or a quarterback without a start in his log, keeps the board's read.
          const pr = market === 'pass_yds' && sp.pos === 'QB' && !qbBackups.has(sp.key)
            ? passRead(logs, { before: g.date, odds: g.odds, team, cell: allowed?.rows?.QB?.passYds || null, league: allowed?.league?.QB?.passYds ?? null, gp: allowed?.rows?.QB?.gp ?? null, held: !!allowed?.rows?.QB?.held }) : null;
          // A starting quarterback's rushing yards: his starts' rushing, pulled toward the league (QB_RUSH), on his own spread.
          const qr = market === 'rush_yds' && sp.pos === 'QB' && !qbBackups.has(sp.key) ? qbRushRead(logs, { before: g.date }) : null;
          const f = pr || qr ? 1 : scriptFactor(script, market);
          const sd = pr ? pr.sd : sp.ladders?.[market]?.[0]?.sd ?? null;
          const read = pr ? pr.proj : qr ? qr.proj : r1(range.exp * f);
          // A receiver's and a back's yards shrunk toward the middle (YARDS_SHRINK); the unshrunk figure rides along.
          const shrink = !pr && !qr && P.YARDS_SHRINK?.[market] && (market !== 'rush_yds' || sp.pos !== 'QB') ? P.YARDS_SHRINK[market] : null;
          const shrunk = shrink ? r1(Math.max(0, shrink.c + shrink.b * read)) : read;
          // His target share on top (TGT_SHARE: Team Share's number, his last five games), receivers' yards and receptions.
          const sr = shareRead(market, sp.pos, shrunk, share, P.TGT_SHARE);
          const tested = sr ? r1(sr.proj) : shrunk;
          pre[market] = { range, stat, c, sheet, actual, pr, qr, f, sd, read, shrink, shrunk, sr, tested };
        }
        // The learned read (lib/nfl/model.js; `PARAMS.MODEL` the trees, `MODEL_FEATURES` the replay's training file): his
        // features tonight, the trees' answer per market.
        const feats = P.MODEL || P.MODEL_FEATURES ? modelFeatures({
          games: logs, season, pos: sp.pos, date: g.date,
          ctx: {
            home: side.venue ? side.venue === 'H' : team === g.home, points: tdPoints, total: Number(g.odds?.total) > 0 ? Number(g.odds.total) : null,
            depth: Number(String(sp.slot || '').match(/\d+$/)?.[0]) || null,
            board: { rec_yds: pre.rec_yds?.tested ?? null, rush_yds: pre.rush_yds?.tested ?? null, pass_yds: pre.pass_yds?.tested ?? null, receptions: pre.receptions?.tested ?? null, td: pEngine,
              m_rec: pre.rec_yds?.range.matchup ?? null, m_rush: pre.rush_yds?.range.matchup ?? null, m_pass: pre.pass_yds?.pr ? pre.pass_yds.pr.matchup : pre.pass_yds?.range.matchup ?? null },
            team: teamFig,
          },
        }) : null;
        const learned = P.MODEL && feats ? modelRead(P.MODEL, feats, sp.pos) : null;
        // Touchdowns, the model's chance blended in (quarterbacks too: the trees know the position).
        const tdBlend = learned?.td != null && pEngine != null ? modelBlend(P.MODEL, 'td', pEngine, learned.td) : null;
        const legacyP = tdBlend != null ? r3(tdBlend) : pEngine;
        const v2Td = opportunityTd({ legacy: legacyP, logs, date: g.date, pos: sp.pos, backup: qbBackups.has(sp.key),
          carries, targets, prior: perTouch[sp.pos], teamFactor: teamTd.factor * posShift, settings: P.FORECAST_V2 });
        const pBlend = v2Td?.value ?? legacyP;
        // PropFinder's matchup pages on his expected touchdowns (lib/nfl/matchups.js, hand-set: TD Matchups, the red zone).
        const tdPages = pBlend != null && P.MATCHUP_PAGES && digest ? matchupFactor(digest, { market: 'td', pos: sp.pos, id: pfp?.id || null, opp }) : null;
        const lambda = pBlend != null ? r3(-Math.log(1 - Math.min(0.999, pBlend)) * (tdPages?.factor ?? 1)) : null;
        const pTd = lambda != null ? (tdPages ? r3(1 - Math.exp(-lambda)) : pBlend) : null;
        const legacyLambda = legacyP != null ? r3(-Math.log(1-Math.min(.999,legacyP))*(tdPages?.factor ?? 1)) : null;
        const legacyTd = legacyLambda != null ? (tdPages ? r3(1-Math.exp(-legacyLambda)) : legacyP) : null;
        const td = lambda != null && (touches > 0 || rate > 0) ? {
          lambda, p: pTd, p1h: r3(1 - Math.exp(-P.H1_SHARE * lambda)), p2: r3(1 - Math.exp(-lambda) * (1 + lambda)), pFirst: null, ...(v2Td ? { forecastV2: { ...v2Td, legacyFinal: legacyTd, legacyLambda, legacy1h: r3(1-Math.exp(-P.H1_SHARE*legacyLambda)), legacy2: r3(1-Math.exp(-legacyLambda)*(1+legacyLambda)) } } : {}), tier: tdTier(pTd), raw: r3(1 - Math.exp(-stated)),
          board: r3(pBoard), rz: rzLooks != null ? r1(rzLooks) : null, points: tdPoints, pages: tdPages, beforePages: tdPages ? pBlend : null, model: tdBlend != null ? { pred: r3(learned.td), before: pEngine } : null,
          rate: r3(rate), l5: tdAvg.l5, season: tdAvg.season, n, touches, carries: r1(carries), targets: r1(targets), prior: r3(prior), own: r3(own),
          teamFactor: teamTd.factor, posShift, shiftRaw: r3(shiftRaw), spot: cell ? { pos: cellPos, rank: cell.rankBlend ?? cell.rank ?? null, value: cell.value ?? null, count: allowed?.count || null } : null,
          actual: gotOf('anytime_td'), actual1h: gotOf('h1_anytime_td'), actualFirst: gotOf('first_td'),
          // The best price on each (anytime, 1st half, first touchdown, 2+), keyed as the chances are.
          prices: { p: tdPriceOf(sp.plays, 'anytime_td'), p1h: tdPriceOf(sp.plays, 'h1_anytime_td'), pFirst: tdPriceOf(sp.plays, 'first_td'), p2: tdPriceOf(sp.plays, 'two_td') },
        } : null;
        const yards = {};
        for (const market of Object.keys(pre)) {
          const { range, stat, c, sheet, actual, pr, qr, f, sd, read, shrink, shrunk, sr, tested: board } = pre[market];
          // The learned read blended into the tested one.
          const mb = learned?.[market] != null ? modelBlend(P.MODEL, market, board, learned[market]) : null;
          const blended = mb != null ? r1(Math.max(0, mb)) : board;
          // A teammate at his position back tonight after missing his recent games (lib/nfl/returns.js, `PARAMS.ROLE_BACK`): his
          // figure toward what he did in the games they shared, down only.
          const back = P.ROLE_BACK ? backFactor({ logs, mates: matesOf(sp), market, pos: sp.pos, depth: Number(sp.depth) || null, season, date: g.date, B: P.ROLE_BACK }) : null;
          const legacyTested = back ? r1(blended * back.factor) : blended;
          const volumeMarket = {rec_yds:'targets',rush_yds:'rush_att',pass_yds:'pass_att'}[market];
          const v2Yards = opportunityYards({legacy:legacyTested, market, logs, date:g.date, pos:sp.pos, backup:qbBackups.has(sp.key),
            volume: sp.ranges?.[volumeMarket]?.exp, roleFactor:(back?.factor ?? 1)*f, settings:P.FORECAST_V2});
          const tested = v2Yards?.value ?? legacyTested;
          // PropFinder's matchup pages on top (lib/nfl/matchups.js; Vincent, 2026-11-08: "we need them to feed our numbers"):
          // hand-set factors, capped ±12%; `beforePages` is the tested read without them.
          const pages = P.MATCHUP_PAGES && digest ? matchupFactor(digest, { market, pos: sp.pos, id: pfp?.id || null, opp, ...(activeForecast(P.FORECAST_V2,g.date) ? {team, date:g.date, season, week:slateWeek} : {}) }) : null;
          const proj = pages ? r1(tested * pages.factor) : tested;
          const legacyPages = v2Yards && digest && P.MATCHUP_PAGES ? matchupFactor(digest, { market, pos: sp.pos, id: pfp?.id || null, opp }) : pages;
          const sdRaw = sd;
          const spread = sd != null ? sd * f : null;
          const dec = market === 'receptions' ? 1 : 0;
          const round = (v) => (dec ? r1(v) : Math.round(v));
          // His position's curve where it lands unlike the pool (RESID_POS: a back's receiving, a back's and a quarterback's rushing).
          const [zLo, zHi] = P.RANGE_POS?.[market]?.[sp.pos] || P.RANGE[market] || [RANGE_Z, RANGE_Z];
          const floor = spread != null ? round(Math.max(0, proj - zLo * spread)) : null;
          const ceiling = spread != null ? round(proj + zHi * spread) : null;
          const tiers = ladderTiers({ proj, sd: spread }, market, residFor(market, sp.pos, P.RESID, P.RESID_POS));
          // The book's price at each tier's mark (its line, mark − 0.5, on his ladder).
          for (const t of Object.values(tiers)) if (t) t.book = priceAt(sp.ladders?.[market], t.mark - 0.5);
          yards[market] = {
            proj, floor, ceiling, tiers,
            ...(v2Yards ? { forecastV2: { ...v2Yards, legacyFinal: legacyPages ? r1(legacyTested*legacyPages.factor) : legacyTested } } : {}),
            hits: actual == null ? null : Object.fromEntries(Object.entries(tiers).filter(([, t]) => t).map(([k, t]) => [k, actual >= t.mark])), sd: sdRaw != null ? r2(sdRaw * f) : null, exp: range.exp, script: f, rate: range.rate ?? null, matchup: pr ? pr.matchup : range.matchup ?? null, matchupFrom: pr ? (pr.def ? 'propfinder' : null) : range.matchupFrom?.from || null,
            qbRush: qr ? { n: qr.n, avg: qr.avg } : null, unshrunk: shrink ? read : null,
            // The board's read before the target share, and the share it read (TGT_SHARE), for the hovers.
            board: sr ? shrunk : null, tgtShare: sr ? sr.share : null,
            pages, beforePages: pages ? tested : null, back: back ? { ...back, before: blended } : null, model: mb != null ? { pred: r1(learned[market]), before: board } : null,
            pass: pr ? { own: pr.own, avg: pr.avg, n: pr.n, total: pr.total, fav: pr.fav, def: pr.def, allowed: pr.allowed, league: pr.league, gp: pr.gp } : null,
            line: range.line ?? null, odds: range.line != null ? range.odds ?? null : null, sheetLine: sheet?.line ?? null, actual,
            grade: actual == null || floor == null ? null : actual < floor ? 'under' : actual > ceiling ? 'over' : 'inside',
            spot: c ? { pos: sp.envPos, rank: c.rankBlend ?? c.rank ?? null, value: c.value ?? null, count: allowed?.count || null } : null,
          };
        }
        if (!td && !Object.keys(yards).length) continue;
        // The big games: his chance of 100+ / 150+ (300+ / 350+ passing) with the context each model reads.
        const ctx = { points: impliedPoints(g.odds, team), total: Number(g.odds?.total) > 0 ? Number(g.odds.total) : null, tgtShare: tgtShareOf(pfp) };
        const big = {};
        for (const [market, spec] of Object.entries(BIG)) {
          const y = yards[market];
          if (!y || !spec.pos.includes(sp.pos)) continue;
          const marks = Object.keys(spec.marks).map(Number);
          const bigY = y.forecastV2 && y.unshrunk != null ? { ...y, unshrunk: Math.max(0,y.unshrunk+y.proj-y.forecastV2.legacyFinal) } : y;
          const ps = Object.fromEntries(marks.map((mk) => [mk, bigChance(bigY, market, mk, ctx)]));
          if (ps[marks[0]] == null) continue;
          big[market] = { marks, p: ps, proj: y.proj, ctx: { points: ctx.points, total: ctx.total, tgtShare: ctx.tgtShare }, actual: y.actual ?? null, hits: y.actual == null ? null : Object.fromEntries(marks.map((mk) => [mk, y.actual >= mk])) };
        }
        // The outliers: double his projection (NFL_OUTLIERS), with his floor and ceiling, the book's price at the mark when its
        // ladder has the line, and his games at the mark this season, then last season's to make 17.
        const outliers = {};
        const reg = logs.filter((x) => (x.type || 'REG') === 'REG');
        for (const [market, spec] of Object.entries(NFL_OUTLIERS)) {
          const y = yards[market];
          if (!y || !spec.pos.includes(sp.pos)) continue;
          const c = nflOutlierChance({ proj: y.proj, sd: y.sd }, market, P.RESID);
          if (!c) continue;
          const recordOf = (list) => { const v = list.map((x) => statOf(x, market)).filter((x) => x != null); return { hits: v.filter((x) => x >= c.mark).length, n: v.length }; };
          const mine = reg.filter((x) => x.season === season).slice(0, 17);
          const before = reg.filter((x) => x.season === season - 1).slice(0, Math.max(0, 17 - mine.length));
          const rung = (sp.ladders?.[market] || []).find((x) => x.line === c.mark - 0.5 && x.odds != null) || null;
          const dec = rung ? (rung.odds > 0 ? rung.odds / 100 + 1 : 100 / Math.abs(rung.odds) + 1) : null;
          outliers[market] = {
            mark: c.mark, p: c.p, raw: c.raw, typical: c.typical, proj: y.proj, floor: y.floor, ceiling: y.ceiling, line: y.line ?? null,
            book: dec ? { line: rung.line, odds: rung.odds, implied: r3(1 / dec), edge: r3(c.p - 1 / dec) } : null,
            record: { season: recordOf(mine), last: recordOf(before) },
            actual: y.actual ?? null, hit: y.actual == null ? null : y.actual >= c.mark,
          };
        }
        const row = {
          id: `${sp.key}|${team}`, player: sp.player, key: sp.key, espnId: sp.espnId || got?.espnId || null, team, opp, venue: side.venue, pos: sp.pos, slot: sp.slot || null, depth: sp.depth || null,
          game: g.id, start: g.date || null, final: !!g.final, health: sp.health || null, injury: sp.injury || null,
          onSheet: (sp.plays || []).some((x) => x.onSheet), role: roleOf(sp, ['rushAtt', 'tgt', 'recYds', 'rushYds'], posOf, regularsOutFor(logs)), td, yards, big, outliers,
          ...(P.MODEL_FEATURES && feats ? { feats } : {}),
        };
        rows.push(row); all.push(row);
      }
      // One quarterback a team: the starter on ESPN's depth chart (the feed's `depth`, read with the injuries); the rest are backups, off the lists.
      markQuarterbacks(rows, pf?.espnDepth?.[team]?.qb || null, (side.players || []).filter((x) => x.pos === 'QB' && !x.out));
      // Where the passing goes (Vincent, 2026-11-15: "if Trevor Lawrence is projected to throw 300 yards, we need to see who
      // within his team gets the lion share of the receiving yards"): each receiving projection as a part of the side's sum
      // (`teamShare`), and the parts on the starter's passing read (`to`). The parts are of the receivers' own sum, not of the
      // quarterback's figure: each projection is the game that man is likeliest to have, and those add up to less than the
      // team's passing (pulling them to it was measured and left out, docs/audits/2026-11-15-nfl-model.md).
      const catchers = rows.filter((r) => r.yards.rec_yds?.proj > 0).sort((a, b) => b.yards.rec_yds.proj - a.yards.rec_yds.proj);
      const recSum = catchers.reduce((sum, r) => sum + r.yards.rec_yds.proj, 0);
      if (recSum > 0) {
        for (const r of catchers) r.yards.rec_yds.teamShare = r3(r.yards.rec_yds.proj / recSum);
        const starter = rows.find((r) => r.pos === 'QB' && !r.backup && r.yards.pass_yds);
        if (starter) starter.yards.pass_yds.to = { sum: r1(recSum), players: catchers.slice(0, PASS_TO).map((r) => ({ id: r.id, player: r.player, pos: r.pos, proj: r.yards.rec_yds.proj, share: r.yards.rec_yds.teamShare })), rest: Math.max(0, catchers.length - PASS_TO) };
      }
      // The defense's weak spots with the players they open up on this side: the cheat sheet's snapshot when the week has one,
      // else PropFinder's table (`pfSpots`, the sheets stopped on 2026-11-04). The pass → the quarterback, the run → the lead
      // back, the outside zones → WR1 / WR2, the middle → the tight end and the slot; PropFinder's slots → the player in it.
      const sheetDef = sheetDefense?.teams?.[opp] || null;
      const pfDef = sheetDef ? null : pfSpots(side.allowed);
      const def = sheetDef || (pfDef?.weak?.length || pfDef?.strong?.length ? pfDef : null);
      const attack = def ? def.weak.slice(0, ATTACK_MAX).map((w) => {
        const recBy = (ok) => rows.filter((r) => r.yards.rec_yds && ok(r)).sort((a, b) => b.yards.rec_yds.proj - a.yards.rec_yds.proj);
        // The row's slot with its number: PropFinder's depth chart is slot letters + depth (WR, 1) → 'WR1'.
        const slotOf = (r) => (r.slot && !/\d$/.test(r.slot) && r.depth ? `${r.slot}${r.depth}` : r.slot || null);
        const outside = (r) => r.pos === 'WR' && (!r.slot || /^WR[12]$/.test(slotOf(r)));
        const middle = (r) => r.pos === 'TE' || slotOf(r) === 'WR3';
        const inSlot = (slot) => (r) => slotOf(r) === slot;
        const list = w.key === 'passYds' ? rows.filter((r) => r.yards.pass_yds && !r.backup).sort((a, b) => b.yards.pass_yds.proj - a.yards.pass_yds.proj).slice(0, 1)
          : w.key === 'rushYds' || w.key === 'rushYpp' ? rows.filter((r) => r.yards.rush_yds && r.pos === 'RB').sort((a, b) => b.yards.rush_yds.proj - a.yards.rush_yds.proj).slice(0, 1)
            : /^recWR\d$/.test(w.key) ? recBy(inSlot(w.key.slice(3))).slice(0, 1)
              : w.key === 'recTE' ? recBy((r) => r.pos === 'TE').slice(0, 1)
                : w.key === 'recRB' ? recBy((r) => r.pos === 'RB').slice(0, 2)
                  : w.key === 'recWR' ? recBy((r) => r.pos === 'WR').slice(0, 2)
                    : /M$/.test(w.key) ? recBy(middle).slice(0, 2)
                      : w.key.startsWith('short') ? recBy((r) => outside(r) || r.pos === 'RB').slice(0, 2) : recBy(outside).slice(0, 2);
        return { ...w, ids: list.map((r) => r.id) };
      }) : [];
      teams[team] = {
        team, opp, venue: side.venue, teamTd, script,
        // The defense it faces: its weak and strong spots as the cheat sheet's snapshot reads them (lib/nfl/snapshot.js), else
        // as PropFinder's table ranks them (`from` says which; no coverage without the sheet).
        defense: def ? { of: opp, weak: def.weak, strong: def.strong, style: def.style || [], coverage: def.coverage || null, printed: def.printed || null, attack, from: sheetDef ? 'sheet' : 'propfinder', ...(pfDef ? { count: pfDef.count } : {}) } : null,
      };
    }
    const mine = all.filter((r) => r.game === g.id);
    // The first touchdown of the game: his expected touchdowns over the game's (the book's total × TD_PER_POINT, the
    // defenses' and the return units' FIRST_OTHER on top; the listed players' own sum without a total), × the chance the
    // game has one. The listed players' sum runs high: it counts every backup with a log, and they do not all play.
    const sumLambda = mine.reduce((s, r) => s + (r.backup ? 0 : r.td?.lambda || 0), 0);
    const total = Number(g.odds?.total);
    const gameLambda = (total > 0 ? total * P.TD_PER_POINT : sumLambda) / (1 - P.FIRST_OTHER);
    if (activeForecast(P.FORECAST_V2,g.date)) {
      const legacySum = mine.reduce((s,r)=>s+(r.backup?0:r.td?.forecastV2?.legacyLambda??r.td?.lambda??0),0);
      const legacyHazard = (total>0?total*P.TD_PER_POINT:legacySum)/(1-P.FIRST_OTHER);
      for(const r of mine) if(r.td&&legacyHazard>0) {
        const oldLambda=r.td.forecastV2?.legacyLambda??r.td.lambda;
        const legacyFirst=r3(oldLambda/legacyHazard*(1-Math.exp(-legacyHazard)));
        r.td.legacyFirst=legacyFirst;
      }
      coherentFirst(mine,gameLambda,P.FIRST_OTHER);
    } else {
      for (const r of mine) if (r.td && gameLambda > 0) r.td.pFirst = r3((r.td.lambda / gameLambda) * (1 - Math.exp(-gameLambda)));
    }
    games.push({ id: g.id, away: g.away, home: g.home, date: g.date || null, final: !!g.final, state: g.state || null, awayScore: g.awayScore ?? null, homeScore: g.homeScore ?? null, odds: g.odds || null, teams, lists: listsOf(mine) });
  }
  const lists = listsOf(all);
  return {
    rows: Object.fromEntries(all.map((r) => [r.id, r])),
    games,
    lists,
    perTouch,
    sheetDirection: sheetDefense?.direction || null,
    // The trees stay off the payload: what they were trained on and each market's weight ride instead.
    constants: { ...P, MODEL: P.MODEL ? { version: P.MODEL.version, trained: P.MODEL.trained, rows: P.MODEL.rows, blend: P.MODEL.blend } : null, TD_TIERS },
  };
}

/** A minimum projection before a player is on the yards lists (a fullback's 4 yards is noise). */
export const LIST_YDS_MIN = 10;
export const LIST_PASS_MIN = 100;
/** A big-game chance under this is no candidate on the Big games tab. */
export const BIG_LIST_MIN = 0.05;
/**
 * The three lists of the Matchups tab and the slate tabs (Vincent, 2026-11-01): touchdowns (every skill player from
 * LIST_TD_MIN, the likeliest first), receiving (receivers, tight ends and backs, the projected yards first) and rushing
 * (backs and quarterbacks, the projected yards first), passing (quarterbacks). { td, receiving, rushing, passing } of row ids.
 */
export function listsOf(all) {
  // A backup quarterback (markQuarterbacks: not the starter on ESPN's depth chart) is on no list; his card stays searchable.
  const rows = all.filter((r) => !r.backup);
  const ids = (list) => list.map((r) => r.id);
  const by = (market) => (a, b) => b.yards[market].proj - a.yards[market].proj || a.player.localeCompare(b.player);
  return {
    td: ids(rows.filter((r) => r.td && r.td.p >= LIST_TD_MIN).sort((a, b) => b.td.p - a.td.p || a.player.localeCompare(b.player))),
    receiving: ids(rows.filter((r) => ['WR', 'TE', 'RB'].includes(r.pos) && r.yards.rec_yds?.proj >= LIST_YDS_MIN).sort(by('rec_yds'))),
    rushing: ids(rows.filter((r) => ['RB', 'QB'].includes(r.pos) && r.yards.rush_yds?.proj >= LIST_YDS_MIN).sort(by('rush_yds'))),
    // Quarterbacks projected LIST_PASS_MIN passing yards and up (a backup's garbage-time 40 is no list).
    passing: ids(rows.filter((r) => r.pos === 'QB' && r.yards.pass_yds?.proj >= LIST_PASS_MIN).sort(by('pass_yds'))),
    // The big games: every read from BIG_LIST_MIN at the first mark, the likeliest first.
    big: Object.fromEntries(Object.keys(BIG).map((market) => {
      const first = (r) => r.big?.[market]?.p?.[r.big[market].marks[0]] ?? 0;
      return [market, ids(rows.filter((r) => first(r) >= BIG_LIST_MIN).sort((a, b) => first(b) - first(a) || a.player.localeCompare(b.player)))];
    })),
    // The outliers: every read from NFL_OUTLIER_LIST_MIN, the likeliest first.
    outliers: Object.fromEntries(Object.keys(NFL_OUTLIERS).map((market) => {
      const p = (r) => r.outliers?.[market]?.p ?? 0;
      return [market, ids(rows.filter((r) => p(r) >= NFL_OUTLIER_LIST_MIN).sort((a, b) => p(b) - p(a) || a.player.localeCompare(b.player)))];
    })),
  };
}
