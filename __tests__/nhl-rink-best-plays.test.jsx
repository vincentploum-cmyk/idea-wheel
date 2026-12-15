/**
 * The best plays above each rink follow the Shots / Goals toggle (Vincent, 2026-12-14: "Above each rink, I need to see the
 * best shots plays and best goal plays when switching the toggle from shots to goals"): each play's chance, the odds it is
 * worth and the book's price on the same bet, green when the board beats it by 3+ points; graded once the game is in. Under
 * Shots a 3+ row and a 4+ row (Vincent, 2026-12-15: "I need best 3+ shots and best 4+ shots displayed").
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
const row = (s, p3, p4, p1g, book) => ({ ...s, team: 'MTL', chances: { p3, p4, p1g }, lamS: p3 * 5, lamG: p1g, book });
const best = bestPlaysOf([
  row(skaters[0], 0.48, 0.24, 0.32, { sog: { line: 2.5, odds: 122, book: 'FanDuel', lines: [{ line: 2.5, odds: 122, book: 'FanDuel' }, { line: 3.5, odds: 280, book: 'FanDuel' }] }, goal: { odds: 200, book: 'FanDuel', dfs: false } }),
  row(skaters[1], 0.46, 0.26, 0.28, { sog: { line: 2.5, odds: -110, book: 'FanDuel', lines: [{ line: 2.5, odds: -110, book: 'FanDuel' }] } }),
  row(skaters[2], 0.05, 0.01, 0.12, null),
]);
const side = { team: 'MTL', opp: 'EDM', venue: 'H', source: 'preview', skaters, defense: null, propfinder: null, lines: null, best, plays: { shots: [], goals: [] } };

test('Shots: the likeliest 3+ SOG, then the likeliest 4+ SOG, each with the odds the % is worth and the price; value in green', () => {
  const html = renderToStaticMarkup(<Rink side={side} teamCount={32} metric="sog" />);
  expect(html).toContain('Best shots plays · MTL vs EDM');
  expect(html).not.toContain('Best goal plays');
  expect(html).toContain('3+ and 4+ shots · our % and its odds · the book');
  // The 3+ row comes first, then the 4+ row, each led by its market.
  const three = html.indexOf('<small class="nhlx-plays-market">3+ SOG</small>');
  const four = html.indexOf('<small class="nhlx-plays-market">4+ SOG</small>');
  expect(three).toBeGreaterThan(-1);
  expect(four).toBeGreaterThan(three);
  const [row3, row4] = [html.slice(three, four), html.slice(four)];
  expect(row3).toContain('<em>48%</em> +108');
  expect(row3).toContain('<span class="nhlx-play-price is-value">FD +122 · edge +3</span>');
  expect(row3).toContain('<span class="nhlx-play-price">FD -110 · edge −6</span>');
  // 4+: Larkin's 26% first (no o3.5 price), Suzuki's 24% against FanDuel +280 (26%).
  expect(row4.indexOf('<em>26%</em> +285')).toBeLessThan(row4.indexOf('<em>24%</em> +317'));
  expect(row4).toContain('<span class="nhlx-play-price">FD +280 · edge −2</span>');
  expect(row4).toContain('no price yet');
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
  // Shots: 3+ Larkin hit (4), Suzuki and Kapanen missed; 4+ Larkin hit, Suzuki and Kapanen missed.
  const shots = renderToStaticMarkup(<Rink side={side} teamCount={32} metric="sog" log={log} />);
  expect(shots).toContain('2 of 6 hit');
});

test('without best plays (no board payload) the model’s strip stands', () => {
  const html = renderToStaticMarkup(<Rink side={{ ...side, best: undefined }} teamCount={32} metric="sog" />);
  expect(html).toContain('Model’s plays · MTL vs EDM');
});
