import { describe, expect, test, jest, beforeEach } from '@jest/globals';
import fs from 'node:fs';
import path from 'node:path';
import { JOBS, WATCHES, watchDue, jobById, etInstant, etParts, latestSlot, nextSlot, callsFor, dueOf, slotDoneIn, RETRY_AFTER_MS } from '../lib/schedule-jobs';

// The scheduler's state lives in the store; an in-memory stand-in. With `mockLag.reads` set, the
// reads right after a write hand back the copy from before it, as Supabase Storage did on 2026-10-30.
const mockFiles = new Map();
const mockLag = { reads: 0, prev: new Map(), left: new Map() };
// The next `reads` downloads / `writes` uploads fail, as the store does once its own retries are spent.
const mockFail = { reads: 0, writes: 0 };
jest.mock('../lib/nhl-store', () => ({
  readJson: async (path) => {
    if (mockFail.reads > 0) { mockFail.reads -= 1; throw new Error(`storage read failed for ${path}: fetch failed`); }
    const left = mockLag.left.get(path) || 0;
    if (left > 0) { mockLag.left.set(path, left - 1); const old = mockLag.prev.get(path); return old == null ? null : JSON.parse(old); }
    return mockFiles.has(path) ? JSON.parse(mockFiles.get(path)) : null;
  },
  writeJson: async (path, value) => {
    if (mockFail.writes > 0) { mockFail.writes -= 1; throw new Error('upload failed'); }
    if (mockLag.reads) { mockLag.prev.set(path, mockFiles.get(path) ?? null); mockLag.left.set(path, mockLag.reads); }
    mockFiles.set(path, JSON.stringify(value));
  },
}));
const { STATE_PATH, mergeStates } = require('../lib/scheduler');
/** A fresh scheduler module (its own records), as a new server process has. */
const freshScheduler = () => { let m; jest.isolateModules(() => { m = require('../lib/scheduler'); }); return m; };

const job = (id) => jobById(id);
const isWatch = u => /only=(lineups|accuracy|odds|eve)$/.test(u) || String(u).includes('only=settle');
const iso = (s) => new Date(s);

