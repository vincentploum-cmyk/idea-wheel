// Quotes that are no price (Vincent, 2026-12-13, on Keenan Allen's receiving ladder at -9900 on every rung: "what is this?"):
// a prediction market or exchange with nobody trading a line quotes 99¢ on both sides — Polymarket (USA)'s -9900 / -9900 on
// all eight of his receiving rungs in the week-14 pull, his only book — and Prophet X, Novig and the rest do the same on a
// thin line. Read as prices they made a 50% no-vig chance, won the main-line pick (the pair nearest a coin flip) and drew
// -9900 on the ladders. Every week of the NFL's pulls carried them (weeks 10–14: 39–203 overs and 120–2,046 unders at
// -9000 or steeper). Dropped wherever a price comes in: lib/picks/propfinder.js (NFL / NBA), lib/nhl-data/prop-lines.js
// (NHL skaters and goalies), the board's stored rungs (lib/picks/board.js) and the Lean rows. Pure; imports the odds alone.
import { impliedProb } from '../nfl/odds';

/**
 * The books the best price is never taken at: no bet is placed there from the US. The offshore books (Bovada, Pinnacle, Stake),
 * the international ones (bwin, Betano, Unibet, which left the US in 2024; William Hill, the international brand — its US
 * book is Caesars, the same items in PropFinder's odds route), and Polymarket's international exchange ("Polymarket (USA)",
 * its US one, stays). Their quotes still make the books' no-vig chance (Pinnacle's are the sharpest there are), Polymarket's
 * excepted (STALE_BOOK). On the NBA's 2026-12-14 slate the best price of 5 of the 9 best bets sat at Betano or bwin.
 * docs/audits/2026-12-14-nba-beat-the-books.md.
 */
export const NO_BET_BOOK = /^(polymarket|pinnacle|bovada|betano|bwin|unibet|stake|william hill)$/i;
export const isNoBetBook = (book) => !!book && NO_BET_BOOK.test(String(book).trim());
/**
 * A book whose quotes sit stale on lines nobody trades, so they make neither the best price nor the no-vig chance:
 * Polymarket's international exchange (its NBA props read 50% over the other 30 books' no-vig chance from morning to evening
 * of 2026-12-14, and its prices topped the best-bets list at +142 to +177 on lines the market had at -130).
 */
export const STALE_BOOK = /^polymarket$/i;
export const isStaleBook = (book) => !!book && STALE_BOOK.test(String(book).trim());

/**
 * `maxHold`: a pair whose two sides add past 1.3 (an overround past 30%; the sportsbooks' pairs run 4–20%, the 99¢ / 99¢
 * pair 98%, the stored junk 45–98%) is no market: its steeper side is no price (Dalton's o187.5 passing yards at +109
 * beside an under at -3333: the under goes, the over stays), and the side left goes too when it is at `maxImplied` (98%,
 * -4900) or steeper (the -9900 / -9900 pair loses both). A quote alone from the start stays however steep (a 25-point
 * scorer's o1.5 at -49900 is a book's real rung), and so does a sane long pair (Drake London's o124.5 receiving yards at
 * +1100, the under at -5641).
 */
export const PRICE_SANITY = Object.freeze({ maxImplied: 0.98, maxHold: 0.3 });

/** Whether an American quote short of `maxImplied`. */
export function realQuote(odds) {
  const p = impliedProb(odds == null ? null : Number(odds));
  return p != null && p < PRICE_SANITY.maxImplied;
}

const overround = (o, u) => { const po = impliedProb(o); const pu = impliedProb(u); return po == null || pu == null ? null : po + pu - 1; };

/**
 * A line's two prices, the ones that are no price nulled: of a pair past 1 + `maxHold` the steeper side, then the other
 * too when it is at `maxImplied` or steeper. `dropped` when anything was nulled — a no-vig chance read off the same quotes
 * is then no read either.
 */
export function realPair(odds, underOdds) {
  let o = odds ?? null; let u = underOdds ?? null;
  if (o == null || u == null) return { odds: o, underOdds: u, dropped: false };
  const h = overround(o, u);
  if (h == null || h <= PRICE_SANITY.maxHold) return { odds: o, underOdds: u, dropped: false };
  if (impliedProb(o) >= impliedProb(u)) { o = null; if (!realQuote(u)) u = null; } else { u = null; if (!realQuote(o)) o = null; }
  return { odds: o, underOdds: u, dropped: true };
}

/**
 * One line's quotes as the pulls group them (`over` / `under`: [{ price, book }]), each book's read through `realPair` on
 * its best over and best under: the side it nulls goes with every quote of that book on that side. A quote without a
 * book or a price stays (the pulls count its book). `dropped`: how many were taken out.
 */
export function saneQuotes(over = [], under = []) {
  const bestOf = (list, book) => list.reduce((m, x) => (x.book === book && x.price != null && (m == null || x.price > m) ? x.price : m), null);
  const cut = { over: new Set(), under: new Set() };
  for (const book of new Set([...over, ...under].map((x) => x?.book).filter(Boolean))) {
    const bo = bestOf(over, book); const bu = bestOf(under, book);
    const c = realPair(bo, bu);
    if (bo != null && c.odds == null) cut.over.add(book);
    if (bu != null && c.underOdds == null) cut.under.add(book);
  }
  let dropped = 0;
  const keep = (list, side) => list.filter((x) => {
    if (x?.price == null) return true;
    const out = !!x.book && cut[side].has(x.book);
    if (out) dropped += 1;
    return !out;
  });
  return { over: keep(over, 'over'), under: keep(under, 'under'), dropped };
}
