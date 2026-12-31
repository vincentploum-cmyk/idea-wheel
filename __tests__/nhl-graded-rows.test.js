import { beforeEach, describe, expect, jest, test } from '@jest/globals';

// An in-memory store: one graded night in October and one in November, a saved run before each.
const mockFiles = new Map();
const mockWrites = [];
jest.mock('../lib/nhl-store', () => ({
  ...jest.requireActual('../lib/nhl-store'),
  listNames: jest.fn(async (folder) => (folder === 'runs' ? ['20261030-220000-aaaaaa', '20261102-220000-bbbbbb'] : [])),
  getRun: jest.fn(async (id) => ({ id, hasResults: true, slateDate: id.startsWith('20261030') ? '2026-10-30' : '2026-11-02', createdAt: id.startsWith('20261030') ? '2026-10-30T22:00:00Z' : '2026-11-02T22:00:00Z' })),
  getRunResults: jest.fn(async () => [{ name: 'Evan Bouchard', team: 'Oilers', pos: 'D', todayLine: 1, gateOpen: true, lambdaS: 3.1, lambdaG: 0.22, lambdaP: 0.9, p3s: 0.6, p4s: 0.4, p5s: 0.2, p1g: 0.2, p2g: 0.03, p1p: 0.55, p2p: 0.15 }]),
  readJson: jest.fn(async (path) => mockFiles.get(path) ?? null),
  writeJson: jest.fn(async (path, value, opts) => { mockWrites.push({ path, value, opts }); }),
}));

const { buildScorecard, gradedPath } = require('../lib/nhl-data/scorecard');
const { writeJson } = require('../lib/nhl-store');

const game = (date, id, sog) => ({ date, games: [{ id, startTimeUTC: `${date}T23:30:00Z`, away: { abbrev: 'EDM', score: 3 }, home: { abbrev: 'CGY', score: 1 },
  skaters: [{ id: 8480803, name: 'Evan Bouchard', team: 'EDM', opp: 'CGY', venue: 'A', pos: 'D', line: 1, toi: 24, sog, g: 1, a: 0 }] }] });

const graded = () => mockWrites.filter((w) => w.path.startsWith('data/scorecard/graded-'));

beforeEach(() => {
  mockWrites.length = 0; mockFiles.clear();
  mockFiles.set('data/games/2026-10-30.json', game('2026-10-30', 2026020200, 4));
  mockFiles.set('data/games/2026-11-02.json', game('2026-11-02', 2026020220, 2));
  jest.useFakeTimers({ now: new Date('2026-11-03T15:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask', 'setTimeout'] });
});

describe('scorecard: the graded rows kept by month', () => {
  test('the season build stores what it graded, a gzipped file a month, the same rows the export gives', async () => {
    const card = await buildScorecard({ rows: true });
    expect(card.rows).toHaveLength(2);
    expect(graded().map((w) => w.path)).toEqual([gradedPath('2026-10'), gradedPath('2026-11')]);
    expect(graded().every((w) => w.opts?.gzip)).toBe(true);
    const back = graded().flatMap(({ value }) => value.rows.map((r) => Object.fromEntries(value.fields.map((k, i) => [k, r[i]]))));
    expect(back).toEqual(JSON.parse(JSON.stringify(card.rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? null]))))));
    expect(back[0]).toMatchObject({ date: '2026-10-30', name: 'Evan Bouchard', sog: 4, g: 1, lambdaS: 3.1, p3s: 0.6 });
  });

  test('a custom range stores nothing', async () => {
    const card = await buildScorecard({ from: '2026-10-30', to: '2026-11-02', rows: true });
    expect(card.rows).toHaveLength(2);
    expect(mockWrites).toEqual([]);
  });

  test('a month that fails to store does not fail the build or the other month', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    writeJson.mockImplementation(async (path, value, opts) => { if (path === gradedPath('2026-10')) throw new Error('down'); mockWrites.push({ path, value, opts }); });
    await expect(buildScorecard()).resolves.toBeTruthy();
    expect(graded().map((w) => w.path)).toEqual([gradedPath('2026-11')]);
  });
});
