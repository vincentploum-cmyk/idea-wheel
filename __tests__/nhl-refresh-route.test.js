import { describe, expect, test, jest, beforeEach } from '@jest/globals';

// POST /api/nhl/data/refresh answers signed-out callers (the scheduled workflow) under a throttle whose marker file is
// named after `only`: only the route's own modes may reach that path.
const mockWrites = [];
const mockFiles = new Map();
jest.mock('@/lib/nhl-store', () => ({
  readJson: async (p) => mockFiles.get(p) ?? null,
  writeJson: async (p, v) => { mockWrites.push(p); mockFiles.set(p, v); },
}));
jest.mock('@/lib/nhl-data/util', () => ({
  authorize: async () => ({ ok: false }),
  todayET: () => '2026-11-30',
  DATE_RE: /^\d{4}-\d{2}-\d{2}$/,
}));
const mockDailyRefresh = jest.fn(async () => ({ ok: true }));
jest.mock('@/lib/nhl-data/ingest', () => ({
  dailyRefresh: (...a) => mockDailyRefresh(...a), ingestGames: jest.fn(), ingestLineups: jest.fn(), restampPositions: jest.fn(), stampFirstGoals: jest.fn(),
}));
jest.mock('@/lib/nhl-data/shotpropz', () => ({ refreshShotpropz: jest.fn() }));
jest.mock('@/lib/nhl-data/goalies', () => ({ rebuildGoalieRows: jest.fn() }));
jest.mock('@/lib/nhl-data/picks-pure', () => ({ seasonYearOf: () => 2026 }));
const mockPull = jest.fn(async () => ({ ok: true }));
jest.mock('@/lib/nhl-data/propfinder-api', () => ({ pullPropfinder: (...a) => mockPull(...a), propfinderConfigured: () => true }));
jest.mock('@/lib/nhl-data/github-dispatch', () => ({ dispatchLinesWorkflow: jest.fn() }));
jest.mock('@/lib/nhl-data/scorecard', () => ({ buildScorecard: jest.fn(async () => ({})) }));
jest.mock('@/lib/scheduler', () => ({ scheduledSlotDone: async () => null }));

const { POST } = require('@/app/api/nhl/data/refresh/route');
const call = (q) => POST(new Request(`https://ideareels.io/api/nhl/data/refresh?${q}`, { method: 'POST' }));

describe('the NHL refresh route', () => {
  beforeEach(() => { mockWrites.length = 0; mockFiles.clear(); mockDailyRefresh.mockClear(); mockPull.mockClear(); });

  test('a signed-out `only` that is not a mode is refused before any store write', async () => {
    for (const only of ['x/../../../data/rows/20262027', 'a1', '..', 'games/../x']) {
      const res = await call(`date=2026-11-30&only=${encodeURIComponent(only)}`);
      expect(res.status).toBe(400);
    }
    expect(mockWrites).toEqual([]);
    expect(mockDailyRefresh).not.toHaveBeenCalled();
  });

  test('a real mode keeps its own throttle marker, and a second call inside 15 minutes is throttled', async () => {
    const first = await call('date=2026-11-30&only=propfinder');
    expect(first.status).toBe(200);
    expect(mockWrites).toEqual(['data/meta/public-refresh-propfinder.json']);
    expect(mockPull).toHaveBeenCalledTimes(1);
    const second = await call('date=2026-11-30&only=propfinder');
    expect(second.status).toBe(429);
    // No `only` (or an empty one) is still the daily refresh, on its own marker.
    expect((await call('date=2026-11-30&only=')).status).toBe(200);
    expect(mockWrites).toContain('data/meta/public-refresh.json');
    expect(mockDailyRefresh).toHaveBeenCalledTimes(1);
  });
});
