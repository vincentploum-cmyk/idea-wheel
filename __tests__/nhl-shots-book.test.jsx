/**
 * The shots edges on Best bets (Vincent, 2026-12-15: "Will I see the shot's edges per game on the best bet view?", then
 * "Yes build both"): the main shots line is a sportsbook's whenever one prices a line, never a pick'em product's
 * toss-up (Luke Hughes read against PrizePicks' "over 2 at -137" while FanDuel had o2.5 at +132), and the Book column
 * is two cells, the 3+ and the 4+ price with the edge under each.
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from '@jest/globals';
import { pickMain, bookMain } from '@/lib/nhl-data/prop-lines';
import { sogLinesOf, skaterPropFor } from '@/lib/nhl-data/skater-props';
import { bookRead } from '@/lib/nhl-data/edge-pure';
import { mispricedPlays } from '@/lib/nhl-data/mispriced-pure';
import { priceAtShots, shotsPriceRead, bookShort } from '@/lib/nhl-data/board-reads';
import { SoftSpotsTable } from '@/components/nhl/PicksPanel';

// Luke Hughes's shots read as the Dec 15 pull stored it: PrizePicks' over 2 (-137, nearer a toss-up) named the main.
const hughes = { line: 2, odds: -137, underOdds: null, book: 'PrizePicks', prices: [{ book: 'PrizePicks', odds: -137 }], books: 1, isMain: true, implied: 0.578, lines: [
  { line: 0.5, odds: -1303, underOdds: null, book: 'FanDuel', books: 3, main: false },
  { line: 1.5, odds: -243, underOdds: null, book: 'FanDuel', books: 3, main: false },
  { line: 2, odds: -137, underOdds: null, book: 'PrizePicks', books: 1, main: true },
  { line: 2.5, odds: 132, underOdds: -174, book: 'FanDuel', books: 4, main: true, prices: [{ book: 'FanDuel', odds: 132 }, { book: 'BetMGM', odds: 130 }, { book: 'Fanatics', odds: 125 }, { book: 'DraftKings', odds: 120 }] },
  { line: 3.5, odds: 310, underOdds: null, book: 'Fanatics', books: 3, main: false, prices: [{ book: 'Fanatics', odds: 310 }, { book: 'DraftKings', odds: 280 }] },
  { line: 4.5, odds: 750, underOdds: null, book: 'Fanatics', books: 3, main: false },
] };
// The same ladder with FanDuel pricing the o3.5 too (+300).
const fd4 = { ...hughes, line: 2.5, odds: 132, book: 'FanDuel', lines: hughes.lines.map((l) => (l.line === 3.5 ? { ...l, odds: 300, book: 'FanDuel', prices: [{ book: 'FanDuel', odds: 300 }] } : l)) };
const item = (points, side, price, sportsbook, extra = {}) => ({ market: 'Player Shots on Goal', categoryMapping: 'Skater', sportsbook, selectionLine: side, points, price, ...extra });

describe('the main shots line is a sportsbook’s (pickMain / bookMain)', () => {
  test('at the pull: a pick’em toss-up loses to the sportsbook line; alone it still reads', () => {
    const p = { odds: [item(2, 'over', -137, 'PrizePicks', { isMain: true }), item(2.5, 'over', 132, 'FanDuel', { isMain: true }), item(2.5, 'under', -174, 'FanDuel', { isMain: true }), item(1.5, 'over', -243, 'FanDuel')] };
    expect(sogLinesOf(p)).toMatchObject({ line: 2.5, odds: 132, underOdds: -174, book: 'FanDuel' });
    expect(sogLinesOf({ odds: [item(2, 'over', -137, 'PrizePicks', { isMain: true })] })).toMatchObject({ line: 2, odds: -137, book: 'PrizePicks' });
    expect(pickMain([{ line: 2, odds: -137, book: 'Underdog', main: true }, { line: 3.5, odds: 150, book: 'DraftKings', main: false }])).toMatchObject({ line: 3.5 });
  });
  test('a stored read re-picked: Hughes reads o2.5 at FanDuel +132; a sportsbook main stands as stored', () => {
    expect(bookMain(hughes)).toMatchObject({ line: 2.5, odds: 132, underOdds: -174, book: 'FanDuel', books: 4, isMain: true, implied: 0.431 });
    expect(bookMain(hughes).lines).toBe(hughes.lines);
    const fd = { ...hughes, line: 2.5, odds: 132, book: 'FanDuel' };
    expect(bookMain(fd)).toBe(fd);
    const onlyPickem = { line: 2, odds: -137, book: 'PrizePicks', lines: [{ line: 2, odds: -137, book: 'PrizePicks', main: true }] };
    expect(bookMain(onlyPickem)).toBe(onlyPickem);
    expect(bookMain(null)).toBe(null);
  });
  test('skaterPropFor hands every page the re-picked read, and the board’s edge moves with it (-11 → +4)', () => {
    const prop = skaterPropFor({ skaters: [{ name: 'Luke Hughes', key: 'luke hughes', team: 'NJD', sog: hughes, goal: null }] }, 'Luke Hughes', 'NJD');
    expect(prop.sog).toMatchObject({ line: 2.5, book: 'FanDuel' });
    const proj = { p2: 0.75, p3: 0.47, p4: 0.24, lamS: 2.6 };
    expect(bookRead(proj, { sog: hughes }).sog).toMatchObject({ mark: 3, odds: -137, edge: -0.108 });
    expect(bookRead(proj, prop).sog).toMatchObject({ line: 2.5, mark: 3, odds: 132, book: 'FanDuel', implied: 0.431, edge: 0.039 });
  });
  test('Mispriced lists no pick’em rung', () => {
    const c = { id: 9, name: 'Luke Hughes', team: 'NJD', opp: 'ANA', p2: 0.75, p3: 0.47, p4: 0.24, lamS: 2.6, book: { sog: { ...hughes, mark: 3 }, goal: null } };
    const rows = mispricedPlays([c]);
    expect(rows.some((r) => r.line === 2)).toBe(false);
    expect(rows.find((r) => r.line === 2.5 && r.side === 'over')).toMatchObject({ book: 'FanDuel' });
  });
});

describe('the 3+ and 4+ prices (priceAtShots / shotsPriceRead)', () => {
  test('the o2.5 and o3.5 rungs, a pick’em figure never', () => {
    const book = { sog: hughes };
    expect(priceAtShots(book, 3)).toEqual({ odds: 132, book: 'FanDuel' });
    // o3.5 at Fanatics +310 and DraftKings +280, no FanDuel price: none (Vincent, 2026-12-18: "FanDuel only").
    expect(priceAtShots(book, 4)).toBe(null);
    expect(shotsPriceRead(book, 3, 0.47)).toEqual({ odds: 132, book: 'FanDuel', implied: 0.431, edge: 0.039 });
    expect(shotsPriceRead(book, 4, 0.24)).toBe(null);
    expect(shotsPriceRead({ sog: fd4 }, 4, 0.24)).toEqual({ odds: 300, book: 'FanDuel', implied: 0.25, edge: -0.01 });
    // A rung only a pick'em product prices, or a pick'em main line at 2.5: no price, unless FanDuel sits in its prices.
    expect(priceAtShots({ sog: { line: 2.5, odds: -120, book: 'PrizePicks', lines: [{ line: 2.5, odds: -120, book: 'Underdog' }] } }, 3)).toBe(null);
    expect(priceAtShots({ sog: { line: 2.5, odds: -120, book: 'Underdog', prices: [{ book: 'Underdog', odds: -120 }, { book: 'Caesars', odds: -130 }] } }, 3)).toBe(null);
    expect(priceAtShots({ sog: { line: 2.5, odds: -120, book: 'Underdog', prices: [{ book: 'Underdog', odds: -120 }, { book: 'Caesars', odds: -130 }, { book: 'FanDuel', odds: -135 }] } }, 3)).toEqual({ odds: -135, book: 'FanDuel' });
    expect(shotsPriceRead(null, 3, 0.5)).toBe(null);
    expect([bookShort('FanDuel'), bookShort('Fanatics'), bookShort('DraftKings'), bookShort('Hard Rock')]).toEqual(['FD', 'FAN', 'DK', 'Hard Rock']);
  });
});

describe('Best bets’ Book 3+ and Book 4+ cells', () => {
  const tab = { key: 'l10', label: 'L10', text: 'its last 10 games', stored: false };
  const row = (o) => ({ id: 8481559, gameId: 1, name: 'Luke Hughes', team: 'NJD', opp: 'ANA', venue: 'A', pos: 'D', line: 1, rates: { sog: 2.4 }, p2: 0.75, p3: 0.47, p4: 0.24, lamS: 2.6, softSpot: { rank: 2 }, spot: { source: 'propfinder', pos: 'D', sog: 4.1, rankSog: 2, teams: 32, tab }, ...o });
  test('each with its price and the edge under it; a rung without a price says so', () => {
    const html = renderToStaticMarkup(<SoftSpotsTable rows={[row({ book: { sog: { ...hughes, line: 2.5, odds: 132, book: 'FanDuel', mark: 3 } } }), row({ id: 2, name: 'No Ladder', book: { sog: { line: 2.5, odds: -110, book: 'FanDuel', mark: 3 } } })]} />);
    expect(html).toContain('>Book 3+</th>');
    expect(html).toContain('>Book 4+</th>');
    expect(html).not.toContain('>Book</th>');
    expect(html).toMatch(/<td class="is-num nhlx-pk-book is-edge"[^>]*><b>FD \+132<\/b><small>\+4% edge<\/small><\/td>/);
    expect(html).not.toContain('FAN +310');   // Fanatics' o3.5: no FanDuel price, none
    expect(html).toContain('<b>FD -110</b><small>-5% edge</small>');
    expect((html.match(/title="No FanDuel price on over 3\.5 shots"/g) || []).length).toBe(2);
    const fdHtml = renderToStaticMarkup(<SoftSpotsTable rows={[row({ book: { sog: { ...fd4, mark: 3 } } })]} />);
    expect(fdHtml).toMatch(/<td class="is-num nhlx-pk-book is-noedge"[^>]*><b>FD \+300<\/b><small>-1% edge<\/small><\/td>/);
  });
  test('graded at its own height once the game is in: 3 shots hit 3+ and miss 4+', () => {
    const html = renderToStaticMarkup(<SoftSpotsTable rows={[row({ actual: { sog: 3, g: 0 }, book: { sog: { ...fd4, mark: 3 } } })]} />);
    expect(html).toMatch(/nhlx-pk-book is-edge is-hit"[^>]*><b>FD \+132/);
    expect(html).toMatch(/nhlx-pk-book is-noedge is-miss"[^>]*><b>FD \+300/);
  });
  test('his last five beside the book (Vincent, 2026-12-18): shots a game over five games, a dash before the fifth', () => {
    const html = renderToStaticMarkup(<SoftSpotsTable rows={[row({ heat: { games: 5, sogL5: 2.6 } }), row({ id: 2, name: 'New Callup', heat: { games: 3, sogL5: 4 } })]} />);
    expect(html).toMatch(/<th class="is-num nhlx-pk-l5" title="His shots a game over his last 5 games[^"]*">L5<\/th>/);
    expect(html).toContain('<td class="is-num nhlx-pk-l5" title="2.6 shots a game over his last 5, 2.40 this season"><b>2.6</b><small>last 5</small></td>');
    expect(html).toContain('<td class="is-num nhlx-pk-l5" title="Fewer than 5 games stored"><b>—</b><small>last 5</small></td>');
  });
});
