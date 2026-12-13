/**
 * @jest-environment node
 */
// Quotes that are no price (Vincent, 2026-12-13, on Keenan Allen's ladder at -9900: "what is this?"; lib/picks/prices.js).
import { describe, expect, test } from '@jest/globals';
import { realQuote, realPair, saneQuotes, PRICE_SANITY } from '../lib/picks/prices';
import { playerProps } from '../lib/nba/propfinder-nba';
import { propLinesOf } from '../lib/nhl-data/prop-lines';

describe('realQuote / realPair', () => {
  test('98% and steeper; a quote alone from the start stays however steep', () => {
    expect(realQuote(-110)).toBe(true);
    expect(realQuote(-4800)).toBe(true);
    expect(realQuote(-4900)).toBe(false);
    expect(realQuote(null)).toBe(false);
    expect(PRICE_SANITY.maxHold).toBe(0.3);
    expect(realPair(-49900, null)).toEqual({ odds: -49900, underOdds: null, dropped: false });
    expect(realPair(-300, -110)).toEqual({ odds: -300, underOdds: -110, dropped: false });   // 27%: a wide pair, kept
  });
  test('the empty exchange pair loses both sides; a sane long pair keeps both', () => {
    expect(realPair(-9900, -9900)).toEqual({ odds: null, underOdds: null, dropped: true });
    expect(realPair(1100, -5641)).toEqual({ odds: 1100, underOdds: -5641, dropped: false });
    expect(realPair(-110, -110)).toEqual({ odds: -110, underOdds: -110, dropped: false });
  });
  test('of a pair past the hold the steeper side goes, then a lone side past 98%', () => {
    expect(realPair(109, -3333)).toEqual({ odds: 109, underOdds: null, dropped: true });
    expect(realPair(-3333, -158)).toEqual({ odds: null, underOdds: -158, dropped: true });
    expect(realPair(-5000, -25641)).toEqual({ odds: null, underOdds: null, dropped: true });
    expect(realPair(null, null)).toEqual({ odds: null, underOdds: null, dropped: false });
  });
});

describe('saneQuotes', () => {
  test('a book’s empty pair goes; the other books stay', () => {
    const over = [{ price: -9900, book: 'Polymarket (USA)' }, { price: -115, book: 'FanDuel' }, { price: null, book: 'Fliff' }];
    const under = [{ price: -9900, book: 'Polymarket (USA)' }, { price: -105, book: 'FanDuel' }];
    const out = saneQuotes(over, under);
    expect(out.over.map((x) => x.book)).toEqual(['FanDuel', 'Fliff']);
    expect(out.under.map((x) => x.book)).toEqual(['FanDuel']);
    expect(out.dropped).toBe(2);
  });
  test('a book’s quote alone stays; a junk pair’s long side stays when it is no certainty', () => {
    const out = saneQuotes([{ price: -24900, book: 'Betano' }, { price: 109, book: 'Novig' }], [{ price: -3333, book: 'Novig' }]);
    expect(out.over.map((x) => x.price)).toEqual([-24900, 109]);
    expect(out.under).toEqual([]);
    expect(out.dropped).toBe(1);
  });
});

// The pull's own reads: Polymarket alone at -9900 both ways on a rung (Keenan Allen's week-14 receiving yards), a line a
// sportsbook prices beside it.
const item = (book, line, side, price, isMain = false) => ({ market: 'Player Points', categoryMapping: 'points', points: line, price, selectionLine: side, sportsbook: book, isMain });

describe('the pulls', () => {
  test('NFL / NBA playerProps: the empty pair prices nothing and is no main line', () => {
    const props = playerProps({ odds: [item('Polymarket (USA)', 24.5, 'over', -9900, true), item('Polymarket (USA)', 24.5, 'under', -9900, true), item('FanDuel', 17.5, 'over', -110, true), item('FanDuel', 17.5, 'under', -110, true)] });
    const pts = props.find((x) => x.market === 'pts');
    expect(pts.line).toBe(17.5);
    expect(pts.odds).toBe(-110);
    expect((pts.lines || []).find((l) => l.line === 24.5)).toBeUndefined();
  });
  test('NHL propLinesOf: Prophet X’s -9900 is dropped, FanDuel’s price stands', () => {
    const p = { odds: [
      { market: 'Shots On Goal', points: 2.5, selectionLine: 'over', sportsbook: 'Prophet X', price: -9900, isMain: true },
      { market: 'Shots On Goal', points: 2.5, selectionLine: 'under', sportsbook: 'Prophet X', price: -9900, isMain: true },
      { market: 'Shots On Goal', points: 2.5, selectionLine: 'over', sportsbook: 'BetMGM', price: -120, isMain: true },
      { market: 'Shots On Goal', points: 2.5, selectionLine: 'under', sportsbook: 'BetMGM', price: -105, isMain: true },
      { market: 'Shots On Goal', points: 3.5, selectionLine: 'over', sportsbook: 'Prophet X', price: -9900 },
      { market: 'Shots On Goal', points: 3.5, selectionLine: 'under', sportsbook: 'Prophet X', price: -9900 },
    ] };
    const out = propLinesOf(p, () => true);
    expect(out.line).toBe(2.5);
    expect(out.odds).toBe(-120);
    expect(out.underOdds).toBe(-105);
    expect(out.books).toBe(1);
    expect(out.lines.map((l) => l.line)).toEqual([2.5]);
  });
});
