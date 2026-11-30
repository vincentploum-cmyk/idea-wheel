import { describe, expect, test, jest } from '@jest/globals';

// The sheets index behind the in-process bucket mock (as __tests__/nfl-propfinder-extra-store.test.js): an upload while an
// OCR job reports its pages, and a read a restart cut short.
const files = new Map();
const bucket = {
  async list() { return { data: [], error: null }; },
  async download(path) {
    if (!files.has(path)) return { data: null, error: new Error('not found') };
    const text = files.get(path);
    return { data: { text: async () => String(text), arrayBuffer: async () => { const b = Buffer.isBuffer(text) ? text : Buffer.from(text); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, size: text.length }, error: null };
  },
  async upload(path, body) { files.set(path, body.type === 'application/gzip' ? Buffer.from(await body.arrayBuffer()) : typeof body.text === 'function' ? await body.text() : body); return { data: { path }, error: null }; },
  async remove(paths) { for (const p of paths) files.delete(p); return { data: null, error: null }; },
};
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role';
jest.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [] }) }));
jest.mock('@supabase/ssr', () => ({ createServerClient: () => ({}) }));
jest.mock('@supabase/supabase-js', () => ({ createClient: () => ({ storage: { getBucket: async () => ({ data: { name: 'nhl-model' } }), from: () => bucket } }) }));

// An image PDF whose OCR read reports its first page when the test says so.
const mockOcr = {};
mockOcr.gate = new Promise((r) => { mockOcr.release = r; });
mockOcr.end = new Promise((r) => { mockOcr.finish = r; });
jest.mock('../lib/picks/pdf', () => ({ pdfTables: async () => [{ rows: [] }] }));
jest.mock('../lib/picks/ocr', () => ({
  pdfImages: () => [1],
  ocrPdf: async (buffer, { onPage }) => { await mockOcr.gate; await onPage(1, 2); await mockOcr.end; return [{ page: 1 }]; },
}));

const { makeStore } = require('../lib/picks/store');
const { readJson } = require('../lib/nhl-store');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const store = makeStore({
  sport: 'nba', slateKey: (s) => s.date,
  parseCheatSheet: ({ fileName }) => (/\.csv$/.test(fileName) ? { rows: [{ player: 'Somebody', team: 'DAL', market: 'pts' }], sheets: [{ layout: 'csv' }], warnings: [] } : { rows: [], sheets: [], warnings: [] }),
  parseOcrPages: () => ({ rows: [{ player: 'Read By Ocr', team: 'LAL' }], games: [], warnings: [] }),
  countByGroup: () => ({}),
  propfinderConfigured: () => false, seasonOf: () => 2026, sameSlate: () => false,
});

describe('the sheets index under an OCR job', () => {
  const slate = { date: '2026-11-30' };
  const INDEX = 'nba/2026-11-30/sheets-index.json';
  test('a sheet uploaded while an image PDF is being read keeps its entry', async () => {
    const a = await store.ingestCheatSheet({ buffer: Buffer.from('%PDF'), fileName: 'cheat-sheet.pdf', slate });
    expect(a).toMatchObject({ ok: true, pending: true });
    // The bucket's latency on the index: two read-modify-writes in flight together both read the same copy.
    const down = bucket.download.bind(bucket); const up = bucket.upload.bind(bucket);
    bucket.download = async (path) => { const got = await down(path); if (path === INDEX) await sleep(40); return got; };
    bucket.upload = async (path, body) => { if (path !== INDEX) return up(path, body); const text = await body.text(); await sleep(60); return up(path, { type: 'application/json', text: async () => text }); };
    try {
      // The folder sync posts the next file while the job runs; the job reports a page as the upload registers itself.
      const upload = store.ingestCheatSheet({ text: 'x', buffer: Buffer.from('x'), fileName: 'props.csv', slate });
      await sleep(75);
      mockOcr.release();
      expect(await upload).toMatchObject({ ok: true, rows: 1 });
      await sleep(300);
      expect((await readJson(INDEX, { fresh: true })).sheets.map((x) => x.fileName).sort()).toEqual(['cheat-sheet.pdf', 'props.csv']);
      expect((await store.listSheets(slate)).find((x) => x.fileName === 'cheat-sheet.pdf').ocr).toMatchObject({ status: 'pending', page: 1 });
      mockOcr.finish();
      await sleep(500);
      const done = (await readJson(INDEX, { fresh: true })).sheets;
      expect(done.map((x) => `${x.fileName}:${x.ocr?.status || 'parsed'}`).sort()).toEqual(['cheat-sheet.pdf:done', 'props.csv:parsed']);
      // A delete and an upload together: both stand.
      const [gone, c] = await Promise.all([store.deleteSheet(slate, done.find((x) => x.fileName === 'props.csv').id), store.ingestCheatSheet({ text: 'x', buffer: Buffer.from('x'), fileName: 'more.csv', slate })]);
      expect(gone).toBe(true); expect(c.ok).toBe(true);
      expect((await store.listSheets(slate)).map((x) => x.fileName).sort()).toEqual(['cheat-sheet.pdf', 'more.csv']);
    } finally { bucket.download = down; bucket.upload = up; }
  }, 15000);
});

