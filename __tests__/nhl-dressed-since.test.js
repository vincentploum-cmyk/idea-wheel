import { describe, expect, test, jest } from '@jest/globals';

// Vincent, 2026-12-31: "bouchard played for edmonton last night". The skate tweet had him off, NHL.com an hour later had him in.
const mockStored = new Map();
jest.mock('../lib/nhl-store', () => ({
  readJson: async (p) => mockStored.get(p) ?? null,
  writeJson: async (p, v) => { mockStored.set(p, v); },
  memoizeByInputs: (load, compute) => async (...args) => compute(...(await load(...args))),
}));
const { snapshotPositions, positionsPath, dressedSince } = require('../lib/nhl-data/positions');
const { parseLineTweet, linesToPlayers } = require('../lib/nhl-data/gamedaytweets');
const { PLAYERS_PATH } = require('../lib/nhl-data/rosters');

const F = ['Vasily Podkolzin', 'Connor McDavid', 'Leon Draisaitl', 'Colton Dach', 'Ryan Nugent-Hopkins', 'Kasperi Kapanen', 'Alex Formenton', 'Jason Dickinson', 'Mathieu Joseph', 'Matt Savoie', 'Owen Michaels', 'Justin Brazeau'];
const D = ['Mattias Ekholm', 'Evan Bouchard', 'Ryan Shea', 'Connor Murphy', 'Jake Walman', 'Joshua Brown', 'Ty Emberson'];
const players = {};
[...F.map((n, i) => [n, ['LW', 'C', 'RW'][i % 3]]), ...D.map((n) => [n, 'D'])].forEach(([name, pos], i) => { players[100 + i] = { id: 100 + i, name, pos, team: 'EDM', onRoster: true }; });
const roster = Object.values(players);
const SKATE = 'The Oilers morning skate in Boston\nPodkolzin-McDavid-Draisaitl\nDach-Nugent-Hopkins-Kapanen\nFormenton-Dickinson-Joseph\nSavoie-Michaels-Brazeau\nEkholm-Emberson (Bouchard not skating)\nShea-Murphy\nWalman-Brown';
const rows = ['Oilers projected lineup', ...[0, 3, 6, 9].map((i) => F.slice(i, i + 3).join(' -- ')), 'Mattias Ekholm -- Evan Bouchard', 'Ryan Shea -- Connor Murphy', 'Jake Walman -- Josh Brown', 'Scratched: Ty Emberson'];
const DATE = '2026-12-30';
const snap = async ({ tweetAt, previewAt }) => {
  mockStored.clear(); mockStored.set(PLAYERS_PATH, { players });
  const gdt = { EDM: { players: linesToPlayers(parseLineTweet(SKATE, roster)), meta: { date: DATE, at: tweetAt, text: SKATE } } };
  await snapshotPositions(DATE, [{ id: 1, away: 'EDM', home: 'BOS', startTimeUTC: '2026-12-31T00:30:00Z' }], { date: DATE, gdt, games: [{ gameId: 1, away: 'EDM', home: 'BOS', updated: previewAt, rows }] });
  return mockStored.get(positionsPath(DATE)).games[1].teams.EDM;
};
const at = (team, name) => { const p = Object.values(team.players).find((x) => x.name === name); return p?.inLineup === false ? null : `${p?.pos}${p?.line}`; };

describe('who dresses, off a preview newer than the skate tweet', () => {
  test('Bouchard takes the scratched Emberson\'s slot; the lines stay the tweet\'s', async () => {
    const t = await snap({ tweetAt: '2026-12-30T16:45:20Z', previewAt: '2026-12-30T18:01:05Z' });
    expect(t.source).toBe('gamedaytweets');
    expect([at(t, 'Evan Bouchard'), at(t, 'Ty Emberson'), at(t, 'Connor McDavid')]).toEqual(['D1', null, 'C1']);
    expect(t.meta.dressedSince).toEqual([{ in: 'Evan Bouchard', out: 'Ty Emberson' }]);
  });
  test('a preview older than the tweet, or a tweet from the warm-up, changes nobody', async () => {
    for (const x of [{ tweetAt: '2026-12-30T18:45:00Z', previewAt: '2026-12-30T18:01:05Z' }, { tweetAt: '2026-12-31T00:05:00Z', previewAt: '2026-12-31T00:10:00Z' }]) {
      const t = await snap(x);
      expect([at(t, 'Evan Bouchard'), at(t, 'Ty Emberson')]).toEqual([null, 'D1']);
      expect(t.meta.dressedSince).toBeUndefined();
    }
  });
  test('a preview read short changes nobody', () => {
    const a = { x: { name: 'X', id: 1, pos: 'D', line: 1 } };
    expect(dressedSince(a, { y: { name: 'Y', id: 2, pos: 'D', line: 1 } })).toEqual({ players: a, swapped: [] });
  });
});
