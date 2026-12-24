// The prices on the NFL lists, kept fresh through the day (Vincent, 2026-12-24, of HOU at PHI's touchdowns: "Fix the odds").
// The week's pull is at 9:33 AM, so by the evening its prices had moved (Collins anytime +173 on the page, +195 at the books;
// Hutchinson +425, +390), and the best of some forty books was often an exchange's or a book nobody here bets at. As the NHL's
// pages since 2026-12-22 (lib/nhl-data/live-prices.js): PropFinder's odds route is read again for the players of the games
// still to start, at the five big books alone, and laid over the lists when the page is served:
//   nfl/<season>/<wk>/live-prices.json  { at, games: { [game id]: { at, players: { "<key>|<TEAM>": [playerProps' rows] } } } }
// Only what is shown as a price moves: no chance, projection, pick, grade or log reads this file. Pure but for `pullLivePrices`.
import { BOARD_BOOKS, isBoardBook } from '../nhl-data/live-prices';
import { playerProps } from './propfinder-nfl';
import { impliedOf, priceAt } from './projections';

const MIN = 60 * 1000;
const SKILL = new Set(['QB', 'RB', 'WR', 'TE', 'FB']);
const TD = { p: 'anytime_td', p1h: 'h1_anytime_td', pFirst: 'first_td', p2: 'two_td' };
const YARDS = ['pass_yds', 'rush_yds', 'rec_yds', 'receptions'];
const KEEP = new Set([...Object.values(TD), ...YARDS]);
const PER_CALL = 10;

/** PropFinder's odds route for some players at the five books (0.1 MB a player; the whole league in one answer is too much for the server). */
export const nflOddsPath = (ids) => `/NFL/odds?${ids.map((id) => `playerIds=${encodeURIComponent(id)}`).join('&')}&${BOARD_BOOKS.map((b) => `sportsbooks=${b}`).join('&')}`;

export const hasStarted = (g, now) => !!g.final || (g.state && g.state !== 'pre') || !(Date.parse(g.date) > now);

/** How old a game's prices may get: 10 minutes in its last two hours, an hour in its last day, else four. */
export function maxAge(g, now) {
  const left = Date.parse(g.date) - now;
  return (left <= 120 * MIN ? 9 : left <= 24 * 60 * MIN ? 59 : 239) * MIN;
}

/** The games whose prices are due a look, the soonest first. */
export const dueGames = (games, live, now) => (games || [])
  .filter((g) => !hasStarted(g, now) && !(now - Date.parse(live?.games?.[g.id]?.at || 0) < maxAge(g, now)))
  .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));

/** A player's odds items → his rows of the markets the lists print, read as the pull reads them. */
export function priceRows(items) {
  return playerProps({ odds: (items || []).filter((o) => isBoardBook(o?.sportsbook)) }).filter((r) => KEEP.has(r.market))
    .map(({ market, line, odds, book, books, fair, lines }) => ({ market, line, odds, book, books, ...(fair != null ? { noVig: fair } : {}),
      ...(lines ? { lines: lines.map((x) => ({ line: x.line, odds: x.odds, books: x.books, ...(x.fair != null ? { noVig: x.fair } : {}) })) } : {}) }));
}

/**
 * One look: the due games' players asked ten a call, one call at a time. A game is stored only when every call of its
 * players answered and some price came back; the others keep what they had. → { live, pulled, calls, failed, players }.
 */
