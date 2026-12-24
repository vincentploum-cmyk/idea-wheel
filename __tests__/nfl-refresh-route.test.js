import { beforeEach, describe, expect, jest, test } from '@jest/globals';

// The NFL refresh route answers signed-out callers (the scheduled workflow, lib/schedule-jobs.js): they refresh the
// date's own week from ESPN and nothing else. A named week is checked before anything is written, and a played week
// keeps the injury feed it was played on.
const files = new Map();
const bucket = {
  async list(prefix) { const names = new Set(); for (const p of files.keys()) if (p.startsWith(`${prefix}/`)) names.add(p.slice(prefix.length + 1).split('/')[0]); return { data: [...names].map((name) => ({ name })), error: null }; },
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
process.env.NHL_ACTIONS_TOKEN = 'a-sync-token-of-twenty-plus-chars';
jest.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [] }) }));
jest.mock('@supabase/ssr', () => ({ createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) }));
jest.mock('@supabase/supabase-js', () => ({ createClient: () => ({ storage: { getBucket: async () => ({ data: { name: 'nhl-model' } }), from: () => bucket } }) }));
jest.mock('../lib/nfl/espn', () => ({ ...jest.requireActual('../lib/nfl/espn'), fetchWeek: jest.fn(), fetchInjuries: jest.fn(), fetchSummary: jest.fn(async () => null) }));
jest.mock('../lib/scheduler', () => ({ scheduledSlotDone: async () => null }));

const { fetchWeek, fetchInjuries } = require('../lib/nfl/espn');
const { POST } = require('../app/api/nfl/refresh/route');
const { resolveWeek, weekKey, P } = require('../lib/nfl/store');
const { todayET, addDays, seasonOfDate, weekPast } = require('../lib/nfl/week');
const { readJson, writeJson } = require('../lib/nhl-store');

const TOKEN = { Authorization: `Bearer ${process.env.NHL_ACTIONS_TOKEN}` };
const call = (qs, headers = {}) => POST(new Request(`https://x.test/api/nfl/refresh?${qs}`, { method: 'POST', headers }));
const game = (id, more) => ({ id, date: '2025-10-05T17:00Z', away: 'DAL', home: 'PHI', state: 'post', final: true, awayScore: 20, homeScore: 17, odds: null, ...more });
const sched = (wk, games) => ({ slate: wk, games, season: wk.season, week: wk.week, type: wk.type, fetchedAt: '2025-10-07T12:00:00.000Z' });
const raw = (path) => files.get(path);
const MARKER = 'nfl/meta/public-refresh.json';
const today = todayET();
const played = { season: 2025, week: 5, type: 2 }; // a season back: always a played week

beforeEach(() => {
  files.clear();
  fetchWeek.mockReset(); fetchInjuries.mockReset();
  fetchWeek.mockImplementation(async (season, week, type) => ({ season, week, type, byes: [], games: [], calendar: [], fetchedAt: new Date().toISOString() }));
  fetchInjuries.mockImplementation(async () => ({ at: 'TODAY', fetchedAt: new Date().toISOString(), rows: [{ name: 'Hurt Today', status: 'Out' }] }));
});

