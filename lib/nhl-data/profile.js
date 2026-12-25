// One player's PropFinder-style profile from the stored skater-game rows:
// per-game history, split averages, hit rates per market and line, and a
// hot / cold read for shots and goals.
import { PERIOD_LINES, PERIOD_SETS, withPeriodShots } from './period-shots-pure';

export const MARKETS = {
  goals: { label: 'Goals', key: 'g', lines: [0.5, 1.5], defaultLine: 0.5 },
  shots: { label: 'Shots on goal', key: 'sog', lines: [1.5, 2.5, 3.5, 4.5, 5.5], defaultLine: 2.5 },
  points: { label: 'Points', key: 'pts', lines: [0.5, 1.5, 2.5], defaultLine: 0.5 },
  assists: { label: 'Assists', key: 'a', lines: [0.5, 1.5], defaultLine: 0.5 },
  blocks: { label: 'Blocked shots', key: 'blk', lines: [0.5, 1.5, 2.5], defaultLine: 0.5 },
  hits: { label: 'Hits', key: 'hits', lines: [0.5, 1.5, 2.5, 3.5], defaultLine: 1.5 },
};
const STAT_KEYS = ['toi', 'g', 'a', 'pts', 'sog', 'icf', 'iff', 'iscf', 'ihdcf', 'hits', 'blk'];
const r2 = (v) => +v.toFixed(2);

function avg(list) {
  const out = { gp: list.length };
  for (const k of STAT_KEYS) out[k] = list.length ? r2(list.reduce((s, x) => s + (Number(x[k]) || 0), 0) / list.length) : 0;
  return out;
}

/** { hits, gp, rate } for a market line over a list of games. */
export function hitRate(list, key, line) {
  const hits = list.filter((g) => (Number(g[key]) || 0) > line).length;
  return { hits, gp: list.length, rate: list.length ? r2(hits / list.length) : null };
}

/**
 * Hot / cold for shots follows the model's recent-form rule (3+/4+/5+ rates over
 * the last games); goals use the goal-in-game rate against the player's own base.
 */
export function formTag(recent, base) {
  const n = recent.length;
  const rate = (fn) => (n ? recent.filter(fn).length / n : 0);
  const s3 = rate((g) => g.sog >= 3);
  const s4 = rate((g) => g.sog >= 4);
  const s5 = rate((g) => g.sog >= 5);
  let shots = 'Neutral';
  if (n >= 4) {
    if (s4 >= 0.5 || s5 >= 0.3 || (s3 >= 0.7 && s4 >= 0.4)) shots = 'Hot';
    else if (s4 < 0.3 && s3 < 0.5) shots = 'Cold';
  }
  const g1 = rate((g) => g.g >= 1);
  const baseG1 = base.length ? base.filter((g) => g.g >= 1).length / base.length : 0;
  let goals = 'Neutral';
  if (n >= 4) {
    if (g1 >= 0.6 || (g1 >= 0.4 && g1 >= baseG1 + 0.15)) goals = 'Hot';
    else if (g1 === 0 || g1 <= Math.max(0, baseG1 - 0.2)) goals = 'Cold';
  }
  return { shots, goals, s3: r2(s3), s4: r2(s4), g1: r2(g1) };
}

/**
 * rows: rowObj() records for one player (any order). opp/venue describe tonight,
 * for the head-to-head and venue splits.
 */
export function playerProfile(rows, { opp = null, venue = null, history = 40 } = {}) {
  const all = [...rows].map((r) => ({ ...r, pts: (Number(r.g) || 0) + (Number(r.a) || 0) })).sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
  const l20 = all.slice(-20);
  const l10 = all.slice(-10);
  const l5 = all.slice(-5);
  const h2h = opp ? all.filter((g) => g.opp === opp) : [];
  // The season split and the home / away splits are the season of his last game alone (the card labels the tile with
  // it); the rows carry last season's regular season too, which only the windows and the opponent split cross. Home and
  // away crossed it until 2026-12-25 (Holmstrom read 60 home and 56 away games in a 37-game season).
  const cur = all.length ? seasonOfDate(all[all.length - 1].date) : null;
  const season = all.filter((g) => seasonOfDate(g.date) === cur);
  const home = season.filter((g) => g.venue === 'H');
  const away = season.filter((g) => g.venue === 'A');
  const tonight = venue === 'H' ? home : venue === 'A' ? away : [];
  const splits = { season, l20, l10, l5, home, away, h2h, tonight };

  const stats = Object.fromEntries(Object.entries(splits).map(([k, list]) => [k, avg(list)]));
  const hits = {};
  for (const [m, def] of Object.entries(MARKETS)) {
    hits[m] = {};
    for (const line of def.lines) {
      hits[m][line] = Object.fromEntries(Object.entries(splits).map(([k, list]) => [k, hitRate(list, def.key, line)]));
    }
  }
  // The same rates for his shots in each set of periods, over the games stored with them.
  const periodHits = {};
  for (const set of PERIOD_SETS) {
    const lists = Object.entries(splits).map(([k, list]) => [k, withPeriodShots(list, set)]);
    periodHits[set] = Object.fromEntries(PERIOD_LINES.map((line) => [line, Object.fromEntries(lists.map(([k, list]) => [k, hitRate(list, 'per', line)]))]));
  }
  const game = (g) => ({ date: g.date, gameId: g.gameId, opp: g.opp, venue: g.venue, pos: g.pos, line: g.line ?? null, result: g.result || null, toi: g.toi, g: g.g, a: g.a, pts: g.pts, sog: g.sog, icf: g.icf, iff: g.iff, iscf: g.iscf, ihdcf: g.ihdcf, hits: g.hits, blk: g.blk, sp1: g.sp1 ?? null, sp2: g.sp2 ?? null, sp3: g.sp3 ?? null });
  return {
    gp: all.length,
    games: all.slice(-history).map(game),
    // Every stored game against tonight's opponent (they can sit beyond the last `history`).
    h2hGames: h2h.slice(-history).map(game),
    stats,
    hits,
    periodHits,
    form: formTag(l5, l20),
    last: all[all.length - 1] || null,
  };
}

