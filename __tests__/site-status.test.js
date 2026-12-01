import { afterEach, describe, expect, jest, test } from '@jest/globals';

// The start screen's status route (app/api/site/status/route.js) against stored files in the shape
// their writers give them; ESPN, the NHL schedule and the boards are stubbed.
const mockRefresh = { ranAt: '2026-11-30T14:19:03.000Z', today: '2026-11-30', yesterday: {}, todayGames: {} }; // dailyRefresh's keys (lib/nhl-data/ingest.js)
jest.mock('@/lib/nhl-data/util', () => ({ authorize: async () => ({ ok: true }), todayET: () => '2026-11-30' }));
jest.mock('@/lib/nhl-store', () => ({ readJson: async (p) => (p === 'data/meta/last-refresh.json' ? mockRefresh : null) }));
jest.mock('@/lib/nhl-data/ingest', () => ({ lineupsPath: (d) => `data/lineups/${d}.json` }));
const mockSlate = { nhl: [], nfl: [], nba: [] };
jest.mock('@/lib/nhl-data/api', () => ({ fetchSchedule: async () => mockSlate.nhl, isFinal: (st) => st === 'OFF' || st === 'FINAL' }));
jest.mock('@/lib/nfl/store', () => ({ resolveWeek: async () => ({ season: 2026, week: 13, type: 2 }), boardFor: async () => ({ games: mockSlate.nfl }) }));
jest.mock('@/lib/nba/store', () => ({ resolveSlate: async () => ({ date: '2026-11-30' }), boardFor: async () => ({ games: mockSlate.nba }) }));

describe('the start screen status', () => {
  afterEach(() => { jest.useRealTimers(); mockSlate.nhl = []; mockSlate.nfl = []; mockSlate.nba = []; });
  test('the NHL panel carries the last refresh from the file’s ranAt', async () => {
    const { GET } = require('../app/api/site/status/route');
    const j = await (await GET(new Request('http://x/api/site/status'))).json();
    expect(j.nhl.refreshedAt).toBe('2026-11-30T14:19:03.000Z');
    expect(j.nfl).toMatchObject({ label: 'Week 13', games: [] });
  });

  test('the next start is one still ahead: not a game under way, nor one the stored schedule still calls unstarted', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] }).setSystemTime(Date.parse('2026-11-29T19:30:00Z'));   // Sunday 2:30 PM ET
    const g = (id, date, state, final = false) => ({ id, away: 'A', home: 'B', date, state, final });
    mockSlate.nfl = [g('1', '2026-11-27T01:15Z', 'post', true), g('2', '2026-11-29T18:00Z', 'in'), g('3', '2026-11-29T18:00Z', 'pre'), g('4', '2026-11-29T21:05Z', 'pre'), g('5', '2026-11-30T01:20Z', 'pre')];
    mockSlate.nba = [g('6', '2026-11-29T18:00Z', 'in'), g('7', '2026-11-29T17:00Z', 'post', true)];
    mockSlate.nhl = [{ id: 1, away: 'BOS', home: 'NYR', startTimeUTC: '2026-11-29T18:00:00Z', state: 'LIVE' }, { id: 2, away: 'SEA', home: 'LAK', startTimeUTC: '2026-11-30T03:00:00Z', state: 'FUT' }, { id: 3, away: 'MTL', home: 'TOR', startTimeUTC: '2026-11-30T00:00:00Z', state: 'PRE' }];
    const { GET } = require('../app/api/site/status/route');
    const j = await (await GET(new Request('http://x/api/site/status'))).json();
    expect(j.nfl.nextStart).toBe('2026-11-29T21:05Z');
    expect(j.nba.nextStart).toBeNull();          // nothing left to start: the foot leaves it out
    expect(j.nhl.nextStart).toBe('2026-11-30T00:00:00Z');
    expect(j.nfl.games).toHaveLength(5);
  });
});
