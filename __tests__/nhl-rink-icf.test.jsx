/** The rink chip's ICF: his season average on every tab, an arrow when the picked window is 30%+ off it (Vincent, 2026-12-30). */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Rink } from '@/components/nhl/Rink';
import { icfWindows, icfAt, icfBar } from '@/lib/nhl-data/own-icf';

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

test('icfAt: the season figure on every tab, an arrow at 30%+ off it, none on a season tab or under five games', () => {
  const icf = icfWindows(cur, prev, { year: 2026, opp: 'PHI' });
  expect(icfAt(icf, 'l5', 'L5')).toEqual({ value: '6.5', move: 'up', over: false, text: '6.5 ICF (shot attempts) a game this season, 12 GP; 10.0 over his last 5 games, 5 GP' });
  expect(icfAt(icf, 'l10', 'L10')).toMatchObject({ value: '6.5', move: null });
  expect(icfAt(icf, 'season-2026', '2026')).toEqual({ value: '6.5', move: null, over: false, text: '6.5 ICF (shot attempts) a game this season, 12 GP' });
  expect(icfAt(icf, 'season-2025', '2025')).toMatchObject({ value: '6.5', move: null });
  expect(icfAt(icf, 'h2hhome', 'H2H home')).toMatchObject({ value: '6.5', move: null }); // 20.0, one game
  const cooling = icfWindows([...cur].reverse(), [], { year: 2026, opp: 'PHI' });
  expect(icfAt(cooling, 'l5', 'L5')).toMatchObject({ value: '6.5', move: 'down' });
  expect(icfAt(icfWindows([], prev, { year: 2026, opp: 'PHI' }), 'l5', 'L5')).toMatchObject({ value: '–', move: null });
  expect(icfAt(null, 'l10', 'L10')).toBeNull();
});

test('green over his own line\'s 3+ shots bar, never on a line with no bar or before ten games', () => {
  const at = (v, n, pos, line) => icfAt({ year: 2026, windows: { 'season-2026': { v, n } } }, 'l10', 'L10', { pos, line });
  expect(at(5.6, 10, 'C', 1).over).toBe(true);
  expect(at(5.5, 40, 'C', 1).over).toBe(false);
  expect(at(5.3, 40, 'LW', 2).over).toBe(true);
  expect(at(6.1, 40, 'D', 1).over).toBe(false);
  expect(at(6.2, 40, 'D', 1)).toMatchObject({ over: true, text: expect.stringContaining('over the 6.2 where a pair 1 skater') });
  expect(at(9, 40, 'RW', 3).over).toBe(false);
  expect(at(9, 9, 'C', 1).over).toBe(false);
  expect(icfBar('D', 2)).toBeNull();
});

describe('on the rink', () => {
  const row = { gp: 10, g: 1, a: 1, sog: 7, icf: 13, iff: 10, iscf: 7, ranks: { g: 5, a: 5, sog: 5, icf: 5, iff: 5, iscf: 5 } };
  const rows = { All: row, C: row, LW: row, RW: row, D: row };
  const tab = (key, label, extra) => ({ key, label, rows, count: 32, kind: 'window', ...extra });
  const tabs = [tab('season-2026', '2026', { kind: 'season', season: 2026 }), tab('l5', 'L5', { windowGames: 5 }), tab('l10', 'L10', { windowGames: 10 }), tab('l15', 'L15', { windowGames: 15 })];
  const skater = { id: 1, name: 'Jordan Eberle', team: 'SEA', opp: 'PHI', venue: 'H', pos: 'RW', line: 1, inLineup: true, gp: 12, projSog: 2, projG: 0.2, icf: icfWindows(cur, prev, { year: 2026, opp: 'PHI' }) };
  const side = { team: 'SEA', opp: 'PHI', venue: 'H', source: 'preview', skaters: [skater], defense: {}, propfinder: { cols: [], tabs }, lines: null };
  const chip = (html) => html.match(/class="nhlx-rk-icf[^"]*"[^>]*>(.*?)<\/span><\/span>/)?.[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const draw = (props, over = {}) => renderToStaticMarkup(<Rink side={{ ...side, ...over }} teamCount={32} {...props} />);

  test('the figure stays on his season as the tab changes; only the arrow and the note follow it', () => {
    expect(chip(draw({ metric: 'sog' }))).toBe('6.5 ICF');
    expect(draw({ metric: 'sog' })).toContain('nhlx-rk-icf is-over'); // line 1, 6.5
    expect(draw({ metric: 'sog' }, { skaters: [{ ...skater, line: 3 }] })).not.toContain('nhlx-rk-icf is-over');
    expect(chip(draw({ metric: 'sog', pfKey: 'l5' }))).toBe('6.5 ICF ▲');
    expect(chip(draw({ metric: 'sog', pfKey: 'season-2026' }))).toBe('6.5 ICF');
    expect(draw({ metric: 'g' })).toContain('when his own L15 is 30%+ above or below it');
    expect(draw({ metric: 'sog', pfKey: 'season-2026' })).not.toContain('30%+ above or below');
  });

  test('without a PropFinder table the arrow follows the Rink\'s own window', () => {
    const html = draw({ metric: 'sog', windowKey: 'l5' }, { propfinder: null, defense: { RW: { windows: { l5: { season: {}, rank: {} } } } } });
    expect(chip(html)).toBe('6.5 ICF ▲');
    expect(html).toContain('when his own L5 is 30%+ above or below it');
  });
});
