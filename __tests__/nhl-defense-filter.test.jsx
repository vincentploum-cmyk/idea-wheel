/** The Matchups filter: "l5 and over 2.0 goals allowed per game to centers" (Vincent, 2026-12-29). */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NEW_RULE, filterMatchups, filterStats, filterTabs, ruleValue } from '@/lib/nhl-data/defense-filter';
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
const rule = (r) => ({ ...NEW_RULE, ...r });

test('his example: only the rinks facing a defense over 2.0, the most first; 2.00 itself is not over', () => {
  const r = filterMatchups(games, [rule({ value: '2.0' })]);
  expect(r.games.map((g) => [g.id, g.sides.map((s) => s.opp).join()])).toEqual([[1, 'ANA'], [2, 'CBJ']]);
  expect(r.games[0].allSides).toHaveLength(2);
  expect(r.hits.map((h) => h.opp)).toEqual(['CBJ', 'ANA']);
  expect(r.missing).toEqual(['DAL']);
});
test('every filter must hold for the same defense; under reads the other way', () => {
  expect(filterMatchups(games, [rule({ value: '2' }), rule({ stat: 'sog', value: '6' })]).hits.map((h) => h.opp)).toEqual(['ANA']);
  expect(filterMatchups(games, [rule({ value: '1.5', dir: 'under' })]).hits.map((h) => h.opp)).toEqual(['TOR', 'OTT']);
});
test('no match names the closest; an empty or half-typed number leaves the slate whole', () => {
  const none = filterMatchups(games, [rule({ value: '3' })]);
  expect(none.games).toEqual([]);
  expect(none.closest.map((h) => h.opp)).toEqual(['CBJ', 'ANA', 'MTL']);
  for (const value of ['', '.', 'x']) expect(filterMatchups(games, [rule({ value })])).toMatchObject({ active: false, games });
  expect(ruleValue({ value: '2,5' })).toBe(2.5);
});
test('the windows and stats come off the tables, last season left out', () => {
  expect(filterTabs(games)).toEqual([['l5', 'L5'], ['season-2026', 'Season']]);
  expect(filterStats(games)).toEqual([['g', 'Goals'], ['sog', 'Shots']]);
});
test('the bar lists the matches with figure and rank', () => {
  const rules = [rule({ value: '2.0' })];
  const html = renderToStaticMarkup(<MatchupFilter rules={rules} onRules={() => {}} tabs={filterTabs(games)} stats={filterStats(games)} result={filterMatchups(games, rules)} onJump={() => {}} />);
  expect(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).toContain('2 defenses match No figure for DAL. CBJ 2.40 #3 vs MTL ANA 2.20 #3 vs TOR');
});