describe('a signed-out caller', () => {
  test.each(['season=2025&week=5&type=1', 'season=2025&week=5&type=7', 'season=2025&week=5', 'week=5', 'type=3', 'season=2025'])('cannot name a week (%s): 400, nothing fetched or written', async (qs) => {
    await writeJson(P.schedule(played), sched(played, [game('g1')]));
    const before = raw(P.schedule(played));
    const res = await call(qs);
    expect(res.status).toBe(400);
    expect(fetchWeek).not.toHaveBeenCalled();
    expect(raw(P.schedule(played))).toBe(before);
    expect(files.has(MARKER)).toBe(false);
  });

  test('a bad or far date is refused before the throttle slot is spent', async () => {
    for (const qs of ['date=..%2F..%2Fx', 'date=2026-13-45', 'date=20261130', `date=${addDays(today, -30)}`, `date=${addDays(today, 30)}`, 'date=1990-01-01', `date=${today}&only=bogus`, `date=${today}&only=..%2Fx`]) {
      const res = await call(qs);
      expect([qs, res.status]).toEqual([qs, 400]);
    }
    expect(fetchWeek).not.toHaveBeenCalled();
    expect([...files.keys()]).toEqual([]);
  });

  test('the scheduled calls still work: the date’s own week, type 2 or 3, then the throttle', async () => {
    const wk = await resolveWeek({ date: today });
    const res = await call(`date=${today}&only=schedule&job=nfl-morning`);
    expect(res.status).toBe(200);
    expect((await res.json()).week).toEqual(wk);
    expect(fetchWeek.mock.calls).toEqual([[wk.season, wk.week, wk.type]]);
    expect([2, 3]).toContain(wk.type);
    expect(files.has(P.schedule(wk))).toBe(true);
    expect((await call(`date=${addDays(today, -1)}&only=schedule&job=nfl-late`)).status).toBe(429);
  });

  test('the PropFinder pull and the injury pull stay refused', async () => {
    expect((await call(`date=${today}&only=propfinder`)).status).toBe(401);
    expect((await call(`date=${today}&only=injuries`)).status).toBe(401);
    expect((await call(`date=${today}&only=odds`)).status).toBe(401);
    expect([...files.keys()]).toEqual([]);
  });
});

describe('an admin or token caller', () => {
  test.each(['season=2026&week=99', 'season=2026&week=0', 'season=2026&week=12&type=7', 'season=2026&week=12&type=1', 'season=2026&week=6&type=3', 'season=..&week=5', 'season=2026&week=5.5', 'season=2026&week=5&only=bogus', 'date=nope'])('a week out of range is a 400 (%s)', async (qs) => {
    const res = await call(`${qs}${/only=/.test(qs) ? '' : '&only=schedule'}`, TOKEN);
    expect(res.status).toBe(400);
    expect(fetchWeek).not.toHaveBeenCalled();
    expect([...files.keys()]).toEqual([]);
  });

  test('a named week is refreshed as before', async () => {
    const wk = { season: seasonOfDate(today) + 1, week: 3, type: 2 };
    fetchWeek.mockResolvedValueOnce({ season: wk.season, week: 3, type: 2, byes: [], games: [game('g9', { final: false, state: 'pre', date: `${wk.season}-09-27T17:00Z` })], calendar: [], fetchedAt: new Date().toISOString() });
    const res = await call(`season=${wk.season}&week=3&type=2&only=schedule`, TOKEN);
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.week).toEqual(wk);
    expect(j.schedule.games).toBe(1);
    expect(j.injuries.fetched).toBe(true); // a week still to play reads the feed
    expect((await readJson(P.schedule(wk), { fresh: true })).games.map((g) => g.id)).toEqual(['g9']);
    expect((await call(`season=${wk.season}&week=5&type=3&only=schedule`, TOKEN)).status).toBe(200); // ESPN's Super Bowl week
  });

  test('"Pull injuries" on a played week: the stored feed stands', async () => {
    await writeJson(P.schedule(played), sched(played, [game('g1')]));
    await writeJson(P.espnInjuries(played), { at: 'WEEK5', fetchedAt: '2025-10-05T12:00:00.000Z', rows: [{ name: 'Hurt Then', status: 'Out' }] });
    const res = await call('only=injuries&season=2025&week=5&type=2', TOKEN);
    expect(res.status).toBe(200);
    expect((await res.json()).injuries).toMatchObject({ at: 'WEEK5', fetched: false });
    expect(fetchInjuries).not.toHaveBeenCalled();
    expect((await readJson(P.espnInjuries(played), { fresh: true })).at).toBe('WEEK5');
  });

  test('a played week with no stored feed gets none from a schedule refresh', async () => {
    // Another week than the one above: the store's read cache outlives the bucket's reset.
    fetchWeek.mockResolvedValueOnce({ season: 2025, week: 4, type: 2, byes: [], games: [game('g1')], calendar: [], fetchedAt: new Date().toISOString() });
    const res = await call('only=schedule&season=2025&week=4&type=2', TOKEN);
    expect(res.status).toBe(200);
    expect((await res.json()).injuries).toEqual({ fetched: false });
    expect(fetchInjuries).not.toHaveBeenCalled();
    expect(files.has(P.espnInjuries({ ...played, week: 4 }))).toBe(false);
  });

  test('a week whose dates are past is not read again, even with a game never marked final or no schedule stored', async () => {
    const w7 = { ...played, week: 7 };
    await writeJson(P.schedule(w7), sched(w7, [game('g1'), game('g2', { final: false, state: 'postponed' })]));
    expect((await (await call('only=injuries&season=2025&week=7&type=2', TOKEN)).json()).injuries.fetched).toBe(false);
    expect((await (await call('only=injuries&season=2025&week=6&type=2', TOKEN)).json()).injuries.fetched).toBe(false);
    expect(fetchInjuries).not.toHaveBeenCalled();
  });
});

