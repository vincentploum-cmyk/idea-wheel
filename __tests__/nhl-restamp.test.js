import { describe, expect, test, jest } from '@jest/globals';

const mockStored = new Map();
jest.mock('../lib/nhl-store', () => ({
  readJson: async (path) => mockStored.get(path) ?? null,
  writeJson: async (path, value) => { mockStored.set(path, value); },
  memoizeByInputs: (load, compute) => async (...args) => compute(...(await load(...args))),
}));

const { restampPositions, gamesPath, rowsPath, rowObj, toRow, ROW_FIELDS } = require('../lib/nhl-data/ingest');
const { positionsPath } = require('../lib/nhl-data/positions');

const sk = (id, name, team, opp, venue, pos, sog) => ({ id, name, team, opp, venue, pos, toi: 15, g: 0, a: 0, sog, hits: 0, blk: 0, icf: sog, iff: sog, isf: sog, iscf: 0, ihdcf: 0, result: 'W' });

describe('restampPositions', () => {
  test('stored box scores and season rows follow a later lineup read', async () => {
    const date = '2026-10-01';
    const game = { id: 11, season: 20262027, date, away: { abbrev: 'NYR', score: 2 }, home: { abbrev: 'NJD', score: 1 }, skaters: [
      sk(1, 'Will Cuylle', 'NYR', 'NJD', 'A', 'LW', 4), sk(2, 'Adam Fox', 'NYR', 'NJD', 'A', 'D', 2), sk(3, 'Jack Hughes', 'NJD', 'NYR', 'H', 'C', 5),
    ] };
    mockStored.set(gamesPath(date), { date, games: [game] });
    mockStored.set(rowsPath(game.season), { season: game.season, fields: ROW_FIELDS, rows: game.skaters.map((s) => toRow(game, s)) });
    expect(await restampPositions('2026-09-30')).toBeNull();

    // First read: Cuylle on the third line (the morning tweet), Fox on pair 1; Hughes's team has no lineup yet.
    mockStored.set(positionsPath(date), { date, games: { 11: { away: 'NYR', home: 'NJD', teams: {
      NYR: { source: 'gamedaytweets', players: { 'will cuylle': { name: 'Will Cuylle', pos: 'LW', line: 3 }, 'adam fox': { name: 'Adam Fox', pos: 'D', line: 1 } } },
      NJD: { source: 'roster', players: { 'jack hughes': { name: 'Jack Hughes', pos: 'C', line: null, inLineup: false } } },
    } } } });
    expect(await restampPositions(date)).toMatchObject({ games: 1, covered: 1, applied: 2, changed: 3 });
    let rows = mockStored.get(rowsPath(game.season)).rows.map(rowObj);
    expect(rows.find((r) => r.playerId === 1)).toMatchObject({ pos: 'LW', line: 3, posSrc: 'lineup' });
    expect(rows.find((r) => r.playerId === 3)).toMatchObject({ pos: 'C', line: null, posSrc: 'box' });
    expect(mockStored.get(gamesPath(date)).restampedAt).toBeTruthy();

    // Nothing changed: nothing rewritten.
    const before = mockStored.get(gamesPath(date));
    expect(await restampPositions(date)).toMatchObject({ applied: 2, changed: 0 });
    expect(mockStored.get(gamesPath(date))).toBe(before);

    // The season rows fell behind the games (another writer put the old ones back): the next re-stamp repairs them, once.
    const good = mockStored.get(rowsPath(game.season));
    mockStored.set(rowsPath(game.season), { ...good, rows: good.rows.map((r) => r.map((v, i) => (ROW_FIELDS[i] === 'line' ? null : v))) });
    expect(await restampPositions(date)).toMatchObject({ changed: 0, rowsRepaired: true });
    expect(mockStored.get(rowsPath(game.season)).rows).toEqual(good.rows);
    expect((await restampPositions(date)).rowsRepaired).toBeUndefined();

    // Warm-ups, read after the game: Cuylle moved up to LW2, Hughes's lines arrived.
    mockStored.set(positionsPath(date), { date, games: { 11: { away: 'NYR', home: 'NJD', teams: {
      NYR: { source: 'gamedaytweets', players: { 'will cuylle': { name: 'Will Cuylle', pos: 'LW', line: 2 }, 'adam fox': { name: 'Adam Fox', pos: 'D', line: 1 } } },
      NJD: { source: 'gamedaytweets', players: { 'jack hughes': { name: 'Jack Hughes', pos: 'C', line: 1 } } },
    } } } });
    expect(await restampPositions(date)).toMatchObject({ applied: 3, changed: 2 });
    rows = mockStored.get(rowsPath(game.season)).rows.map(rowObj);
    expect(rows.find((r) => r.playerId === 1)).toMatchObject({ pos: 'LW', line: 2, boxPos: 'LW' });
    expect(rows.find((r) => r.playerId === 2)).toMatchObject({ pos: 'D', line: 1 });
    expect(rows.find((r) => r.playerId === 3)).toMatchObject({ pos: 'C', line: 1, posSrc: 'lineup' });
    expect(rows).toHaveLength(3);
    expect(mockStored.get(gamesPath(date)).games[0].skaters[0]).toMatchObject({ pos: 'LW', line: 2, posSource: 'lineup' });
  });
});

