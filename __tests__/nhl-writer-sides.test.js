import { describe, expect, test, jest } from '@jest/globals';

// Vincent, 2026-12-31: "Guenther from Utah is not lw2". The practice tweet had him on the right, NHL.com that night on the left.
const mockStored = new Map();
jest.mock('../lib/nhl-store', () => ({
  readJson: async (p) => mockStored.get(p) ?? null,
  writeJson: async (p, v) => { mockStored.set(p, v); },
  memoizeByInputs: (load, compute) => async (...args) => compute(...(await load(...args))),
}));
const { snapshotPositions, positionsPath } = require('../lib/nhl-data/positions');
const { parseLineTweet, linesToPlayers } = require('../lib/nhl-data/gamedaytweets');
const { PLAYERS_PATH } = require('../lib/nhl-data/rosters');

const NHL = [['Clayton Keller', 'Nick Schmaltz', 'Lawson Crouse'], ['Dylan Guenther', 'Logan Cooley', 'Kailer Yamamoto'], ['Anders Lee', 'Vincent Trocheck', 'Yegor Borikov'], ['Jack McBain', 'Barrett Hayton', 'Kevin Stenlund']];
const D = [['Mikhail Sergachev', 'MacKenzie Weegar'], ['Dmitri Simashev', 'Andrew Peeke'], ['Nate Schmidt', 'John Marino']];
const players = {};
[...NHL.flatMap((l) => l.map((n, i) => [n, ['LW', 'C', 'RW'][i]])), ...D.flat().map((n) => [n, 'D'])].forEach(([name, pos], i) => { players[100 + i] = { id: 100 + i, name, pos, team: 'UTA', onRoster: true }; });
const TEXT = 'Slight changes to Utah’s lines at the Winter Classic practice:\nKeller - Schmaltz - Crouse\nYamamoto - Cooley - Guenther\nMcBain - Hayton - Stenlund\nLee - Trocheck - Borikov\nSergachev - Weegar\nSimashev - Peeke\nSchmidt - Marino';
const DATE = '2026-12-31';
const snap = async (tweetDate) => {
  mockStored.clear(); mockStored.set(PLAYERS_PATH, { players });
  const gdt = { UTA: { players: linesToPlayers(parseLineTweet(TEXT, Object.values(players))), meta: { date: tweetDate, at: `${tweetDate}T23:40:25Z`, text: TEXT } } };
  await snapshotPositions(DATE, [{ id: 1, away: 'COL', home: 'UTA', startTimeUTC: '2026-12-31T23:00:00Z' }], { date: DATE, gdt, games: [{ gameId: 1, away: 'COL', home: 'UTA', updated: '2026-12-31T05:45:10Z', rows: ['Mammoth projected lineup', ...[...NHL, ...D].map((l) => l.join(' -- '))] }] });
  const t = mockStored.get(positionsPath(DATE)).games[1].teams.UTA;
  return { t, at: (n) => { const p = Object.values(t.players).find((x) => x.name === n); return `${p.pos}${p.line}`; } };
};

describe('the wings\' sides, off the day before\'s tweet', () => {
  test('Guenther is RW2 and Yamamoto LW2; the lines stay NHL.com\'s', async () => {
    const { t, at } = await snap('2026-12-30');
    expect(t.source).toBe('lineup');
    expect(['Dylan Guenther', 'Kailer Yamamoto', 'Logan Cooley', 'Clayton Keller', 'Anders Lee', 'Jack McBain'].map(at)).toEqual(['RW2', 'LW2', 'C2', 'LW1', 'LW3', 'LW4']);
    expect(t.meta.writerSides).toEqual([['Kailer Yamamoto', 'Dylan Guenther']]);
  });
  test('an older tweet says nothing', async () => {
    const { t, at } = await snap('2026-12-28');
    expect(at('Dylan Guenther')).toBe('LW2');
    expect(t.meta.writerSides).toBeUndefined();
  });
});