describe('the jobs’ clock, in Eastern time', () => {
  test('an ET wall-clock time lands on the right instant either side of the November change', () => {
    expect(etInstant('2026-10-29', 9, 47).toISOString()).toBe('2026-10-29T13:47:00.000Z');   // EDT, UTC-4
    expect(etInstant('2026-11-02', 9, 47).toISOString()).toBe('2026-11-02T14:47:00.000Z');   // EST, UTC-5
    expect(etInstant('2026-11-01', 0, 41).toISOString()).toBe('2026-11-01T04:41:00.000Z');   // before 2 AM the change has not happened
    expect(etParts(iso('2026-10-29T23:27:00Z'))).toMatchObject({ date: '2026-10-29', hour: 19, minute: 27, weekday: 4 });
  });
  test('the latest and next slot of a job', () => {
    const now = iso('2026-10-29T19:12:00Z');   // 3:12 PM ET, when GitHub ran the 9:47 AM pull
    expect(latestSlot(job('nba-morning'), now)).toEqual({ at: iso('2026-10-29T13:47:00Z'), date: '2026-10-29' });
    expect(latestSlot(job('nba-pregame'), now)).toEqual({ at: iso('2026-10-28T21:23:00Z'), date: '2026-10-28' });
    expect(nextSlot(job('nba-pregame'), now)).toEqual({ at: iso('2026-10-29T21:23:00Z'), date: '2026-10-29' });
    // The NFL's late run is Monday, Tuesday and Friday only (Thursday 2026-10-29 → Tuesday the 27th).
    expect(latestSlot(job('nfl-late'), now).date).toBe('2026-10-27');
    expect(nextSlot(job('nfl-late'), now).at.toISOString()).toBe('2026-10-30T04:41:00.000Z');
  });
  test('each run calls the routes the workflows call, for the slot’s ET date', () => {
    expect(callsFor(job('nba-morning'), '2026-10-29')).toEqual(['/api/nba/refresh?date=2026-10-28&only=schedule', '/api/nba/refresh?date=2026-10-29&only=schedule', '/api/nba/refresh?date=2026-10-29&only=propfinder']);
    expect(callsFor(job('nba-overnight'), '2026-10-30')).toEqual(['/api/nba/refresh?date=2026-10-29&only=schedule']);
    expect(callsFor(job('nhl-morning'), '2026-10-29')).toEqual(['/api/nhl/data/refresh?date=2026-10-29&only=propfinder', '/api/nhl/data/refresh?date=2026-10-29']);
    expect(callsFor(job('nhl-late'), '2026-10-30')).toEqual(['/api/nhl/data/refresh?date=2026-10-29']);
    expect(callsFor(job('nfl-morning'), '2026-10-29')).toEqual(['/api/nfl/refresh?date=2026-10-29&only=schedule', '/api/nfl/refresh?date=2026-10-29&only=propfinder']);
    expect(JOBS.map((j) => j.id)).toEqual(['nhl-morning', 'nhl-late', 'nfl-morning', 'nfl-late', 'nba-morning', 'nba-pregame', 'nba-tip', 'nba-overnight']);
  });
  test('due once a slot, within its catch-up window, a failure tried again once', () => {
    const j = job('nba-morning');
    const slot = '2026-10-29T13:47:00.000Z';
    expect(dueOf(j, null, iso('2026-10-29T13:46:00Z'))?.slot).not.toBe(slot);            // not yet: yesterday's slot is past its window
    expect(dueOf(j, null, iso('2026-10-29T13:46:00Z'))).toBeNull();
    expect(dueOf(j, null, iso('2026-10-29T13:48:00Z'))).toEqual({ slot, date: '2026-10-29', attempt: 1 });
    expect(dueOf(j, { slot, ok: true, attempts: 1, startedAt: slot }, iso('2026-10-29T14:30:00Z'))).toBeNull();
    const failed = { slot, ok: false, attempts: 1, startedAt: '2026-10-29T13:48:00.000Z' };
    expect(dueOf(j, failed, iso('2026-10-29T13:55:00Z'))).toBeNull();                      // too soon to try again
    expect(dueOf(j, failed, new Date(Date.parse(failed.startedAt) + RETRY_AFTER_MS))).toEqual({ slot, date: '2026-10-29', attempt: 2 });
    expect(dueOf(j, { ...failed, attempts: 2 }, iso('2026-10-29T15:00:00Z'))).toBeNull();
    // A server down at the slot catches up within the window (a deploy), not after it.
    expect(dueOf(j, null, iso('2026-10-29T17:40:00Z'))?.attempt).toBe(1);
    expect(dueOf(j, null, iso('2026-10-29T17:50:00Z'))).toBeNull();
    // The pre-game pull never runs more than an hour late: games start soon after.
    expect(dueOf(job('nba-pregame'), null, iso('2026-10-29T22:20:00Z'))?.attempt).toBe(1);
    expect(dueOf(job('nba-pregame'), null, iso('2026-10-29T22:30:00Z'))).toBeNull();
  });
  test('the backstop sees a slot the server ran well, and only that slot', () => {
    const state = { jobs: { 'nba-morning': { slot: '2026-10-29T13:47:00.000Z', date: '2026-10-29', ok: true, finishedAt: '2026-10-29T13:49:00.000Z' } } };
    expect(slotDoneIn(state, 'nba-morning', iso('2026-10-29T19:12:00Z'))).toMatchObject({ date: '2026-10-29' });
    expect(slotDoneIn(state, 'nba-morning', iso('2026-10-30T19:12:00Z'))).toBeNull();      // the next day's slot is not done
    expect(slotDoneIn({ jobs: { 'nba-morning': { ...state.jobs['nba-morning'], ok: false } } }, 'nba-morning', iso('2026-10-29T19:12:00Z'))).toBeNull();
    expect(slotDoneIn(state, 'no-such-job', iso('2026-10-29T19:12:00Z'))).toBeNull();
  });
  test('the backstop steps aside for a slot the server is running now, not for a claim left by a killed process', () => {
    const claim = { jobs: { 'nba-tip': { slot: '2026-11-30T23:40:00.000Z', date: '2026-11-30', ok: false, running: true, attempts: 1, startedAt: '2026-11-30T23:40:20.000Z' } } };
    expect(slotDoneIn(claim, 'nba-tip', iso('2026-11-30T23:42:00Z'))).toMatchObject({ running: true, date: '2026-11-30' });
    expect(slotDoneIn(claim, 'nba-tip', iso('2026-12-01T00:05:00Z'))).toBeNull();          // 25 minutes on: the run died
    expect(slotDoneIn(claim, 'nba-tip', iso('2026-12-01T23:41:00Z'))).toBeNull();          // the next day's slot
    // A run that failed is not running: the backstop goes on.
    expect(slotDoneIn({ jobs: { 'nba-tip': { ...claim.jobs['nba-tip'], running: undefined, finishedAt: '2026-11-30T23:41:00.000Z' } } }, 'nba-tip', iso('2026-11-30T23:42:00Z'))).toBeNull();
  });
});