describe('restampPositions settles the read against the box score', () => {
  test('the tweet the snapshot stands on is read again, and a group it left out takes the previous game', async () => {
    const { lineupsPath } = require('../lib/nhl-data/ingest');
    const names = ['Kartye', 'Zibanejad', 'Lafrenière', 'Cuylle', 'Miller', 'Tarasenko', 'Sasson', 'McLeod', 'Chmelar', 'Raddysh', 'Laba', 'Rempe'];
    const first = { Kartye: 'Tye', Zibanejad: 'Mika', Lafrenière: 'Alexis', Cuylle: 'Will', Miller: 'J.T.', Tarasenko: 'Vladimir', Sasson: 'Max', McLeod: 'Ryan', Chmelar: 'Jaroslav', Raddysh: 'Taylor', Laba: 'Noah', Rempe: 'Matt' };
    const fwd = names.map((n, i) => sk(500 + i, `${first[n]} ${n}`, 'NYR', 'CBJ', 'H', i % 3 === 1 ? 'C' : 'LW', 1));
    const def = ['Adam Fox', 'Vladislav Gavrikov', 'Sean Durzi', 'Marcus Pettersson', 'Matthew Robertson', 'Scott Morrow'].map((n, i) => sk(600 + i, n, 'NYR', 'CBJ', 'H', 'D', 1));
    const season = 20262027;
    const mk = (date, id) => ({ id, season, date, away: { abbrev: 'CBJ' }, home: { abbrev: 'NYR' }, skaters: [...fwd, ...def].map((s) => ({ ...s })) });
    const prevDate = '2026-12-11'; const date = '2026-12-13';
    const prevGame = mk(prevDate, 21);
    prevGame.skaters.filter((s) => s.pos === 'D').forEach((s, i) => { s.line = Math.floor(i / 2) + 1; s.posSource = 'lineup'; });
    mockStored.set(rowsPath(season), { season, fields: ROW_FIELDS, rows: prevGame.skaters.map((s) => toRow(prevGame, s)) });
    const game = mk(date, 22);
    mockStored.set(gamesPath(date), { date, games: [game] });
    // The stored read: the colon in "NYR: Kartye-Zibanejad-Lafrenière" skipped the first line, so the three below it sat a
    // line high; the tweet named no pairs.
    const players = {};
    names.slice(3).forEach((n, i) => { const s = fwd[i + 3]; players[s.name.toLowerCase()] = { name: s.name, id: s.id, pos: ['LW', 'C', 'RW'][i % 3], line: Math.floor(i / 3) + 1 }; });
    const at = '2026-12-13T22:36:08.481Z';
    mockStored.set(positionsPath(date), { date, games: { 22: { away: 'CBJ', home: 'NYR', teams: { NYR: { source: 'gamedaytweets', players, meta: { gdtAt: at, gdtImage: null, gdtConfirmed: false, gdtChanged: 0 } } } } } });
    const text = 'NYR: Kartye-Zibanejad-Lafrenière\nCuylle-Miller-Tarasenko\nSasson-McLeod-Chmelar\nRaddysh-Laba-Rempe https://t.co/x';
    mockStored.set(lineupsPath(date), { date, gdt: { NYR: { players: {}, meta: { at, text } } } });

    const out = await restampPositions(date);
    expect(out).toMatchObject({ covered: 1, noLine: 0, fixes: { prev: 6 }, reread: ['22:NYR'] });
    const stamped = mockStored.get(gamesPath(date)).games[0].skaters;
    const slot = (name) => { const s = stamped.find((x) => x.name.endsWith(name)); return `${s.pos}${s.line}${s.slotFix ? `:${s.slotFix}` : ''}`; };
    expect(['Kartye', 'Zibanejad', 'Lafrenière', 'Miller', 'Rempe', 'Fox', 'Durzi', 'Morrow'].map(slot)).toEqual(['LW1', 'C1', 'RW1', 'C2', 'RW4', 'D1:prev', 'D2:prev', 'D3:prev']);
    // The snapshot itself is left as it was read.
    expect(Object.keys(mockStored.get(positionsPath(date)).games[22].teams.NYR.players)).toHaveLength(9);
  });
});
