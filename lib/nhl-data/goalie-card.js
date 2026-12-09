// The goalie card's read (Vincent, 2026-12-08: "when clicking on the keeper, I need to see how many saves he made in
// the last games and also h2h"): his recent games from the stored goalie rows (this season and last), and the games
// he played against the team whose rink it is. Plain sums; no model.
// Since 2026-12-09 (Vincent: "I need to see the projected saves on the goalkeeper card … the layout should be the same
// as another player's card") the read also carries every game for the card's graph, the splits the player card
// prints (season, last 5 / 10 / 20, home, away, head to head) and `goalieProjection`: Best bets' Saves read for him.
import { savesRow, savesChance } from './goalies-pure';
import { seasonYearOf } from './picks-pure';
import { fairOdds } from '../nfl/odds';

const r3 = (v) => +Number(v).toFixed(3);
const sum = (list, k) => list.reduce((s, r) => s + (Number(r[k]) || 0), 0);
const played = (r) => Number(r.toi) > 0 || Number(r.sa) > 0;

function gameOf(r) {
  const sa = Number(r.sa) || 0; const sv = Number(r.sv) || 0;
  return { gameId: r.gameId ?? r.date, date: r.date, opp: r.opp, venue: r.venue, sa, sv, ga: Number(r.ga) || 0, pct: sa > 0 ? r3(sv / sa) : null, starter: Number(r.starter) === 1, decision: r.decision || null };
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
    // The card's graph and split tiles: every game (newest first) and the player card's splits. The season is his last game's.
    games,
    splits: {
      season: totals(games.filter((g) => seasonYearOf(g.date) === seasonYearOf(games[0]?.date))),
      l5: totals(games.slice(0, 5)), l10: totals(games.slice(0, 10)), l20: totals(games.slice(0, 20)),
      home: totals(games.filter((g) => g.venue === 'H')), away: totals(games.filter((g) => g.venue === 'A')),
      h2h: totals(h2h),
    },
  };
}

// The saves lines the card's Line menu offers, and the heights of its Tonight strip.
export const CARD_SAVES_LINES = Array.from({ length: 23 }, (_, i) => 17.5 + i);
export const CARD_SAVES_MARKS = [20, 25, 30, 35, 40];
const sameGoalie = (r, { id, name }) => (id != null && r.id != null ? Number(r.id) === Number(id) : !!name && String(r.name).toLowerCase() === String(name).toLowerCase());

/**
 * Tonight's projected saves for the card's goalie: Best bets' Saves row of his team (`picks` = buildPicks(date)) when
 * the row is his; when the rink names another goalie than the board's likely starter (RotoWire's), the same read with
 * his own save percentage off `book` (goalieBook) and the book's line on him (`prop`). Null when his team has no row
 * that date (no game, no shots read) or he has no line in the book of goalies.
 * { saves, shots, faced, svPct, starts, shotsFrom, opp, venue, boardStarter, line, pLine, odds, book, ladder: { [line]: p },
 *   rows: the Tonight strip (TonightOdds' shape), actual }.
 */
export function goalieProjection({ picks, book = null, id = null, name = null, team = null, prop = null }) {
  const row0 = (picks?.games || []).flatMap((g) => g.saves || []).find((r) => r.team === team);
  if (!row0) return null;
  let row = row0;
  const mine = sameGoalie(row0, { id, name });
  if (!mine) {
    const g = (book?.teams?.[team]?.goalies || []).find((x) => sameGoalie(x, { id, name }));
    if (!g) return null;
    row = savesRow({ team, opp: row0.opp, venue: row0.venue, starter: { goalie: g, reason: 'named on the rink' }, shots: row0.shots, shotsFrom: row0.shotsFrom, prop });
    if (!row) return null;
  }
  const at = (line) => savesChance(row.lam, Math.floor(line) + 1);
  const cell = (key, label, line) => { const p = at(line); return { key, label, market: 'saves', line, p, fair: p > 0 && p < 1 ? fairOdds(p) : null }; };
  // The strip: 20+ … 35+ saves, and the book's line on him in the last cell when it is none of those (else 40+).
  const marks = CARD_SAVES_MARKS.map((k) => cell(`s${k}`, `${k}+ SV`, k - 0.5));
  const own = row.line != null && !marks.some((m) => m.line === row.line) ? cell('line', `o${row.line} SV`, row.line) : null;
  return {
    saves: row.lam, shots: row.shots, faced: row.faced, svPct: row.svPct, starts: row.starts ?? null, shotsFrom: row.shotsFrom || null,
    opp: row.opp, venue: row.venue, boardStarter: mine, likely: mine ? null : row0.name,
    line: row.line, pLine: row.pLine, odds: row.odds, book: row.book,
    ladder: Object.fromEntries(CARD_SAVES_LINES.map((l) => [l, at(l)])),
    rows: own ? [...marks.slice(0, 4), own] : marks,
    actual: mine && row0.actual ? row0.actual : null,
  };
}
