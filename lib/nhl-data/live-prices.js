// The prices the NHL pages show, kept fresh through the day (Vincent, 2026-12-22: FanDuel had Broberg's 3+ shots at +320,
// the site still the +308 of an earlier pull; "Refresh prices all day"). The price-gap tracker's light odds pull
// (price-gap.js: hourly, every 10 minutes from 90 minutes before a game) already reads every book, so its items for the
// board's five books are also built into the day's lines with the readers the full pull uses, and stored beside the
// pull's files at data/propfinder/live-prices/<date>.json:
//   { at, date, games: { [NHL game id]: { at, teams, skaters: [skaterPropsOf's rows], goalies: [goalieSavesProps' rows] } } }
// `withLivePrices` lays them over the pull's file when a page is built. A game's prices stop at the last look before its
// start. The pull's own files stay as they are: the scorecard and the edge audit grade on them. No chance moves. Pure.
import { skaterPropsOf, isSogItem, isGoalItem } from './skater-props';
import { goalieSavesProps, isSavesItem } from './goalie-props';
import { isOpen } from './price-gap-pure';

export const livePricesPath = (date) => `data/propfinder/live-prices/${date}.json`;

/** The books the full pull asks by name (PF_BOOKS in propfinder-api.js), as PropFinder spells them on an item. */
export const BOARD_BOOKS = ['draftkings', 'fanduel', 'betmgm', 'caesars', 'fanatics'];
const BOARD_BOOK = /^(draft ?kings|fan ?duel|bet ?mgm|caesars|fanatics)$/i;
export const isBoardBook = (book) => BOARD_BOOK.test(String(book || '').trim());

/** One odds item cut to what the lines' readers read, or null when it is not one of the board's books and markets. */
export function boardItem(o) {
  if (!o || typeof o !== 'object' || o.playerId == null || !isBoardBook(o.sportsbook)) return null;
  if (!isSogItem(o) && !isGoalItem(o) && !isSavesItem(o)) return null;
  const { playerId, gameId, sportsbook, market, categoryMapping, selectionLine, price, points, isMain } = o;
  return { playerId, gameId, sportsbook, market, categoryMapping, selectionLine, price, points, isMain };
}

/**
 * One look's prices over the last look's: the games still to start rewritten, the others left as they stood. `items` from
 * `boardItem`, `quotes` as `matchQuotes` ties them to the NHL's games and players, `known` the pull's players:
 * one of them whose name the NHL's list does not tie is still himself by PropFinder's id.
 */
export function mergeLivePrices(prev, items, quotes, { now, date, schedule, known = [] }) {
  const at = new Date(now).toISOString();
  const open = new Map((schedule || []).filter((g) => isOpen(g, now)).map((g) => [String(g.id), g]));
  const pulled = new Map(known.filter((k) => k?.pfId != null).map((k) => [String(k.pfId), k]));
  const who = new Map(); const gameOf = new Map();
  for (const q of quotes) if (open.has(String(q.gameId))) { who.set(`${q.game}|${q.pf}`, q); gameOf.set(String(q.game), open.get(String(q.gameId))); }
  const byPull = (o) => { const k = pulled.get(String(o.playerId)); const g = gameOf.get(String(o.gameId)); return k && g && (k.team === g.away || k.team === g.home) ? { gameId: g.id, name: k.name, team: k.team } : null; };
  const byGame = new Map();
  for (const o of items) {
    const key = `${o.gameId ?? null}|${o.playerId}`; const q = who.get(key) || byPull(o);
    if (!q) continue;
    const players = byGame.get(String(q.gameId)) || byGame.set(String(q.gameId), new Map()).get(String(q.gameId));
    const pos = q.market === 'saves' ? 'G' : pulled.get(String(o.playerId))?.pos || null;
    const p = players.get(key) || players.set(key, { id: String(o.playerId), name: q.name, team: q.team, positionAbbreviation: pos, odds: [] }).get(key);
    p.odds.push(o);
  }
  const games = { ...(prev?.games || {}) };
  for (const [id, players] of byGame) {
    const g = open.get(id); const list = [...players.values()]; const teamOf = (p) => p.team;
    games[id] = { at, teams: [g.away, g.home], skaters: skaterPropsOf(list, { teamOf }).skaters, goalies: goalieSavesProps(list, { teamOf }).goalies.filter((k) => k.line != null) };
  }
  return { at: byGame.size ? at : prev?.at || null, date, games };
}

// A line read off books the light pull does not ask for the board (a pick'em product's, another sportsbook's): it stands.
const otherBooksOnly = (read) => !!read && ![read, ...(read.lines || [])].some((x) => isBoardBook(x.book) || (x.prices || []).some((q) => isBoardBook(q.book)));
const fallback = (read) => (otherBooksOnly(read) ? read : null);
const NO_LINE = { line: null, odds: null, underOdds: null, book: null, prices: null, books: 0, isMain: false, implied: null, lines: [] };

/**
 * The pull's stored lines (`kind` 'skaters' or 'goalies') with the newer prices of each game over them. A game whose last
 * look is older than the pull keeps the pull's. In a market the look saw for the game, a player no book lists any more has
 * no price rather than the old one; a market it did not see at all keeps the pull's. `pricesAt` { team: when } names the
 * read each team's prices come from. The stored file is not touched.
 */
export function withLivePrices(base, live, kind, date) {
  const own = base?.date === date ? base : null;
  const fresh = live?.date === date ? Object.values(live.games || {}).filter((g) => !(Date.parse(own?.at || '') > Date.parse(g.at))) : [];
  if (!fresh.length) return own;
  const goalies = kind === 'goalies';
  const byTeam = new Map();
  for (const g of fresh) {
    const seen = new Map(g[kind].map((p) => [String(p.pfId), p]));
    const has = { sog: g.skaters.some((p) => p.sog), goal: g.skaters.some((p) => p.goal), saves: g.goalies.length > 0 };
    for (const t of g.teams) byTeam.set(t, { at: g.at, seen, has });
  }
  const placed = new Set();
  const rows = (own?.[kind] || []).map((p) => {
    const g = byTeam.get(p.team);
    if (!g) return p;
    const hit = g.seen.get(String(p.pfId));
    if (hit) placed.add(hit);
    if (goalies) {
      if (hit) return { ...p, ...hit, name: p.name, key: p.key, status: p.status };
      return !g.has.saves || p.line == null || otherBooksOnly(p) ? p : { ...p, ...NO_LINE };
    }
    return { ...p, sog: g.has.sog ? hit?.sog || fallback(p.sog) : p.sog, goal: g.has.goal ? hit?.goal || fallback(p.goal) : p.goal };
  });
  for (const g of fresh) for (const p of g[kind]) if (!placed.has(p)) rows.push(p);
  const at = [own?.at, ...fresh.map((g) => g.at)].filter(Boolean).sort().at(-1);
  const counts = goalies ? { withLines: rows.filter((g) => g.line != null).length } : { withSog: rows.filter((s) => s.sog).length, withGoal: rows.filter((s) => s.goal).length };
  return { ...(own || { date }), at, [kind]: rows, ...counts, pricesAt: Object.fromEntries([...byTeam].map(([t, g]) => [t, g.at])) };
}
