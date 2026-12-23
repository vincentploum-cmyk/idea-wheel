// The market read (Vincent, 2026-12-14: "our model is just copying whatever the books know … We should be smarter and find
// ways to beat the books for NBA"): a line the books price both ways starts from their no-vig chance and moves toward the
// board's own by the trust the graded nights earned; the best bets are the prices that beat that read; a book no bet is
// placed at prices nothing; the Mispriced tab shows the Model beside it; the closing-line log grades the picks against the
// close. docs/audits/2026-12-14-nba-beat-the-books.md.
import { describe, expect, test } from '@jest/globals';
import { marketChance, fitMarketRead, marketReadChecked, marketTrust, calibrationOf, MARKET_MIN, TRUST_CAP } from '../lib/picks/calibration';
import { nbaBoard, buildBoard, COCKTAIL, COCKTAIL_BEFORE_MARKET_READ, MARKET_READ } from '../lib/nba/picks';
import { playerProps } from '../lib/nba/propfinder-nba';
import { isNoBetBook, isStaleBook } from '../lib/picks/propfinder';
import { mispricedRows } from '../lib/picks/mispriced';
import { mergeClvLog, gradeClv, pickClv, clvRecordLine, clvReadsOf, CLV_VERSION } from '../lib/picks/clv';
import { impliedProb } from '../lib/nfl/odds';

const logit = (p) => Math.log(p / (1 - p));
const sigma = (z) => 1 / (1 + Math.exp(-z));
function rng(seed = 7) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
const night = (i) => `2026-11-${String(1 + i).padStart(2, '0')}`;

/** Graded two-sided rungs whose truth is σ(logit(q) + trust · (logit(p) − logit(q))). */
function marketRungs({ nights = 10, perNight = 200, trust = 0.3, mainTrust = trust, seed = 7 } = {}) {
  const r = rng(seed);
  const out = [];
  for (let i = 0; i < nights; i++) {
    for (let k = 0; k < perNight; k++) {
      const q = 0.3 + 0.4 * r();
      const p = sigma(logit(q) + (r() - 0.5) * 2.4);   // the board's own read, up to ±1.2 logits off the books'
      const main = k % 4 === 0;   // one rung in four is his main line
      out.push({ slate: night(i), key: `p${k >> 2}`, main, p, market: q, hit: r() < sigma(logit(q) + (main ? mainTrust : trust) * (logit(p) - logit(q))) ? 1 : 0 });
    }
  }
  return out;
}

