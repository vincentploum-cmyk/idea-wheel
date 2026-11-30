import { beforeEach, describe, expect, jest, test } from '@jest/globals';

// ensureInjuries: a slate that is no longer live keeps the feed it has (or none); a forced read does not change that.
const files = new Map();
const bucket = {
  async list() { return { data: [], error: null }; },
  async download(path) {
    if (!files.has(path)) return { data: null, error: new Error('not found') };
    const text = files.get(path);
    return { data: { text: async () => String(text), size: text.length }, error: null };
  },
  async upload(path, body) { files.set(path, await body.text()); return { data: { path }, error: null }; },
  async remove(paths) { for (const p of paths) files.delete(p); return { data: null, error: null }; },
};
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role';
jest.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [] }) }));
jest.mock('@supabase/ssr', () => ({ createServerClient: () => ({}) }));
jest.mock('@supabase/supabase-js', () => ({ createClient: () => ({ storage: { getBucket: async () => ({ data: { name: 'nhl-model' } }), from: () => bucket } }) }));

const { makeStore } = require('../lib/picks/store');
const { readJson, writeJson } = require('../lib/nhl-store');

const fetchInjuries = jest.fn();
const TODAY = { at: 'TODAY', rows: [{ name: 'Hurt Today', status: 'Out' }] };
const THEN = { at: 'THEN', fetchedAt: '2026-10-11T16:00:00.000Z', rows: [{ name: 'Hurt Then', status: 'Out' }] };
const games = (final) => ({ games: [{ id: 'g1', away: 'DAL', home: 'PHI', final }] });
beforeEach(() => { files.clear(); fetchInjuries.mockReset(); fetchInjuries.mockImplementation(async () => ({ ...TODAY, fetchedAt: new Date().toISOString() })); });

describe('the NFL rule (live while the week has a game to play)', () => {
  const store = makeStore({ sport: 'nfl', slateKey: (s) => `${s.season}/w${s.week}`, fetchInjuries, injuriesLive: (wk, schedule) => !schedule?.games?.length || schedule.games.some((g) => !g.final) });
  const wk = { season: 2026, week: 5, type: 2 };

  test('a final week with a stored feed, forced with no schedule passed: the stored schedule decides, the copy stands', async () => {
    await writeJson(store.P.schedule(wk), games(true));
    await writeJson(store.P.espnInjuries(wk), THEN);
    const r = await store.ensureInjuries(wk, { force: true });
    expect(r).toMatchObject({ fetched: false, feed: { at: 'THEN' } });
    expect(fetchInjuries).not.toHaveBeenCalled();
    expect((await readJson(store.P.espnInjuries(wk), { fresh: true })).at).toBe('THEN');
  });

  test('a final week with no feed, forced with the schedule: nothing is fetched or written', async () => {
    const w4 = { ...wk, week: 4 }; // its own week: the store's read cache outlives the bucket's reset
    const r = await store.ensureInjuries(w4, { force: true, schedule: games(true) });
    expect(r).toEqual({ feed: null, fetched: false });
    expect(fetchInjuries).not.toHaveBeenCalled();
    expect(files.has(store.P.espnInjuries(w4))).toBe(false);
  });

  test('a week with a game to play: a forced read fetches, a stale copy is read again, a fresh one is not', async () => {
    const wk = { season: 2026, week: 6, type: 2 };
    await writeJson(store.P.schedule(wk), games(false));
    await writeJson(store.P.espnInjuries(wk), THEN);
    expect(await store.ensureInjuries(wk)).toMatchObject({ fetched: true, feed: { at: 'TODAY' } });
    expect(await store.ensureInjuries(wk, { schedule: games(false) })).toMatchObject({ fetched: false, feed: { at: 'TODAY' } });
    expect(await store.ensureInjuries(wk, { force: true })).toMatchObject({ fetched: true });
    expect(fetchInjuries).toHaveBeenCalledTimes(2);
  });

  test('a failed read keeps the stored copy', async () => {
    const wk = { season: 2026, week: 8, type: 2 };
    await writeJson(store.P.espnInjuries(wk), THEN);
    fetchInjuries.mockRejectedValueOnce(new Error('espn down'));
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await store.ensureInjuries(wk, { force: true, schedule: games(false) })).toMatchObject({ fetched: false, feed: { at: 'THEN' } });
    err.mockRestore();
  });
});

describe('the NBA rule (a past date is not live)', () => {
  const store = makeStore({ sport: 'nba', slateKey: (s) => s.date, fetchInjuries, injuriesLive: (slate) => slate.date >= '2026-11-30' });
  test('a past night with no feed stays without one, forced or not', async () => {
    const slate = { date: '2026-11-01' };
    expect(await store.ensureInjuries(slate, { force: true, schedule: games(true) })).toEqual({ feed: null, fetched: false });
    expect(await store.ensureInjuries(slate, { force: true })).toEqual({ feed: null, fetched: false });
    expect(await store.ensureInjuries(slate)).toEqual({ feed: null, fetched: false });
    expect(fetchInjuries).not.toHaveBeenCalled();
    expect(await store.ensureInjuries({ date: '2026-11-30' }, { force: true })).toMatchObject({ fetched: true });
  });
});
