import { describe, expect, test, jest, beforeEach } from '@jest/globals';

// A fake Supabase Storage bucket that counts every call, so the tests can
// show which reads the in-process caches save.
const files = new Map(); // path → JSON string
const calls = { list: 0, download: 0, upload: 0, remove: 0 };
let gate = null; // { path, promise }: a download of `path` waits for the promise (simulates a slow read)
const failing = new Map(); // path → how many more downloads of it fail with a 503
const store = {
  // Like Storage: at most `limit` names a call, from `offset`, in name order.
  async list(prefix, { limit = 100, offset = 0 } = {}) {
    calls.list += 1;
    const names = new Set();
    for (const p of files.keys()) if (p.startsWith(`${prefix}/`)) names.add(p.slice(prefix.length + 1).split('/')[0]);
    return { data: [...names].sort().slice(offset, offset + limit).map((name) => ({ name })), error: null };
  },
  async download(path) {
    calls.download += 1;
    if (failing.get(path) > 0) {
      failing.set(path, failing.get(path) - 1);
      return { data: null, error: Object.assign(new Error('Service Unavailable'), { status: 503 }) };
    }
    if (!files.has(path)) return { data: null, error: Object.assign(new Error('Object not found'), { status: 400, statusCode: '404' }) };
    const text = files.get(path); // what the bucket held when the read started
    if (gate?.path === path) await gate.promise;
    return { data: { text: async () => text }, error: null };
  },
  async upload(path, body) {
    calls.upload += 1;
    files.set(path, await body.text());
    return { data: { path }, error: null };
  },
  async remove(paths) {
    calls.remove += 1;
    for (const p of paths) files.delete(p);
    return { data: null, error: null };
  },
};

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role';
jest.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [] }) }));
jest.mock('@supabase/ssr', () => ({ createServerClient: () => ({}) }));
jest.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ storage: { getBucket: async () => ({ data: { name: 'nhl-model' } }), from: () => store } }),
}));

const nhlStore = require('../lib/nhl-store');
const { loadPlayers, setOverride, PLAYERS_PATH } = require('../lib/nhl-data/rosters');

const manifest = (id, extra = {}) => JSON.stringify({ id, createdAt: `2026-10-0${id[7]}T00:00:00Z`, slateDate: '2026-10-01', hasResults: true, files: {}, ...extra });
const reset = () => { for (const k of Object.keys(calls)) calls[k] = 0; };