describe('the market read: the books’ no-vig chance moved toward the board’s by its trust', () => {
  test('marketChance: the books’ at trust 0, the board’s at trust 1, the margin `a` on the logit', () => {
    expect(marketChance(0.7, 0.5, { trust: 0 })).toBe(0.5);
    expect(marketChance(0.7, 0.5, { trust: 1 })).toBe(0.7);
    const quarter = marketChance(0.7, 0.5, { trust: 0.25 });
    expect(quarter).toBeCloseTo(sigma(0.25 * logit(0.7)), 3);
    expect(quarter).toBeGreaterThan(0.5);
    expect(quarter).toBeLessThan(0.56);
    expect(marketChance(0.7, 0.5, { a: 0.1, trust: 0 })).toBeCloseTo(sigma(0.1), 3);
    expect(marketChance(0.7, 0, { trust: 0.3 })).toBeNull();
    expect(marketChance(0.7, 1, { trust: 0.3 })).toBeNull();
    expect(marketChance(null, 0.5, { trust: 0.3 })).toBeNull();
  });

  test('fitMarketRead finds the trust the nights hold, none under MARKET_MIN, never below 0', () => {
    const list = marketRungs({ trust: 0.3 });
    const fit = fitMarketRead(list.map((x) => [x.p, x.market, x.hit]), 0.25);
    expect(fit.n).toBe(2000);
    expect(fit.trust).toBeGreaterThan(0.15);
    expect(fit.trust).toBeLessThan(0.45);
    expect(Math.abs(fit.a)).toBeLessThan(0.15);
    expect(fitMarketRead(list.slice(0, MARKET_MIN.n - 1).map((x) => [x.p, x.market, x.hit]), 0.25)).toBeNull();
    // The board's read pointing the wrong way: the trust falls to 0, never a negative weight.
    const wrong = marketRungs({ trust: -0.6, seed: 11 });
    expect(fitMarketRead(wrong.map((x) => [x.p, x.market, x.hit]), 0.25).trust).toBe(0);
  });

  test('fitMarketRead: the trust stops TRUST_CAP over the audit’s, and says what it was before', () => {
    const fit = fitMarketRead(marketRungs({ trust: 0.7 }).map((x) => [x.p, x.market, x.hit]), 0.2);
    expect(fit.trust).toBeCloseTo(0.2 + TRUST_CAP, 4);
    expect(fit.free).toBeGreaterThan(0.5);
    expect(fitMarketRead(marketRungs({ trust: 0.25 }).map((x) => [x.p, x.market, x.hit]), 0.2).free).toBeUndefined();
  });

  test('marketReadChecked: the fit is used only on a clear gain over the audit’s trust on the held-out main lines, from 14 nights', () => {
    const held = marketReadChecked(marketRungs({ trust: 0.7, nights: 16, perNight: 1200 }), 0.05);
    expect(held.nights).toBe(16);
    expect(held.check).toMatchObject({ from: night(16 - MARKET_MIN.check), n: MARKET_MIN.check * 300 });
    expect(held.check.z).toBeGreaterThanOrEqual(MARKET_MIN.z);
    expect(held.use).toBe(true);
    expect(held.trust).toBeCloseTo(0.05 + TRUST_CAP, 4);
    const short = marketReadChecked(marketRungs({ trust: 0.7, nights: MARKET_MIN.nights - 1, perNight: 1200 }), 0.05);
    expect(short.check).toBeNull();
    expect(short.use).toBe(false);
  });

  test('marketReadChecked: trust earned on the alternates alone is not used (threes and rebounds, 2026-12-22)', () => {
    const alt = marketReadChecked(marketRungs({ trust: 0.7, mainTrust: 0, nights: 16, perNight: 1200 }), 0.1);
    expect(alt.free).toBeGreaterThan(0.4);
    expect(alt.check.z).toBeLessThan(MARKET_MIN.z);
    expect(alt.use).toBe(false);
  });

  test('marketTrust: the fit where it is used, else the audit’s per market; none without a market read', () => {
    expect(marketTrust(null, 'pts', null)).toBeNull();
    expect(marketTrust(null, 'pts', MARKET_READ)).toEqual({ a: 0, trust: 0.25, from: 'audit' });
    expect(marketTrust(null, 'tpm', MARKET_READ)).toEqual({ a: 0, trust: 0.1, from: 'audit' });
    expect(marketTrust(null, 'q1_pts', MARKET_READ)).toEqual({ a: 0, trust: MARKET_READ.trust.default, from: 'audit' });
    const cal = { reads: { market: { rungs: { pts: { a: -0.02, trust: 0.31, use: true, check: { z: 2 } }, tpm: { a: 0.09, trust: 0.5, use: true, check: { prior: 0.1402, fitted: 0.1391 } }, reb: { a: 0, trust: 0.5, use: false } } } } };
    expect(marketTrust(cal, 'pts', MARKET_READ)).toEqual({ a: -0.02, trust: 0.31, from: 'fit' });
    expect(marketTrust(cal, 'reb', MARKET_READ)).toEqual({ a: 0, trust: 0.2, from: 'audit' });
    // A fit stored under the old check (no z) falls back to the audit's at once.
    expect(marketTrust(cal, 'tpm', MARKET_READ)).toEqual({ a: 0, trust: 0.1, from: 'audit' });
  });

  test('calibrationOf: a rung priced both ways by enough books teaches the market read, not the book anchor', () => {
    const r = rng(3);
    const graded = Array.from({ length: 8 }, (_, i) => ({
      key: night(i), finals: 1, plays: [],
      rungs: Array.from({ length: 400 }, (_, k) => {
        const two = k % 2 === 0;
        const p = 0.3 + 0.4 * r();
        return { market: 'reb', p, hit: r() < p ? 1 : 0, odds: -120, books: two ? 12 : 2, ...(two ? { noVig: 0.52 } : {}) };
      }),
    }));
    const cal = calibrationOf(graded, { marketRead: MARKET_READ });
    expect(cal.reads.market.rungs.reb.n).toBe(1600);
    expect(cal.reads.anchor.rungs.reb.n).toBe(1600);
    // Without the market read every priced rung is the anchor's, and there is no market read.
    const before = calibrationOf(graded);
    expect(before.reads.market).toBeUndefined();
    expect(before.reads.anchor.rungs.reb.n).toBe(3200);
  });
});

