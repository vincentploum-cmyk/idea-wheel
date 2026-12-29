// The player card's "Exp TOI" (Vincent, 2026-12-07: "we should have an expected toi for that game … based on expected
// powerplays and his line"; 2026-12-21: "It's barely different from avg toi"). Refitted 2026-12-21 on 16,750 skater-games
// of 2026-27 (docs/audits/2026-12-21-nhl-exp-toi.md), each read from the games before it only:
//   his games this season, the recent ones weighing more · his minutes on tonight's line · the line against his last 5
//   · his power-play unit against his usual one · the minutes his missing teammates leave · the line's constant
// plus, on the first unit, the power plays his team should get over its usual × 0.39 (the 2026-11-07 audit).
// Display only: the model keeps its own `projectedToiFromLineup`.
import { projectedToiFromLineup } from '../../components/nhl/model-core';
import { seasonYearOf } from './picks-pure';
import { ppUnitOf } from './pp-units';
import { normName } from './names';
import { listedLine } from './listed-line';

export const EXP_TOI_FIT = {
  recent: 0.702, sameLine: 0.202,
  line: { F1: 1.828, F2: 1.699, F3: 1.528, F4: 0.985, D1: 1.839, D2: 1.609, D3: 0.836 },
  move: { F: 0.386, D: 0.479 },     // minutes a line above his last five games' average line
  short: { F: 0.058, D: 0.112 },    // a minute left open in his position group
  pp: 1.047,                        // from no unit to the first
};
const DECAY = 0.9;            // a game's weight against the next one's
const SAME_PRIOR = 4;         // his season average counts as this many games on the line
const MIN_GAMES = 5;          // the fit starts here; below it the line's mean fills in
const UNIT_WORTH = { 1: 1, 2: 0.35 };
const GROUP_MINUTES = { F: 180, D: 120 };
const NEW_SKATER = { F: 11, D: 15.5 };   // a dressed skater with no game this season
export const PP1_NET_MIN_PER_PP = 0.39;
const SLOTS = ['F1', 'F2', 'F3', 'F4', 'D1', 'D2', 'D3'];
const r2 = (v) => Math.round(v * 100) / 100;
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const groupOf = (pos) => (pos === 'D' ? 'D' : 'F');

/** This season's games before `date` with minutes on record, oldest first. */
export const gamesBefore = (rows, date) => (rows || [])
  .filter((r) => r.date < date && seasonYearOf(r.date) === seasonYearOf(date) && Number(r.toi) > 0)
  .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

/**
 * The minutes tonight's lineup leaves open per position group ({ F, D }): the group's 180 / 120 less what its dressed
 * skaters average this season. Regulars out: above 0; everyone back, or a seventh defenseman: below. 0 / 0 unless eighteen are posted.
 * `side` is the team's entry on the position snapshot, `rows` the stored skater-games.
 */
export function openMinutes(side, rows, team, date) {
  // The snapshot lists the goalies too (line 1 and 2). An extra on a fifth line or a fourth pair does not dress, but
  // with eleven forwards the seventh defenseman does.
  const posted = Object.values(side?.players || {}).filter((p) => p.inLineup !== false && p.line && ['LW', 'C', 'RW', 'D'].includes(p.pos));
  const fwd = posted.filter((p) => p.pos !== 'D' && p.line <= 4);
  const def = posted.filter((p) => p.pos === 'D');
  const dressed = [...fwd, ...(fwd.length === 11 && def.length === 7 ? def : def.filter((p) => p.line <= 3))];
  if (dressed.length !== 18) return { F: 0, D: 0 };
  const ids = new Set(dressed.map((p) => p.id).filter((x) => x != null));
  const byId = new Map(); const byName = new Map();
  const add = (m, k, v) => { const e = m.get(k) || [0, 0]; e[0] += v; e[1] += 1; m.set(k, e); };
  for (const r of gamesBefore((rows || []).filter((x) => ids.has(x.playerId) || x.team === team), date)) {
    add(byId, r.playerId, Number(r.toi)); add(byName, normName(r.name), Number(r.toi));
  }
  const avg = (p) => { const e = (p.id != null ? byId.get(p.id) : null) || byName.get(normName(p.name)); return e ? e[0] / e[1] : NEW_SKATER[groupOf(p.pos)]; };
  const open = (g) => {
    const mine = dressed.filter((p) => groupOf(p.pos) === g);
    return r2(GROUP_MINUTES[g] - mine.reduce((s, p) => s + avg(p), 0));
  };
  return { F: open('F'), D: open('D') };
}

