/**
 * @jest-environment node
 */
import { describe, expect, test } from '@jest/globals';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NflList } from '../components/nfl/NflBoards';

describe('the passing table', () => {
  test.each([false, true])('the quarterback’s "Goes to" row spans the whole table (final %s)', (final) => {
    const y = { proj: 250, tiers: { strong: { mark: 225, p: 0.6 }, lean: { mark: 250, p: 0.45 }, thin: { mark: 275, p: 0.3 } }, actual: final ? 260 : null, to: { sum: 200, players: [{ id: 'r1', player: 'WR One', share: 0.5, proj: 100 }], rest: 0 } };
    const board = { games: [{ id: 'g1' }], projections: { lists: { passing: ['q1'] }, rows: { q1: { id: 'q1', player: 'QB One', team: 'LAR', opp: 'SEA', venue: 'A', final, yards: { pass_yds: y } } } } };
    const html = renderToStaticMarkup(<NflList board={board} kind="passing" />);
    const columns = (html.match(/<th\b/g) || []).length;
    const row = html.match(/<tr class="ir-ml-to">(.*?)<\/tr>/)[1];
    expect(1 + Number(row.match(/colSpan="(\d+)"/i)[1])).toBe(columns);
  });
});
