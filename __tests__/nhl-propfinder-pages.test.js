import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const mockFiles = new Map();
jest.mock('../lib/nhl-store', () => ({
  ...jest.requireActual('../lib/nhl-store'),
  readJson: async (p) => mockFiles.get(p) ?? null,
  writeJson: async (p, v) => { mockFiles.set(p, JSON.parse(JSON.stringify(v))); },
}));
import { pullPfPages, pfPagePath, volumeTrends, periodSplits, PF_PAGES, PF_PAGES_META } from '../lib/nhl-data/propfinder-pages';

const DATE = '2026-12-22';
const MORNING = new Date('2026-12-22T14:17:00Z');
const TONIGHT = '2026-12-23T00:00:00Z'; // 7 PM ET on the 22nd
const LAST_NIGHT = '2026-12-22T03:00:00Z'; // 10 PM ET on the 21st
const game = (gameDate, more = {}) => ({ gameDate, season: 2026, seasonType: 'REG', totalTimeOnIce: '20:00', ...more });
const skater = {
  id: 'p1', name: 'A Skater', positionAbbreviation: 'C', team: { code: 'NJ' },
  stats: [
    game('2026-12-20T00:00:00Z', { shots: 4, iCF: 6, q1Shots: 1, q2Shots: 3, powerplayTimeOnIce: '02:00' }),
    game('2026-12-18T00:00:00Z', { shots: 2, missedShots: 1, q3Shots: 2 }),
    game(TONIGHT, { shots: 9 }), // the slate's own game: never counted
    { ...game('2026-01-05T00:00:00Z', { shots: 9 }), season: 2025 },
    { ...game('2026-12-19T00:00:00Z', { shots: 9 }), seasonType: 'PRE' },
  ],
};
const goalie = { ...skater, id: 'g1', positionAbbreviation: 'G' };
const ANSWERS = {
  '/NHL/upcoming-games': [{ id: 'old', gameDate: LAST_NIGHT }, { id: 'g', gameDate: TONIGHT }],
  '/NHL/zone-matchups': { period: 'current', rows: [{ gameId: 'old', gameTimeUtc: LAST_NIGHT }, { gameId: 'g', gameTimeUtc: TONIGHT, zoneScore: 80 }] },
  '/NHL/first-goal-matchups': {
    season: 2026, games: [{ gameId: 'old', gameDate: LAST_NIGHT, home: { teamId: 'x' }, away: { teamId: 'y' } }, { gameId: 'g', gameDate: TONIGHT, home: { teamId: 'a' }, away: { teamId: 'b' } }],
    players: [{ teamId: 'a' }, { teamId: 'x' }], teams: [{ teamId: 'b' }, { teamId: 'y' }], odds: [{ gameId: 'g', price: 900, deepLinkIos: 'u' }, { gameId: 'old', price: 1 }],
  },
  '/NHL/goalie-season-totals?season=2026': [{ playerId: 'g1', gsax: 6.8 }],
  '/NHL/odds/discrepancies': { books: ['FanDuel'], rows: [{ gameId: 'g', line: 2.5 }, { gameId: 'old' }, { gameId: 'unknown' }] },
};
for (const c of ['goals', 'shots', 'points', 'assists', 'saves']) ANSWERS[`/NHL/milestones?category=${c}`] = { category: c, players: [{ gameId: 'g', eventStart: TONIGHT, games: [{ value: 1, season: 2025 }, { value: 2, season: 2026 }], markets: [] }, { gameId: 'old', eventStart: LAST_NIGHT, games: [] }] };
ANSWERS['/NHL/depth-charts'] = [{ id: 'a', alias: 'NJ', positions: { C: { players: [{ id: 'p1', reference: '8480000', full_name: 'A Skater', depth: 1, status: 'ACT', sr_id: 'x' }] } } }];
for (const [type, state] of [['F3', '5v5'], ['D2', '5v5'], ['PP5', '5v4'], ['PK4', '4v5']]) {
  for (const w of ['minToi=300&season=2026', 'minToi=60&window=10']) ANSWERS[`/NHL/units/leaderboard?type=${type}&state=${state}&limit=2000&${w}`] = { unitType: type, state, units: [{ team: 'NJ', unitKey: 'k', toiSec: 700 }] };
}
const get = async (path) => { if (!(path in ANSWERS)) throw new Error(`404 ${path}`); return ANSWERS[path]; };
const pull = (more = {}) => pullPfPages(DATE, { get, players: [skater, goalie], season: 2026, starts: [TONIGHT], now: MORNING, ...more });

