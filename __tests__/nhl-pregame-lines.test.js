import { describe, expect, test, jest } from '@jest/globals';
import ROSTERS from './fixtures/rosters-sjs-min-2027-01-01.json';

// Vincent, 2027-01-01: "For just this game, revert the lineup back to the one that was known pre game." Both: SJS and MIN.
const mockStored = new Map();
jest.mock('../lib/nhl-store', () => ({
  readJson: async (p) => mockStored.get(p) ?? null,
  writeJson: async (p, v) => { mockStored.set(p, v); },
  memoizeByInputs: (load, compute) => async (...args) => compute(...(await load(...args))),
}));
const { snapshotPositions, positionsPath, lastLineupPath } = require('../lib/nhl-data/positions');
const { parseLineTweet, linesToPlayers } = require('../lib/nhl-data/gamedaytweets');
const { PLAYERS_PATH } = require('../lib/nhl-data/rosters');

const DATE = '2027-01-01';
const roster = (t) => ROSTERS[t].map(([id, name, pos]) => ({ id, name, pos, team: t, onRoster: true }));
const LIVE = {
  SJS: ['2027-01-01T22:31:00Z', 'New lines:\nMarchment-Celebrini-Smith\nStenberg-Wennberg-Toffoli\nSherwood-Misa-Graf\nGoodrow-Gaudette-Lund'],
  MIN: ['2027-01-02T01:08:00Z', 'Shabanov-Eriksson Ek-Boldy\nKaprizov-Hartman-Brink\nColeman-Yurov-Marcus Foligno\nLorenz-McCarron-Nick Foligno\nlines to start the third'],
};
const snap = async (t, id, { played = false } = {}) => {
  mockStored.clear(); mockStored.set(PLAYERS_PATH, { players: Object.fromEntries(roster(t).map((p) => [p.id, p])) });
  const [at, text] = LIVE[t];
  const players = linesToPlayers(parseLineTweet(text, roster(t)));
  const df = played ? { [t]: { players, meta: { date: DATE, at: '2027-01-02T15:00:00Z', lastGame: true } } } : {};
  await snapshotPositions(DATE, [{ id, away: 'PHI', home: t, startTimeUTC: '2027-01-01T21:00:00Z' }], { games: [], df, gdt: { [t]: { players, meta: { at, date: DATE, text } } } });
  const s = mockStored.get(positionsPath(DATE)).games[id].teams[t];
  const p = Object.values(s.players).filter((x) => x.line && x.inLineup !== false);
  const last = (x) => x?.name.split(' ').slice(1).join(' ');
  return { s, f: [1, 2, 3, 4].map((n) => ['LW', 'C', 'RW'].map((q) => last(p.find((x) => x.pos === q && x.line === n))).join('-')), d: p.filter((x) => x.pos === 'D').length };
};

describe('a game held on its pregame lines', () => {
  test.each([
    ['SJS', 2026020653, ['Stenberg-Celebrini-Smith', 'Marchment-Wennberg-Sherwood', 'Toffoli-Misa-Graf', 'Goodrow-Gaudette-Lund']],
    ['MIN', 2026020654, ['Kaprizov-Eriksson Ek-Boldy', 'Coleman-Yurov-Shabanov', 'Foligno-McCarron-Brink', 'Lorenz-Hartman-Foligno']],
  ])('%s: over the tweet during the game and the lines as played', async (t, id, lines) => {
    for (const played of [false, true]) {
      const { s, f, d } = await snap(t, id, { played });
      expect(f).toEqual(lines);
      expect(d).toBe(6);
      expect(s).toMatchObject({ source: 'gamedaytweets', meta: { pregame: true } });
      expect(mockStored.get(lastLineupPath(t))).toBeUndefined();
    }
  });
  test('the same team on another night reads as before', async () => {
    const { s, f } = await snap('SJS', 2026020999);
    expect(f[0]).toBe('Marchment-Celebrini-Smith');
    expect(s.meta.pregame).toBeUndefined();
  });
});
