import { describe, expect, test, jest } from '@jest/globals';

const mockStored = new Map();
jest.mock('../lib/nhl-store', () => ({
  readJson: async (path) => mockStored.get(path) ?? null,
  writeJson: async (path, value) => { mockStored.set(path, value); },
  memoizeByInputs: (load, compute) => async (...args) => compute(...(await load(...args))),
}));

const { snapshotPositions, positionsPath, lastLineupPath, lineupToRemember, fillFromLastLineup, completeShortLines, outOfRows } = require('../lib/nhl-data/positions');
const { PLAYERS_PATH } = require('../lib/nhl-data/rosters');
const { PF_DEPTH_PATH } = require('../lib/nhl-data/propfinder-api');
const { lineupRows } = require('../lib/nhl-data/lineups');
const { normName } = require('../lib/nhl-data/names');
const { dressedText } = require('../components/nhl/Rink');
const { PREVIEW_MD_11_7 } = require('./fixtures/nhl');

const FWD = ['LW', 'C', 'RW'];
const refOf = (team, list) => Object.fromEntries(list.map(([name, pos], i) => [i + 1, { id: i + 1, name, team, pos }]));
const slots = (ref, names, pos, line) => Object.fromEntries(names.map((n, i) => { const p = Object.values(ref).find((r) => r.name === n); return [normName(n), { name: n, id: p.id, pos: pos || FWD[i], line }]; }));
const inL = (t) => Object.values(t.players).filter((p) => p.inLineup !== false && p.line && p.pos !== 'G');

describe('a partial read does not erase the lineup the carry leans on', () => {
  const DATE = '2026-11-20';
  const fwd = Array.from({ length: 12 }, (_, i) => [`Ducky Forward${String.fromCharCode(65 + i)}`, FWD[i % 3]]);
  const def = Array.from({ length: 6 }, (_, i) => [`Blue Liner${String.fromCharCode(65 + i)}`, 'D']);
  const ref = refOf('ANA', [...fwd, ...def]);
  const lines = { ...Object.assign({}, ...[0, 1, 2, 3].map((l) => slots(ref, fwd.slice(l * 3, l * 3 + 3).map(([n]) => n), null, l + 1))) };
  const pairs = Object.assign({}, ...[0, 1, 2].map((l) => slots(ref, def.slice(l * 2, l * 2 + 2).map(([n]) => n), 'D', l + 1)));
  const schedule = [{ id: 7, away: 'ANA', home: 'OTT', state: 'FUT', startTimeUTC: '2026-11-21T00:00:00Z' }];

  test('a forwards-only tweet captured twice still shows the three pairs carried', async () => {
    mockStored.clear();
    mockStored.set(PLAYERS_PATH, { players: ref });
    mockStored.set(lastLineupPath('ANA'), { team: 'ANA', date: '2026-11-18', gameId: 5, source: 'lineup', players: { ...lines, ...pairs } });
    const gdt = { ANA: { players: lines, meta: { handle: 'writer', at: '2026-11-20T17:00:00Z', date: DATE } } };
    for (const capture of [1, 2, 3]) {
      await snapshotPositions(DATE, schedule, { date: DATE, games: [], gdt });
      const t = mockStored.get(positionsPath(DATE)).games[7].teams.ANA;
      const d = inL(t).filter((p) => p.pos === 'D');
      expect([capture, d.length, d.every((p) => p.carried), inL(t).length]).toEqual([capture, 6, true, 18]);
      expect(d[0].carriedFrom).toBe('2026-11-18');   // the capture the pairs were read on, not today's
    }
    const kept = mockStored.get(lastLineupPath('ANA'));
    expect(kept.date).toBe(DATE);
    expect(Object.values(kept.players).filter((p) => p.carried)).toHaveLength(6);
    expect(Object.values(kept.players).filter((p) => !p.carried)).toHaveLength(12);
  });

  test('lineupToRemember: the carried slots are kept, flagged; only own placements make a lineup', () => {
    const own = Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, { ...v, inLineup: true }]));
    const lent = Object.fromEntries(Object.entries(pairs).map(([k, v]) => [k, { ...v, inLineup: true, carried: true, carriedFrom: '2026-11-18' }]));
    const kept = lineupToRemember({ source: 'gamedaytweets', players: { ...own, ...lent } }, DATE, 7);
    expect(Object.keys(kept.players)).toHaveLength(18);
    expect(kept.players[normName(def[0][0])]).toEqual({ name: def[0][0], id: 13, pos: 'D', line: 1, carried: true, carriedFrom: '2026-11-18' });
    expect(kept.players[normName(fwd[0][0])]).toEqual({ name: fwd[0][0], id: 1, pos: 'LW', line: 1 });
    // Five own placements beside carried ones are not a lineup.
    expect(lineupToRemember({ source: 'gamedaytweets', players: { ...Object.fromEntries(Object.entries(own).slice(0, 5)), ...lent } }, DATE, 7)).toBeNull();
  });
});

