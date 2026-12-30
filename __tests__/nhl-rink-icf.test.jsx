/** The rink chip's ICF line follows the window picked above the rink (Vincent, 2026-12-30). */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Rink } from '@/components/nhl/Rink';
import { icfWindows, icfAt } from '@/lib/nhl-data/own-icf';

const game = (icf, venue = 'H', opp = 'BOS') => ({ icf, venue, opp });
// Twelve games this season, oldest first: 1 … 12, home on the odd ones; two last season.
const cur = Array.from({ length: 12 }, (_, i) => game(i + 1, i % 2 ? 'A' : 'H', i === 11 ? 'PHI' : 'BOS'));
const prev = [game(20, 'H', 'PHI'), game(30, 'A', 'PHI')];

test('icfWindows: rolling and venue windows stay in this season, last season is its own tab, h2h reads both', () => {
  const { windows: w } = icfWindows(cur, prev, { year: 2026, opp: 'PHI' });
  expect(w['season-2026']).toEqual({ v: 6.5, n: 12 });
  expect(w['season-2025']).toEqual({ v: 25, n: 2 });
  expect(w.l5).toEqual({ v: 10, n: 5 });
  expect(w.l10).toEqual({ v: 7.5, n: 10 });
  expect(w.l15).toEqual({ v: 6.5, n: 12 }); // twelve games: last season's do not fill it
  expect(w.home).toEqual({ v: 6, n: 6 });
  expect(w.l5home).toEqual({ v: 7, n: 5 });
  expect(w.l5away).toEqual({ v: 8, n: 5 });
  expect(w.h2hhome).toEqual({ v: 20, n: 1 });
  expect(w.h2haway).toEqual({ v: 21, n: 2 });
  expect(icfWindows([], [], { year: 2026, opp: 'PHI' })).toBeNull();
  expect(icfWindows(cur, [], { year: 2026, opp: 'PHI' }).windows['season-2025']).toBeNull();
});

test('icfAt: the figure, the toggle\'s own label and the games behind it; a dash without a game', () => {
  const icf = icfWindows(cur, [], { year: 2026, opp: 'PHI' });
  expect(icfAt(icf, 'l15', 'L15')).toEqual({ value: '6.5', label: 'L15', text: '6.5 ICF (shot attempts) a game over his last 15 games, 12 GP' });
  expect(icfAt(icf, 'season-2025', '2025')).toMatchObject({ value: '–', label: '2025' });
  expect(icfAt(null, 'l10', 'L10')).toBeNull();
});

describe('on the rink', () => {
  const row = { gp: 10, g: 1, a: 1, sog: 7, icf: 13, iff: 10, iscf: 7, ranks: { g: 5, a: 5, sog: 5, icf: 5, iff: 5, iscf: 5 } };
  const rows = { All: row, C: row, LW: row, RW: row, D: row };
  const tab = (key, label, extra) => ({ key, label, rows, count: 32, kind: 'window', ...extra });
  const tabs = [tab('season-2026', '2026', { kind: 'season', season: 2026 }), tab('l5', 'L5', { windowGames: 5 }), tab('l10', 'L10', { windowGames: 10 }), tab('l15', 'L15', { windowGames: 15 })];
  const skater = { id: 1, name: 'Jordan Eberle', team: 'SEA', opp: 'PHI', venue: 'H', pos: 'RW', line: 1, inLineup: true, gp: 12, projSog: 2, projG: 0.2, icf: icfWindows(cur, prev, { year: 2026, opp: 'PHI' }) };
  const side = { team: 'SEA', opp: 'PHI', venue: 'H', source: 'preview', skaters: [skater], defense: {}, propfinder: { cols: [], tabs }, lines: null };
  const line = (props) => {
    const html = renderToStaticMarkup(<Rink side={side} teamCount={32} {...props} />);
    return `${html.match(/class="nhlx-rk-icf"[^>]*><em>(.*?)<\/em>/)?.[1]} ICF ${html.match(/over the same tab \((.*?)\)/)?.[1]}`;
  };

  test('follows the tab, opening on L10 under Shots and L15 under Goals', () => {
    expect(line({ metric: 'sog' })).toBe('7.5 ICF L10');
    expect(line({ metric: 'g' })).toBe('6.5 ICF L15');
    expect(line({ metric: 'sog', pfKey: 'l5' })).toBe('10.0 ICF L5');
    expect(line({ metric: 'sog', pfKey: 'season-2026' })).toBe('6.5 ICF 2026');
  });

  test('without a PropFinder table it follows the Rink\'s own window', () => {
    const html = renderToStaticMarkup(<Rink side={{ ...side, propfinder: null, defense: { RW: { windows: { l10: { season: {}, rank: {} } } } } }} teamCount={32} metric="sog" />);
    expect(html).toMatch(/class="nhlx-rk-icf"[^>]*><em>7\.5<\/em>ICF/);
  });
});
