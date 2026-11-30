import { describe, expect, jest, test } from '@jest/globals';

// The start screen's status route (app/api/site/status/route.js) against stored files in the shape
// their writers give them; ESPN, the NHL schedule and the boards are stubbed.
const mockRefresh = { ranAt: '2026-11-30T14:19:03.000Z', today: '2026-11-30', yesterday: {}, todayGames: {} }; // dailyRefresh's keys (lib/nhl-data/ingest.js)
jest.mock('@/lib/nhl-data/util', () => ({ authorize: async () => ({ ok: true }), todayET: () => '2026-11-30' }));
jest.mock('@/lib/nhl-store', () => ({ readJson: async (p) => (p === 'data/meta/last-refresh.json' ? mockRefresh : null) }));
jest.mock('@/lib/nhl-data/ingest', () => ({ lineupsPath: (d) => `data/lineups/${d}.json` }));
jest.mock('@/lib/nhl-data/api', () => ({ fetchSchedule: async () => [], isFinal: () => false }));
jest.mock('@/lib/nfl/store', () => ({ resolveWeek: async () => ({ season: 2026, week: 13, type: 2 }), boardFor: async () => ({ games: [] }) }));
jest.mock('@/lib/nba/store', () => ({ resolveSlate: async () => ({ date: '2026-11-30' }), boardFor: async () => ({ games: [] }) }));

describe('the start screen status', () => {
  test('the NHL panel carries the last refresh from the file’s ranAt', async () => {
    const { GET } = require('../app/api/site/status/route');
    const j = await (await GET(new Request('http://x/api/site/status'))).json();
    expect(j.nhl.refreshedAt).toBe('2026-11-30T14:19:03.000Z');
    expect(j.nfl).toMatchObject({ label: 'Week 13', games: [] });
  });
});
