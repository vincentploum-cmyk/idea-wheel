import { describe, expect, test, jest, beforeEach } from '@jest/globals';

const mockStored = new Map();
jest.mock('../lib/nhl-store', () => ({
  ...jest.requireActual('../lib/nhl-store'),
  readJson: async (path) => mockStored.get(path) ?? null,
  writeJson: async (path, value) => { mockStored.set(path, value); },
  listNames: async (prefix) => [...mockStored.keys()].filter((k) => k.startsWith(`${prefix}/`)).map((k) => k.slice(prefix.length + 1)),
}));

const { writeGoalieRows, loadGoalieRows, rebuildGoalieRows, goalieRowsPath } = require('../lib/nhl-data/goalies');

// A game record as the ingest builds it: `season` is the NHL's 8-digit id, the date falls in the season that starts in 2026.
const game = (id, date, season = 20262027) => ({
  id, season, date, away: { abbrev: 'PHI' }, home: { abbrev: 'NJD' },
  goalies: [{ id: 30, name: 'Jacob Markstrom', team: 'NJD', venue: 'H', toi: 60, sa: 28, ga: 2, sv: 26, starter: true, decision: 'W' }, { id: 31, name: 'Samuel Ersson', team: 'PHI', venue: 'A', toi: 59, sa: 31, ga: 3, sv: 28, starter: true, decision: 'L' }],
});

describe('the goalie rows: what an ingest writes is what the slate loads', () => {
  beforeEach(() => mockStored.clear());
  test('a game ingested last night is in tonight’s goalie rows, under the start-year file the loader and the rebuild use', async () => {
    await writeGoalieRows([game(2026020300, '2026-11-29')]);
    expect([...mockStored.keys()]).toEqual([goalieRowsPath(2026)]);
    expect(mockStored.get(goalieRowsPath(2026)).season).toBe(2026);
    const rows = await loadGoalieRows('2026-11-30');
    expect(rows.map((r) => [r.date, r.playerId, r.sv])).toEqual([['2026-11-29', 30, 26], ['2026-11-29', 31, 28]]);
  });
  test('a spring game joins its season’s file, a game seen again replaces its rows, and last season’s rows load in front', async () => {
    await writeGoalieRows([game(2025021200, '2026-04-10', 20252026), game(2026020300, '2026-11-29')]);
    await writeGoalieRows([game(2026020300, '2026-11-29'), game(2026020310, '2026-11-30')]);
    expect(mockStored.get(goalieRowsPath(2025)).rows.length).toBe(2);
    expect(mockStored.get(goalieRowsPath(2026)).rows.length).toBe(4);
    expect((await loadGoalieRows('2026-12-01')).map((r) => r.date)).toEqual(['2026-04-10', '2026-04-10', '2026-11-29', '2026-11-29', '2026-11-30', '2026-11-30']);
  });
  test('the rebuild writes the same file the ingest merges into', async () => {
    mockStored.set('data/games/2026-11-29.json', { games: [game(2026020300, '2026-11-29')] });
    expect(await rebuildGoalieRows({ season: 2026 })).toEqual({ season: 2026, dates: 1, games: 1, rows: 2 });
    await writeGoalieRows([game(2026020310, '2026-11-30')]);
    expect((await loadGoalieRows('2026-12-01')).length).toBe(4);
  });
});
