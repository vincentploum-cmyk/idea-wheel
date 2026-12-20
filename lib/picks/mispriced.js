// The Mispriced tab (Vincent, 2026-12-13: "Add a misspriced tab for each nfl, nba and nhl in which you compare the price of
// the books with the projected %"): every line the books price on a game not yet started, the board's chance of each side
// beside the chance the price implies, where the board's is the higher. One row shape for the three sports; the NFL and NBA
// rows are read off the board on the page (`mispricedRows`), the NHL's come with its picks (lib/nhl-data/mispriced-pure.js).
// Pure: no fetch, no store.
import { impliedProb } from '../nfl/odds';

/**
 * The prices a row needs: an implied chance under `maxImplied` (-400; the board's STEEP_IMPLIED, no play past it) and over
 * `minImplied` (+2400, the longest first-scorer prices stay in). `sure`: an over / under line where the board's chance of
 * the over is under it or over 1 − it is left out — on the NFL's week 14, 19 of 1,490 main lines, every one a player whose
 * role the book prices and the board has not seen (a back-up now starting: the book's 26.5 rushing yards, the board's 5).
 */
export const MISPRICED = Object.freeze({ maxImplied: 0.8, minImplied: 0.04, sure: 0.03 });
/** Whether the board's chance of an over is a read at all (MISPRICED.sure). */
export const readable = (p, limits = MISPRICED) => p != null && Number.isFinite(p) && p >= limits.sure && p <= 1 - limits.sure;

const r3 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000);
const decimalOf = (odds) => (odds == null || !Number.isFinite(odds) || odds === 0 ? null : odds > 0 ? 1 + odds / 100 : 1 + 100 / -odds);
const impliedOf = (odds) => (odds == null || !Number.isFinite(Number(odds)) || Number(odds) === 0 ? null : impliedProb(Number(odds)));

/** The books' no-vig chance of the over at a two-sided price: the over's implied share of both; null without both prices. */
export function noVigOf(odds, underOdds) {
  const o = impliedOf(odds); const u = impliedOf(underOdds);
  return o == null || u == null || o + u <= 0 ? null : r3(o / (o + u));
}

/**
 * One row: the board's chance `p` of the side against the price `odds` — `implied` the price's chance, `edge` the board's
 * over it, `ev` a unit's return at the price on the board's chance. Null without a chance or a price, or at a price outside
 * MISPRICED.
 */
export function priceRow(base, { p, odds, noVig = null, limits = MISPRICED }) {
  const implied = impliedOf(odds);
  if (p == null || !Number.isFinite(p) || implied == null) return null;
  if (implied >= limits.maxImplied || implied < limits.minImplied) return null;
  const d = decimalOf(Number(odds));
  return { ...base, p: r3(p), odds: Number(odds), implied: r3(implied), noVig: noVig == null ? null : r3(noVig), edge: r3(p - implied), ev: d == null ? null : r3(p * d - 1) };
}

const started = (g, now) => !!(g.final || (g.state && g.state !== 'pre') || (g.date && Date.parse(g.date) <= now));

/**
 * The NFL / NBA board's rows: for every game not yet started and every player not out, each priced rung of his ladders —
 * the over at its price, the main line's under at the under's price (the board's 1 − p) — and every play the ladders do
 * not carry (touchdowns, first baskets, the quarters), the play's own chance and price. The chance is the one the board
 * prints (the NBA's through the market read where the books price a line both ways, the NFL's as stated). `labelOf` names a
 * market. Every row, the edge either way; the tab keeps the ones over the price. `skip`: a Set of markets left out (the NFL's
 * tackles).
 *
 * A rung the market read printed (the NBA's since 2026-12-14; lib/picks/board.js) carries `marketRead`, the board's own
 * chance of the side (`own`, the Model column), the books' no-vig chance off every book's pair (`noVig`, never the best
 * over against the best under, which is no market's pair) and the book behind each price; its under reads on every such
 * rung, alternates too (the market's chance is two-sided). `marketOnly`: the rows the market read printed alone — the
 * board's own chance against a price, without the books' consensus under it, took the board at full trust where the graded
 * nights earned it about a third (docs/audits/2026-12-14-nba-beat-the-books.md).
 */
