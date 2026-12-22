import { describe, expect, test, jest, beforeEach } from '@jest/globals';

// POST /api/nhl/data/refresh answers signed-out callers (the scheduled workflow) under a throttle whose marker file is
// named after `only`: only the route's own modes may reach that path.
const mockWrites = [];
const mockFiles = new Map();
jest.mock('@/lib/nhl-store', () => ({
  // A store round trip takes a moment, as the bucket's does.
  readJson: async (p) => { await new Promise((r) => setTimeout(r, 5)); if (mockFiles.get(p) === 'fail') throw new Error('storage read failed'); return mockFiles.get(p) ?? null; },
  writeJson: async (p, v) => { await new Promise((r) => setTimeout(r, 5)); mockWrites.push(p); mockFiles.set(p, v); },
}));
jest.mock('@/lib/nhl-data/util', () => ({
  authorize: async (req, opts) => (opts?.allowToken && req.headers.get('x-sync-token') === 'test' ? { ok: true } : { ok: false, response: Response.json({ error: 'unauthorized' }, { status: 401 }) }),
  todayET: () => '2026-11-30',
  DATE_RE: /^\d{4}-\d{2}-\d{2}$/,
}));
const mockDailyRefresh = jest.fn(async () => ({ ok: true }));
const mockIngestGames = jest.fn(async () => ({ ok: true }));
jest.mock('@/lib/nhl-data/ingest', () => ({
  dailyRefresh: (...a) => mockDailyRefresh(...a), ingestGames: (...a) => mockIngestGames(...a), ingestLineups: jest.fn(), restampPositions: jest.fn(), stampFirstGoals: jest.fn(),
}));
jest.mock('@/lib/nhl-data/shotpropz', () => ({ refreshShotpropz: jest.fn() }));
jest.mock('@/lib/nhl-data/goalies', () => ({ rebuildGoalieRows: jest.fn() }));
jest.mock('@/lib/nhl-data/picks-pure', () => ({ seasonYearOf: () => 2026 }));
const mockPull = jest.fn(async () => ({ ok: true }));
jest.mock('@/lib/nhl-data/propfinder-api', () => ({ pullPropfinder: (...a) => mockPull(...a), propfinderConfigured: () => true }));
const mockGaps = jest.fn(async () => ({ ok: true, pulled: true }));
jest.mock('@/lib/nhl-data/price-gap', () => ({ pullGaps: (...a) => mockGaps(...a) }));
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

  test('a burst of signed-out calls: one runs, the rest are throttled (the slot is taken before the store is read)', async () => {
    const got = await Promise.all(Array.from({ length: 8 }, () => call('date=2026-11-30&only=games')));
    expect(got.map((r) => r.status).sort()).toEqual([200, 429, 429, 429, 429, 429, 429, 429]);
    expect(mockIngestGames).toHaveBeenCalledTimes(1);
    expect(mockWrites.filter((p) => p === 'data/meta/public-refresh-games.json')).toHaveLength(1);
  });

  test('the price gaps’ odds pull is never for a signed-out caller: 401, nothing pulled, no marker', async () => {
    expect((await call('date=2026-11-30&only=odds')).status).toBe(401);
    expect(mockGaps).not.toHaveBeenCalled();
    expect(mockWrites).toEqual([]);
    const signed = () => POST(new Request('https://ideareels.io/api/nhl/data/refresh?date=2026-11-30&only=odds', { method: 'POST', headers: { 'x-sync-token': 'test' } }));
    expect((await signed()).status).toBe(200);
    expect(mockGaps).toHaveBeenCalledWith('2026-11-30');
    expect(mockPull).not.toHaveBeenCalled();   // never the model's own pull
    mockGaps.mockResolvedValueOnce({ ok: false, pulled: false, error: 'PropFinder 429' });
    expect((await signed()).status).toBe(502);
  });

  test('a stored marker still throttles after a restart (nothing in memory)', async () => {
    mockFiles.set('data/meta/public-refresh-settle.json', { at: new Date(Date.now() - 60 * 1000).toISOString() });
    expect((await call('date=2026-11-30&only=settle')).status).toBe(429);
    expect((await call('date=2026-11-30&only=settle')).status).toBe(429);
    expect(mockWrites).toEqual([]);
  });

  test('a store outage on the throttle check answers 503 and gives the slot back', async () => {
    mockFiles.set('data/meta/public-refresh-shotpropz.json', 'fail');
    expect((await call('date=2026-11-30&only=shotpropz')).status).toBe(503);
    mockFiles.delete('data/meta/public-refresh-shotpropz.json');
    expect((await call('date=2026-11-30&only=shotpropz')).status).toBe(200);   // not throttled by the failed call
  });
});
