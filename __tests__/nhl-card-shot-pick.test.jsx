/** The player card's shots pick (Vincent, 2026-12-12): now a Strong 3+ washed green, a Lean never. */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { playerOdds, shotPickKey } from '@/lib/nhl-data/player-odds';
import { TonightOdds } from '@/components/nhl/card-parts';

const odds = (read) => playerOdds(read, null);
const picked = (html) => (html.match(/<button[^>]*is-pick[^>]*>.*?<\/button>/) || [''])[0].replace(/<[^>]+>/g, '');

test('a Strong 3+ alone; a Lean never, a goal never', () => {
  expect(shotPickKey(odds({ p1g: 0.7, p2g: 0.2, p3: 0.81, p4: 0.66, p5: 0.4 }).rows)).toBe('s3');
  expect(shotPickKey(odds({ p1g: 0.2, p3: 0.64, p4: 0.38, p5: 0.18 }).rows)).toBe('s3');
  expect(shotPickKey(odds({ p1g: 0.38, p3: 0.63, p4: 0.41, p5: 0.24 }).rows)).toBeNull();
  expect(shotPickKey(odds({ p1g: 0.9, p3: 0.49, p4: 0.28, p5: 0.13 }).rows)).toBeNull();
});

test('the card washes that tile alone', () => {
  const html = renderToStaticMarkup(<TonightOdds odds={odds({ p1g: 0.2, p2g: 0.02, p3: 0.66, p4: 0.41, p5: 0.2 })} market="shots" line={2.5} onPick={() => {}} />);
  expect(picked(html)).toMatch(/^3\+ SOGStrong66%/);
  expect(html.match(/is-pick/g)).toHaveLength(1);
  expect(html).toContain('the shots pick');
  const josi = renderToStaticMarkup(<TonightOdds odds={odds({ p1g: 0.2, p2g: 0.02, p3: 0.49, p4: 0.28, p5: 0.13 })} market="shots" line={2.5} onPick={() => {}} />);
  expect(josi).not.toContain('is-pick');
});
