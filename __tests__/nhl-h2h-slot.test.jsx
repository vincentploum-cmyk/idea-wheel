/**
 * The player card's graph prints the position and line he played in each game, on every split (Vincent, 2026-12-16:
 * "When we see the h2h per player can we also display the position he played during those games?", then "show the
 * positions under the graph for the others L10, L10 etc as well"); the goalie card's graph leaves it off.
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

test('the graph prints each game\'s slot under its date; without showSlot (the goalie card) it does not', () => {
  const h2h = renderToStaticMarkup(<Histogram games={games} statKey="sog" line={2.5} unit="SOG" showSlot />);
  expect(h2h.match(/class="nhlx-hist-x nhlx-hist-slot"[^>]*>([^<]+)</g).map((m) => m.split('>')[1].replace('<', ''))).toEqual(['C1', 'LW3', 'D']);
  expect(h2h).toContain('viewBox="0 0 ');
  const plain = renderToStaticMarkup(<Histogram games={games} statKey="sog" line={2.5} unit="SOG" />);
  expect(plain).not.toContain('nhlx-hist-slot');
});

test('a long split: every bar carries its slot, even where the opponent and date skip one', () => {
  const twenty = Array.from({ length: 20 }, (_, i) => ({ ...games[i % 3], gameId: 10 + i, date: `2026-11-${String(i + 1).padStart(2, '0')}` }));
  const html = renderToStaticMarkup(<Histogram games={twenty} statKey="sog" line={2.5} unit="SOG" showSlot />);
  expect((html.match(/nhlx-hist-slot/g) || []).length).toBe(20);
  expect((html.match(/nhlx-hist-date/g) || []).length).toBe(10);
});
