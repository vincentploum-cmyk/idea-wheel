import { describe, expect, test, jest } from '@jest/globals';
import { playersPath, fetchSlatePlayers, injuriesToStore } from '../lib/nhl-data/propfinder-api';
import { skaterPropsOf, skaterPropFor } from '../lib/nhl-data/skater-props';
import { summarize, splitByVenue } from '../lib/nhl-data/moneypuck';
import { edgeReport } from '../lib/nhl-data/edge-pure';
import { fitHeight, calibrate } from '../lib/nhl-data/calibration-pure';
import { propLinesOf } from '../lib/nhl-data/prop-lines';

const BOOKS = 'sportsbooks=draftkings&sportsbooks=fanduel&sportsbooks=betmgm&sportsbooks=caesars&sportsbooks=fanatics';

describe('the NHL pull’s players call', () => {
  test('asks for the odds and the books by name, as the shared pull does', async () => {
    expect(playersPath(['a', 'b'], { hydrate: 'stats,odds,lastLines', books: ['draftkings', 'fanduel'] })).toBe('/NHL/players?teamIds=a&teamIds=b&hydrate=stats,odds,lastLines&withOddsOnly=true&sportsbooks=draftkings&sportsbooks=fanduel');
    expect(playersPath(['a'], { oddsOnly: false })).toBe('/NHL/players?teamIds=a&hydrate=stats');
    const paths = [];
    const got = await fetchSlatePlayers(['a', 'b'], { get: async (p) => { paths.push(p); return [{ id: 1, name: 'A' }]; } });
    expect(paths).toEqual([`/NHL/players?teamIds=a&teamIds=b&hydrate=stats,odds,lastLines&withOddsOnly=true&${BOOKS}`]);
    expect(got).toEqual({ players: [{ id: 1, name: 'A' }], hydrate: 'stats,odds,lastLines', oddsBooksSent: true, roster: false });
  });

  test('a refused call is asked again without the books, then with the plain hydrate; every call refused is a failed pull', async () => {
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    const paths = [];
    const refused = (status) => Object.assign(new Error(`PropFinder ${status}`), { status });
    const noBooks = await fetchSlatePlayers(['a'], { get: async (p) => { paths.push(p); if (p.includes('sportsbooks=')) throw refused(400); return [{ id: 1 }]; } });
    expect(noBooks).toMatchObject({ hydrate: 'stats,odds,lastLines', oddsBooksSent: false });
    expect(paths).toHaveLength(2);
    const plain = await fetchSlatePlayers(['a'], { get: async (p) => { if (p.includes('odds')) throw refused(400); return [{ id: 1 }]; } });
    expect(plain).toMatchObject({ hydrate: 'stats', oddsBooksSent: false, players: [{ id: 1 }] });
    await expect(fetchSlatePlayers(['a'], { get: async () => { throw refused(422); } })).rejects.toThrow('refused every NHL players call');
    // A timeout or a server error is no refusal: the pull fails (and is retried) rather than storing a weaker read as ok.
    await expect(fetchSlatePlayers(['a'], { get: async () => { throw refused(503); } })).rejects.toThrow('PropFinder 503');
    await expect(fetchSlatePlayers(['a'], { get: async () => { throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }); } })).rejects.toThrow('timeout');
    err.mockRestore();
  });

  test('an answer without a player is asked again for the whole roster', async () => {
    const paths = [];
    const got = await fetchSlatePlayers(['a'], { get: async (p) => { paths.push(p); return p.includes('withOddsOnly') ? [] : [{ id: 7 }]; } });
    expect(got).toMatchObject({ players: [{ id: 7 }], roster: true });
    expect(paths[1]).toBe(`/NHL/players?teamIds=a&hydrate=stats,odds,lastLines&${BOOKS}`);
    expect(await fetchSlatePlayers(['a'], { get: async () => [] })).toMatchObject({ players: [], roster: false });
  });
});

describe('the injury file the pull stores', () => {
  const row = { name: 'Sidney Crosby', key: 'sidney crosby', team: 'PIT', status: 'Out' };
  const stored = { at: '2026-11-29T12:00:00.000Z', date: '2026-11-29', source: 'v2', error: null, rows: [row], teams: { PIT: [row] } };
  test('a failed report keeps the stored one and says so; a fresh one replaces it', () => {
    const kept = injuriesToStore({ rows: [], source: null, error: 'PropFinder 500 for /NHL/v2' }, stored, { at: '2026-11-30T12:00:00.000Z', date: '2026-11-30' });
    expect(kept).toEqual({ ...stored, error: 'PropFinder 500 for /NHL/v2', checkedAt: '2026-11-30T12:00:00.000Z' });
    const other = { ...row, name: 'Evgeni Malkin', key: 'evgeni malkin' };
    expect(injuriesToStore({ rows: [other], source: 'v2', error: null }, stored, { at: 'T', date: '2026-11-30' })).toEqual({ at: 'T', date: '2026-11-30', source: 'v2', error: null, rows: [other], teams: { PIT: [other] } });
    expect(injuriesToStore({ rows: [], source: null, error: 'x' }, null, { at: 'T', date: 'D' })).toEqual({ at: 'T', date: 'D', source: null, error: 'x', rows: [], teams: {} });
  });
});

