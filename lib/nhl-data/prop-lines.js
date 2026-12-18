// A player's lines for one market off PropFinder's prop items (the odds-only players call: one item per book and side
// in the NBA pull's shape — { market, categoryMapping, sportsbook, selectionLine over | under | yes | no, price
// (American), points (the line), isMain } — or the older { market, line, overOdds, underOdds } shape), shared by the
// goalies' saves lines (goalie-props.js) and the skaters' shots and anytime-goal lines (skater-props.js). The ladder
// is every line the books price with the best price a side, and the main line is, of the lines a sportsbook prices (a
// pick'em product's line only when no sportsbook prices any), those flagged main, the one priced nearest a coin flip,
// then the one priced both ways by the most books, the median on a tie (`pickMain`; `bookMain` re-reads a stored
// ladder the same way). Pure.
import { parseOdds, parseNumber, impliedProb } from '../nfl/odds';
import { saneQuotes, realPair } from '../picks/prices';

export const words = (s) => String(s || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
export const nameOf = (o) => String(o.market || o.marketName || o.statType || o.propType || o.name || o.type || o.stat || o.key || o.label || '');
export const catOf = (o) => String(o.categoryMapping || o.category || '');
// A period's or a window's line ("1st Period Shots", "saves in the first 10 minutes") is no game line.
export const NOT_GAME = /\b(1st|2nd|3rd|first|second|third)\b|\bperiod\b|\bp[1-3]\b|\bminutes?\b|\bmins?\b|\bovertime\b|\bshootout\b/;
const DFS_BOOK = /pick\s*6|prizepicks|underdog|sleeper|dabble|betr\b|parlay\s*play|chalkboard|pick'?em/i;
// The book the plays are made at: its price is the one read when it prices the line.
export const PREFERRED_BOOK = /fan\s*duel/i;
export const isDfsBook = (book) => DFS_BOOK.test(String(book || ''));
const sideOf = (o) => { const s = String(o.selectionLine ?? o.side ?? o.selection ?? '').toLowerCase(); return /under|^no$|^u$/.test(s) ? 'under' : 'over'; };
export const lists = (p) => [p?.odds, p?.props, p?.markets, p?.playerProps, p?.lines, p?.propOdds].filter(Array.isArray);
const r3 = (v) => (v == null ? null : +Number(v).toFixed(3));

/** The over's implied probability with the vig split when both sides are priced; how far it sits from a toss-up. */
const overProb = (x) => { const o = x.odds != null ? impliedProb(x.odds) : null; const u = x.underOdds != null ? 1 - impliedProb(x.underOdds) : null; return o != null && u != null ? (o + u) / 2 : o ?? u; };
const balance = (x) => { const p = overProb(x); return p == null ? 1 : Math.round(Math.abs(p - 0.5) * 100) / 100; };

/**
 * The main line of a ladder (rows sorted by line): of the lines a sportsbook prices, those flagged main, the one priced
 * nearest a coin flip, then the one priced both ways, by the most books, the median, the lower. A pick'em product's line
 * is the main only when no sportsbook prices any line (Vincent, 2026-12-15, after Luke Hughes's 3+ read against
 * PrizePicks' "over 2 at -137", the toss-up line, when FanDuel had o2.5 at +132: the edge printed -11 for a +4; 10 of
 * Dec 15's 211 priced skaters).
 */
export function pickMain(rows) {
  const real = rows.filter((x) => !DFS_BOOK.test(String(x.book || '')));
  const cands = real.length ? real : rows;
  const mains = cands.filter((x) => x.main);
  const pool = mains.length ? mains : cands;
  const sides = (x) => (x.odds != null ? 1 : 0) + (x.underOdds != null ? 1 : 0);
  const mid = pool[Math.floor((pool.length - 1) / 2)].line;
  return [...pool].sort((a, b) => balance(a) - balance(b) || sides(b) - sides(a) || (b.books || 0) - (a.books || 0) || Math.abs(a.line - mid) - Math.abs(b.line - mid) || a.line - b.line)[0];
}

/**
 * A stored market read (`propLinesOf`'s answer, saved by the morning's pull) with its main line re-picked by `pickMain`:
 * the files stored before 2026-12-15 can name a pick'em product's line the main while a sportsbook prices another. The
 * read as stored when its main is a sportsbook's, or no sportsbook prices a line.
 */
export function bookMain(read) {
  if (!read || !isDfsBook(read.book) || !read.lines?.length) return read;
  const rows = [...read.lines].filter((x) => x && x.line != null).sort((a, b) => a.line - b.line);
  if (!rows.length) return read;
  const pick = pickMain(rows);
  if (!pick || isDfsBook(pick.book) || (pick.line === read.line && pick.book === read.book)) return read;
  return { ...read, line: pick.line, odds: pick.odds ?? null, underOdds: pick.underOdds ?? null, book: pick.book || null, underBook: pick.underBook || null, prices: pick.prices || null, books: pick.books ?? null, isMain: !!pick.main, implied: r3(pick.odds != null ? impliedProb(pick.odds) : null) };
}

// FanDuel's over price on a line: the line's own when FanDuel's (propLinesOf takes FanDuel's price first), else FanDuel's
// among its `prices`; null when FanDuel does not price it.
export const isFanDuel = (book) => PREFERRED_BOOK.test(String(book || ''));
const fanDuelOdds = (x) => (isFanDuel(x?.book) ? x.odds ?? null : (x?.prices || []).find((q) => isFanDuel(q?.book) && q?.odds != null)?.odds ?? null);
// A ladder's lines with FanDuel's price alone, the lines FanDuel does not price dropped. The under stays only when it is
// FanDuel's (`underBook`, stored by the pull since 2026-12-18; a file before it names no book for the under, so none:
// Adin Hill's test line had FanDuel's over and DraftKings' under).
const fanDuelRows = (lines) => (lines || []).filter((x) => x && x.line != null).map((x) => {
  const odds = fanDuelOdds(x);
  if (odds == null) return null;
  const { prices, ...rest } = x;
  return { ...rest, odds, underOdds: isFanDuel(x.underBook) ? x.underOdds ?? null : null, book: 'FanDuel' };
}).filter(Boolean).sort((a, b) => a.line - b.line);

/**
 * A stored market read with FanDuel's prices alone (Vincent, 2026-12-18: "Rinzel is not +1000 on FD", then "FanDuel
 * only"): the ladder cut to the lines FanDuel prices, the main re-picked among them (`pickMain`), every price FanDuel's;
 * null when FanDuel prices none. The stored file keeps every book's (the best first when FanDuel has none); every page
 * and the History tab's book check read through this (`skaterPropFor`, `savesLineFor`). PropFinder sends FanDuel's 4+
 * shots on 1–5% of skaters a night (Dec 8 – 18), so a 4+ price is mostly none.
 */
export function fanDuelOnly(read) {
  if (!read) return null;
  const src = read.lines?.length ? read.lines : [{ line: read.line, odds: read.odds, underOdds: read.underOdds, book: read.book, underBook: read.underBook, prices: read.prices, books: read.books, main: read.isMain }];
  const rows = fanDuelRows(src);
  if (!rows.length) return null;
  const pick = pickMain(rows);
  return { ...read, line: pick.line, odds: pick.odds, underOdds: pick.underOdds ?? null, book: 'FanDuel', underBook: pick.underOdds != null ? 'FanDuel' : null, prices: null, books: pick.books ?? null, isMain: !!pick.main, implied: r3(impliedProb(pick.odds)), lines: rows };
}

/** The anytime-goal read (`goalLineOf`) with FanDuel's price alone, or null when FanDuel does not price him to score. */
export function fanDuelGoal(goal) {
  if (!goal) return null;
  const odds = fanDuelOdds(goal);
  if (odds == null) return null;
  const under = isFanDuel(goal.underBook) ? goal.underOdds ?? null : null;
  return { ...goal, odds, underOdds: under, book: 'FanDuel', underBook: under != null ? 'FanDuel' : null, dfs: false, prices: null, implied: r3(impliedProb(odds)), ...(goal.lines ? { lines: fanDuelRows(goal.lines) } : {}) };
}

/**
 * The lines of one market on a player: `isItem(o)` says which items belong to it; `defaultLine` stands in for an item
 * without a line (an anytime-goal item is a yes / no at 0.5). { line, odds, underOdds, book, books, isMain, implied,
 * lines: [{ line, odds, underOdds, books, main }] } or null when he has none.
 */
export function propLinesOf(p, isItem, { defaultLine = null } = {}) {
  const grouped = new Map();
  const legacy = [];
  for (const list of lists(p)) for (const o of list) {
    if (!o || typeof o !== 'object' || !isItem(o)) continue;
    if (o.points != null || o.selectionLine != null || o.sportsbook != null) {
      const line = parseNumber(o.points ?? o.line ?? o.value ?? o.threshold ?? o.handicap) ?? defaultLine;
      if (line == null) continue;
      const g = grouped.get(line) || { line, over: [], under: [], main: false };
      g[sideOf(o)].push({ price: parseOdds(o.price ?? o.odds ?? o.americanOdds), book: o.sportsbook || o.book || o.bookmaker || o.provider || null });
      if (o.isMain) g.main = true;
      grouped.set(line, g);
    } else {
      const line = parseNumber(o.line ?? o.value ?? o.threshold ?? o.point ?? o.handicap ?? o.total) ?? defaultLine;
      if (line == null) continue;
      // A quote that is no price (lib/picks/prices.js) is dropped.
      const pair = realPair(parseOdds(o.overOdds ?? o.over ?? o.overPrice ?? o.yes ?? o.odds ?? o.price ?? o.americanOdds), parseOdds(o.underOdds ?? o.under ?? o.underPrice ?? o.no));
      if (pair.odds == null && pair.underOdds == null) continue;
      const book = o.book || o.sportsbook || o.bookmaker || o.provider || null;
      legacy.push({ line, odds: pair.odds, underOdds: pair.underOdds, book, underBook: pair.underOdds != null ? book : null, books: 1, main: true });
    }
  }
  // A sportsbook's price before a pick'em product's (its even-money over is no price a book offers; lib/picks/propfinder.js
  // DFS_BOOK, copied: importing it would close a cycle); a line only a pick'em product prices still reads.
  // …and the book the plays are made at before any other (PREFERRED_BOOK: FanDuel, Vincent 2026-12-07), so the edge is
  // read against a price he can take rather than the best one anywhere.
  const best = (sides) => {
    const priced = sides.filter((x) => x.price != null);
    const own = priced.filter((x) => PREFERRED_BOOK.test(String(x.book || '')));
    const books = priced.filter((x) => !DFS_BOOK.test(String(x.book || '')));
    return (own.length ? own : books.length ? books : priced).sort((a, b) => b.price - a.price)[0] || null;
  };
  // Every book's over price on the line, the best first (one a book).
  const pricesOf = (sides) => {
    const by = new Map();
    for (const x of sides) if (x.price != null && x.book && !(by.get(x.book) >= x.price)) by.set(x.book, x.price);
    return [...by].map(([book, odds]) => ({ book, odds })).sort((a, b) => b.odds - a.odds);
  };
  const rows = [...legacy];
  for (const g0 of grouped.values()) {
    // The quotes that are no price out first (lib/picks/prices.js: an exchange's 99¢ / 99¢, anything at 98% or steeper).
    const g = { ...g0, ...saneQuotes(g0.over, g0.under) };
    const over = best(g.over); const under = best(g.under);
    if (!over && !under) continue;
    rows.push({ line: g.line, odds: over?.price ?? null, underOdds: under?.price ?? null, book: over?.book || under?.book || null, underBook: under?.book || null, prices: pricesOf(g.over), books: new Set([...g.over, ...g.under].map((x) => x.book).filter(Boolean)).size, main: g.main });
  }
  if (!rows.length) return null;
  rows.sort((a, b) => a.line - b.line);
  const pick = pickMain(rows);
  const { main, ...rest } = pick;
  return { ...rest, isMain: main, implied: r3(pick.odds != null ? impliedProb(pick.odds) : null), lines: rows.map(({ line, odds, underOdds, book, underBook, books, main: m, prices }) => ({ line, odds, underOdds, book: book || null, ...(underBook ? { underBook } : {}), books, main: m, ...(prices?.length > 1 ? { prices } : {}) })) };
}