// The backstop's crons are UTC and the slots Eastern, so a job has a cron for each hour its looks can fall on, and
// each names the hours after the slot it lands in EDT and in EST (`-` = the other season's, the run stops at once).
// Until 2026-11-30 there was one cron a job, written in EDT: in EST it fired an hour before the slot and was skipped
// on yesterday's record.
describe('the backstop workflows’ crons', () => {
  const arms = [];
  for (const file of ['nhl-data.yml', 'nfl-data.yml', 'nba-data.yml']) {
    const text = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', file), 'utf8');
    const crons = [...text.matchAll(/^\s*- cron: '([^']+)'/gm)].map((m) => m[1]);
    const mapped = [...text.matchAll(/'([^']+)'\) JOB=([a-z-]+); EDT=([\d-]); EST=([\d-]) ;;/g)].map((m) => ({ file, cron: m[1], job: m[2], after: [m[3], m[4]] }));
    test(`${file}: every cron names its job, and every job’s cron is scheduled`, () => {
      expect(mapped.map((a) => a.cron).sort()).toEqual([...crons].sort());
      expect(new Set(crons).size).toBe(crons.length);
      expect(mapped.every((a) => a.after.some((h) => h === '0' || h === '1'))).toBe(true);
    });
    arms.push(...mapped);
  }
  /** The instant a cron fires on a UTC date, or null on a weekday it does not name. */
  const fires = (cron, date) => {
    const [mm, hh, , , dow] = cron.split(' ');
    const at = new Date(`${date}T${hh.padStart(2, '0')}:${mm.padStart(2, '0')}:00Z`);
    return dow === '*' || dow.split(',').map(Number).includes(at.getUTCDay()) ? at : null;
  };
  // Two Mondays (the NFL's late run is Mon / Tue / Fri): one in EDT, one in EST.
  test.each([['2026-07-13', 0], ['2026-12-14', 1]])('on %s every job is looked at on its slot and an hour after, never before', (date, est) => {
    for (const j of JOBS) {
      const looks = arms.filter((a) => a.job === j.id).map((a) => ({ after: a.after[est], at: fires(a.cron, date) })).filter((a) => a.at && a.after !== '-');
      expect([j.id, looks.map((a) => a.after).sort()]).toEqual([j.id, j.id === 'nba-tip' ? ['0'] : ['0', '1']]);   // the tip pull's second look would land after the tips
      for (const a of looks) {
        const slot = latestSlot(j, a.at);
        expect([j.id, a.after, a.at.toISOString()]).toEqual([j.id, a.after, new Date(slot.at.getTime() + Number(a.after) * 3600 * 1000).toISOString()]);
        // The late runs refresh `date -d yesterday`: the look must fall on the slot's own ET day.
        expect(etParts(a.at).date).toBe(slot.date);
      }
    }
  });
});

