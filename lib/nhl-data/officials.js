// The referees and the power plays called, for the "PP" mark (officials-pure.js): the season's finished games on top of the
// seed (654 games to 2027-01-01), and the referees of a date's games once the NHL names them.
import { readJson, writeJson } from '../nhl-store';
import { fetchRightRail, fetchSchedule, isFinal } from './api';
import { seasonYearOf } from './picks-pure';
import { addDays } from './util';
import { officialsRow, refereesOf } from './officials-pure';
import seed2026 from './seed/officials-2026.json';

const SEEDS = { 2026: seed2026.games };
const NONE = {}; // one object, so the slate's memo sees the same input
export const officialsPath = (season) => `data/officials/season-${season}.json`;
export const refereesPath = (date) => `data/officials/${date}.json`;
/** Days looked back for a finished game not stored yet. */
const LOOK_BACK = 7;

const merged = new WeakMap(); // the stored file → seed + its games, one object a file, so the book is built once
/** The season's games for `ppBook`. */
export async function loadOfficials(season) {
  const file = await readJson(officialsPath(season));
  const seed = SEEDS[season] || NONE;
  if (!file?.games) return seed;
  if (!merged.has(file)) merged.set(file, { ...seed, ...file.games });
  return merged.get(file);
}

/** Four games at a time; a failed one is left for the next run. */
async function rails(games) {
  const out = [];
  for (let i = 0; i < games.length; i += 4) out.push(...await Promise.all(games.slice(i, i + 4).map(async (g) => [g, await fetchRightRail(g.id).catch(() => null)])));
  return out;
}

/** Yesterday's games (and any missed in the last week) added to the season's file. */
export async function refreshOfficials(today) {
  const season = seasonYearOf(today);
  const have = await loadOfficials(season);
  const todo = [];
  for (let i = LOOK_BACK; i >= 0; i--) for (const g of await fetchSchedule(addDays(today, -i), { types: [2] })) if (isFinal(g.state) && !have[g.id]) todo.push(g);
  const rows = (await rails(todo)).map(([g, rail]) => [g.id, officialsRow(g, rail)]).filter(([, r]) => r);
  if (rows.length) {
    const file = (await readJson(officialsPath(season))) || { season, games: {} };
    await writeJson(officialsPath(season), { ...file, updatedAt: new Date().toISOString(), games: { ...file.games, ...Object.fromEntries(rows) } });
  }
  return { missing: todo.length, stored: rows.length };
}

/** The referees of `games` (a date's schedule), asked only for a game without any stored; written when one is new. */
export async function refreshReferees(date, games) {
  const prev = (await readJson(refereesPath(date)))?.games || {};
  const found = (await rails(games.filter((g) => !prev[g.id]?.length))).map(([g, rail]) => [g.id, refereesOf(rail)]).filter(([, r]) => r.length);
  if (found.length) await writeJson(refereesPath(date), { date, updatedAt: new Date().toISOString(), games: { ...prev, ...Object.fromEntries(found) } });
  return { games: games.length, named: Object.keys(prev).length + found.length };
}
