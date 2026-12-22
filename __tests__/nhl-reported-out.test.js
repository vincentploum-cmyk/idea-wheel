import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

// A skater PropFinder lists out after the lineup that names him was posted is off it until a newer lineup names him.
const mockStored = new Map();
jest.mock('../lib/nhl-store', () => ({
  readJson: async (path) => mockStored.get(path) ?? null,
  writeJson: async (path, value) => { mockStored.set(path, value); },
  memoizeByInputs: (load, compute) => async (...args) => compute(...(await load(...args))),
}));
const XLSX = require('xlsx');
const { snapshotPositions, positionsPath, lastLineupPath, lineupRowsFromSnapshot } = require('../lib/nhl-data/positions');
const { PLAYERS_PATH } = require('../lib/nhl-data/rosters');
const { PF_INJURIES_PATH, refreshInjuries, fetchInjuryReport } = require('../lib/nhl-data/propfinder-api');
const { removedText } = require('../lib/nhl-data/lineup-read');
const { normName } = require('../lib/nhl-data/names');
const { parseLineups, normalizePlayerName } = require('../components/nhl/model-core');

const DATE = '2026-12-22'; const START = '2026-12-23T00:00:00Z';
const FWD = ['LW', 'C', 'RW'];
const F = Array.from({ length: 12 }, (_, i) => `Ducky Forward${String.fromCharCode(65 + i)}`);
const D = Array.from({ length: 6 }, (_, i) => `Blue Liner${String.fromCharCode(65 + i)}`);
const ref = Object.fromEntries([...F.map((n, i) => [n, FWD[i % 3]]), ...D.map((n) => [n, 'D']), ['Spare Skater', 'RW'], ['Net Minder', 'G']].map(([name, pos], i) => [i + 1, { id: i + 1, name, team: 'PIT', pos, onRoster: true }]));
const lines = (swap = {}) => Object.fromEntries([...F.map((n, i) => [n, FWD[i % 3], Math.floor(i / 3) + 1]), ...D.map((n, i) => [n, 'D', Math.floor(i / 2) + 1])]
  .map(([n, pos, line]) => [swap[n] || n, pos, line]).map(([name, pos, line]) => [normName(name), { name, pos, line }]));
const df = (at, swap) => ({ PIT: { players: lines(swap), meta: { at, date: at.slice(0, 10) } } });
const tweet = (at, swap) => ({ PIT: { players: lines(swap), meta: { at, date: at.slice(0, 10), handle: 'w' } } });
const schedule = [{ id: 7, away: 'PIT', home: 'OTT', state: 'FUT', startTimeUTC: START }];
const report = (...rows) => mockStored.set(PF_INJURIES_PATH, { at: 'x', rows: rows.map(([name, status, date]) => ({ name, team: 'PIT', status, detail: 'Upper Body', date })) });
const capture = async (lineups) => { await snapshotPositions(DATE, schedule, { date: DATE, games: [], ...lineups }); return mockStored.get(positionsPath(DATE)).games[7].teams.PIT; };
const placed = (t, name) => { const p = t.players[normName(name)]; return p.inLineup !== false && p.line ? `${p.pos}${p.line}` : null; };