describe('the market read on the NBA board', () => {
  const live = [{ id: 'g1', date: '2026-10-21T23:30Z', away: 'BOS', home: 'NY', final: false, state: 'pre' }];
  const log = (date, pts, reb) => ({ date, season: 2026, type: 'REG', opp: 'NY', pts, reb, ast: 5, tpm: 3, stl: 1, blk: 0, tov: 2, pra: pts + reb + 5, min: 34 });
  const logs = [[30, 11], [25, 12], [33, 10], [28, 12], [19, 11], [31, 13], [27, 10], [35, 12]].map(([p, r], i) => log(`2026-10-${String(20 - i).padStart(2, '0')}`, p, r));
  const pfWith = (props) => ({ at: '2026-10-21T14:00:00Z', data: { players: [{ id: 'p1', name: 'Jayson Tatum', key: 'jayson tatum', team: 'BOS', pos: 'SF', games: logs, props }], defense: null } });
  const build = (props, cocktail = COCKTAIL) => nbaBoard(cocktail).buildBoard({ date: '2026-10-21', season: 2026, games: live, sheets: [], pf: pfWith(props), results: {}, model: { trees: [] } });
  const tatum = (b) => b.games[0].sides.BOS.players[0];
  // His rebounds: 11.4 a game against the books' 8.5, priced both ways by 14 books at a 58% no-vig chance for the over.
  const two = { market: 'reb', line: 8.5, odds: -125, underOdds: 110, book: 'FanDuel', underBook: 'BetMGM', books: 14, fair: 0.58, fairBooks: 12 };

  test('a rung the books price both ways prints the market read: the books’ chance moved toward the board’s by the trust', () => {
    const b = build([two]);
    const rung = tatum(b).ladders.reb.find((r) => r.main);
    expect(rung.marketRead).toEqual({ trust: 0.2, a: 0, from: 'audit' });
    expect(rung.noVig).toBe(0.58);
    expect(rung.p).toBeCloseTo(marketChance(rung.raw, 0.58, { trust: 0.2 }), 3);
    expect(rung.raw).toBeGreaterThan(rung.p);   // the board's stated chance is past the books'; the print sits between
    expect(rung.p).toBeGreaterThan(0.58);
    expect(rung.own).toBeGreaterThan(0.58);
    // Both sides read: the over's value and the under's.
    expect(rung.ev).not.toBeNull();
    expect(rung.evUnder).not.toBeNull();
    expect(rung).toMatchObject({ book: 'FanDuel', underBook: 'BetMGM' });
    // The range carries the read for the card and the Mispriced tab.
    expect(tatum(b).ranges.reb).toMatchObject({ noVig: 0.58, books: 14, marketRead: { trust: 0.2 }, own: rung.own, p: rung.p, underOdds: 110 });
  });

  test('the play on that line prints the rung’s chance, its stated one kept as raw', () => {
    const b = build([two]);
    const rung = tatum(b).ladders.reb.find((r) => r.main);
    const over = tatum(b).plays.find((x) => x.market === 'reb' && x.side === 'over');
    expect(over).toMatchObject({ marketRead: true, p: rung.p, noVig: 0.58, own: rung.own, book: 'FanDuel' });
    expect(over.edge).toBeCloseTo(rung.p - impliedProb(-125), 3);
  });

  test('a best bet is a price past the market read by 3 points; it names the book and the market’s chance beside ours', () => {
    const b = build([two]);
    const rung = tatum(b).ladders.reb.find((r) => r.main);
    const row = b.best.find((x) => x.market === 'reb');
    // Over at -125 (55.6%) on a read of ~60%: past the 3-point floor.
    expect(rung.p - impliedProb(-125)).toBeGreaterThan(0.03);
    expect(row).toMatchObject({ side: 'over', line: 8.5, odds: -125, book: 'FanDuel', marketRead: true, noVig: 0.58, own: rung.own, p: rung.p, raw: null });
    // The same disagreement at a price past the read: no best bet.
    const dear = build([{ ...two, odds: -160, underOdds: 130 }]);
    expect(dear.best.filter((x) => x.market === 'reb')).toEqual([]);
  });

  test('an under is read too, at the under’s book; a side under 50% on the read is no best bet', () => {
    // o12.5 rebounds: the books at 45% for the over, the board's own read lower; the under at +105 (48.8%) at Caesars.
    const b = build([{ ...two, line: 12.5, odds: -125, underOdds: 105, book: 'DraftKings', underBook: 'Caesars', fair: 0.45 }]);
    const rung = tatum(b).ladders.reb.find((r) => r.main);
    expect(rung.marketRead).toBeTruthy();
    expect(1 - rung.p).toBeGreaterThan(0.55);
    expect(1 - rung.p - impliedProb(105)).toBeGreaterThan(0.03);
    const under = b.best.find((x) => x.market === 'reb' && x.side === 'under');
    expect(under).toMatchObject({ odds: 105, book: 'Caesars', noVig: 0.55, own: expect.any(Number), marketRead: true });
    expect(under.p).toBeCloseTo(1 - rung.p, 3);
    expect(under.own).toBeCloseTo(1 - rung.own, 3);
    // The books at 66%: the under reads near 41% — a price of +260 beats it, but a side the read gives under half is no best bet.
    const long = build([{ ...two, line: 12.5, odds: -250, underOdds: 260, fair: 0.66 }]);
    expect(1 - tatum(long).ladders.reb.find((r) => r.main).p).toBeLessThan(0.5);
    expect(long.best.filter((x) => x.market === 'reb')).toEqual([]);
  });

  test('a line priced one way or by under five books makes no best bet; the cocktail before the market read still makes one', () => {
    const thin = { market: 'reb', line: 8.5, odds: -110, underOdds: -110, books: 3, fair: 0.5, fairBooks: 2 };
    const b = build([thin]);
    const rung = tatum(b).ladders.reb.find((r) => r.main);
    expect(rung.marketRead).toBeUndefined();
    expect(b.best.filter((x) => x.market === 'reb')).toEqual([]);
    const old = build([thin], COCKTAIL_BEFORE_MARKET_READ);
    expect(old.best.filter((x) => x.market === 'reb').length).toBe(1);
  });

  test('the projection is the board’s own: no line blend on the site’s cocktail', () => {
    expect(COCKTAIL.lineBlend).toBeNull();
    const b = build([{ market: 'pts', line: 24.5, odds: -110, underOdds: -110, books: 14, fair: 0.5, fairBooks: 12 }]);
    expect(tatum(b).ranges.pts.lineRead).toBeUndefined();
  });

  test('a price at a book no bet is placed at (Polymarket) is none: that side keeps no price and makes no pick', () => {
    expect(isNoBetBook('Polymarket')).toBe(true);
    expect(isNoBetBook('Polymarket (USA)')).toBe(false);
    expect(isNoBetBook('FanDuel')).toBe(false);
    for (const book of ['Pinnacle', 'Bovada', 'Betano', 'bwin', 'Unibet', 'Stake', 'William Hill']) expect(isNoBetBook(book)).toBe(true);
    expect(isStaleBook('Polymarket')).toBe(true);
    expect(isStaleBook('Pinnacle')).toBe(false);
    // A stored pull whose best over was Polymarket's stale quote, the under at BetMGM.
    const b = build([{ ...two, odds: 177, book: 'Polymarket' }]);
    const rung = tatum(b).ladders.reb.find((r) => r.main);
    expect(rung.odds).toBeNull();
    expect(rung.underOdds).toBe(110);
    expect(rung.book).toBeUndefined();
    expect(rung.underBook).toBe('BetMGM');
    expect(b.best.filter((x) => x.market === 'reb' && x.side === 'over')).toEqual([]);
    const over = tatum(b).plays.find((x) => x.market === 'reb' && x.side === 'over');
    expect(over?.odds ?? null).toBeNull();
    // A pull stored before the pull's check: its ladder rows name no book, the main row carrying Polymarket's over all the same.
    const stored = build([{ ...two, odds: 169, book: 'Polymarket', lines: [{ line: 7.5, odds: -240, underOdds: 170, books: 20, main: false, fair: 0.7 }, { line: 8.5, odds: 169, underOdds: 110, books: 14, main: true, fair: 0.58 }] }]);
    expect(tatum(stored).ladders.reb.find((r) => r.main)).toMatchObject({ odds: null, underOdds: 110, underBook: 'BetMGM' });
    expect(stored.best.filter((x) => x.market === 'reb' && x.side === 'over')).toEqual([]);
    // Both sides at Polymarket: no price at all.
    const both = build([{ ...two, odds: 177, underOdds: 150, book: 'Polymarket', underBook: undefined }]);
    expect(tatum(both).ladders.reb.find((r) => r.main)).toMatchObject({ odds: null, underOdds: null });
  });

  test('the pull: Polymarket out of the best price and the no-vig chance, an offshore book in the no-vig chance alone', () => {
    const item = (book, side, price, points) => ({ market: 'Player Rebounds', categoryMapping: 'rebounds', sportsbook: book, selectionLine: side, price, points, isMain: true });
    const [row] = playerProps({ odds: [
      item('DraftKings', 'over', -120, 8.5), item('DraftKings', 'under', -102, 8.5),
      item('FanDuel', 'over', -118, 8.5), item('FanDuel', 'under', -104, 8.5),
      item('Polymarket', 'over', 177, 8.5), item('Polymarket', 'under', -230, 8.5),
    ] });
    expect(row).toMatchObject({ odds: -118, underOdds: -102, book: 'FanDuel', underBook: 'DraftKings', books: 2, fairBooks: 2 });
    expect(row.fair).toBeGreaterThan(0.5);
    expect(row.fair).toBeLessThan(0.53);
    // Pinnacle's pair (the over at -105, past FanDuel's -118) counts in the books' chance, never as the price to take.
    const [sharp] = playerProps({ odds: [
      item('DraftKings', 'over', -120, 8.5), item('DraftKings', 'under', -102, 8.5),
      item('FanDuel', 'over', -118, 8.5), item('FanDuel', 'under', -104, 8.5),
      item('Pinnacle', 'over', -105, 8.5), item('Pinnacle', 'under', -115, 8.5),
    ] });
    expect(sharp).toMatchObject({ odds: -118, underOdds: -102, book: 'FanDuel', underBook: 'DraftKings', books: 3, fairBooks: 3 });
    expect(sharp.fair).toBeLessThan(row.fair);
    // A line only an offshore book prices has no price to take: no line.
    expect(playerProps({ odds: [item('Bovada', 'over', -110, 8.5), item('Bovada', 'under', -110, 8.5)] })).toEqual([]);
  });
});