describe('the runner', () => {
  beforeEach(() => { mockFiles.clear(); mockLag.reads = 0; mockLag.prev.clear(); mockLag.left.clear(); mockFail.reads = 0; mockFail.writes = 0; jest.useRealTimers(); });
  const quiet = { log: () => {}, error: () => {} };

  test('runs a due job’s calls in order with the token, records it, and does not run it twice', async () => {
    const seen = [];
    global.fetch = jest.fn(async (url, opts) => { if (!isWatch(url)) seen.push([url, opts.method, opts.headers.Authorization]); return { ok: true, status: 200, text: async () => '{"ok":true}' }; });
    const { tick, scheduledSlotDone } = freshScheduler();
    const now = () => iso('2026-10-29T13:48:00Z');
    // At 9:48 AM ET the three morning jobs are due (9:17, 9:33, 9:47), one after the other; the late and
    // overnight runs are past their windows.
    await tick({ base: 'http://127.0.0.1:3000', token: 'tok', log: quiet, now });
    expect(seen).toEqual([
      ['http://127.0.0.1:3000/api/nhl/data/refresh?date=2026-10-29&only=propfinder', 'POST', 'Bearer tok'],
      ['http://127.0.0.1:3000/api/nhl/data/refresh?date=2026-10-29', 'POST', 'Bearer tok'],
      ['http://127.0.0.1:3000/api/nfl/refresh?date=2026-10-29&only=schedule', 'POST', 'Bearer tok'],
      ['http://127.0.0.1:3000/api/nfl/refresh?date=2026-10-29&only=propfinder', 'POST', 'Bearer tok'],
      ['http://127.0.0.1:3000/api/nba/refresh?date=2026-10-28&only=schedule', 'POST', 'Bearer tok'],
      ['http://127.0.0.1:3000/api/nba/refresh?date=2026-10-29&only=schedule', 'POST', 'Bearer tok'],
      ['http://127.0.0.1:3000/api/nba/refresh?date=2026-10-29&only=propfinder', 'POST', 'Bearer tok'],
    ]);
    const rec = JSON.parse(mockFiles.get(STATE_PATH)).jobs['nba-morning'];
    expect(rec).toMatchObject({ slot: '2026-10-29T13:47:00.000Z', date: '2026-10-29', ok: true, attempts: 1 });
    expect(rec.calls.map((c) => c.status)).toEqual([200, 200, 200]);
    await tick({ base: 'http://127.0.0.1:3000', token: 'tok', log: quiet, now });
    expect(seen).toHaveLength(7);
    expect(await scheduledSlotDone('nba-morning', iso('2026-10-29T19:12:00Z'))).toMatchObject({ ok: true });
  }, 15000);

  test('a failed call marks the run failed, so it is tried again later and the backstop does not skip', async () => {
    global.fetch = jest.fn(async (url) => (url.includes('propfinder') ? { ok: false, status: 500, text: async () => 'boom' } : { ok: true, status: 200, text: async () => '{}' }));
    const { tick, scheduledSlotDone } = freshScheduler();
    await tick({ base: 'http://x', token: 'tok', log: quiet, now: () => iso('2026-10-29T13:48:00Z') });
    const rec = JSON.parse(mockFiles.get(STATE_PATH)).jobs['nba-morning'];
    expect(rec.ok).toBe(false);
    expect(rec.calls.at(-1)).toMatchObject({ status: 500, ok: false, reply: 'boom' });
    expect(await scheduledSlotDone('nba-morning', iso('2026-10-29T19:12:00Z'))).toBeNull();
  }, 15000);

  const reply = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
  test('a pull that failed inside a 200 marks the run failed: tried again, and the backstop does not skip', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] }).setSystemTime(iso('2026-10-29T13:48:00Z'));
    const seen = [];
    global.fetch = jest.fn(async (url) => { if (!isWatch(url)) seen.push(url.replace('http://x', '')); return reply(url.includes('/api/nfl/refresh') && url.includes('only=propfinder') ? { ok: true, week: 9, propfinder: { ok: false, error: 'PropFinder login failed: 503' } } : {}); });
    const { tick, scheduledSlotDone } = freshScheduler();
    await tick({ base: 'http://x', token: 'tok', log: quiet, now: () => new Date() });
    const rec = JSON.parse(mockFiles.get(STATE_PATH)).jobs['nfl-morning'];
    expect(rec).toMatchObject({ ok: false, attempts: 1 });
    expect(rec.calls.at(-1)).toMatchObject({ status: 200, pull: { ok: false, error: 'PropFinder login failed: 503' } });
    expect(await scheduledSlotDone('nfl-morning', iso('2026-10-29T15:00:00Z'))).toBeNull();
    expect(await scheduledSlotDone('nba-morning', iso('2026-10-29T15:00:00Z'))).toMatchObject({ ok: true });
    jest.setSystemTime(iso('2026-10-29T14:04:00Z'));
    seen.length = 0;
    await tick({ base: 'http://x', token: 'tok', log: quiet, now: () => new Date() });
    expect(seen).toEqual(['/api/nfl/refresh?date=2026-10-29&only=schedule', '/api/nfl/refresh?date=2026-10-29&only=propfinder']);
    expect(JSON.parse(mockFiles.get(STATE_PATH)).jobs['nfl-morning'].attempts).toBe(2);
  }, 15000);

  test('a pull that was skipped is a run done, and so is one the daily refresh pulled again itself', async () => {
    global.fetch = jest.fn(async (url) => {
      if (url.includes('/api/nfl/refresh') && url.includes('only=propfinder')) return reply({ ok: true, propfinder: { ok: false, skipped: 'no games in the slate' } });
      if (url.includes('/api/nhl/data/refresh')) return reply(url.includes('only=propfinder') ? { ok: true, result: { ok: false, error: 'x' } } : { ok: true, result: { propfinder: { ok: true } } });
      return reply({});
    });
    const { tick } = freshScheduler();
    await tick({ base: 'http://x', token: 'tok', log: quiet, now: () => iso('2026-10-29T13:48:00Z') });
    const jobs = JSON.parse(mockFiles.get(STATE_PATH)).jobs;
    expect(jobs['nfl-morning'].ok).toBe(true);
    expect(jobs['nhl-morning'].ok).toBe(true);
    expect(jobs['nhl-morning'].calls.map((c) => c.pull)).toEqual([{ ok: false, error: 'x' }, { ok: true }]);
  }, 15000);

  test('the NHL daily refresh whose own pull failed too is a run failed', async () => {
    global.fetch = jest.fn(async (url) => reply(url.includes('/api/nhl/data/refresh') ? (url.includes('only=propfinder') ? { ok: true, result: { ok: false, error: 'x' } } : { ok: true, result: { propfinder: { ok: false, error: 'y' } } }) : {}));
    const { tick } = freshScheduler();
    await tick({ base: 'http://x', token: 'tok', log: quiet, now: () => iso('2026-10-29T13:48:00Z') });
    expect(JSON.parse(mockFiles.get(STATE_PATH)).jobs['nhl-morning'].ok).toBe(false);
  }, 15000);

  test('a state that could not be read skips the minute: nothing runs again and nothing is written over', async () => {
    global.fetch = jest.fn(async () => reply({}));
    await freshScheduler().tick({ base: 'http://x', token: 'tok', log: quiet, now: () => iso('2026-11-30T14:48:00Z') });
    expect(global.fetch.mock.calls.filter(([u]) => !isWatch(u))).toHaveLength(7);
    // A deploy: a new process, which knows nothing of its own. Its first read of the state fails.
    const next = freshScheduler();
    const errors = [];
    mockFail.reads = 1;
    await next.tick({ base: 'http://x', token: 'tok', log: { log: () => {}, error: (...a) => errors.push(a.join(' ')) }, now: () => iso('2026-11-30T16:00:00Z') });
    expect(global.fetch.mock.calls.filter(([u]) => !isWatch(u))).toHaveLength(7);
    expect(errors.join(' ')).toMatch(/tick failed/);
    expect(Object.keys(JSON.parse(mockFiles.get(STATE_PATH)).jobs).sort()).toEqual(['nba-morning', 'nfl-morning', 'nhl-morning']);
    // The backstop cannot tell either, so it runs.
    mockFail.reads = 1;
    expect(await next.scheduledSlotDone('nba-morning', iso('2026-11-30T16:00:00Z'))).toBeNull();
    // The minute after, the read answers and nothing is due.
    await next.tick({ base: 'http://x', token: 'tok', log: quiet, now: () => iso('2026-11-30T16:01:00Z') });
    expect(global.fetch.mock.calls.filter(([u]) => !isWatch(u))).toHaveLength(7);   // the lineups watch looks, no job runs
  }, 15000);

  test('a claim that could not be stored does not cost the slot its run', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] }).setSystemTime(iso('2026-11-30T23:40:10Z'));
    const seen = [];
    global.fetch = jest.fn(async (url) => { if (!isWatch(url)) seen.push(url.replace('http://x', '')); return reply({}); });   // the watch aside
    const { tick, scheduledSlotDone } = freshScheduler();
    const errors = [];
    mockFail.writes = 1;
    await tick({ base: 'http://x', token: 'tok', log: { log: () => {}, error: (...a) => errors.push(a.join(' ')) }, now: () => new Date() });
    expect(seen).toEqual(['/api/nba/refresh?date=2026-11-30&only=schedule', '/api/nba/refresh?date=2026-11-30&only=propfinder']);
    expect(errors.join(' ')).toMatch(/nba-tip.*not stored/);
    expect(await scheduledSlotDone('nba-tip', iso('2026-11-30T23:45:00Z'))).toMatchObject({ ok: true });
    // Nor does a record that could not be stored keep the jobs after it from running, or run the slot again.
    mockFail.writes = 2;
    const again = freshScheduler();
    seen.length = 0;
    mockFiles.clear();
    await again.tick({ base: 'http://x', token: 'tok', log: quiet, now: () => new Date() });
    await again.tick({ base: 'http://x', token: 'tok', log: quiet, now: () => new Date() });
    expect(seen).toHaveLength(2);
  }, 15000);

  test('the NFL accuracy watch uses a ten-minute window and the authenticated refresh route', () => {
    const w=WATCHES.find(x=>x.id==='nfl-accuracy');
    expect(watchDue(w,null,iso('2026-12-20T12:59:00Z'))).toBeNull();
    expect(watchDue(w,null,iso('2026-12-20T13:00:00Z'))).toEqual({date:'2026-12-20', path:'/api/nfl/refresh?date=2026-12-20&only=accuracy'});
    expect(watchDue(w,iso('2026-12-20T13:00:00Z').getTime(),iso('2026-12-20T13:09:00Z'))).toBeNull();
    expect(watchDue(w,iso('2026-12-20T13:00:00Z').getTime(),iso('2026-12-20T13:10:00Z'))).not.toBeNull();
  });

  test('nhl-played: yesterday settled again late in the morning, once Daily Faceoff has the lines as played', () => {
    const w = WATCHES.find((x) => x.id === 'nhl-played');
    expect(watchDue(w, null, iso('2026-12-27T15:40:00Z'))).toBeNull();
    expect(watchDue(w, null, iso('2026-12-27T15:50:00Z'))).toEqual({ date: '2026-12-27', path: '/api/nhl/data/refresh?date=2026-12-26&only=settle' });
    expect(watchDue(w, iso('2026-12-27T15:50:00Z').getTime(), iso('2026-12-27T17:00:00Z'))).toBeNull();
    expect(watchDue(w, null, iso('2026-12-27T20:01:00Z'))).toBeNull();
  });
  test('nhl-tomorrow: tomorrow’s lines every hour from 9:40 AM ET, across a month’s end', () => {
    const w = WATCHES.find((x) => x.id === 'nhl-tomorrow');
    expect(watchDue(w, null, iso('2026-12-31T14:39:00Z'))).toBeNull();
    expect(watchDue(w, null, iso('2026-12-31T14:40:00Z'))).toEqual({ date: '2026-12-31', path: '/api/nhl/data/refresh?date=2027-01-01&only=eve' });
    expect(watchDue(w, iso('2026-12-31T14:40:00Z').getTime(), iso('2026-12-31T15:39:00Z'))).toBeNull();
  });
  test('the price gaps’ watch: every ten minutes from 9:30 AM ET, on the odds mode alone', () => {
    const w = WATCHES.find((x) => x.id === 'nhl-odds');
    expect(watchDue(w, null, iso('2026-12-26T14:29:00Z'))).toBeNull();
    expect(watchDue(w, null, iso('2026-12-26T14:30:00Z'))).toEqual({ date: '2026-12-26', path: '/api/nhl/data/refresh?date=2026-12-26&only=odds' });
    expect(watchDue(w, iso('2026-12-26T14:30:00Z').getTime(), iso('2026-12-26T14:39:00Z'))).toBeNull();
    expect(watchDue(w, iso('2026-12-26T14:30:00Z').getTime(), iso('2026-12-26T14:40:00Z'))).not.toBeNull();
  });

  test('the lineups watch looks every 5 minutes inside its window, after the jobs, and writes no record', async () => {
    const w = WATCHES.find((x) => x.id === 'nba-lineups');
    expect(watchDue(w, null, iso('2026-12-06T15:29:00Z'))).toBeNull();                                    // 10:29 AM ET: before the window
    expect(watchDue(w, null, iso('2026-12-06T15:30:00Z'))).toEqual({ date: '2026-12-06', path: '/api/nba/refresh?date=2026-12-06&only=lineups' });
    expect(watchDue(w, iso('2026-12-06T23:00:00Z').getTime(), iso('2026-12-06T23:04:00Z'))).toBeNull();   // 4 minutes on
    expect(watchDue(w, iso('2026-12-06T23:00:00Z').getTime(), iso('2026-12-06T23:05:00Z'))).not.toBeNull();
    expect(watchDue(w, null, iso('2026-12-07T04:59:00Z'))).toMatchObject({ date: '2026-12-06' });         // 11:59 PM ET, the night's own date
    expect(watchDue(w, null, iso('2026-12-07T05:00:00Z'))).toBeNull();                                    // midnight: the window is closed
    const seen = [];
    global.fetch = jest.fn(async (url) => { seen.push(url.replace('http://x', '')); return reply({ ok: true, lineups: { live: true, fetched: true, changed: false, teams: 14, confirmed: 10 } }); });
    const { tick, watchesState } = freshScheduler();
    // 8:05 PM ET: no job is due (the tip job's 20 minutes are over), the watch looks.
    await tick({ base: 'http://x', token: 'tok', log: quiet, now: () => iso('2026-12-07T01:05:00Z') });
    await tick({ base: 'http://x', token: 'tok', log: quiet, now: () => iso('2026-12-07T01:06:00Z') });
    await tick({ base: 'http://x', token: 'tok', log: quiet, now: () => iso('2026-12-07T01:10:00Z') });
    expect(seen.filter((u) => u.includes('only=lineups'))).toEqual(['/api/nba/refresh?date=2026-12-06&only=lineups', '/api/nba/refresh?date=2026-12-06&only=lineups']);
    expect(watchesState()['nba-lineups']).toMatchObject({ at: '2026-12-07T01:10:00.000Z', date: '2026-12-06', status: 200, ok: true });
    expect(JSON.parse(mockFiles.get(STATE_PATH) || '{"jobs":{}}').jobs['nba-lineups']).toBeUndefined();
  }, 15000);

  test('a store that hands back the copy from before a write neither delays a job nor wipes the one before it (2026-10-30)', async () => {
    mockLag.reads = 3;
    const seen = [];
    global.fetch = jest.fn(async (url) => { seen.push(url.replace('http://x', '')); return { ok: true, status: 200, text: async () => '{}' }; });
    const { tick } = freshScheduler();
    // 12:42 AM ET on a Friday: the NHL and NFL late runs are both due, one after the other.
    await tick({ base: 'http://x', token: 'tok', log: quiet, now: () => iso('2026-10-30T04:42:00Z') });
    expect(seen).toEqual(['/api/nhl/data/refresh?date=2026-10-29', '/api/nfl/refresh?date=2026-10-29&only=schedule']);   // each on its first attempt
    const jobs = JSON.parse(mockFiles.get(STATE_PATH)).jobs;
    expect(jobs['nhl-late']).toMatchObject({ ok: true, attempts: 1, date: '2026-10-30' });   // not wiped by the NFL run's write
    expect(jobs['nfl-late']).toMatchObject({ ok: true, attempts: 1 });
    // A minute later nothing runs again.
    await tick({ base: 'http://x', token: 'tok', log: quiet, now: () => iso('2026-10-30T04:43:00Z') });
    expect(seen).toHaveLength(2);
  }, 15000);

  test('two copies of the state merge job by job, the newer record kept', () => {
    const a = { jobs: { x: { startedAt: '2026-10-30T04:41:00Z', ok: false }, y: { finishedAt: '2026-10-30T05:00:00Z', ok: true } } };
    const b = { jobs: { x: { startedAt: '2026-10-30T04:41:00Z', finishedAt: '2026-10-30T04:43:00Z', ok: true }, y: { startedAt: '2026-10-29T05:00:00Z', ok: false } } };
    expect(mergeStates(a, b).jobs).toEqual({ x: b.jobs.x, y: a.jobs.y });
  });

  test('a look says whether it ran anything, and the warming reads each page’s route once with the token, one failure not stopping the rest', async () => {
    const seen = [];
    global.fetch = jest.fn(async (url, init) => { seen.push([url, init.method || 'GET', init.headers.Authorization]); if (seen.length === 1) throw new Error('down'); return { ok: true, status: 200, text: async () => '{}', body: { cancel: async () => {} } }; });
    const { tick, warm, WARM_PATHS } = freshScheduler();
    await warm({ base: 'http://x', token: 'tok', log: quiet });
    expect(seen).toEqual(WARM_PATHS.map((p) => [`http://x${p}`, 'GET', 'Bearer tok']));
    await warm({ base: 'http://x', token: null, log: quiet });
    expect(seen).toHaveLength(WARM_PATHS.length);
    mockFiles.clear();
    const at = { base: 'http://x', token: 'tok', log: quiet, now: () => iso('2026-10-30T04:42:00Z') };
    expect(await tick(at)).toBe(true);
    expect(await tick(at)).toBe(false);
  }, 15000);
});
