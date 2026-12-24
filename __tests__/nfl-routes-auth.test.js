import { describe, expect, jest, test } from '@jest/globals';

// GET /api/nfl/picks takes the admin session or the sync token (tools/nfl-projections.mjs reads it with the token).
jest.mock('@/lib/nhl-store', () => ({ readJson: async () => null, writeJson: async () => {}, getSessionUser: async () => null, isNhlAdmin: () => false }));
jest.mock('@/lib/nfl/store', () => ({ resolveWeek: async () => ({ season: 2026, week: 12, type: 2 }), boardFor: jest.fn(async () => ({ week: 12 })), queueLeanLog: jest.fn(), withPrices: async (wk, board) => board }));
const TOKEN = 'x'.repeat(32);
process.env.NHL_ACTIONS_TOKEN = TOKEN;

describe('/api/nfl/picks', () => {
  const { GET } = require('@/app/api/nfl/picks/route');
  const { boardFor } = require('@/lib/nfl/store');
  const ask = (headers) => GET(new Request('https://x/api/nfl/picks?week=12', { headers }));
  test('the sync token reads the board', async () => {
    const res = await ask({ authorization: `Bearer ${TOKEN}` });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ week: 12 });
  });
  test('no session and no token, or a wrong one: 401 and no board built', async () => {
    boardFor.mockClear();
    expect((await ask({})).status).toBe(401);
    expect((await ask({ authorization: `Bearer ${'y'.repeat(32)}` })).status).toBe(401);
    expect(boardFor).not.toHaveBeenCalled();
  });
});
