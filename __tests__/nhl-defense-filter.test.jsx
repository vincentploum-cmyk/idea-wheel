/** The Matchups filter: "l5 and over 2.0 goals allowed per game to centers" (Vincent, 2026-12-29). */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NEW_RULE, alignSide, filterMatchups, filterStats, filterTabs, ruleValue } from '@/lib/nhl-data/defense-filter';
import { Rink } from '@/components/nhl/Rink';
import { MatchupFilter } from '@/components/nhl/MatchupFilter';

const side = (team, opp, g, sog, extra = {}) => ({ team, opp, propfinder: { cols: [['g', 'Goals/G'], ['sog', 'Shots/G']], tabs: [
  { key: 'season-2025', label: '2025', kind: 'season', season: 2025, count: 32, rows: {} },
  { key: 'season-2026', label: '2026', kind: 'season', season: 2026, count: 32, rows: { C: { g: 0.7, sog: 7, ranks: { g: 9 } } } },
  { key: 'l5', label: 'L5', kind: 'window', count: 32, rows: { C: { g, sog, ranks: { g: 3, sog: 12 } } } },
] }, ...extra });
const games = [
  { id: 1, sides: [side('TOR', 'ANA', 2.2, 6.8), side('ANA', 'TOR', 0.8, 9)] },
  { id: 2, sides: [side('CBJ', 'MTL', 2, 7.8), side('MTL', 'CBJ', 2.4, 5)] },
  { id: 3, sides: [side('DAL', 'OTT', 1, 6), { team: 'OTT', opp: 'DAL', propfinder: null }] },
];
const rule = (r) => ({ ...NEW_RULE, tab: 'l5', stat: 'g', ...r });

test('his example: only the rinks facing a defense over 2.0, the most first; 2.00 itself counts', () => {
  const r = filterMatchups(games, rule({ value: '2.0' }));
  expect(r.games.map((g) => [g.id, g.sides.map((s) => s.opp).join()])).toEqual([[1, 'ANA'], [2, 'MTL,CBJ']]);
  expect(r.games[0].allSides).toHaveLength(2);
  expect(r.hits.map((h) => h.opp)).toEqual(['CBJ', 'ANA', 'MTL']);
  expect(filterMatchups(games, rule({ value: '1', dir: 'under' })).hits.map((h) => h.opp)).toEqual(['TOR', 'OTT']);
  expect(r.missing).toEqual(['DAL']);
});
test('under reads the other way', () => {
  expect(filterMatchups(games, rule({ value: '1.5', dir: 'under' })).hits.map((h) => h.opp)).toEqual(['TOR', 'OTT']);
});
test('no match names the closest; an empty or half-typed number leaves the slate whole', () => {
  const none = filterMatchups(games, rule({ value: '3' }));
  expect(none.games).toEqual([]);
  expect(none.closest.map((h) => h.opp)).toEqual(['CBJ', 'ANA', 'MTL']);
  for (const value of ['', '.', 'x']) expect(filterMatchups(games, rule({ value }))).toMatchObject({ active: false, games });
  expect(ruleValue({ value: '2,5' })).toBe(2.5);
});
test('the windows and stats come off the tables, last season left out', () => {
  expect(filterTabs(games)).toEqual([['l5', 'L5'], ['season-2026', 'Season']]);
  expect(filterStats(games)).toEqual([['g', 'Goals'], ['sog', 'Shots']]);
});
test('the bar lists the matches with figure and rank', () => {
  const r = rule({ value: '2.0' });
  const html = renderToStaticMarkup(<MatchupFilter rule={r} onRule={() => {}} tabs={filterTabs(games)} stats={filterStats(games)} result={filterMatchups(games, r)} onJump={() => {}} />);
  expect(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).toContain('3 defenses match No figure for DAL. CBJ 2.40 #3 vs MTL ANA 2.20 #3 vs TOR MTL 2.00 #3 vs CBJ');
});

test('untouched, or without a window or a stat, it filters nothing', () => {
  expect(filterMatchups(games, NEW_RULE).active).toBe(false);
  expect(filterMatchups(games, rule({ stat: '', value: '1' })).active).toBe(false);
  expect(filterMatchups(games, rule({ tab: '', value: '1' })).active).toBe(false);
});

// Vincent, 2026-12-29: "If I select goals last 5, all the rinks, PropFinder tables etc should be aligned".
describe('a rink on the filter\'s window', () => {
  const row = (g, rank) => ({ gp: 5, g, sog: 30, icf: 60, iff: 45, iscf: 9, ranks: { g: rank, sog: 4, icf: 4, iff: 4, iscf: rank } });
  const tab = (key, label, n, g, rank) => ({ key, label, kind: 'window', windowGames: n, count: 32, rows: Object.fromEntries(['All', 'C', 'LW', 'RW', 'D'].map((p) => [p, row(g, rank)])) });
  const slot = (value, rank) => ({ sog: null, g: { cells: { C1: { value, n: 5, rank, of: 32 } }, most: { slot: 'C1', value, n: 5, rank, of: 32 }, next: null } });
  const s = {
    team: 'MTL', opp: 'CBJ', venue: 'H', source: 'lineup', defense: null, best: null, plays: { shots: [], goals: [] },
    skaters: [{ id: 8, name: 'Nick Suzuki', team: 'MTL', opp: 'CBJ', pos: 'C', line: 1, inLineup: true, spot: { rankG: 20, tab: {} } }],
    propfinder: { cols: [['g', 'Goals/G']], tabs: [tab('l5', 'L5', 5, 4.2, 1), tab('l15', 'L15', 15, 2.9, 22)] },
    allows: { gp: 15, sog: 28, g: 2.9, window: 15, of: 32, rank: { sog: 10, g: 22 }, league: { sog: 27, g: 3 } },
    lines: slot(0.3, 20), linesBy: { l5: slot(0.8, 2) },
  };
  const head = (side, props) => renderToStaticMarkup(<Rink side={side} teamCount={32} metric="g" {...props} />);
  const words = (html) => html.replace(/<[^>]+>/g, '');
  test('the head, the slot, the table and the badges all read the last 5', () => {
    const a = alignSide(s, 'l5');
    const html = head(a, { pfKey: 'l5', windowKey: 'l5' });
    expect(words(html)).toContain('CBJ allows a lot of goals · 4.20 a game over its last 5 · #1 of 32 · most to the C1 (0.80 a game, #2 at that slot) · tonight Suzuki');
    expect(words(html)).toContain('CBJ allows over the last 5 games');
    expect(html).toMatch(/is-active"[^>]*>L5</);
    expect(a.skaters[0].spot).toMatchObject({ rankG: 1, tabG: { key: 'l5' } });
    expect(words(html)).not.toContain('last 15');
  });
  test('the verdict takes the table\'s own thirds: #22 is its middle', () => {
    expect(head(alignSide(s, 'l15'), { pfKey: 'l15', windowKey: 'l15' })).toContain('nhlx-rk-verdict is-mid');
    expect(alignSide(s, 'l15').lines).toBeNull();   // no by-line read on that window: none, not the season's
  });
  test('without the filter the side is untouched', () => {
    expect(alignSide(s, null)).toBe(s);
    expect(words(head(s, {}))).toContain('2.90 a game over its last 15');
  });
});