export function mispricedRows(board, { labelOf = (m) => m, now = Date.now(), limits = MISPRICED, skip = null, marketOnly = false, forecastOf = null } = {}) {
  const rows = [];
  const byId = new Map();
  const push = (row) => { if (!row || byId.has(row.id) || (marketOnly && !row.marketRead)) return; byId.set(row.id, row); rows.push(row); };
  // The market read's extras on a row: the flag, the board's own chance of the side.
  const readOf = (x, under) => (x.marketRead ? { marketRead: true, own: x.own == null ? null : r3(under ? 1 - x.own : x.own), fairBooks: x.fairBooks || null } : {});
  for (const g of board?.games || []) {
    if (started(g, now)) continue;
    const sides = Array.isArray(g.sides) ? g.sides : Object.values(g.sides || {});
    for (const side of sides) {
      for (const pl of side?.players || []) {
        if (pl.out) continue;
        const who = { key: pl.key, player: pl.player, team: side.team, opp: side.opp, venue: side.venue || null, pos: pl.pos || null, game: g.id, start: g.date || null };
        const keep = (market) => !skip || !skip.has(market);   // a market the sport leaves off the tab (`skip`)
        const line = (market, rung, sideName, extra) => ({ ...who, id: `${pl.key}|${market}|${rung.line}|${sideName}`, market, label: labelOf(market), line: rung.line, side: sideName, main: rung.main !== false, ...extra });
        // A sport can supply a dedicated projection for a covered market. undefined
        // retains the shared board read; null suppresses an unprojectable line.
        // Apply before the readability/price filters, not after legacy rows are ranked.
        const forecast = (market, line, sideName, legacy) => {
          const p = forecastOf?.({ game: g, team: side.team, player: pl, market, line, side: sideName });
          return p === undefined ? { p: legacy, extra: forecastOf ? { forecastSource: 'legacy' } : {} }
            : { p, extra: { forecastSource: 'projection', legacyP: Number.isFinite(legacy) ? r3(legacy) : null } };
        };
        // The plays first: they name the book behind the price.
        for (const q of pl.plays || []) {
          if (!keep(q.market) || q.steep || q.odds == null) continue;
          const read = forecast(q.market, q.line, q.side, q.p);
          if (read.p == null || (q.side !== 'yes' && !readable(read.p, limits))) continue;
          // A play the market read priced (board.js marketReadPlay) is already its side's: `own` and `noVig` are the side's.
          // NFL provider noVig is the over/yes chance. Do not infer a consensus from unrelated best books.
          const updated = read.extra.forecastSource === 'projection';
          const nv = q.marketRead ? q.noVig ?? null : updated && q.noVig != null ? (q.side === 'under' || q.side === 'no' ? 1-q.noVig : q.noVig) : null;
          push(priceRow(line(q.market, q, q.side, { book: q.book || null, label: q.label || labelOf(q.market), ...read.extra, ...(q.marketRead ? { marketRead: true, own: q.own ?? null } : {}) }), { p: read.p, odds: q.odds, noVig: nv, limits }));
        }
        for (const [market, rungs] of Object.entries(pl.ladders || {})) {
          if (!keep(market)) continue;
          for (const r of rungs || []) {
            const overRead = forecast(market, r.line, 'over', r.p);
            if (!readable(overRead.p, limits)) continue;
            const mr = !!r.marketRead;
            const updated = overRead.extra.forecastSource === 'projection';
            if (r.odds != null) {
              const nv = mr || updated ? r.noVig ?? null : r.main && r.underOdds != null ? noVigOf(r.odds, r.underOdds) : r.noVig ?? null;
              const row = priceRow(line(market, r, 'over', { book: mr || updated ? r.book || null : null, books: r.books ?? null, ...readOf(r, false), ...overRead.extra }), { p: overRead.p, odds: r.odds, noVig: nv, limits });
              const had = row && byId.get(row.id);
              // A play already priced the over: the ladder adds the books' count and the no-vig chance it lacks.
              if (had) { if (had.noVig == null) had.noVig = row.noVig; if (had.books == null) had.books = row.books; } else push(row);
            }
            if ((r.main || mr || updated) && r.underOdds != null) {
              const underRead = forecast(market, r.line, 'under', r.p == null ? null : 1-r.p);
              const nv = mr || updated ? r.noVig ?? null : r.odds != null ? noVigOf(r.odds, r.underOdds) : null;
              push(priceRow(line(market, r, 'under', { book: mr || updated ? r.underBook || r.book || null : null, books: r.books ?? null, ...readOf(r, true), ...underRead.extra }), { p: underRead.p, odds: r.underOdds, noVig: nv == null ? null : 1 - nv, limits }));
            }
          }
        }
      }
    }
  }
  return rows.sort((a, b) => b.edge - a.edge || (b.ev ?? -9) - (a.ev ?? -9));
}

/** Scheduled matchups for the game selector, independent of market, forecast and edge filters. */
export function mispricedGames(games, now = null) {
  const available = new Map();
  for (const g of games || []) {
    if (g.id == null || g.final || (g.state && g.state !== 'pre' && g.state !== 'scheduled')) continue;
    const start = Date.parse(g.date);
    if (!Number.isFinite(start) || (now != null && start <= now)) continue;
    const id = String(g.id);
    if (!available.has(id)) available.set(id, { id, away: g.away, home: g.home, start: g.date });
  }
  return [...available.values()].sort((a,b) => Date.parse(a.start)-Date.parse(b.start) || String(a.away).localeCompare(String(b.away)) || String(a.home).localeCompare(String(b.home)));
}

/** The rows the tab shows: edge, side, market, game, main lines only unless `alts`. */
export function mispricedView(rows, { minEdge = 0, side = 'all', market = 'all', game = 'all', alts = false } = {}) {
  return (rows || []).filter((r) => r.edge > minEdge - 1e-9 && r.edge > 0 && (side === 'all' || r.side === side) && (market === 'all' || r.market === market) && (game === 'all' || String(r.game) === String(game)) && (alts || r.main));
}
