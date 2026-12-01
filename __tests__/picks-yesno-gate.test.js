// The NBA's game-line bounds (`mainLine`) are for over / under markets: a yes / no market's only line is 0.5 and its
// price is far from a toss-up by nature.
import { describe, expect, test } from '@jest/globals';
import { playerProps } from '../lib/nba/propfinder-nba';

const item = (market, categoryMapping, points, price, selectionLine = 'over', sportsbook = 'DraftKings') => ({ market, categoryMapping, points, price, selectionLine, sportsbook, isMain: true });

describe('the game-line bounds leave the yes / no markets alone', () => {
  const avg = (m) => ({ pts: 31, reb: 4.2, ast: 6 }[m] ?? null);
  test('a double-double at -450 and a triple-double at +900 keep their rows', () => {
    const rows = playerProps({ name: 'J', odds: [
      item('Player Double Double', 'doubleDouble', 0.5, -450, 'yes'), item('Player Double Double', 'doubleDouble', 0.5, 320, 'no'),
      item('Player Triple Double', 'tripleDouble', 0.5, 900, 'yes'),
    ] }, avg);
    expect(rows.find((r) => r.market === 'dd')).toMatchObject({ line: 0.5, odds: -450 });
    expect(rows.find((r) => r.market === 'td3')).toMatchObject({ line: 0.5, odds: 900 });
  });
  test('an over / under rung priced like one is still no game line', () => {
    expect(playerProps({ name: 'S', odds: [item('Player Rebounds', 'rebounds', 1.5, -3474)] }, avg)).toEqual([]);
  });
});
