/**
 * The Defense tab under Goals (Vincent, 2026-12-31): a side's softest spot is highlighted only at
 * #1 or #2. Shots keep every softest spot marked.
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Reads } from '@/components/nhl/DefensePanel';
import { spotStandsOut } from '@/lib/nhl-data/defense-board';

const read = (rank) => ({ gameId: 1, team: 'CHI', opp: 'PHI', venue: 'H', best: { key: 'C', rank, value: 0.23 }, cells: { C: { value: 0.23, rank, n: 32, gp: 10 } } });
const html = (rank, metric) => renderToStaticMarkup(<Reads reads={[read(rank)]} keys={['C']} digits={2} metric={metric} active="" onPick={() => {}} games={[]} group="pos" />);

test('under Goals only #1 and #2 stand out; under Shots every softest spot does', () => {
  expect([1, 2, 3, 14].map((rank) => spotStandsOut({ rank }, 'g'))).toEqual([true, true, false, false]);
  expect(spotStandsOut({ rank: 14 }, 'sog')).toBe(true);
  expect(spotStandsOut(null, 'g')).toBe(false);
  for (const h of [html(2, 'g'), html(14, 'sog')]) { expect(h).toContain('is-best'); expect(h).toContain('is-shown'); expect(h).toContain('<b>C</b> <small>#'); }
  const low = html(14, 'g');
  expect(low).not.toContain('is-best');
  expect(low).not.toContain('is-shown');
  expect(low).toContain('<small>C</small> <small>#14 for goals');
});