describe('the Mispriced rows on the market read', () => {
  const rung = (line, extra = {}) => ({ line, odds: -125, underOdds: 105, books: 14, noVig: 0.58, p: 0.6, own: 0.68, marketRead: { trust: 0.2, a: 0, from: 'audit' }, book: 'FanDuel', underBook: 'BetMGM', ...extra });
  const board = {
    games: [{ id: 'g1', date: '2099-01-01T00:00:00Z', away: 'BOS', home: 'NY', final: false, state: 'pre', sides: { BOS: { team: 'BOS', opp: 'NY', venue: 'A', players: [{ key: 'jt', player: 'Jayson Tatum', pos: 'SF', plays: [
      { market: 'dd', side: 'yes', line: 0.5, p: 0.3, odds: 300, book: 'DraftKings' },
    ], ladders: {
      reb: [rung(8.5, { main: true }), rung(9.5, { main: false, odds: 120, underOdds: -145, noVig: 0.44, p: 0.47, own: 0.55 })],
      ast: [{ line: 4.5, main: true, odds: -110, books: 1, p: 0.6 }],
    } }] } } }],
  };
  test('a market-read row names its book, the books’ consensus and the Model; its under reads on alternates too', () => {
    const rows = mispricedRows(board, { now: Date.parse('2026-12-14T12:00:00Z') });
    const over = rows.find((r) => r.id === 'jt|reb|8.5|over');
    expect(over).toMatchObject({ book: 'FanDuel', noVig: 0.58, own: 0.68, p: 0.6, marketRead: true, books: 14 });
    const under = rows.find((r) => r.id === 'jt|reb|8.5|under');
    expect(under).toMatchObject({ book: 'BetMGM', noVig: 0.42, own: 0.32, marketRead: true });
    expect(under.p).toBeCloseTo(0.4, 3);
    expect(rows.find((r) => r.id === 'jt|reb|9.5|under')).toMatchObject({ book: 'BetMGM', noVig: 0.56, main: false });
    // The one-book line and the yes play stay on the NFL's way of reading…
    expect(rows.find((r) => r.id === 'jt|ast|4.5|over')).toBeTruthy();
    expect(rows.find((r) => r.side === 'yes')).toBeTruthy();
    // … and off the NBA's tab, which shows the market read alone.
    const only = mispricedRows(board, { now: Date.parse('2026-12-14T12:00:00Z'), marketOnly: true });
    expect(only.every((r) => r.marketRead)).toBe(true);
    expect(only.map((r) => r.id).sort()).toEqual(['jt|reb|8.5|over', 'jt|reb|8.5|under', 'jt|reb|9.5|over', 'jt|reb|9.5|under']);
  });
});

