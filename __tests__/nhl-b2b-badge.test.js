/**
 * @jest-environment node
 */
import { describe, expect, test } from '@jest/globals';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { playedLastNight, dayBefore } from '../lib/nhl-data/goalies-pure';
import { roadGameOf } from '../lib/nhl-data/team-form';
import { B2bBadge, restMark } from '../components/nhl/flags';

// Vincent, 2026-11-23: "Can we add a b2b badge next to the team name for nhl?"
describe('the NHL back-to-back badge', () => {
  const book = { teams: { TOR: { lastGame: '2026-11-22' }, MTL: { lastGame: '2026-11-20' }, BOS: {} } };
  test('a team that played the night before is on a back-to-back', () => {
    expect(dayBefore('2026-11-23')).toBe('2026-11-22');
    expect(playedLastNight(book, 'TOR', '2026-11-23')).toBe(true);
    expect(playedLastNight(book, 'MTL', '2026-11-23')).toBe(false);
    expect(playedLastNight(book, 'BOS', '2026-11-23')).toBe(false);
    expect(playedLastNight(book, 'NYR', '2026-11-23')).toBe(false);
    expect(playedLastNight(null, 'TOR', '2026-11-23')).toBe(false);
  });
  test('the badge reads B2B with what it is worth on the hover; nothing for a rested team', () => {
    const road = renderToStaticMarkup(React.createElement(B2bBadge, { team: 'TOR', b2b: true, venue: 'A' }));
    expect(road).toContain('>B2B<');
    expect(road).toContain('TOR played last night');
    expect(road).toContain('3.7% more');
    expect(renderToStaticMarkup(React.createElement(B2bBadge, { team: 'TOR', b2b: true, venue: 'H' }))).toContain('at home');
    expect(renderToStaticMarkup(React.createElement(B2bBadge, { team: 'TOR', b2b: false }))).toBe('');
  });
  // Vincent, 2027-01-02: "Can we mark the team name in red or in green based on this"
  test('the name is red on a back-to-back, green when rested against one, plain when both or neither', () => {
    expect(restMark('TOR', true, false)).toMatchObject({ className: 'is-tired' });
    expect(restMark('MTL', false, true)).toMatchObject({ className: 'is-rested' });
    expect(restMark('TOR', true, true)).toEqual({});
    expect(restMark('TOR', false, undefined)).toEqual({});
  });
  // Vincent, 2027-01-02: "Mark a 5th road trip amber"
  test('amber from the 5th road game of a trip; red stands over it, it stands over green', () => {
    expect(restMark('CHI', false, false, 4)).toEqual({});
    expect(restMark('CHI', false, false, 5)).toMatchObject({ className: 'is-trip' });
    expect(restMark('CHI', true, true, 5)).toMatchObject({ className: 'is-trip' });
    expect(restMark('CHI', false, true, 6)).toMatchObject({ className: 'is-trip' });
    const red = restMark('CHI', true, false, 5);
    expect(red.className).toBe('is-tired');
    expect(red.title).toContain('road game 5');
  });
  test('the road game of the trip: a home game or a 5-day break starts it over', () => {
    const book = (list) => ({ CHI: list.map(([date, venue]) => ({ date, venue })) });
    const four = [['2026-12-01', 'H'], ['2026-12-03', 'A'], ['2026-12-05', 'A'], ['2026-12-06', 'A'], ['2026-12-08', 'A']];
    expect(roadGameOf(book(four), 'CHI', 'A', '2026-12-10')).toBe(5);
    expect(roadGameOf(book(four), 'CHI', 'H', '2026-12-10')).toBe(0);
    expect(roadGameOf(book(four), 'CHI', 'A', '2026-12-13')).toBe(1);
    expect(roadGameOf(book([...four, ['2026-12-10', 'H']]), 'CHI', 'A', '2026-12-12')).toBe(1);
    expect(roadGameOf({}, 'CHI', 'A', '2026-12-10')).toBe(1);
  });
});
