// The center tonight's lineup lists second (or lower) who skates like the first (Vincent, 2026-12-29, of Johnston, listed
// C2 behind Hintz four games in a row and first in ice time in each). Descriptive: over 122 lineups of December recent
// five-on-five time named the center who then led in it 77 times and the listed order 74, so no number moves with it. Pure.
import { seasonYearOf } from './picks-pure';

export const CENTER_ROLE = { games: 5, min: 3 };
/**
 * Tonight's listed centers by their minutes over their last games: Map(id → { listed, playing, min }).
 * `centers`: [{ id, line }]; empty unless every one of them has `min` games this season.
 */
export function centerRoles(centers, rows, date) {
  const list = (centers || []).filter((c) => c.id != null && Number(c.line) >= 1);
  if (list.length < 2) return new Map();
  const ids = new Set(list.map((c) => c.id)); const games = new Map();
  for (const r of rows || []) if (ids.has(r.playerId) && r.toi > 0 && r.date < date && seasonYearOf(r.date) === seasonYearOf(date)) { if (!games.has(r.playerId)) games.set(r.playerId, []); games.get(r.playerId).push(r); }
  const read = list.map((c) => {
    const last = (games.get(c.id) || []).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-CENTER_ROLE.games);
    return { ...c, n: last.length, min: last.reduce((s, r) => s + r.toi, 0) / Math.max(1, last.length) };
  });
  if (read.some((c) => c.n < CENTER_ROLE.min)) return new Map();
  return new Map([...read].sort((a, b) => b.min - a.min || a.line - b.line).map((c, i) => [c.id, { listed: Number(c.line), playing: i + 1, min: Math.round(c.min * 10) / 10, games: c.n }]));
}
/** The words beside his spot when he is listed lower and plays the first center's minutes, else null. */
export const centerRoleText = (role) => (role && role.playing === 1 && role.listed > 1 ? 'playing as C1' : null);
export const centerRoleTitle = (role) => `listed C${role.listed}, playing as C1: ${role.min} minutes a game over his last ${role.games}, the most of tonight's centers`;