describe('the carry leaves out who does not dress tonight', () => {
  const TBL = refOf('TBL', [['Jake Guentzel', 'LW'], ['Brayden Point', 'C'], ['Nikita Kucherov', 'RW'], ['Brandon Hagel', 'LW'], ['Anthony Cirelli', 'C'], ['Pontus Holmberg', 'C'],
    ['Ilya Mikheyev', 'RW'], ['Dominic James', 'C'], ['Gage Goncalves', 'C'], ['Jeffrey Viel', 'LW'], ['Conor Geekie', 'C'], ['Scott Sabourin', 'RW'],
    ['J.J. Moser', 'D'], ['John Carlson', 'D'], ['Ryan McDonagh', 'D'], ['Erik Cernak', 'D'], ['Victor Hedman', 'D'], ['Emil Lilleberg', 'D'], ["Charle-Edouard D'Astous", 'D'], ['Max Crozier', 'D'],
    ['Andrei Vasilevskiy', 'G'], ['Dennis Hildeby', 'G'], ['Zemgus Girgensons', 'C'], ['Yanni Gourde', 'C']]);
  const last = {
    team: 'TBL', date: '2026-10-29', gameId: 3, source: 'lineup', players: {
      ...slots(TBL, ['Jake Guentzel', 'Brayden Point', 'Nikita Kucherov'], null, 1), ...slots(TBL, ['Brandon Hagel', 'Anthony Cirelli', 'Pontus Holmberg'], null, 2),
      ...slots(TBL, ['Ilya Mikheyev', 'Dominic James', 'Gage Goncalves'], null, 3), ...slots(TBL, ['Jeffrey Viel', 'Conor Geekie', 'Scott Sabourin'], null, 4),
      ...slots(TBL, ['J.J. Moser', 'John Carlson'], 'D', 1), ...slots(TBL, ['Ryan McDonagh', 'Erik Cernak'], 'D', 2), ...slots(TBL, ['Victor Hedman', 'Emil Lilleberg'], 'D', 3),
    },
  };
  const DATE = '2026-10-31';
  const schedule = [{ id: 9, away: 'TBL', home: 'NSH', state: 'FUT', startTimeUTC: '2026-10-31T18:00:00Z' }];
  const rows = lineupRows(PREVIEW_MD_11_7);
  const capture = async () => {
    await snapshotPositions(DATE, schedule, { date: DATE, games: [{ gameId: 9, rows, updated: '2026-10-31T14:00:00Z' }], gdt: {} });
    return mockStored.get(positionsPath(DATE)).games[9].teams.TBL;
  };
  const side = (t) => ({ source: t.source, skaters: Object.values(t.players).filter((p) => p.pos !== 'G').map((p) => ({ ...p, inLineup: p.inLineup !== false })) });

  test('outOfRows: the names on a preview\'s Scratched / Injured rows, on the roster\'s keys', () => {
    const roster = Object.fromEntries(Object.values(TBL).map((p) => [normName(p.name), p]));
    const out = outOfRows(rows, { TBL: roster });
    expect([...out.TBL].sort()).toEqual(['max crozier', 'scott sabourin', 'yanni gourde', 'zemgus girgensons']);
    expect(outOfRows(rows, null)).toEqual({});
  });

  test('an 11-forward, 7-defenseman night: the scratched forward is not carried back onto the short line', async () => {
    mockStored.clear();
    mockStored.set(PLAYERS_PATH, { players: TBL });
    mockStored.set(lastLineupPath('TBL'), last);
    const t = await capture();
    expect(t.source).toBe('lineup');
    expect(t.players['scott sabourin']).toMatchObject({ inLineup: false });
    expect(t.players['scott sabourin'].carried).toBeUndefined();
    expect(inL(t).filter((p) => p.pos !== 'D' && p.line === 4).map((p) => p.name).sort()).toEqual(['Conor Geekie', 'Jeffrey Viel']);
    expect(t.meta.completed).toEqual([]);
    expect(dressedText(side(t))).toBe('11 forwards and 7 defensemen dressed: a forward slot stays empty on the ice');
  });

  test('eleven and seven as read: a twelfth forward the page does not name is not carried either', async () => {
    mockStored.clear();
    mockStored.set(PLAYERS_PATH, { players: TBL });
    mockStored.set(lastLineupPath('TBL'), last);
    const saved = rows.slice();
    const noScratch = rows.filter((r) => !/^scratched/i.test(String(r)));
    expect(noScratch.length).toBeLessThan(saved.length);
    await snapshotPositions(DATE, schedule, { date: DATE, games: [{ gameId: 9, rows: noScratch, updated: '2026-10-31T14:00:00Z' }], gdt: {} });
    const t = mockStored.get(positionsPath(DATE)).games[9].teams.TBL;
    expect(t.players['scott sabourin']).toMatchObject({ inLineup: false });
    expect(inL(t).filter((p) => p.pos !== 'D')).toHaveLength(11);
  });

  test("PropFinder's depth chart: the centre the injury report lists out is not put back from the last lineup", async () => {
    mockStored.clear();
    mockStored.set(PLAYERS_PATH, { players: TBL });
    mockStored.set(lastLineupPath('TBL'), last);
    const chart = { ...last.players }; delete chart['brayden point'];
    const depth = (absent) => ({ at: `${DATE}T12:00:00Z`, date: DATE, teams: { TBL: { players: chart, meta: { source: 'propfinder', at: `${DATE}T12:00:00Z`, absent } } } });
    mockStored.set(PF_DEPTH_PATH, depth(['brayden point']));
    await snapshotPositions(DATE, schedule, { date: DATE, games: [], gdt: {} });
    let t = mockStored.get(positionsPath(DATE)).games[9].teams.TBL;
    expect(t.source).toBe('propfinder');
    expect(t.players['brayden point']).toMatchObject({ inLineup: false });
    expect(inL(t).filter((p) => p.line === 1 && p.pos !== 'D').map((p) => p.pos).sort()).toEqual(['LW', 'RW']);
    // Not listed out: the hole is a missing read, filled from the last lineup as before.
    mockStored.set(PF_DEPTH_PATH, depth([]));
    await snapshotPositions(DATE, schedule, { date: DATE, games: [], gdt: {} });
    t = mockStored.get(positionsPath(DATE)).games[9].teams.TBL;
    expect(t.players['brayden point']).toMatchObject({ pos: 'C', line: 1, carried: true });
  });

  test('completeShortLines and fillFromLastLineup pass over a player who is out; without the list they lend him', () => {
    const roster = Object.fromEntries(Object.values(TBL).map((p) => [normName(p.name), { ...p, line: null, inLineup: false }]));
    const today = { ...roster, ...Object.fromEntries(Object.entries(last.players).filter(([k]) => k !== 'scott sabourin').map(([k, v]) => [k, { ...v, inLineup: true }])) };
    const refs = [{ label: 'the last lineup (2026-10-29)', players: last.players }];
    const out = new Set(['scott sabourin']);
    expect(completeShortLines(today, refs).completed).toHaveLength(1);
    expect(completeShortLines(today, refs, out).completed).toEqual([]);
    expect(fillFromLastLineup(today, roster, last).carried).toBe(1);
    expect(fillFromLastLineup(today, roster, last, out)).toMatchObject({ carried: 0 });
  });
});
