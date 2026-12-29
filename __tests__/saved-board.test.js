import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { taggedJson } from '../lib/site/tagged-json';
import { boardLoader, clearSaved } from '../lib/site/saved-board';

// The browser's Cache Storage and the server's route (lib/site/tagged-json.js), both in memory.
let files; let server; let asked;
const NOON = Date.parse('2026-12-29T17:00:00Z');
beforeEach(() => {
  jest.useFakeTimers({ now: NOON, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask', 'setTimeout'] });
  files = new Map(); asked = [];
  global.caches = {
    open: async () => ({
      match: async (k) => { const f = files.get(k); return f && new Response(f.text, { headers: f.headers }); },
      put: async (k, res) => { files.set(k, { text: await res.text(), headers: Object.fromEntries(res.headers) }); },
    }),
    delete: async () => files.clear(),
  };
  server = { board: { date: '2026-12-29', n: 1 } };
  global.fetch = jest.fn(async (url, init) => {
    if (server.down) throw new Error('offline');
    const res = server.refuse ? Response.json({ error: 'not_authenticated' }, { status: 401 }) : taggedJson(new Request('http://x', { headers: init.headers }), server.board);
    asked.push(res.status);
    return res;
  });
});
afterEach(() => { jest.useRealTimers(); delete global.caches; });
const settle = () => new Promise((r) => { setTimeout(r, 20); });
const open = async (name = 'nba') => { const seen = []; const load = boardLoader(name); const board = await load('/b', { first: true, onSaved: (b, at) => seen.push({ b, at }) }).catch((e) => e); await settle(); return { load, board, seen }; };

describe('the tagged answer', () => {
  test('the same content is an empty 304, whether the tag comes back weak or strong; other content is sent', async () => {
    const res = taggedJson(new Request('http://x'), { a: 1 });
    const tag = res.headers.get('etag');
    expect(await res.json()).toEqual({ a: 1 });
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    for (const t of [tag, tag.replace('W/', '')]) expect(taggedJson(new Request('http://x', { headers: { 'If-None-Match': t } }), { a: 1 }).status).toBe(304);
    expect(taggedJson(new Request('http://x', { headers: { 'If-None-Match': tag } }), { a: 2 }).status).toBe(200);
  });
});

describe('the saved board', () => {
  test('the second open draws the saved copy and downloads nothing when it has not changed', async () => {
    expect((await open()).seen).toEqual([]);
    const { board, seen } = await open();
    expect(asked).toEqual([200, 304]);
    expect(seen).toEqual([{ b: server.board, at: NOON }]);
    expect(board).toBe(seen[0].b);   // the same object: setting it again draws nothing
  });
  test('a changed board replaces the copy, on the page and in the browser', async () => {
    await open(); server.board = { date: '2026-12-29', n: 2 };
    expect((await open()).board.n).toBe(2);
    expect((await open()).seen[0].b.n).toBe(2);
    expect(asked).toEqual([200, 200, 304]);
  });
  test('yesterday’s copy is never drawn', async () => {
    await open(); jest.setSystemTime(Date.parse('2026-12-30T05:01:00Z'));   // 12:01 AM ET
    const { seen } = await open();
    expect(seen).toEqual([]); expect(asked).toEqual([200, 200]);
  });
  test('another build’s copy is never drawn', async () => {
    await open(); [...files.values()][0].headers['x-build'] = 'older';
    expect((await open()).seen).toEqual([]);
  });
  test('another day picked is not saved; the same day read again costs a 304', async () => {
    const { load, board } = await open();
    expect(await load('/b?date=2026-12-29')).toBe(board);
    server.board = { date: '2026-12-28', n: 9 };
    await load('/b?date=2026-12-28'); await settle();
    server.board = { date: '2026-12-29', n: 1 };
    expect((await open()).seen[0].b.date).toBe('2026-12-29');
    expect(asked).toEqual([200, 304, 200, 304]);
  });
  test('the server out of reach: the copy is drawn first, then the failure said', async () => {
    await open(); server.down = true;
    const { seen, board } = await open();
    expect(seen).toHaveLength(1); expect(board).toBeInstanceOf(Error);
  });
  test('a refused read and a sign-out drop every copy; a broken copy is loaded again', async () => {
    await open(); server.refuse = true; await open();
    expect(files.size).toBe(0);
    server.refuse = false; await open(); [...files.values()][0].text = '{broken';
    expect((await open()).board).toEqual(server.board);
    await clearSaved(); expect(files.size).toBe(0);
  });
  test('no Cache Storage: the page loads as before', async () => {
    delete global.caches;
    expect((await open()).board).toEqual(server.board);
  });
});
