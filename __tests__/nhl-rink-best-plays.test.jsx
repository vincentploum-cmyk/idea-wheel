/**
 * The best plays above each rink follow the Shots / Goals toggle (Vincent, 2026-12-14: "Above each rink, I need to see the
 * best shots plays and best goal plays when switching the toggle from shots to goals"): each play's chance, the odds it is
 * worth and the book's price on the same bet, green when the board beats it by 3+ points; graded once the game is in.
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Rink } from '@/components/nhl/Rink';
import { bestPlaysOf } from '@/lib/nhl-data/board-reads';

const skaters = [
  { id: 1, name: 'Nick Suzuki', pos: 'C', line: 1, inLineup: true, opp: 'EDM', venue: 'H' },
  { id: 2, name: 'Dylan Larkin', pos: 'C', line: 2, inLineup: true, opp: 'EDM', venue: 'H' },
  { id: 3, name: 'Oliver Kapanen', pos: 'RW', line: 2, inLineup: true, opp: 'EDM', venue: 'H' },
];
const row = (s, p3, p1g, book) => ({ ...s, team: 'MTL', chances: { p3, p1g }, lamS: p3 * 5, lamG: p1g, book });
const best = bestPlaysOf([
  row(skaters[0], 0.48, 0.32, { sog: { line: 2.5, odds: 122, book: 'FanDuel', lines: [{ line: 2.5, odds: 122, book: 'FanDuel' }] }, goal: { odds: 200, book: 'FanDuel', dfs: false } }),
  row(skaters[1], 0.46, 0.28, { sog: { line: 2.5, odds: -110, book: 'FanDuel', lines: [{ line: 2.5, odds: -110, book: 'FanDuel' }] } }),
  row(skaters[2], 0.05, 0.12, null),
]);
const side = { team: 'MTL', opp: 'EDM', venue: 'H', source: 'preview', skaters, defense: null, propfinder: null, lines: null, best, plays: { shots: [], goals: [] } };

test('Shots: the likeliest 3+ SOG with the odds the % is worth and the price; the value play in green', () => {
  const html = renderToStaticMarkup(<Rink side={side} teamCount={32} metric="sog" />);
  expect(html).toContain('Best shots plays · MTL vs EDM');
  expect(html).not.toContain('Best goal plays');
  expect(html).toContain('<em>48%</em> +108');
  expect(html).toContain('<span class="nhlx-play-price is-value">FD +122 · edge +3</span>');
  expect(html).toContain('<span class="nhlx-play-price">FD -110 · edge −6</span>');
  expect(html).not.toContain('Model’s plays');
});

test('Goals: the likeliest to score, a play without a price says so', () => {
  const html = renderToStaticMarkup(<Rink side={side} teamCount={32} metric="g" />);
  expect(html).toContain('Best goal plays · MTL vs EDM');
  expect(html).toContain('<em>32%</em> +213');
  expect(html).toContain('FD +200 · edge −1');
  expect(html).toContain('<em>12%</em> +733');
  expect(html).toContain('no price yet');
});

test('graded on the box score once the game is in', () => {
  const log = { score: { home: 4, away: 1 }, skaters: [{ id: 1, name: 'Nick Suzuki', team: 'MTL', sog: 2, g: 0 }, { id: 2, name: 'Dylan Larkin', team: 'MTL', sog: 4, g: 1 }, { id: 3, name: 'Oliver Kapanen', team: 'MTL', sog: 1, g: 1 }] };
  const html = renderToStaticMarkup(<Rink side={side} teamCount={32} metric="g" log={log} />);
  expect(html).toContain('2 of 3 hit');
  const shots = renderToStaticMarkup(<Rink side={side} teamCount={32} metric="sog" log={log} />);
  expect(shots).toContain('1 of 3 hit');
});

test('without best plays (no board payload) the model’s strip stands', () => {
  const html = renderToStaticMarkup(<Rink side={{ ...side, best: undefined }} teamCount={32} metric="sog" />);
  expect(html).toContain('Model’s plays · MTL vs EDM');
});