export async function pullLivePrices({ games, players, live, get, now = Date.now }) {
  const next = { at: live?.at || null, games: { ...(live?.games || {}) } };
  const out = { live: next, pulled: [], calls: 0, failed: 0, players: 0 };
  for (const g of dueGames(games, live, now())) {
    const mine = (players || []).filter((p) => p.id != null && SKILL.has(p.pos) && (p.team === g.away || p.team === g.home));
    const rows = {}; let ok = mine.length > 0;
    for (let i = 0; i < mine.length && ok; i += PER_CALL) {
      const chunk = mine.slice(i, i + PER_CALL);
      const byId = new Map(chunk.map((p) => [String(p.id), []]));
      out.calls += 1;
      try {
        const got = await get(nflOddsPath(chunk.map((p) => p.id)));
        if (!Array.isArray(got)) throw new Error('no list of odds');
        for (const o of got) byId.get(String(o?.playerId))?.push(o);
      } catch (err) { ok = false; out.failed += 1; console.error('[nfl] live prices:', err?.message || err); break; }
      for (const p of chunk) { const r = priceRows(byId.get(String(p.id))); if (r.length) rows[`${p.key}|${p.team}`] = r; }
    }
    // A game that kicked off while it was read keeps its last pre-game prices.
    if (!ok || !Object.keys(rows).length || hasStarted(g, now())) continue;
    next.at = new Date(now()).toISOString();
    next.games[g.id] = { at: next.at, players: rows };
    out.pulled.push(g.id); out.players += Object.keys(rows).length;
  }
  return out;
}

// A pull newer than a game's prices by more than this is the better read (the price reads have been failing).
const STALE_MS = 6 * 60 * MIN;
const cents = (v) => Math.round(v * 1000) / 1000;

/**
 * The board with the newer prices on its lists: a copy, the board given is not touched. In a market the look saw in the game,
 * a player none of the five books lists has no price rather than the morning's; a market it did not see keeps the pull's.
 */
export function withLivePrices(board, live) {
  const rows = board?.projections?.rows;
  if (!rows || !live?.games) return board;
  const pullAt = Date.parse(board.sources?.propfinder?.at || '') || 0;
  const seen = new Map();
  for (const [id, g] of Object.entries(live.games)) {
    if (pullAt - Date.parse(g.at) > STALE_MS) continue;
    seen.set(id, new Set(Object.values(g.players).flat().map((r) => r.market)));
  }
  if (!seen.size) return board;
  const next = {};
  for (const [id, row] of Object.entries(rows)) {
    const markets = seen.get(String(row.game));
    if (!markets) { next[id] = row; continue; }
    const g = live.games[row.game];
    const mine = new Map((g.players[`${row.key}|${row.team}`] || []).map((r) => [r.market, r]));
    const copy = { ...row, pricesAt: g.at };
    if (row.td) {
      copy.td = { ...row.td, prices: Object.fromEntries(Object.entries(TD).map(([k, m]) => {
        if (!markets.has(m)) return [k, row.td.prices?.[k] ?? null];
        const r = mine.get(m);
        return [k, r?.odds != null ? { odds: r.odds, book: r.book || null, implied: impliedOf(r.odds) } : null];
      })) };
    }
    const ladders = {};
    copy.yards = Object.fromEntries(Object.entries(row.yards || {}).map(([m, y]) => {
      if (!markets.has(m)) return [m, y];
      const r = mine.get(m);
      const ladder = ladders[m] = r ? r.lines || [r] : [];
      const tiers = Object.fromEntries(Object.entries(y.tiers || {}).map(([k, t]) => [k, t ? { ...t, book: priceAt(ladder, t.mark - 0.5) } : t]));
      return [m, { ...y, tiers, line: r?.line ?? null, odds: r?.odds ?? null }];
    }));
    if (row.outliers) {
      copy.outliers = Object.fromEntries(Object.entries(row.outliers).map(([m, o]) => {
        if (!ladders[m]) return [m, o];
        const b = priceAt(ladders[m], o.mark - 0.5);
        return [m, { ...o, line: copy.yards[m].line, book: b ? { line: b.line, odds: b.odds, implied: b.implied, edge: cents(o.p - b.implied) } : null }];
      }));
    }
    next[id] = copy;
  }
  return { ...board, pricesAt: live.at, projections: { ...board.projections, rows: next } };
}
