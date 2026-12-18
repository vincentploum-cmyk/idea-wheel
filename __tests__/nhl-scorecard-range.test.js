import { describe, expect, test, jest, beforeEach } from '@jest/globals';

// gradeRange on a fake store: which runs a season build grades, and the board's chance the edge audit reads off them.
const mockFiles = new Map();
const mockRuns = new Map(); // id → { manifest, results }
let mockRev = 0;
jest.mock('../lib/nhl-store', () => ({
  ...jest.requireActual('../lib/nhl-store'),
  readJson: async (p) => mockFiles.get(p) ?? null,
  writeJson: async (p, v) => { mockFiles.set(p, v); },
  listNames: async (prefix) => (prefix === 'runs' ? [...mockRuns.keys()] : []),
  // As nhl-store lists them: the newest `limit` ids, newest first.
  listRuns: async (limit = 60) => [...mockRuns.keys()].sort().reverse().slice(0, limit).map((id) => mockRuns.get(id).manifest),
  getRun: async (id) => mockRuns.get(id)?.manifest ?? null,
  getRunResults: async (id) => mockRuns.get(id)?.results ?? null,
  runsRevision: () => mockRev,
}));
jest.mock('../lib/nhl-data/build', () => ({ loadRows: async () => [] }));

const { gradeRange, compactRow } = require('../lib/nhl-data/scorecard');
const { lambdaSNow, CALIBRATION_PATH } = require('../lib/nhl-data/calibration');
const { bookRecord } = require('../lib/nhl-data/edge-pure');
const { gamesPath } = require('../lib/nhl-data/ingest');
const { positionsPath } = require('../lib/nhl-data/positions');
const { skaterPropsPath } = require('../lib/nhl-data/skater-props');

const SKATER = { id: 8480803, name: 'Evan Bouchard', team: 'EDM' };
const result = (over = {}) => ({ name: SKATER.name, team: 'EDM', pos: 'D', lambdaS: 3.1, lambdaG: 0.22, p3s: 0.6, p4s: 0.4, p5s: 0.2, p1g: 0.2, ...over });
/** One game on `date` (EDM @ SEA at 23:00 UTC) and `runs` runs saved that UTC day before it, the newest at 22:00. */
function night(date, i, { runs = 15, results = [result()] } = {}) {
  const ymd = date.replace(/-/g, '');
  for (let k = 0; k < runs; k++) {
    const h = String(22 - k).padStart(2, '0');
    const id = `${ymd}-${h}0000-aaaaaa`;
    mockRuns.set(id, { manifest: { id, slateDate: date, createdAt: `${date}T${h}:00:00Z`, hasResults: true }, results });
  }
  const gameId = 2026020000 + i;
  mockFiles.set(gamesPath(date), { date, games: [{ id: gameId, away: { abbrev: 'EDM', score: 2 }, home: { abbrev: 'SEA', score: 3 }, skaters: [{ ...SKATER, pos: 'D', sog: 3, g: 0, a: 1, toi: 22 }] }] });
  mockFiles.set(positionsPath(date), { date, games: { [gameId]: { startTimeUTC: `${date}T23:00:00Z` } } });
}

beforeEach(() => { mockFiles.clear(); mockRuns.clear(); mockRev += 1; });

describe('the season build grades every night in its range', () => {
  test('450 runs over 30 nights: every night is graded, not the newest 400 runs\' 27', async () => {
    for (let d = 1; d <= 30; d++) night(`2026-11-${String(d).padStart(2, '0')}`, d);
    expect(mockRuns.size).toBe(450);
    const { rows, meta } = await gradeRange({ from: '2026-09-01', to: '2026-11-30' });
    expect(new Set(rows.map((r) => r.date)).size).toBe(30);
    expect(Object.keys(meta)).toHaveLength(30);
    // A custom range over the three oldest nights reaches them too.
    const old = await gradeRange({ from: '2026-11-01', to: '2026-11-03' });
    expect([...new Set(old.rows.map((r) => r.date))]).toEqual(['2026-11-01', '2026-11-02', '2026-11-03']);
  });

  test('a run stamped the UTC day after its slate (an evening run ET) still grades it', async () => {
    night('2026-11-10', 1, { runs: 0 });
    mockFiles.set(positionsPath('2026-11-10'), { date: '2026-11-10', games: { 2026020001: { startTimeUTC: '2026-11-11T02:00:00Z' } } });
    mockRuns.set('20261111-013000-bbbbbb', { manifest: { id: '20261111-013000-bbbbbb', slateDate: '2026-11-10', createdAt: '2026-11-11T01:30:00Z', hasResults: true }, results: [result()] });
    const { rows } = await gradeRange({ from: '2026-11-10', to: '2026-11-10' });
    expect(rows).toHaveLength(1);
  });
});

