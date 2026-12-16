/**
 * The player card's H2H graph prints the position and line he played in each meeting (Vincent, 2026-12-16: "When we
 * see the h2h per player can we also display the position he played during those games?"); the other splits do not.
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from '@jest/globals';
import { Histogram, slotOf } from '@/components/nhl/card-parts';

const games = [
  { date: '2026-03-02', gameId: 1, opp: 'SJS', venue: 'H', pos: 'C', line: 1, sog: 2, icf: 4, g: 0, a: 0 },
  { date: '2026-11-20', gameId: 2, opp: 'SJS', venue: 'A', pos: 'LW', line: 3, sog: 5, icf: 7, g: 1, a: 0 },
  { date: '2026-12-14', gameId: 3, opp: 'SJS', venue: 'A', pos: 'D', line: null, sog: 1, icf: 2, g: 0, a: 0 },
];

test('slotOf: the position and line, the position alone without a line', () => {
  expect(games.map(slotOf)).toEqual(['C1', 'LW3', 'D']);
  expect(slotOf({})).toBe('');
});

test('the H2H graph prints each game\'s slot under its date; without showSlot it does not', () => {
  const h2h = renderToStaticMarkup(<Histogram games={games} statKey="sog" line={2.5} unit="SOG" showSlot />);
  expect(h2h.match(/class="nhlx-hist-x nhlx-hist-slot"[^>]*>([^<]+)</g).map((m) => m.split('>')[1].replace('<', ''))).toEqual(['C1', 'LW3', 'D']);
  expect(h2h).toContain('viewBox="0 0 ');
  const plain = renderToStaticMarkup(<Histogram games={games} statKey="sog" line={2.5} unit="SOG" />);
  expect(plain).not.toContain('nhlx-hist-slot');
});