describe('the closing-line log', () => {
  const T0 = Date.parse('2026-12-14T15:00:00Z');
  const tip = '2026-12-15T00:00:00Z';
  const mr = { trust: 0.2, a: 0, from: 'audit' };
  const boardAt = ({ noVig, line = 8.5, odds = -125, pick = true, alt = null }) => ({
    date: '2026-12-14',
    games: [{ id: 'g1', date: tip, away: 'BOS', home: 'NY', final: false, state: 'pre', sides: { BOS: { team: 'BOS', players: [{ key: 'jt', player: 'Jayson Tatum', ladders: { reb: [
      { line, main: true, odds, underOdds: 105, books: 14, noVig, p: 0.6, own: 0.68, marketRead: mr, book: 'FanDuel', underBook: 'BetMGM' },
      ...(alt ? [{ line: alt.line, main: false, odds: alt.odds, underOdds: alt.underOdds, books: 10, noVig: alt.noVig, p: alt.noVig, own: 0.66, marketRead: mr }] : []),
      { line: 12.5, main: false, odds: 300, books: 2, p: 0.2 },
    ] } }, { key: 'out', player: 'Out Guy', out: true, ladders: { reb: [{ line: 3.5, main: true, noVig: 0.5, books: 9, marketRead: mr, p: 0.5 }] } }] } } }],
    best: pick ? [{ game: 'g1', key: 'jt', market: 'reb', line, side: 'over', odds, book: 'FanDuel', p: 0.6, edge: 0.044, ev: 0.08, marketRead: true }] : [],
  });

  test('a main line opens a row at its first read, a later read moves its close, the first pick keeps its price', () => {
    expect(clvReadsOf(boardAt({ noVig: 0.58 }).games[0]).map((x) => x.id)).toEqual(['jt|reb|8.5']);   // the market read alone, the out player's off
    const a = mergeClvLog(null, boardAt({ noVig: 0.58 }), { now: T0, pullAt: '2026-12-14T14:47:00Z' });
    expect(a).toMatchObject({ logged: 1, late: 0, rows: 1 });
    expect(a.log.version).toBe(CLV_VERSION);
    const row0 = a.log.games.g1.rows['jt|reb|8.5'];
    expect(row0.first).toMatchObject({ noVig: 0.58, odds: -125, own: 0.68, p: 0.6, books: 14, book: 'FanDuel', pullAt: '2026-12-14T14:47:00Z' });
    expect(row0.pick).toMatchObject({ side: 'over', odds: -125, book: 'FanDuel', edge: 0.044 });
    expect(row0.pickNow).toBe('over');
    // The evening read: the books moved to 62%, the price to -145, the pick left the list.
    const b = mergeClvLog(a.log, boardAt({ noVig: 0.62, odds: -145, pick: false }), { now: T0 + 6 * 3600e3 });
    const row1 = b.log.games.g1.rows['jt|reb|8.5'];
    expect(row1.first.noVig).toBe(0.58);
    expect(row1.last).toMatchObject({ noVig: 0.62, odds: -145 });
    expect(row1.pick).toMatchObject({ odds: -125 });
    expect(row1.pickNow).toBeNull();
    // After the tip: nothing written over the logged game.
    const c = mergeClvLog(b.log, boardAt({ noVig: 0.9 }), { now: Date.parse(tip) + 60e3 });
    expect(c).toMatchObject({ logged: 0, frozen: 1 });
    expect(c.log.games.g1.rows['jt|reb|8.5'].last.noVig).toBe(0.62);
    // A game first read after its tip stays out.
    expect(mergeClvLog(null, boardAt({ noVig: 0.6 }), { now: Date.parse(tip) + 60e3 })).toMatchObject({ logged: 0, late: 1 });
  });

  test('the main line moved: the old line’s close is read off its alternate rung, the new main line opens its own row', () => {
    const a = mergeClvLog(null, boardAt({ noVig: 0.58 }), { now: T0 });
    const b = mergeClvLog(a.log, boardAt({ noVig: 0.5, line: 9.5, odds: -110, pick: false, alt: { line: 8.5, odds: -160, underOdds: 130, noVig: 0.63 } }), { now: T0 + 3600e3 });
    const rows = b.log.games.g1.rows;
    expect(rows['jt|reb|8.5']).toMatchObject({ mainLine: 9.5, last: { noVig: 0.63, odds: -160 } });
    expect(rows['jt|reb|9.5'].first.noVig).toBe(0.5);
  });

  test('graded: the pick against the close, the market moving the model’s way, the chances on the results', () => {
    const a = mergeClvLog(null, boardAt({ noVig: 0.58 }), { now: T0 });
    const b = mergeClvLog(a.log, boardAt({ noVig: 0.62, odds: -145 }), { now: T0 + 6 * 3600e3 });
    const row = b.log.games.g1.rows['jt|reb|8.5'];
    const c = pickClv(row, 11);
    // -125 is 55.6%; the close has the over at 62%: +6.4 points of closing-line value, a win at the price.
    expect(c).toMatchObject({ side: 'over', implied: 0.556, open: 0.58, close: 0.62, clv: 0.064, moved: 0.04, seen: true, hit: 1, ret: 0.8, lineMoved: 0 });
    expect(c.closeEv).toBeCloseTo(0.62 * 1.8 - 1, 3);
    const report = gradeClv([{ date: '2026-12-14', game: 'g1', row, actual: 11 }]);
    expect(report.picks.all).toMatchObject({ n: 1, seen: 1, beat: 1, clv: 0.064, graded: 1, hits: 1, roi: 0.8 });
    expect(report.picks.byEdge.e3.n).toBe(1);
    // The model at 68% against the books' 58%: the books moved 4 points its way.
    expect(report.move.all).toMatchObject({ n: 1, moved: 1, agree: 1, toward: 0.04 });
    expect(report.move.all.slope).toBeCloseTo(0.04 / 0.1, 2);
    expect(report.chances.n).toBe(1);
    expect(report.chances.close.brier).toBeCloseTo((1 - 0.62) ** 2, 4);
    expect(report.chances.own.brier).toBeCloseTo((1 - 0.68) ** 2, 4);
    expect(report.byDate).toEqual([{ date: '2026-12-14', games: 1, rows: 1, picks: 1, beat: 1, clv: 0.064, roi: 0.8 }]);
    // Every price by its edge at the first read: the over (60% on -125's 55.6%, 4.4 points) in 3–5 points; the under, a side
    // the read gives under half, in none.
    expect(report.floor.find((b) => b.key === 'f3')).toMatchObject({ n: 1, beat: 1, clv: 0.064 });
    expect(report.floor.reduce((a, b) => a + b.n, 0)).toBe(1);
    expect(clvRecordLine(report)).toMatch(/1 best bet read again before the tip beat the closing no-vig price 100% of the time, \+6\.4 pts on average/);
    expect(clvRecordLine(report)).toMatch(/graded 1-0/);
    expect(clvRecordLine(report)).toMatch(/moved its way 100% of the time/);
    // A box score not in yet: the close still grades, the result waits; a DNP grades nothing.
    expect(pickClv(row, undefined)).toMatchObject({ clv: 0.064, hit: null, ret: null });
    expect(gradeClv([{ date: '2026-12-14', game: 'g1', row, actual: null }]).chances.n).toBe(0);
    // A pick read once (its own close) is no closing-line read, and neither is a second build off the same pull.
    expect(clvRecordLine(gradeClv([{ date: '2026-12-14', game: 'g1', row: a.log.games.g1.rows['jt|reb|8.5'], actual: undefined }]))).toBeNull();
    const pulled = mergeClvLog(null, boardAt({ noVig: 0.58 }), { now: T0, pullAt: '2026-12-14T14:47:00Z' });
    const again = mergeClvLog(pulled.log, boardAt({ noVig: 0.58 }), { now: T0 + 600e3, pullAt: '2026-12-14T14:47:00Z' });
    expect(pickClv(again.log.games.g1.rows['jt|reb|8.5'], undefined).seen).toBe(false);
    const evening = mergeClvLog(again.log, boardAt({ noVig: 0.61 }), { now: T0 + 7 * 3600e3, pullAt: '2026-12-14T22:33:00Z' });
    expect(pickClv(evening.log.games.g1.rows['jt|reb|8.5'], undefined)).toMatchObject({ seen: true, close: 0.61 });
  });
});
