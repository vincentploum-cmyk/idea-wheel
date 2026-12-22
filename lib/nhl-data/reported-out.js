// Who PropFinder's injury report lists out after the lineup that names him was posted (Vincent, 2026-12-22: PIT on Daily
// Faceoff's lines of the day before, Malkin and Girard on them, both reported out that morning). The newest word wins: he
// is off the lineup until a lineup newer than the report names him. Pure; read by snapshotPositions and the slate.
import { isOut } from '../picks/injuries';

const ms = (t) => { const v = Date.parse(t || ''); return Number.isFinite(v) ? v : null; };

/** When a remembered lineup was posted: its own time, else (a file from before it was kept) the evening of its game; null for today's. */
export const lastLineupAt = (last, date) => last?.linesAt || (last?.date && last.date < date ? `${last.date}T23:00:00Z` : null);

/**
 * { [roster key]: { name, status, detail, reportedAt } } of the skaters out tonight by the report.
 * `rows` the stored report's, `keyOf(name)` → roster key, `lineups` [{ at, players }] every lineup known (a carried slot
 * names nobody), `startTimeUTC` the game's: a report dated after puck drop says nothing about who dressed. `prior` is what
 * the capture before found: once the game has started it stands in for rows the report has since re-dated.
 */
export function reportedOut({ rows, team, roster, keyOf, lineups, startTimeUTC = null, prior = null, now = Date.now() }) {
  const start = ms(startTimeUTC);
  const found = {};
  if (start != null && now >= start) for (const [k, v] of Object.entries(prior || {})) found[k] = v;
  for (const r of rows || []) {
    if (r.team !== team || !isOut(r.status)) continue;
    const key = keyOf(r.name);
    const at = ms(r.date);
    if (!key || roster?.[key]?.pos === 'G' || at == null || (start != null && at > start)) continue;
    found[key] = { name: roster[key].name || r.name, status: r.status, detail: r.detail || null, reportedAt: r.date };
  }
  const out = {};
  for (const [key, v] of Object.entries(found)) {
    const named = (lineups || []).filter((l) => { const p = l?.players?.[key]; return p && p.line && p.inLineup !== false && !p.carried; }).map((l) => ms(l.at)).filter((t) => t != null);
    if (!named.some((t) => t >= ms(v.reportedAt))) out[key] = v;
  }
  return out;
}

/** The lineup without them: { players, removed: [{ key, name, pos, line, status, detail, reportedAt }] }. */
export function dropReportedOut(players, out) {
  const next = { ...players };
  const removed = [];
  for (const [key, v] of Object.entries(out)) {
    const p = next[key];
    if (!p || p.pos === 'G') continue;
    if (p.line && p.inLineup !== false) removed.push({ key, pos: p.pos, line: p.line, ...v });
    next[key] = { ...p, line: null, inLineup: false };
  }
  return { players: next, removed };
}