/** His unit (1, 2, or 0 for neither) on each RotoWire read given ({ read, team } a game), the games without one left out. */
export const pastUnits = (reads, name) => (reads || [])
  .map(({ read, team }) => (read?.teams?.[team]?.pp1?.length ? ppUnitOf(read.teams[team], name) || 0 : null))
  .filter((u) => u != null);

/**
 * Every line's projection for one skater, the card picking tonight's, or null without a game this season:
 * { byLine: { F1 … D3 }, parts: { [slot]: { recent, move, short } }, pp: { unit, was, role, expected, usual, extra } }.
 * `games` from `gamesBefore`; `open` from `openMinutes`; `unit` tonight's power-play unit (null: neither), `ppKnown`
 * whether tonight's units are posted, `units` his last games' (`pastUnits`); `ppFor` the side's { expected, usual }.
 */
export function expectedToiRead({ games, open = null, unit = null, ppKnown = false, units = [], ppFor = null }) {
  const toi = (games || []).map((g) => Number(g.toi)).filter((v) => v > 0);
  if (!toi.length) return null;
  let sum = 0; let weight = 0;
  for (const v of toi) { sum = sum * DECAY + v; weight = weight * DECAY + 1; }
  const recent = sum / weight; const season = mean(toi);
  const lined = games.filter((g) => listedLine(g));
  const usualLine = mean(lined.slice(-5).map((g) => Number(listedLine(g))));
  const was = units.length ? mean(units.map((u) => UNIT_WORTH[u] || 0)) : null;
  const role = ppKnown && was != null ? r2(EXP_TOI_FIT.pp * ((UNIT_WORTH[unit] || 0) - was)) : 0;
  const extra = unit === 1 && ppFor?.expected != null && ppFor?.usual != null ? r2(PP1_NET_MIN_PER_PP * (ppFor.expected - ppFor.usual)) : 0;
  const byLine = {}; const parts = {};
  for (const k of SLOTS) {
    const g = k[0]; const n = Number(k[1]);
    const same = lined.filter((x) => Math.min(g === 'D' ? 3 : 4, Number(listedLine(x))) === n).map((x) => Number(x.toi));
    const onLine = (same.reduce((s, v) => s + v, 0) + SAME_PRIOR * season) / (same.length + SAME_PRIOR);
    const own = EXP_TOI_FIT.recent * recent + EXP_TOI_FIT.sameLine * onLine + EXP_TOI_FIT.line[k] + (usualLine != null ? EXP_TOI_FIT.move[g] * (usualLine - n) : 0);
    const share = Math.min(1, toi.length / MIN_GAMES);
    const base = share * own + (1 - share) * projectedToiFromLineup(g, n, null, 0, 0);
    const short = r2(EXP_TOI_FIT.short[g] * (open?.[g] || 0));
    byLine[k] = r2(base + short + role + extra);
    parts[k] = { base: r2(base), short };
  }
  return { byLine, parts, recent: r2(recent), usualLine: usualLine == null ? null : r2(usualLine), pp: { unit, known: !!ppKnown, role, expected: ppFor?.expected ?? null, usual: ppFor?.usual ?? null, extra } };
}

export { expectedToiAt, expectedToiText } from './expected-toi-pure';
