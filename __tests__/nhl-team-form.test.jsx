/**
 * The rink head's team line (Vincent, 2026-12-12): league rank off the stored standings and the last seven results,
 * W / L oldest to latest, off this season's stored games before the slate date.
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resultsBook, teamFormOf } from '@/lib/nhl-data/team-form';
import { TeamForm } from '@/components/nhl/Rink';

const row = (date, gameId, team, opp, result, venue = 'H') => ({ date, gameId, team, opp, result, venue });
// Two skaters a game: one result per game whatever the rows.
const games = [
  ['2026-10-01', 2026010005, 'W'], // preseason: left out
  ['2026-10-08', 2026020001, 'L'], ['2026-10-10', 2026020010, 'W'], ['2026-10-12', 2026020020, 'W'], ['2026-10-14', 2026020030, 'L'],
  ['2026-10-16', 2026020040, 'L'], ['2026-10-18', 2026020050, 'W'], ['2026-10-20', 2026020060, 'W'], ['2026-10-22', 2026020070, 'W'],
  ['2026-10-24', 2026020080, 'L'], // on the slate date: not before it
];
const rows = games.flatMap(([d, id, res]) => [row(d, id, 'BOS', 'TOR', res), row(d, id, 'BOS', 'TOR', res), row(d, id, 'TOR', 'BOS', res === 'W' ? 'L' : 'W', 'A')]);
rows.push(row('2026-03-01', 2025020900, 'BOS', 'TOR', 'W')); // last season: left out
const standings = { updatedAt: '2026-10-23T14:00:00Z', rows: [{ abbrev: 'TOR', leagueRank: 1, pts: 12, w: 6, l: 2, otl: 0 }, { abbrev: 'BOS', leagueRank: 2, pts: 10, w: 5, l: 3, otl: 0 }] };

test('the last seven before the date, oldest first, one per game; the streak; the league rank', () => {
  const book = resultsBook(rows, 2026, '2026-10-24');
  expect(book.BOS).toHaveLength(8);
  const f = teamFormOf(book, standings, 'BOS');
  expect(f.last.map((g) => g.result).join('')).toBe('WWLLWWW');
  expect(f.streak).toEqual({ result: 'W', count: 3 });
  expect(f.standing).toMatchObject({ rank: 2, of: 2, pts: 10, record: '5-3-0' });
  expect(teamFormOf(book, standings, 'TOR').streak).toEqual({ result: 'L', count: 3 });
  expect(teamFormOf(book, null, 'NYR')).toBeNull();
});

test('the badge: rank, then W / L tinted, the games and the streak on the hover', () => {
  const book = resultsBook(rows, 2026, '2026-10-24');
  const html = renderToStaticMarkup(<TeamForm form={teamFormOf(book, standings, 'BOS')} team="BOS" />);
  expect(html.replace(/<[^>]+>/g, '')).toBe('#2WWLLWWW');
  expect(html).toContain('is-w');
  expect(html).toContain('is-l');
  expect(html).toContain('won 3 straight');
  expect(html).toContain('#2 of 2 in the league: 10 points, 5-3-0');
  expect(renderToStaticMarkup(<TeamForm form={null} team="BOS" />)).toBe('');
});
