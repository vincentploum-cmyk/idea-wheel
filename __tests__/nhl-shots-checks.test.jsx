/**
 * Soft spots' three checks (Vincent, 2026-12-31: "Upgrade Soft spots"): his own ICF, his line, the ICF the opponent allows
 * his position, the expected shots beside them and the "Passes all 3" button.
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from '@jest/globals';
import { icfAllowed, shotChecks, passesAllThree, ALLOWED_ICF, OWN_ICF } from '@/lib/nhl-data/shots-checks';
import { SoftSpotsTable } from '@/components/nhl/PicksPanel';

const windows = (v, n = 41) => ({ year: 2026, windows: { 'season-2026': { v, n } } });
const book = (v, n = 38) => ({ CGY: { C: { v, n }, LW: { v, n }, RW: { v, n }, D: { v, n } } });
const at = (pos, line, own, allows, n) => shotChecks({ pos, line, opp: 'CGY' }, windows(own, n), book(allows));

describe('icfAllowed', () => {
  test('adds a position up per game, then averages the games', () => {
    const row = (gameId, pos, icf, opp = 'CGY') => ({ gameId, pos, icf, opp });
    const b = icfAllowed([row(1, 'LW', 6), row(1, 'LW', 5), row(2, 'LW', 14), row(1, 'D', 3), row(1, 'G', 9), row(1, 'C', null)]);
    expect(b.CGY.LW).toEqual({ v: 12.5, n: 2 });
    expect(b.CGY.D).toEqual({ v: 3, n: 1 });
    expect(b.CGY.G).toBeUndefined();
    expect(icfAllowed(null)).toEqual({});
  });
});

describe('shotChecks', () => {
  test('the bar itself passes, just under it does not, each position on its own', () => {
    expect(ALLOWED_ICF).toEqual({ C: 14, LW: 13, RW: 14, D: 19 });
    expect(OWN_ICF).toEqual({ F: 5, D: 6 });
    for (const [pos, bar] of Object.entries(ALLOWED_ICF)) {
      expect(at(pos, 1, 7, bar).pass).toBe(true);
      expect(at(pos, 1, 7, bar - 0.1)).toMatchObject({ own: true, line: true, opp: { ok: false, bar }, pass: false });
    }
    expect(at('LW', 2, 5, 13.7).pass).toBe(true);
    expect(at('LW', 2, 4.9, 13.7)).toMatchObject({ own: false, pass: false });
    expect(at('LW', 3, 7, 13.7)).toMatchObject({ line: false, pass: false });
    expect(at('D', 2, 7, 21)).toMatchObject({ line: false, pass: false });
    expect(at('D', 1, 5.9, 21)).toMatchObject({ own: false, pass: false });
  });
  test('a missing or thin figure never passes', () => {
    expect(at('LW', null, 7, 14).pass).toBe(false);
    expect(at('LW', 1, 7, 14, 7).pass).toBe(false);
    expect(shotChecks({ pos: 'LW', line: 1, opp: 'CGY' }, windows(7), book(14, 9)).pass).toBe(false);
    expect(shotChecks({ pos: 'LW', line: 1, opp: 'XXX' }, null, book(14))).toMatchObject({ own: false, opp: { value: null, ok: false }, pass: false });
    expect(shotChecks({ pos: 'G', line: 1, opp: 'CGY' }, windows(7), book(14))).toBeNull();
  });
});

const row = (o) => ({ id: 1, gameId: 9, name: 'Kyle Connor', team: 'WPG', opp: 'CGY', venue: 'A', pos: 'LW', line: 1, rates: { sog: 3.6 }, lamS: 3.748, p2: 0.87, p3: 0.71, p4: 0.5, softSpot: { rank: 2 }, spot: { source: 'propfinder', sog: 8.6, rankSog: 2, teams: 32 }, shotChecks: at('LW', 1, 7, 13.7), ...o });

describe('the table', () => {
  test('the expected shots and the ICF allowed, ticked at the bar', () => {
    const miss = row({ id: 2, name: 'Nick Suzuki', pos: 'C', lamS: 2.31, p3: 0.41, shotChecks: at('C', 1, 5.1, 12.2) });
    const html = renderToStaticMarkup(<SoftSpotsTable rows={[row(), miss]} allThree={[row()]} />);
    expect(html).toContain('<b>3.7</b><small>shots</small>');
    expect(html).toContain('<b>13.7 ✓</b><small>ICF to LW</small>');
    expect(html).toContain('<b>12.2</b><small>ICF to C</small>');
    expect(html).toContain('Passes all 3 (1)');
  });
  test('a skater outside the top five prints a dash for the spot; nothing to show, nothing drawn', () => {
    const html = renderToStaticMarkup(<SoftSpotsTable rows={[row({ softSpot: null })]} allThree={[]} />);
    expect(html).toContain('CGY is outside the top 5 for shots to LW');
    expect(html).toContain('Passes all 3 (0)');
    expect(renderToStaticMarkup(<SoftSpotsTable rows={[]} allThree={[]} />)).toBe('');
    expect(renderToStaticMarkup(<SoftSpotsTable rows={[]} allThree={[row()]} />)).toContain('Passes all 3 (1)');
  });
  test('passesAllThree: the 3+ chance first, no chance left out', () => {
    expect(passesAllThree([row({ id: 1, p3: 0.4 }), row({ id: 2 }), row({ id: 3, p3: null }), row({ id: 4, shotChecks: { pass: false } }), null]).map((c) => c.id)).toEqual([2, 1]);
    expect(passesAllThree(null)).toEqual([]);
  });
});