// ── Shooting / scoring profile ─────────────────────────────────────────────
// A skater's per-game shots and goals as the model's season inputs read them: this season's
// stored games blended with last season's at n / (n + 18) for shots (and attempts) and
// n / (n + 40) for goals, n / (n + 5) for time on ice (the predictor study's shrinkage, the
// same weights as the PropFinder pull's season workbook). Last season's alone until his first
// game; this season's alone without a 10-game prior. The team page's game log marks the
// skaters whose profile sits beside the card's player (`similarProfile`), so his nights
// against the team can be read next to theirs.
export const PROFILE_PRIOR = { sog: 18, icf: 18, g: 40, toi: 5 };
export const PROFILE_PRIOR_MIN_GAMES = 10;
const PROFILE_KEYS = Object.keys(PROFILE_PRIOR);
// Within this much of the player's own rate counts as the same profile: 15% of his shots per
// game (never under 0.35), 30% of his goals per game (never under 0.08).
export const LIKE_BAND = { sog: { pct: 0.15, min: 0.35 }, g: { pct: 0.3, min: 0.08 } };

/** The season a game date belongs to (NHL seasons run July → June; 2026-10-12 → 2026). */
export function seasonOfDate(date) {
  const y = Number(String(date).slice(0, 4));
  return Number(String(date).slice(5, 7)) >= 7 ? y : y - 1;
}

/**
 * The first of his stored games PropFinder's rows have not counted ({ date, opp, venue }), null when they are level.
 * `pf` is his PropFinder season row ({ season, gp, asOf }): it is pulled on the morning of a slate, so its rates stop
 * before that night's game until the next slate's pull. Only a game on or after the pull's date counts as missing (a
 * games-played count that differs for another reason says nothing).
 */
export function propfinderBehind(rows, pf) {
  if (!pf?.asOf || !(pf.gp > 0)) return null;
  const season = (rows || []).filter((g) => seasonOfDate(g.date) === Number(pf.season)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const g = season[pf.gp];
  return g && g.date >= String(pf.asOf).slice(0, 10) ? { date: g.date, opp: g.opp, venue: g.venue } : null;
}

function rates(list) {
  const out = { gp: list.length };
  for (const k of PROFILE_KEYS) out[k] = list.length ? r2(list.reduce((s, x) => s + (Number(x[k]) || 0), 0) / list.length) : 0;
  return out;
}

/**
 * rows: one skater's stored games (any order, any seasons); season: the season the profile is
 * for. Returns { gp, n, sog, g, icf, toi } (gp = this season's games, n = games behind the
 * read) or null without a game in either season.
 */
export function shootingProfile(rows, season) {
  const cur = rows.filter((r) => seasonOfDate(r.date) === season);
  const prev = rows.filter((r) => seasonOfDate(r.date) === season - 1);
  if (!cur.length && !prev.length) return null;
  if (!cur.length) return { ...rates(prev), gp: 0, n: prev.length };
  const now = rates(cur);
  if (prev.length < PROFILE_PRIOR_MIN_GAMES) return { ...now, n: cur.length };
  const before = rates(prev);
  const out = { gp: cur.length, n: cur.length + prev.length };
  for (const k of PROFILE_KEYS) {
    const w = cur.length / (cur.length + PROFILE_PRIOR[k]);
    out[k] = r2(w * now[k] + (1 - w) * before[k]);
  }
  return out;
}

/** One profile per skater id over rows holding many skaters: { [playerId]: profile }. */
export function shootingProfiles(rows, ids, season) {
  const want = new Set(ids);
  const by = new Map();
  for (const r of rows) {
    if (!want.has(r.playerId)) continue;
    if (!by.has(r.playerId)) by.set(r.playerId, []);
    by.get(r.playerId).push(r);
  }
  const out = {};
  for (const id of want) {
    const p = shootingProfile(by.get(id) || [], season);
    if (p) out[id] = p;
  }
  return out;
}

/** True when b shoots and scores like a: both rates inside LIKE_BAND of a's, and b read off at least 10 games. */
export function similarProfile(a, b) {
  if (!a || !b || b.n < PROFILE_PRIOR_MIN_GAMES) return false;
  return Object.entries(LIKE_BAND).every(([k, band]) => Math.abs((a[k] || 0) - (b[k] || 0)) <= Math.max(band.min, band.pct * (a[k] || 0)));
}