describe('the edge audit reads the board as it prints now', () => {
  const cal = { reads: { board: { sog: { 3: { a: -0.28, b: 0.55 } }, g: { 1: { a: -0.1, b: 0.9 } } } } };
  // FanDuel's line: the audit grades FanDuel's prices alone (Vincent, 2026-12-18: "FanDuel only").
  const prop = { sog: { line: 2.5, odds: -140, underOdds: 110, book: 'FanDuel', underBook: 'FanDuel', books: 2 }, goal: null };
  const priced = (date) => mockFiles.set(skaterPropsPath(date), { at: `${date}T15:00:00Z`, skaters: [{ key: 'evan bouchard', name: SKATER.name, team: 'EDM', ...prop }] });

  test('a run saved before 2026-11-27 is read at its λ as the model makes it now; its own figure stays `raw`', async () => {
    const run = result({ lambdaS: 4.2, defMult: 1.05, p3s: 0.77 });
    night('2026-11-20', 1, { runs: 1, results: [run] });
    priced('2026-11-20');
    mockFiles.set(CALIBRATION_PATH, cal);
    const c = compactRow(run);
    const now = lambdaSNow(c, '2026-11-20');
    expect(now).not.toBeCloseTo(4.2, 2);   // the spread replayed on a run without lambdaSRaw
    const { rows } = await gradeRange({ from: '2026-11-20', to: '2026-11-20' });
    expect(rows).toHaveLength(1);
    const want = bookRecord({ lamS: now, lamG: c.lambdaG, studyS: null, studyG: null, p3s: c.p3s, p4s: c.p4s, p5s: c.p5s, p1g: c.p1g }, prop, cal, { w: 0, wG: 1 });
    expect(rows[0].book.sog.p).toBe(want.sog.p);
    expect(rows[0].book.sog.p).not.toBe(bookRecord({ lamS: 4.2, lamG: c.lambdaG, p3s: c.p3s }, prop, cal, { w: 0, wG: 1 }).sog.p);
    expect(rows[0].book.sog.raw).toBe(0.77);   // the run's stated 3+
  });

  test('a run carrying lambdaSRaw (made since) is read at its own λ', async () => {
    const run = result({ lambdaS: 3.3, lambdaSRaw: 4.0, p3s: 0.64 });
    night('2026-11-28', 1, { runs: 1, results: [run] });
    priced('2026-11-28');
    mockFiles.set(CALIBRATION_PATH, cal);
    const { rows } = await gradeRange({ from: '2026-11-28', to: '2026-11-28' });
    expect(rows[0].book.sog.p).toBe(bookRecord({ lamS: 3.3, lamG: 0.22, p3s: 0.64 }, prop, cal, { w: 0, wG: 1 }).sog.p);
  });
  test('another book’s line is no price: the row is graded without one', async () => {
    const run = result({ lambdaS: 3.3, lambdaSRaw: 3.3, p3s: 0.64 });
    night('2026-11-29', 1, { runs: 1, results: [run] });
    mockFiles.set(skaterPropsPath('2026-11-29'), { at: '2026-11-29T15:00:00Z', skaters: [{ key: 'evan bouchard', name: SKATER.name, team: 'EDM', sog: { ...prop.sog, book: 'DraftKings', underBook: 'DraftKings' }, goal: null }] });
    mockFiles.set(CALIBRATION_PATH, cal);
    const { rows } = await gradeRange({ from: '2026-11-29', to: '2026-11-29' });
    expect(rows).toHaveLength(1);
    expect(rows[0].book).toBe(null);
  });
});