beforeEach(() => { mockStored.clear(); mockStored.set(PLAYERS_PATH, { players: ref }); jest.useFakeTimers({ now: new Date('2026-12-22T18:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] }); });
afterEach(() => { jest.useRealTimers(); });

const YESTERDAY = '2026-12-21T18:00:00Z'; const MORNING = '2026-12-22T17:00:00Z';

describe('the newest word on a skater wins', () => {
  test('out after the lines: off the lineup, not carried back by the last lineup or the next capture', async () => {
    mockStored.set(lastLineupPath('PIT'), { team: 'PIT', date: '2026-12-20', source: 'dailyfaceoff', players: lines() });
    report([F[5], 'Out', MORNING], [D[2], 'IR', MORNING], [F[0], 'DTD', MORNING]);
    for (let i = 0; i < 2; i += 1) {
      const t = await capture({ df: df(YESTERDAY) });
      expect([placed(t, F[5]), placed(t, D[2]), placed(t, F[0]), placed(t, F[4]), placed(t, D[3])]).toEqual([null, null, 'LW1', 'C2', 'D2']);
      expect(removedText(t.meta.reportedOut)).toBe(`${F[5]} (RW2) and ${D[2]} (D2)`);
    }
    expect(mockStored.get(lastLineupPath('PIT')).players[normName(F[5])]).toBeUndefined();
  });
  test('a newer lineup that names him puts him back, one that does not keeps him off', async () => {
    report([F[5], 'Out', MORNING]);
    await capture({ df: df(YESTERDAY) });
    expect(placed(await capture({ df: df(YESTERDAY), gdt: tweet('2026-12-22T17:30:00Z', { [F[5]]: 'Spare Skater' }) }), F[5])).toBeNull();
    const back = await capture({ df: df(YESTERDAY), gdt: tweet('2026-12-22T17:45:00Z') });
    expect([placed(back, F[5]), back.meta.reportedOut]).toEqual(['RW2', undefined]);
  });
  test('an old listing does not touch a lineup posted after it, nor does one from after puck drop', async () => {
    report([F[5], 'IR', '2026-12-01T17:00:00Z'], [F[4], 'Out', '2026-12-23T02:00:00Z'], ['Net Minder', 'Out', MORNING], [F[3], 'Out', null]);
    const t = await capture({ df: df(YESTERDAY) });
    expect([placed(t, F[5]), placed(t, F[4]), placed(t, F[3]), t.meta.reportedOut]).toEqual(['RW2', 'C2', 'LW2', undefined]);
  });
  test('once the game has started, a re-dated report does not put him back', async () => {
    report([F[5], 'Out', MORNING]);
    await capture({ df: df(YESTERDAY) });
    report([F[5], 'IR', '2026-12-23T16:00:00Z']);
    jest.setSystemTime(new Date('2026-12-23T17:00:00Z'));
    expect(placed(await capture({ df: df(YESTERDAY) }), F[5])).toBeNull();
  });
  test('before it, a report that no longer lists him does', async () => {
    report([F[5], 'Out', MORNING]);
    await capture({ df: df(YESTERDAY) });
    report([F[5], 'DTD', MORNING]);
    expect(placed(await capture({ df: df(YESTERDAY) }), F[5])).toBe('RW2');
  });
});

test('the model still reads the mates of whoever was taken off', async () => {
  report([F[3], 'Out', MORNING], [F[5], 'Out', MORNING], [F[8], 'Out', MORNING], [D[2], 'Out', MORNING]);
  const rows = lineupRowsFromSnapshot('PIT', await capture({ df: df(YESTERDAY) }));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows.map((r) => [r])), 'Sheet1');
  const read = parseLineups(XLSX.write(wb, { type: 'binary', bookType: 'xlsx' }));
  const at = (n) => { const p = read[normalizePlayerName(n)]; return p ? `${p.pos}${p.line}` : null; };
  expect([F[4], F[6], F[7], F[9], D[3], D[4], F[3], F[5], F[8], D[2]].map(at)).toEqual(['C2', 'LW3', 'C3', 'LW4', 'D2', 'D3', null, null, null, null]);
});

test('the report is read again with the lineups, at most every twenty minutes, teams named by the report itself', async () => {
  const got = await fetchInjuryReport([], { get: async () => ({ data: [{ player: { id: 1, name: 'Evgeni Malkin' }, team: { id: 'zz', name: 'Pittsburgh Penguins' }, status: 'out', date: MORNING }] }) });
  expect(got.rows[0]).toMatchObject({ team: 'PIT', status: 'Out' });
  expect(await refreshInjuries(DATE)).toBeNull();   // no PropFinder sign-in configured
  process.env.PROPFINDER_EMAIL = 'x'; process.env.PROPFINDER_PASSWORD = 'x';
  const real = global.fetch; global.fetch = jest.fn(async () => { throw new Error('down'); });
  try {
    mockStored.set(PF_INJURIES_PATH, { at: '2026-12-22T17:50:00Z', rows: [{ name: 'A', team: 'PIT' }] });
    expect(await refreshInjuries(DATE)).toMatchObject({ read: false, count: 1 });
    expect(global.fetch).not.toHaveBeenCalled();
    mockStored.set(PF_INJURIES_PATH, { at: '2026-12-22T14:17:00Z', rows: [{ name: 'A', team: 'PIT' }] });
    expect(await refreshInjuries(DATE)).toMatchObject({ count: 1, error: 'down' });   // the stored report stands
    expect(mockStored.get(PF_INJURIES_PATH)).toMatchObject({ at: '2026-12-22T14:17:00Z', checkedAt: '2026-12-22T18:00:00.000Z' });
  } finally { global.fetch = real; delete process.env.PROPFINDER_EMAIL; delete process.env.PROPFINDER_PASSWORD; }
});

test('the rink says who was taken off, and no longer calls the open spots a rotation', () => {
  const { dressedText } = require('../components/nhl/Rink');
  const skaters = [...Array(11)].map((_, i) => ({ inLineup: true, line: 1, pos: 'C', id: i }));
  expect(dressedText({ skaters })).toContain('11 forwards');
  expect(dressedText({ skaters, sourceMeta: { reportedOut: [{ name: 'A', pos: 'RW', line: 2 }] } })).toBeNull();
  expect(removedText([])).toBe('');
});
