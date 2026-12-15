// The NHL's Mispriced rows (Vincent, 2026-12-13: "compare the price of the books with the projected %"): every skater line the
// books price tonight — each shots rung (the over at its price; the main line's under at the under's price), the anytime
// goal — and each starter's saves line, the board's chance against the chance the price implies. The chance is the one the
// board prints (`chanceAtHeight` on the candidate: his 2+ … 4+ and 1+ G, else his λ through the calibration's fits), the
// same figure the Best bets' book read shows. The row shape is the NFL / NBA tab's (lib/picks/mispriced.js). Pure.
import { chanceAtHeight, markOf } from './edge-pure';
import { isDfsBook } from './prop-lines';
import { priceRow, noVigOf, readable, MISPRICED } from '../picks/mispriced';

export const NHL_MISPRICED_LABEL = { sog: 'Shots', goal: 'Anytime goal', saves: 'Saves' };

/**
 * `cands` the slate's candidates (with `gameId`, `final`, `startTimeUTC` and their `book` read), `games` the payload's games
 * (their `saves` rows), `fits` the calibration's fits per stat ({ sog, g }) when the board prints calibrated. Rows with the
 * board's chance over the price only (the payload stays small), the biggest edge first; finished games left out.
 */
export function mispricedPlays(cands, games = [], fits = null, { limits = MISPRICED } = {}) {
  const rows = [];
  const keep = (row) => { if (row && row.edge > 0) rows.push(row); };
  for (const c of cands || []) {
    if (!c || c.final || !c.book) continue;
    const who = { key: String(c.id), player: c.name, team: c.team, opp: c.opp, venue: c.venue || null, pos: c.pos || null, game: c.gameId ?? null, start: c.startTimeUTC || null };
    const sog = c.book.sog;
    if (sog) {
      const ladder = sog.lines?.length ? sog.lines : [{ line: sog.line, odds: sog.odds, underOdds: sog.underOdds, book: sog.book, books: sog.books, main: true }];
      for (const r of ladder) {
        // A pick'em product's line is no price a book offers (as the goal's `dfs` below; Vincent, 2026-12-15).
        if (r.line == null || isDfsBook(r.book)) continue;
        const p = chanceAtHeight(c, 'sog', markOf(r.line), fits?.sog || null);
        if (!readable(p, limits)) continue;
        const main = r.main != null ? !!r.main : r.line === sog.line;
        const nv = main && r.underOdds != null && r.odds != null ? noVigOf(r.odds, r.underOdds) : null;
        const base = (side, book) => ({ ...who, id: `${c.id}|sog|${r.line}|${side}`, market: 'sog', label: NHL_MISPRICED_LABEL.sog, line: r.line, side, main, book: book || null, books: r.books ?? null });
        if (r.odds != null) keep(priceRow(base('over', r.book), { p, odds: r.odds, noVig: nv, limits }));
        if (main && r.underOdds != null) keep(priceRow(base('under', null), { p: 1 - p, odds: r.underOdds, noVig: nv == null ? null : 1 - nv, limits }));
      }
    }
    const goal = c.book.goal;
    if (goal && !goal.dfs && goal.odds != null && goal.p != null) {
      keep(priceRow({ ...who, id: `${c.id}|goal|0.5|yes`, market: 'goal', label: NHL_MISPRICED_LABEL.goal, line: 0.5, side: 'yes', main: true, book: goal.book || null, books: goal.books ?? null }, { p: goal.p, odds: goal.odds, limits }));
    }
  }
  for (const g of games || []) {
    if (g.final) continue;
    for (const s of g.saves || []) {
      if (!s || s.line == null || !readable(s.pLine, limits)) continue;
      const who = { key: String(s.id), player: s.name, team: s.team, opp: s.opp, venue: s.venue || null, pos: 'G', game: g.id, start: g.startTimeUTC || null };
      const nv = s.odds != null && s.underOdds != null ? noVigOf(s.odds, s.underOdds) : null;
      const base = (side, book) => ({ ...who, id: `${s.id}|saves|${s.line}|${side}`, market: 'saves', label: NHL_MISPRICED_LABEL.saves, line: s.line, side, main: true, book: book || null, books: s.books ?? null });
      if (s.odds != null) keep(priceRow(base('over', s.book), { p: s.pLine, odds: s.odds, noVig: nv, limits }));
      if (s.underOdds != null) keep(priceRow(base('under', null), { p: 1 - s.pLine, odds: s.underOdds, noVig: nv == null ? null : 1 - nv, limits }));
    }
  }
  return rows.sort((a, b) => b.edge - a.edge || (b.ev ?? -9) - (a.ev ?? -9));
}