beforeEach(() => { mockFiles.clear(); jest.spyOn(console, 'error').mockImplementation(() => {}); });

describe('the kept PropFinder pages', () => {
  test('every page is stored for the slate, cut to its own games and this season', async () => {
    const meta = await pull();
    expect(meta.ok).toBe(true);
    expect(meta.games).toEqual({ slate: 1, listed: 1 });
    expect(Object.keys(meta.pages).sort()).toEqual([...Object.keys(PF_PAGES), 'periodSplits', 'volumeTrends'].sort());
    for (const [name, p] of Object.entries(meta.pages)) { expect([name, p]).toEqual([name, { rows: 1 }]); expect(mockFiles.get(pfPagePath(DATE, name))).toMatchObject({ name, date: DATE, season: 2026, at: MORNING.toISOString() }); }
    expect(mockFiles.get(pfPagePath(DATE, 'firstGoalscorer'))).toMatchObject({ teams: [{ teamId: 'b' }], odds: [{ gameId: 'g', price: 900 }] });
    expect(mockFiles.get(pfPagePath(DATE, 'firstGoalscorer')).odds[0].deepLinkIos).toBeUndefined();
    expect(mockFiles.get(pfPagePath(DATE, 'hitRateMatrix-goals')).players[0].games).toEqual([{ value: 2, season: 2026 }]);
    expect(mockFiles.get(PF_PAGES_META).pages.zoneMatchups).toEqual({ rows: 1 });
  });
  test('Line Combinations: the projected lines, and units only under the type asked for', async () => {
    await pull({ get: async (p) => (p.includes('type=D2') ? { unitType: 'F3', state: '5v5', units: [{}] } : get(p)) });
    expect(mockFiles.get(pfPagePath(DATE, 'lineCombinations-projected')).teams).toEqual([{ id: 'a', team: 'NJD', positions: { C: [{ id: 'p1', nhlId: '8480000', name: 'A Skater', depth: 1, status: 'ACT' }] } }]);
    expect(mockFiles.get(pfPagePath(DATE, 'lineCombinations-powerPlay-season')).units).toEqual([{ team: 'NJ', toiSec: 700 }]);
    expect(mockFiles.has(pfPagePath(DATE, 'lineCombinations-pairs-season'))).toBe(false);
    expect(mockFiles.get(PF_PAGES_META).pages['lineCombinations-pairs-l10'].error).toMatch('asked D2 5v5, answered F3 5v5');
  });
  test('a refused or misshapen page fails alone', async () => {
    const meta = await pull({ get: async (p) => { if (p.includes('discrepancies')) throw new Error('PropFinder 404'); return p.includes('zone') ? { other: 1 } : get(p); } });
    expect(meta.ok).toBe(false);
    expect(meta.pages.oddsDiscrepancies.error).toMatch('404');
    expect(meta.pages.zoneMatchups.error).toMatch('no rows list');
    expect(meta.pages.goalieSummary).toEqual({ rows: 1 });
  });
  test('once a game has started the stored pre-game page stays; an empty answer stores nothing', async () => {
    await pull();
    const late = await pull({ now: new Date('2026-12-23T01:00:00Z') });
    expect(late.pages.zoneMatchups).toEqual({ kept: true });
    expect(mockFiles.get(pfPagePath(DATE, 'zoneMatchups')).at).toBe(MORNING.toISOString());
    mockFiles.clear();
    expect((await pull({ now: new Date('2026-12-23T01:00:00Z') })).pages.zoneMatchups).toEqual({ rows: 0 });
    expect(mockFiles.has(pfPagePath(DATE, 'zoneMatchups'))).toBe(false);
    expect(await pull({ now: new Date('2026-12-24T15:00:00Z') })).toMatchObject({ ok: false, skipped: 'past date' });
  });
  test('Volume Trends and Period Splits count this regular season before the slate', () => {
    const opts = { season: 2026, date: DATE };
    const v = volumeTrends([skater, goalie], opts).rows;
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ playerId: 'p1', team: 'NJD', season: { gp: 2, shots: 3, attempts: 4.5, toi: 20, ppToi: 1 } });
    expect(periodSplits([skater], opts).rows[0].l5).toMatchObject({ gp: 2, p1: { shots: 0.5 }, p2: { shots: 1.5 }, p3: { shots: 1 } });
  });
});
