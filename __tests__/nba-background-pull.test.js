/**
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

// The page's PropFinder pull: started in the background, asked for until it is over (the gateway cuts a request at 100 s).
let mockSignedIn = true;
jest.mock('@/lib/nhl-data/util', () => ({
  DATE_RE: /^\d{4}-\d{2}-\d{2}$/, addDays: (d) => d,
  authorize: async () => (mockSignedIn ? { ok: true, via: 'session' } : { ok: false, response: Response.json({ error: 'not_authenticated' }, { status: 401 }) }),
}));
jest.mock('@/lib/nba/store', () => ({
  resolveSlate: async ({ date }) => ({ date }), pullPropfinderSlate: jest.fn(),
  logExperiments: jest.fn(async () => ({ logged: 1 })), logClv: jest.fn(async () => ({ logged: 2 })), publicRefreshAllowed: jest.fn(),
}));
jest.mock('@/lib/scheduler', () => ({ scheduledSlotDone: async () => null }));

const { pullPropfinderSlate, publicRefreshAllowed } = require('@/lib/nba/store');
const { GET, POST } = require('@/app/api/nba/refresh/route');
const { pullPropfinder } = require('@/lib/picks/pull-client');

const realFetch = global.fetch;
const FAST = { every: 1 };
let starts;
beforeEach(() => {
  mockSignedIn = true; starts = 0;
  pullPropfinderSlate.mockReset(); publicRefreshAllowed.mockReset();
  global.fetch = async (path, init = {}) => {
    const req = new Request(`https://x.test${path}`, init);
    if (init.method === 'POST') { starts += 1; return POST(req); }
    return GET(req);
  };
});
afterEach(() => { global.fetch = realFetch; });

describe('the background pull', () => {
  test('the reply comes before the pull is over; the page gets the finished pull', async () => {
    let finish; pullPropfinderSlate.mockImplementation(() => new Promise((done) => { finish = done; }));
    const got = pullPropfinder('/api/nba', 'date=2026-12-27', FAST);
    await new Promise((r) => setTimeout(r, 30));
    const mid = await (await fetch('/api/nba/refresh?only=pull-status&date=2026-12-27')).json();
    expect(mid.job).toMatchObject({ running: true, result: null });
    finish({ ok: true, players: 756 });
    expect(await got).toMatchObject({ ok: true, propfinder: { ok: true, players: 756 }, experiments: { logged: 1 }, clv: { logged: 2 } });
    expect(pullPropfinderSlate).toHaveBeenCalledWith({ date: '2026-12-27' }, { force: true });
  });

  test('a second press joins the pull under way; one after it pulls again', async () => {
    let finish; pullPropfinderSlate.mockImplementationOnce(() => new Promise((done) => { finish = done; })).mockResolvedValue({ ok: true, players: 2 });
    const a = pullPropfinder('/api/nba', 'date=2026-12-28', FAST);
    const b = pullPropfinder('/api/nba', 'date=2026-12-28', FAST);
    await new Promise((r) => setTimeout(r, 30));
    expect([starts, pullPropfinderSlate.mock.calls.length]).toEqual([2, 1]);
    finish({ ok: true, players: 1 });
    expect((await a).propfinder.players).toBe(1);
    expect((await b).propfinder.players).toBe(1);
    expect((await pullPropfinder('/api/nba', 'date=2026-12-28', FAST)).propfinder.players).toBe(2);
  });

  test('a pull that throws says why; a restart in between is said too', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    pullPropfinderSlate.mockRejectedValue(new Error('storage is down'));
    await expect(pullPropfinder('/api/nba', 'date=2026-12-29', FAST)).rejects.toThrow('storage is down');
    quiet.mockRestore();
    global.fetch = async (path, init = {}) => Response.json(init.method === 'POST' ? { ok: true, started: true } : { ok: true, job: null });
    await expect(pullPropfinder('/api/nba', 'date=2026-12-29', FAST)).rejects.toThrow('server restarted');
  });

  test('signed out: neither the pull nor its status, and the public throttle is untouched', async () => {
    mockSignedIn = false;
    for (const only of ['propfinder&background=1', 'pull-status']) expect((await POST(new Request(`https://x.test/api/nba/refresh?only=${only}`, { method: 'POST' }))).status).toBe(401);
    expect(pullPropfinderSlate).not.toHaveBeenCalled();
    expect(publicRefreshAllowed).not.toHaveBeenCalled();
  });

  test('without background=1 (the scheduler) the answer is the finished pull', async () => {
    pullPropfinderSlate.mockResolvedValue({ ok: true, players: 5 });
    const j = await (await POST(new Request('https://x.test/api/nba/refresh?only=propfinder&date=2026-12-30', { method: 'POST' }))).json();
    expect(j).toMatchObject({ ok: true, propfinder: { players: 5 }, clv: { logged: 2 } });
  });
});