describe('skater props', () => {
  // FanDuel's prices: the board reads no other book's (Vincent, 2026-12-18, `fanDuelOnly`).
  const item = (market, points, side, price) => ({ market, categoryMapping: 'Skater', sportsbook: 'FanDuel', selectionLine: side, points, price });
  const luke = { id: 'l', name: 'Luke Hughes', positionGroup: 'D', positionAbbreviation: 'D', team: { code: 'NJD' }, odds: [item('Player Shots on Goal', 1.5, 'over', -160), item('Anytime Goal Scorer', 0.5, 'over', 700)] };
  const teamOf = (p) => p.team?.code;
  test('a pull without any item still says what the first skater carried', () => {
    const bare = { id: 'x', name: 'Jack Hughes', positionGroup: 'F', positionAbbreviation: 'C', team: { code: 'NJD' }, stats: [] };
    expect(skaterPropsOf([bare], { teamOf })).toEqual({ skaters: [], withSog: 0, withGoal: 0, books: { sog: {}, goal: {} }, sample: { name: 'Jack Hughes', keys: ['id', 'name', 'positionGroup', 'positionAbbreviation', 'team', 'stats'], items: [] } });
    // …and the first skater with items takes its place.
    expect(skaterPropsOf([bare, luke], { teamOf }).sample).toMatchObject({ name: 'Luke Hughes' });
    expect(skaterPropsOf([bare, luke], { teamOf }).sample.items).toHaveLength(2);
  });
  test('the surname fallback never hands a skater his brother’s lines', () => {
    const props = skaterPropsOf([luke], { teamOf });
    expect(skaterPropFor(props, 'Jack Hughes', 'NJD')).toBeNull();
    expect(skaterPropFor(props, 'L. Hughes', 'NJD')).toMatchObject({ name: 'Luke Hughes' });
    expect(skaterPropFor(props, 'Lucas Hughes', 'NJD')).toMatchObject({ name: 'Luke Hughes' });
  });
});

describe('MoneyPuck ice time is seconds in every situation', () => {
  test('a power-play row is per 60 on its own seconds', () => {
    const s = summarize({ games_played: 82, iceTime: 20086, xGoalsFor: 48.6, shotsOnGoalFor: 288, goalsFor: 60 });
    expect(s.minutes).toBe(335);
    expect(s.xgf60).toBeCloseTo(8.71, 2);
    expect(s.sf60).toBeCloseTo(51.62, 2);
  });
  test('a one-game power-play log too', () => {
    const v = splitByVenue([{ team: 'TOR', situation: '5on4', home_or_away: 'HOME', gameId: 1, iceTime: 196, xGoalsFor: 0.6, shotsOnGoalFor: 4 }]);
    const t = Object.values(v['5on4'])[0].TOR;
    expect(t.minutes).toBe(3);
    expect(t.sf60).toBeCloseTo(73.47, 2);
  });
});

describe('edgeReport: an edge of exactly 0 is no edge', () => {
  test('filed under "0 or under", not among the positive rows', () => {
    const rows = [];
    for (let i = 0; i < 3; i++) rows.push({ date: '2026-11-20', book: { sog: { line: 2.5, mark: 3, odds: -120, implied: 0.545, p: 0.545, edge: 0 }, goal: null }, actual: { sog: 3, g: 0 } });
    for (let i = 0; i < 2; i++) rows.push({ date: '2026-11-20', book: { sog: { line: 2.5, mark: 3, odds: -120, implied: 0.545, p: 0.575, edge: 0.03 }, goal: null }, actual: { sog: 3, g: 0 } });
    const e = edgeReport(rows);
    const n = (k) => e.sog.byEdge.find((b) => b.key === k).n;
    expect(n('e_neg')).toBe(3);
    expect(n('e0')).toBe(0);
    // The other boundaries stay where the labels put them: 3% opens the 3–6% row.
    expect(e.sog.byEdge.filter((b) => b.key !== 'e_neg').reduce((s, b) => s + b.n, 0)).toBe(e.sog.plays.n);
    expect(e.sog.plays.n).toBe(2);
  });
});

describe('fitHeight never hands back a diverged fit', () => {
  test('stated chances at the top that landed 90%: no garbage (a, b)', () => {
    const pairs = Array.from({ length: 400 }, (_, i) => [0.97 + 0.029 * i / 399, i % 10 === 0 ? 0 : 1]);
    const fit = fitHeight(pairs);
    if (fit) {
      expect(Math.abs(fit.a)).toBeLessThanOrEqual(20);
      expect(calibrate(fit, 0.98)).toBeGreaterThan(0.8);
      expect(calibrate(fit, 0.98)).toBeLessThan(0.97);
    } else expect(fit).toBeNull();
  });
});

describe('the NHL line picks a sportsbook price over a pick\'em product', () => {
  test('a pick\'em product\'s even-money over never stands as the best price beside a book\'s', () => {
    const p = { odds: [
      { points: 2.5, selection: 'over', price: 100, sportsbook: 'PrizePicks', isMain: true },
      { points: 2.5, selection: 'over', price: -125, sportsbook: 'draftkings', isMain: true },
      { points: 2.5, selection: 'under', price: -105, sportsbook: 'draftkings', isMain: true },
    ] };
    const row = propLinesOf(p, () => true);
    expect(row).toMatchObject({ line: 2.5, odds: -125, underOdds: -105, book: 'draftkings' });
    // A line only a pick'em product prices still reads.
    expect(propLinesOf({ odds: [{ points: 3.5, selection: 'over', price: 100, sportsbook: 'Underdog' }] }, () => true)).toMatchObject({ odds: 100, book: 'Underdog' });
  });
});

