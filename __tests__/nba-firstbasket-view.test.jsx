import { describe, expect, test } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';
import { fairOdds } from '../lib/nfl/odds';
import { Table } from '../components/nba/NbaFirstBasket';

// The Chance column prints the fair price firstbasket.js already signed (`fair: fairOdds(p)`), the Book column the pull's numeric odds.
describe('the First basket table', () => {
  const cand = (p, extra = {}) => ({
    key: 'a', name: 'A Starter', team: 'MIA', opp: 'DAL', venue: 'H', slot: 'PG', source: 'depth', fga: 12, fgPct: 0.45, attShare: 0.2, finish: 1, firstShots: 0, empShare: null, share: 0.2,
    own: { starts: 0, fb: 0, fp: 0, rate: null, weight: 0 }, tip: { p: 0.5, from: 'none', centre: null, jumps: null, team: null },
    pTeam: 0.5, modelP: p, p, fair: fairOdds(p), odds: null, book: null, books: 0, implied: null, edge: null, score: 48, hit: null, ...extra,
  });
  test('the fair price carries one sign', () => {
    const html = renderToStaticMarkup(<Table list={[cand(0.12), cand(0.05, { key: 'b', odds: 1200, implied: 0.077, edge: -0.027, book: 'dk', books: 1 })]} onOpen={() => {}} />);
    expect(fairOdds(0.12)).toBe('+733');
    expect(html).toContain('>+733<');
    expect(html).toContain('>+1900<');
    expect(html).not.toContain('++');
    expect(html).toContain('<b>+1200</b>');   // the book's numeric odds keep their sign
  });
});
