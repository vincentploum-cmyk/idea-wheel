// The goalie card's read (Vincent, 2026-12-08: "when clicking on the keeper, I need to see how many saves he made in
// the last games and also h2h"): his recent games from the stored goalie rows (this season and last), and the games
// he played against the team whose rink it is. Plain sums; no model.
const r3 = (v) => +Number(v).toFixed(3);
const sum = (list, k) => list.reduce((s, r) => s + (Number(r[k]) || 0), 0);
const played = (r) => Number(r.toi) > 0 || Number(r.sa) > 0;

function gameOf(r) {
  const sa = Number(r.sa) || 0; const sv = Number(r.sv) || 0;
  return { date: r.date, opp: r.opp, venue: r.venue, sa, sv, ga: Number(r.ga) || 0, pct: sa > 0 ? r3(sv / sa) : null, starter: Number(r.starter) === 1, decision: r.decision || null };
}

function totals(games) {
  const sa = sum(games, 'sa'); const sv = sum(games, 'sv'); const ga = sum(games, 'ga');
  const n = games.length;
  return { games: n, sa, sv, ga, pct: sa > 0 ? r3(sv / sa) : null, svPerGame: n ? +(sv / n).toFixed(1) : null, saPerGame: n ? +(sa / n).toFixed(1) : null };
}

/** goalieCardRead(rows, { id, name, team, vs, last }) → { found, recent, l5, l10, h2h, h2hTotals } */
export function goalieCardRead(rows, { id = null, name = null, team = null, vs = null, last = 10 } = {}) {
  const mine = rows.filter((r) => (id != null ? Number(r.playerId) === Number(id) : name && String(r.name).toLowerCase() === String(name).toLowerCase() && (!team || r.team === team))).filter(played);
  mine.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const games = mine.map(gameOf);
  const recent = games.slice(0, last);
  const h2h = games.filter((g) => vs && g.opp === vs);
  return {
    found: games.length > 0,
    name: mine[0]?.name || name,
    team: mine[0]?.team || team,
    recent,
    l5: totals(games.slice(0, 5)),
    l10: totals(recent),
    all: totals(games),
    h2h,
    h2hTotals: totals(h2h),
  };
}