describe('run storage caches', () => {
  beforeEach(() => {
    files.clear();
    files.set('runs/20250901-120000-aaaaaa/manifest.json', manifest('20250901-120000-aaaaaa'));
    files.set('runs/20250902-120000-bbbbbb/manifest.json', manifest('20250902-120000-bbbbbb'));
    files.set('runs/20250902-120000-bbbbbb/results.json', '[]');
    files.set('runs/not-a-run/manifest.json', '{}');
    reset();
  });

  test('listRuns lists the bucket and reads each manifest once, newest first', async () => {
    const first = await nhlStore.listRuns();
    expect(first.map((r) => r.id)).toEqual(['20250902-120000-bbbbbb', '20250901-120000-aaaaaa']);
    expect(calls).toMatchObject({ list: 1, download: 2 });
    const again = await nhlStore.listRuns(1);
    expect(again).toHaveLength(1);
    expect(again[0]).toBe(first[0]);
    expect(calls).toMatchObject({ list: 1, download: 2 });
    // getRun and getRunFile share the manifest cache.
    expect(await nhlStore.getRun('20250902-120000-bbbbbb')).toBe(first[0]);
    expect(await nhlStore.getRunFile('20250902-120000-bbbbbb', 'season')).toBeNull();
    expect(calls.download).toBe(2);
  });

  test('saving a run refreshes the list and serves its manifest from memory', async () => {
    await nhlStore.listRuns();
    const rev = nhlStore.runsRevision();
    reset();
    const run = await nhlStore.createRun({ files: {}, summary: { label: 'Tonight', slateDate: '2026-10-03' }, results: [{ name: 'x' }], user: { email: 'a@b.c' } });
    expect(nhlStore.isValidRunId(run.id)).toBe(true);
    expect(nhlStore.runsRevision()).toBe(rev + 1);
    expect(calls.upload).toBe(2); // results + manifest
    const runs = await nhlStore.listRuns();
    expect(runs[0]).toBe(run);
    expect(runs).toHaveLength(3);
    expect(calls).toMatchObject({ list: 1, download: 0 });
  });

  test('attaching files updates the cached manifest; deleting drops it', async () => {
    const id = '20250902-120000-bbbbbb';
    await nhlStore.listRuns();
    reset();
    const blob = new Blob(['xlsx'], { type: 'application/octet-stream' });
    const file = Object.assign(blob, { name: 'Box Scores.xlsx' });
    const updated = await nhlStore.addRunFiles(id, { boxScores: file });
    expect(updated.files.boxScores).toMatchObject({ name: 'Box Scores.xlsx', path: `runs/${id}/inputs/boxScores` });
    expect(await nhlStore.getRun(id)).toBe(updated);
    expect(calls.download).toBe(0);
    expect(JSON.parse(files.get(`runs/${id}/manifest.json`)).files.boxScores.name).toBe('Box Scores.xlsx');

    const rev = nhlStore.runsRevision();
    await nhlStore.deleteRun(id);
    expect(nhlStore.runsRevision()).toBe(rev + 1);
    expect(files.has(`runs/${id}/manifest.json`)).toBe(false);
    expect((await nhlStore.listRuns()).map((r) => r.id)).toEqual(['20250901-120000-aaaaaa']);
    expect(await nhlStore.getRun(id)).toBeNull();
  });

  test('readJson caches hits and misses, writeJson refreshes', async () => {
    files.set('data/x.json', JSON.stringify({ a: 1 }));
    const v = await nhlStore.readJson('data/x.json');
    expect(v).toEqual({ a: 1 });
    expect(await nhlStore.readJson('data/x.json')).toBe(v);
    expect(await nhlStore.readJson('data/missing.json')).toBeNull();
    expect(await nhlStore.readJson('data/missing.json')).toBeNull();
    expect(calls.download).toBe(2);
    await nhlStore.writeJson('data/x.json', { a: 2 });
    expect(await nhlStore.readJson('data/x.json')).toEqual({ a: 2 });
    expect(calls.download).toBe(2);
  });

  test('a value mutated in place and written back gets a fresh identity, so identity memos notice', async () => {
    files.set('data/reference/players.json', JSON.stringify({ updatedAt: 't1', players: { 1: { id: 1, name: 'A One', team: 'NYR', pos: 'LW' } } }));
    files.set('data/reference/seen-players.json', JSON.stringify({ players: { 9: { id: 9, name: 'Old Guy', team: 'BOS', pos: 'C', lastGame: '2026-01-01' } } }));
    const a = await loadPlayers();
    expect(a.players[1]).toMatchObject({ team: 'NYR', onRoster: true });
    expect(a.players[9]).toMatchObject({ onRoster: false });
    expect(await loadPlayers()).toBe(a);
    // The admin edits a player: setOverride mutates the cached overrides file in place and writes it.
    await setOverride(1, { team: 'FLA' });
    const b = await loadPlayers();
    expect(b).not.toBe(a);
    expect(b.players[1]).toMatchObject({ team: 'FLA', overridden: true });
    expect(await loadPlayers()).toBe(b);
    expect(JSON.parse(files.get(PLAYERS_PATH)).players[1].team).toBe('NYR');

    const o = await nhlStore.readJson('data/reference/overrides.json');
    o.players[1].note = 'traded';
    await nhlStore.writeJson('data/reference/overrides.json', o);
    const n = await nhlStore.readJson('data/reference/overrides.json');
    expect(n).not.toBe(o);
    expect(n.players[1].note).toBe('traded');
  });

  test('a write that lands while a read is in flight is not overwritten by the stale read', async () => {
    files.set('data/meta/x.json', JSON.stringify({ v: 1 }));
    let release;
    gate = { path: 'data/meta/x.json', promise: new Promise((r) => { release = r; }) };
    const slow = nhlStore.readJson('data/meta/x.json');
    await new Promise((r) => setTimeout(r, 0));
    await nhlStore.writeJson('data/meta/x.json', { v: 2 });
    release();
    expect(await slow).toEqual({ v: 1 });
    gate = null;
    expect(await nhlStore.readJson('data/meta/x.json')).toEqual({ v: 2 });
  });

  test('listings refresh for every ancestor of a written path', async () => {
    files.set('data/slates/2026-10-01/season.xlsx', 'x');
    expect(await nhlStore.listNames('data/slates')).toEqual(['2026-10-01']);
    await nhlStore.writeBlob('data/slates/2026-10-05/season.xlsx', new Blob(['y']), 'application/octet-stream');
    expect((await nhlStore.listNames('data/slates')).sort()).toEqual(['2026-10-01', '2026-10-05']);
    expect(await nhlStore.listNames('data/slates/2026-10-05')).toEqual(['season.xlsx']);
    expect(calls.list).toBe(3);
    expect(await nhlStore.listNames('data/slates')).toHaveLength(2);
    expect(calls.list).toBe(3);
  });

  test('listings page past Storage\'s 1,000 names, so the newest runs are listed', async () => {
    for (let i = 0; i < 1205; i++) {
      const id = `2026${String(1001 + Math.floor(i / 100)).slice(-4)}-${String(100000 + i).slice(-6)}-cccccc`;
      files.set(`runs/${id}/manifest.json`, JSON.stringify({ id }));
    }
    nhlStore.invalidate('runs/x'); // the listing an earlier test cached
    reset();
    const runs = await nhlStore.listRuns(1);
    expect(runs[0].id).toBe('20261013-101204-cccccc');
    expect(calls.list).toBe(2);
  });

  test('a failed read is retried, and one that keeps failing throws instead of reading as a missing file', async () => {
    files.set('data/flaky.json', JSON.stringify({ v: 1 }));
    failing.set('data/flaky.json', 1);
    expect(await nhlStore.readJson('data/flaky.json')).toEqual({ v: 1 });
    expect(calls.download).toBe(2);

    files.set('data/reference/overrides.json', JSON.stringify({ players: { 1: { team: 'NYR' }, 2: { team: 'BOS' } } }));
    failing.set('data/reference/overrides.json', 9);
    nhlStore.invalidate('data/reference/overrides.json'); // the copy an earlier test cached
    reset();
    await expect(nhlStore.readJson('data/reference/overrides.json')).rejects.toThrow(/storage read failed/);
    // The read-modify-write gives up rather than writing an overrides file of one player over the stored two.
    await expect(setOverride(3, { team: 'FLA' })).rejects.toThrow(/storage read failed/);
    expect(calls.upload).toBe(0);
    expect(Object.keys(JSON.parse(files.get('data/reference/overrides.json')).players)).toEqual(['1', '2']);
    failing.clear();
    // A missing file is still a quiet null.
    expect(await nhlStore.readJson('data/never.json')).toBeNull();
  });

  test('a key that leaves its folder or changes the object URL is refused before any call', async () => {
    for (const bad of ['data/meta/public-refresh-x/../../rows/1.json', 'a/%2e%2e/b.json', 'a/./b.json', 'a\\..\\b.json', 'a/b.json?x=1', 'a/b#c.json', 'a/b\n.json', '', null]) {
      await expect(nhlStore.readJson(bad)).rejects.toThrow(/bad store key/);
      await expect(nhlStore.writeJson(bad, {})).rejects.toThrow(/bad store key/);
    }
    await expect(nhlStore.listNames('runs/..')).rejects.toThrow(/bad store key/);
    expect(calls).toMatchObject({ download: 0, upload: 0, list: 0 });
    expect(nhlStore.checkKey('data/a.b/c..json')).toBe('data/a.b/c..json');
  });

  test('run manifests read by the hundred never push the data files out of the JSON cache', async () => {
    files.set('data/hot2.json', '{"hot":2}');
    const hot = await nhlStore.readJson('data/hot2.json');
    for (let i = 0; i < 1500; i++) {
      const id = `2026${String(1101 + Math.floor(i / 100)).slice(-4)}-${String(200000 + i).slice(-6)}-dddddd`;
      files.set(`runs/${id}/manifest.json`, JSON.stringify({ id }));
    }
    nhlStore.invalidate('runs/x');
    const ids = (await nhlStore.listNames('runs')).filter(nhlStore.isValidRunId);
    for (const id of ids) await nhlStore.getRun(id);
    reset();
    expect(await nhlStore.readJson('data/hot2.json')).toBe(hot);
    expect(await nhlStore.getRun(ids[0])).toMatchObject({ id: ids[0] });
    expect(calls.download).toBe(0);
    // A manifest changes only through this module, so it is not read again once the JSON cache's ten minutes are up.
    const later = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 11 * 60 * 1000);
    expect(await nhlStore.getRun(ids[1])).toMatchObject({ id: ids[1] });
    expect(calls.download).toBe(0);
    later.mockRestore();
  });

  test('a big (gzipped) file is not kept parsed after it is written: the next reader downloads it once', async () => {
    // (The fake bucket keeps text, so the gzipped bytes are not read back here: what matters is that no parsed copy stays.)
    const big = { players: Array.from({ length: 50 }, (_, i) => ({ id: i, logs: [1, 2, 3] })) };
    await nhlStore.writeJson('nba/2026-12-02/propfinder.json', big, { gzip: true });
    expect(calls.upload).toBeGreaterThan(0);
    expect(nhlStore.jsonCacheStats().paths).not.toContain('nba/2026-12-02/propfinder.json');
    // A small (plain) file is still kept as written.
    await nhlStore.writeJson('data/meta/small.json', { a: 1 });
    reset();
    expect(await nhlStore.readJson('data/meta/small.json')).toEqual({ a: 1 });
    expect(calls.download).toBe(0);
  });

  test.each([[true], [false]])('a read during an upload never leaves the old file in the cache (gzip %s)', async (gzip) => {
    const path = `nba/2026-12-27/pull-${gzip}.json`;
    files.set(path, '{"at":"first"}');
    const upload = store.upload;
    let release; const held = new Promise((done) => { release = done; });
    store.upload = async () => { await held; files.set(path, '{"at":"second"}'); return { data: { path }, error: null }; };
    try {
      const writing = nhlStore.writeJson(path, { at: 'second' }, { gzip });
      expect(await nhlStore.readJson(path)).toEqual({ at: 'first' }); // an open board reads while the upload is under way
      release();
      await writing;
      expect(await nhlStore.readJson(path)).toEqual({ at: 'second' });
    } finally { store.upload = upload; }
  });

  test('expired entries are swept out of the JSON cache, not kept until a thousand newer ones push them out', async () => {
    files.set('data/old.json', '{"old":true}');
    await nhlStore.readJson('data/old.json');
    expect(nhlStore.jsonCacheStats().entries).toBeGreaterThan(0);
    const later = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 11 * 60 * 1000);
    files.set('data/new.json', '{"new":true}');
    await nhlStore.readJson('data/new.json');   // a remember sweeps the expired
    expect(nhlStore.jsonCacheStats().paths).not.toContain('data/old.json');
    expect(nhlStore.jsonCacheStats().paths).toContain('data/new.json');
    later.mockRestore();
  });

  test('the JSON cache is held to a size, the least recently used out first; `keep: false` leaves no copy', async () => {
    const big = JSON.stringify({ pad: 'x'.repeat(110 * 1000 * 1000) });   // three of them pass the 300 MB budget
    for (const n of [1, 2, 3]) files.set(`nba/big-${n}.json`, big);
    for (const n of [1, 2, 3]) await nhlStore.readJson(`nba/big-${n}.json`);
    const { paths, size } = nhlStore.jsonCacheStats();
    expect(paths).not.toContain('nba/big-1.json');
    expect(paths).toEqual(expect.arrayContaining(['nba/big-2.json', 'nba/big-3.json']));
    expect(size).toBeLessThanOrEqual(300 * 1000 * 1000);
    for (const n of [1, 2, 3]) { files.delete(`nba/big-${n}.json`); nhlStore.invalidate(`nba/big-${n}.json`); }
    expect(nhlStore.jsonCacheStats().size).toBeLessThan(1000 * 1000);
    files.set('nba/once.json', '{"a":1}');
    expect(await nhlStore.readJson('nba/once.json', { keep: false })).toEqual({ a: 1 });
    expect(nhlStore.jsonCacheStats().paths).not.toContain('nba/once.json');
  });

  test('the JSON cache keeps recently used entries over long-unused ones', async () => {
    for (let i = 0; i < 1000; i++) files.set(`data/fill/${i}.json`, '{}');
    files.set('data/hot.json', '{"hot":true}');
    const hot = await nhlStore.readJson('data/hot.json');
    for (let i = 0; i < 999; i++) await nhlStore.readJson(`data/fill/${i}.json`);
    expect(await nhlStore.readJson('data/hot.json')).toBe(hot); // touched: moves to the end
    reset();
    for (let i = 0; i < 20; i++) await nhlStore.readJson(`data/fill/${900 + i}.json`); // fresh hits, no eviction
    expect(calls.download).toBe(0);
    await nhlStore.readJson('data/fill/999.json'); // one new entry evicts the least recently used
    expect(await nhlStore.readJson('data/hot.json')).toBe(hot);
    expect(calls.download).toBe(1);
  });
});

describe('the NHL builders’ revision', () => {
  test('another sport’s write and the scheduler’s record leave it; an NHL file, an NHL price log and a run’s file move it', async () => {
    const at = nhlStore.nhlRevision(); const all = nhlStore.dataRevision();
    for (const p of ['nba/2026-12-29/lineups.json', 'nfl/2026/17/injuries.json', 'clv/nba/2026-12-29.json', 'meta/scheduler.json']) await nhlStore.writeJson(p, {});
    expect(nhlStore.nhlRevision()).toBe(at);
    expect(nhlStore.dataRevision()).toBeGreaterThan(all);
    let last = at;
    for (const p of ['data/lineups/2026-12-29.json', 'data/meta/last-refresh.json', 'clv/nhl/2026-12-29.json', 'runs/x/results.json']) {
      nhlStore.invalidate(p);
      expect(nhlStore.nhlRevision()).toBeGreaterThan(last);
      last = nhlStore.nhlRevision();
    }
  });
});
