import { describe, expect, test, jest } from '@jest/globals';
import ROSTERS from './fixtures/rosters-sjs-min-2027-01-01.json';

// Vincent, 2027-01-01: "The calendar day before each game, the lineup from daily faceoff should be used."
const mockStored = new Map();
jest.mock('../lib/nhl-store', () => ({
  readJson: async (p) => mockStored.get(p) ?? null,
  writeJson: async (p, v) => { mockStored.set(p, v); },
  memoizeByInputs: (load, compute) => async (...args) => compute(...(await load(...args))),
}));
const { snapshotPositions, positionsPath, lastLineupPath } = require('../lib/nhl-data/positions');
const { parseLineTweet, linesToPlayers } = require('../lib/nhl-data/gamedaytweets');
const { lineupRead } = require('../lib/nhl-data/lineup-read');
const { PLAYERS_PATH } = require('../lib/nhl-data/rosters');

const DATE = '2027-01-04'; const ID = 2026020900; const START = '2027-01-05T00:00:00Z';
const roster = ROSTERS.SJS.map(([id, name, pos]) => ({ id, name, pos, team: 'SJS', onRoster: true }));
const D = '\nNuse-Cagnoni\nDickinson-Trouba\nOrlov-Allan';
const DF = linesToPlayers(parseLineTweet(`Stenberg-Celebrini-Smith\nMarchment-Wennberg-Sherwood\nToffoli-Misa-Graf\nGoodrow-Gaudette-Lund${D}`, roster));
const TWEET = linesToPlayers(parseLineTweet(`Marchment-Celebrini-Smith\nStenberg-Wennberg-Toffoli\nSherwood-Misa-Graf\nGoodrow-Gaudette-Lund${D}`, roster));
const last = { date: '2027-01-01', source: 'gamedaytweets', players: TWEET };
const snap = async (today, { df = DF, dfMeta = { date: '2027-01-02', at: '2027-01-02T15:30:00Z', lastGame: true, by: 'Last Game (2027-01-02)' }, tweetDate = '2027-01-03' } = {}) => {
  mockStored.clear(); mockStored.set(PLAYERS_PATH, { players: Object.fromEntries(roster.map((p) => [p.id, p])) }); mockStored.set(lastLineupPath('SJS'), last);
  const gdt = { SJS: { players: TWEET, meta: { at: `${tweetDate}T17:00:00Z`, date: tweetDate } } };
  await snapshotPositions(DATE, [{ id: ID, away: 'PHI', home: 'SJS', startTimeUTC: START }], { games: [], df: df ? { SJS: { players: df, meta: dfMeta } } : {}, gdt }, null, today);
  const t = mockStored.get(positionsPath(DATE)).games[ID].teams.SJS;
  const lw1 = Object.values(t.players).find((p) => p.line === 1 && p.pos === 'LW' && p.inLineup !== false)?.name;
  return { t, lw1 };
};

describe('the calendar day before a game', () => {
  test('Daily Faceoff’s lines stand over a newer practice tweet, however old the chart', async () => {
    for (const date of ['2027-01-02', '2026-12-20']) {
      const { t, lw1 } = await snap('2027-01-03', { dfMeta: { date, at: `${date}T15:30:00Z`, by: 'Sheng Peng' } });
      expect([t.source, lw1, t.meta.dfEve]).toEqual(['dailyfaceoff', 'Ivar Stenberg', true]);
    }
  });
  test('the rink calls them projected, not the lines as played', async () => {
    const { t } = await snap('2027-01-03');
    const r = lineupRead({ source: t.source, sourceMeta: t.meta }, START);
    expect(r).toMatchObject({ label: 'Daily Faceoff', tone: 'warn' });
    expect(r.note).toMatch(/projected/);
    expect(r.title).toMatch(/the day before a game/);
  });
  test('not remembered as the team’s last lineup: tonight’s game still reads and writes its own', async () => {
    await snap('2027-01-03');
    expect(mockStored.get(lastLineupPath('SJS'))).toBe(last);
  });
  test('on the game day the tweets are first again', async () => {
    const { t, lw1 } = await snap('2027-01-04', { tweetDate: DATE });
    expect([t.source, lw1, t.meta.dfEve]).toEqual(['gamedaytweets', 'Mason Marchment', undefined]);
    expect(mockStored.get(lastLineupPath('SJS')).date).toBe(DATE);
  });
  test('no Daily Faceoff chart read: the next source stands', async () => {
    expect((await snap('2027-01-03', { df: null })).t.source).toBe('gamedaytweets');
  });
});