describe('an OCR read a restart cut short', () => {
  const slate = { date: '2026-12-01' };
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const entry = (id, ocr) => ({ id, fileName: `${id}.pdf`, at: ago(120), source: 'upload', rows: 0, ocr });
  test('a pending entry no page has moved for ten minutes reads as failed, so it can be read again', async () => {
    files.set('nba/2026-12-01/sheets-index.json', JSON.stringify({ sheets: [
      entry('stuck', { status: 'pending', page: 12, pages: 30, startedAt: ago(60) }),
      entry('fresh', { status: 'pending', page: 0, pages: 30, startedAt: ago(1) }),
      entry('slow', { status: 'pending', page: 29, pages: 30, startedAt: ago(30), at: ago(2) }),   // a long read still moving
      entry('done', { status: 'done', page: 3, pages: 3, startedAt: ago(90) }),
    ] }));
    const by = Object.fromEntries((await store.listSheets(slate)).map((x) => [x.id, x.ocr]));
    expect(by.stuck).toMatchObject({ status: 'failed', page: 12 });
    expect(by.stuck.error).toMatch(/interrupted/);
    expect(by.fresh.status).toBe('pending');
    expect(by.slow.status).toBe('pending');
    expect(by.done.status).toBe('done');
    // Listing writes nothing: the stored entry is as it was.
    expect(JSON.parse(files.get('nba/2026-12-01/sheets-index.json')).sheets[0].ocr.status).toBe('pending');
  });
});

describe('the stored schedule keeps the book’s line (ensureSchedule)', () => {
  // ESPN's scoreboard drops `odds` from a finished event; the boards of a finished night are rebuilt from the stored schedule.
  const game = (id, more) => ({ id, date: '2026-11-20T00:00Z', away: 'BOS', home: 'NY', state: 'pre', final: false, odds: null, ...more });
  test('a final comes back without odds: the stored line stays; a newer line replaces the old', async () => {
    const answers = [];
    const s = makeStore({ sport: 'nbx', slateKey: (x) => x.date, fetchSchedule: async () => ({ games: answers.shift() }) });
    const slate = { date: '2026-11-19' };
    const line = { spread: 'BOS -6.5', total: 221.5 };
    answers.push([game('g1', { odds: line }), game('g2', { odds: { spread: 'LAL -3', total: 230.5 } }), game('g3')]);
    await s.ensureSchedule(slate, { force: true, results: false });
    answers.push([game('g1', { state: 'post', final: true }), game('g2', { odds: { spread: 'LAL -2.5', total: 231.5 } }), game('g3')]);
    const { schedule } = await s.ensureSchedule(slate, { force: true, results: false });
    expect(Object.fromEntries(schedule.games.map((g) => [g.id, g.odds]))).toEqual({ g1: line, g2: { spread: 'LAL -2.5', total: 231.5 }, g3: null });
    expect(schedule.games[0].final).toBe(true);
    expect(JSON.parse(files.get('nbx/2026-11-19/schedule.json')).games[0].odds).toEqual(line);
  });
});