describe('resolveWeek', () => {
  test('a named week is checked: type 2 weeks 1-18, type 3 weeks 1-5, a four-digit season', async () => {
    expect(await resolveWeek({ season: '2026', week: '13', type: '2' })).toEqual({ season: 2026, week: 13, type: 2 });
    expect(await resolveWeek({ season: 2026, week: 13 })).toEqual({ season: 2026, week: 13, type: 2 });
    expect(await resolveWeek({ season: 2026, week: 13, type: '' })).toEqual({ season: 2026, week: 13, type: 2 });
    expect(await resolveWeek({ season: 2026, week: 5, type: 3 })).toEqual({ season: 2026, week: 5, type: 3 });
    expect(await resolveWeek({ week: 2, date: '2026-11-30' })).toEqual({ season: 2026, week: 2, type: 2 });
    for (const bad of [{ season: 2026, week: 99 }, { season: 2026, week: 13, type: 7 }, { season: 2026, week: 13, type: 1 }, { season: 2026, week: 19 }, { season: 2026, week: 6, type: 3 }, { season: 2026, week: '0' }, { season: 2026, week: -1 }, { season: 2026, week: '1.5' }, { season: '../x', week: 3 }, { season: 26, week: 3 }, { season: 2026, week: '3/..' }, { date: 'x' }, { date: '2026-11-30/..' }]) {
      await expect(resolveWeek(bad)).rejects.toMatchObject({ status: 400 });
    }
  });
  test('weekKey of every accepted week is a wNN / pN folder', async () => {
    expect(weekKey(await resolveWeek({ season: 2026, week: 7 }))).toBe('w07');
    expect(weekKey(await resolveWeek({ season: 2026, week: 5, type: 3 }))).toBe('p5');
  });
});

describe('weekPast', () => {
  test('a week is past the day after its Tuesday', () => {
    // 2026: Labor Day is September 7, week 1 runs Wednesday September 9 to Tuesday September 15.
    expect(weekPast({ season: 2026, week: 1, type: 2 }, '2026-09-15')).toBe(false);
    expect(weekPast({ season: 2026, week: 1, type: 2 }, '2026-09-16')).toBe(true);
    expect(weekPast({ season: 2026, week: 12, type: 2 }, '2026-11-30')).toBe(false);
    expect(weekPast({ season: 2026, week: 11, type: 2 }, '2026-11-30')).toBe(true);
    expect(weekPast({ season: 2026, week: 18, type: 2 }, '2027-01-12')).toBe(false);
    expect(weekPast({ season: 2026, week: 1, type: 3 }, '2027-01-12')).toBe(false);
    expect(weekPast({ season: 2026, week: 1, type: 3 }, '2027-01-20')).toBe(true);
    expect(weekPast({ season: 2026, week: 3, type: 3 }, '2027-02-03')).toBe(true);
    // The Super Bowl (2027-02-14) is week 4 by the rule and week 5 on ESPN's calendar: both run to the same Tuesday.
    expect(weekPast({ season: 2026, week: 4, type: 3 }, '2027-02-16')).toBe(false);
    expect(weekPast({ season: 2026, week: 5, type: 3 }, '2027-02-16')).toBe(false);
    expect(weekPast({ season: 2026, week: 4, type: 3 }, '2027-02-17')).toBe(true);
    expect(weekPast({ season: 2026, week: 5, type: 3 }, '2027-02-17')).toBe(true);
  });
});
