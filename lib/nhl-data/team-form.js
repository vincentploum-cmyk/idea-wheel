// The rink head's team line (Vincent, 2026-12-12: "I need to know the ranking of each team. Also, I need to know if
// they are on a winning streak or not by showing w and L for their last 7 games"): the team's league rank off the stored
// standings snapshot (data/league/standings.json, refreshed with the morning ingest) and its last results off the stored
// box scores, this season's games before the slate date. Pure.

/** Games shown on the rink head. */
export const FORM_GAMES = 7;

/**
 * Every team's results this season before `date`, oldest first, one per game: team → [{ date, gameId, opp, venue,
 * result: 'W' | 'L' }]. The rows mark an overtime or shootout loss L, as the box score's winner decides.
 */
export function resultsBook(rows, season, date) {
  const seen = {};
  const out = {};
  for (const r of rows || []) {
    if (!r?.team || !r.gameId || (r.result !== 'W' && r.result !== 'L')) continue;
    if (date && !(r.date < date)) continue;
    if (season != null && String(r.gameId).slice(0, 4) !== String(season)) continue;
    if (String(r.gameId).slice(4, 6) === '01') continue; // preseason
    const key = `${r.team}|${r.gameId}`;
    if (seen[key]) continue;
    seen[key] = true;
    (out[r.team] = out[r.team] || []).push({ date: r.date, gameId: r.gameId, opp: r.opp, venue: r.venue, result: r.result });
  }
  for (const list of Object.values(out)) list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.gameId - b.gameId));
  return out;
}

/**
 * One team's line: its last `n` results oldest first, the current streak ("W3") and its league rank from the standings
 * rows ({ rank, of, pts, record, at }), each null when there is no record.
 */
export function teamFormOf(book, standings, team, n = FORM_GAMES) {
  const list = (book?.[team] || []).slice(-n);
  let streak = null;
  if (list.length) {
    const last = list[list.length - 1].result;
    let count = 0;
    for (const g of [...(book[team] || [])].reverse()) { if (g.result !== last) break; count += 1; }
    streak = { result: last, count };
  }
  const rows = standings?.rows || [];
  const s = rows.find((r) => r.abbrev === team);
  const standing = s?.leagueRank ? { rank: s.leagueRank, of: rows.length, pts: s.pts, record: `${s.w}-${s.l}-${s.otl}`, at: standings.updatedAt || null } : null;
  return list.length || standing ? { last: list, streak, standing } : null;
}

/** Days between two games that end a road trip: the team has been home (the Christmas break, an all-star week). */
export const TRIP_BREAK_DAYS = 5;

/**
 * Which road game of its trip `team` plays on `date`, 1 for the first, 0 at home: its road games in a row before the date
 * (`resultsBook`), a home game or a break of TRIP_BREAK_DAYS ending the trip, and tonight's.
 */
export function roadGameOf(book, team, venue, date) {
  if (venue !== 'A') return 0;
  let n = 1;
  let next = date;
  for (const g of [...(book?.[team] || [])].reverse()) {
    if (g.venue !== 'A' || (Date.parse(next) - Date.parse(g.date)) / 86400000 >= TRIP_BREAK_DAYS) break;
    n += 1;
    next = g.date;
  }
  return n;
}
