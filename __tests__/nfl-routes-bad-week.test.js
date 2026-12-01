import { describe, expect, jest, test } from '@jest/globals';

// A week the query names that is no real week (resolveWeek throws with status 400) is a JSON 400 on every NFL route
// that takes one, never a 500 and never a read or a write under it.
jest.mock('@/lib/nhl-store', () => ({
  readJson: async () => null, writeJson: async () => {}, listNames: async () => [], invalidate: () => {},
  memoizeByInputs: (load, compute) => async (...args) => compute(...(await load(...args))), pathRevision: () => 0, dataRevision: () => 0,
  getSessionUser: async () => ({ email: 'admin@example.com' }), isNhlAdmin: () => true,
}));

const routes = [
  ['picks', () => require('@/app/api/nfl/picks/route').GET],
  ['shuffle', () => require('@/app/api/nfl/shuffle/route').GET],
  ['status', () => require('@/app/api/nfl/status/route').GET],
  ['propfinder', () => require('@/app/api/nfl/propfinder/route').GET],
  ['sheets', () => require('@/app/api/nfl/sheets/route').GET],
];

describe('NFL routes and a week that is no real week', () => {
  for (const [name, handler] of routes) {
    test(`/api/nfl/${name}: week 99, type 7 or a junk season is a 400`, async () => {
      const GET = handler();
      for (const q of ['season=2026&week=99', 'season=2026&week=3&type=7', 'season=..&week=3']) {
        const res = await GET(new Request(`https://x/api/nfl/${name}?${q}`));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(/^bad (week|season)$/);
      }
    });
  }
  test('/api/nfl/sheets DELETE: the same', async () => {
    const { DELETE } = require('@/app/api/nfl/sheets/route');
    const res = await DELETE(new Request('https://x/api/nfl/sheets?id=abc&season=2026&week=40', { method: 'DELETE' }));
    expect(res.status).toBe(400);
  });
});
