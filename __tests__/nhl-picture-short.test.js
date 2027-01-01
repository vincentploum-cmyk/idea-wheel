import { describe, expect, test, jest } from '@jest/globals';
import CARDS from './fixtures/ocr-lineups-2026-12-31.json';

// Vincent, 2027-01-01: Boston's rink with no LW1, C2 or RW2, off a misread picture, NHL.com's whole lineup beside it.
const mockStored = new Map();
jest.mock('../lib/nhl-store', () => ({
  readJson: async (p) => mockStored.get(p) ?? null,
  writeJson: async (p, v) => { mockStored.set(p, v); },
  memoizeByInputs: (load, compute) => async (...args) => compute(...(await load(...args))),
}));
const { snapshotPositions, positionsPath } = require('../lib/nhl-data/positions');
const { linesToPlayers } = require('../lib/nhl-data/gamedaytweets');
const { parseLineupImage } = require('../lib/nhl-data/lineup-image');
const { PLAYERS_PATH } = require('../lib/nhl-data/rosters');

const roster = CARDS.BOS.roster.map(([id, name, pos]) => ({ id, name, pos, team: 'BOS', onRoster: true }));
const NHL = ['Bruins projected lineup', 'Morgan Geekie -- Pavel Zacha -- David Pastrnak', 'JJ Peterka -- Matthew Poitras -- Marat Khusnutdinov', 'Casey Mittelstadt -- Fraser Minten -- James Hagens', 'Tanner Jeannot -- Ivan Ivan -- Mark Kastelic', 'Jonathan Aspirot -- Charlie McAvoy', 'Mason Lohrei -- Henri Jokiharju', 'Frederic Brunet -- Connor Clifton', 'Jeremy Swayman', 'Michael DiPietro'];
const snap = async (players, rows = NHL, image = 'https://pbs.twimg.com/media/x') => {
  mockStored.clear(); mockStored.set(PLAYERS_PATH, { players: Object.fromEntries(roster.map((p) => [p.id, p])) });
  const at = '2027-01-01T19:47:22Z';
  await snapshotPositions('2027-01-01', [{ id: 1, away: 'BOS', home: 'CHI', startTimeUTC: '2027-01-01T20:00:00Z' }], { gdt: { BOS: { players, meta: { at, date: '2027-01-01', image } } }, games: [{ gameId: 1, away: 'BOS', home: 'CHI', updated: '2027-01-01T18:53:54Z', rows }] });
  const t = mockStored.get(positionsPath('2027-01-01')).games[1].teams.BOS;
  const slots = Object.values(t.players).filter((p) => p.line && p.inLineup !== false && p.pos !== 'G');
  return { t, slots, at: (n) => { const p = slots.find((x) => x.name === n); return p ? `${p.pos}${p.line}` : null; } };
};

describe('a picture never leaves a hole beside a whole NHL.com lineup', () => {
  test('the card as read now: the picture stands, its one unread name from NHL.com', async () => {
    const lines = parseLineupImage(CARDS.BOS.words.map(([text, x, x1, y, y1]) => ({ text, x, x1, y, y1 })), roster);
    const { t, slots, at } = await snap(linesToPlayers(lines));
    expect([t.source, slots.length, at('Morgan Geekie'), at('Tanner Jeannot')]).toEqual(['gamedaytweets', 18, 'LW1', 'LW4']);
  });
  test('the misread of that afternoon gives way to NHL.com', async () => {
    const lines = parseLineupImage(CARDS.BOS.words.map(([text, x, x1, y, y1]) => ({ text, x, x1, y, y1 })), roster);
    const [[g, z, p], two, three] = lines.forwards;
    const broken = linesToPlayers({ forwards: [[null, z, p], [g, null, null], two, three], defense: lines.defense });
    const { t, slots, at } = await snap(broken);
    expect([t.source, slots.length, at('Morgan Geekie'), at('JJ Peterka'), at('Tanner Jeannot')]).toEqual(['lineup', 18, 'LW1', 'LW2', 'LW4']);
    expect(t.meta.pictureShort).toBeTruthy();
    expect((await snap(broken, [])).t.source).toBe('gamedaytweets');          // nothing whole to stand for it
    expect((await snap(broken, NHL, null)).t.source).toBe('gamedaytweets');   // a typed tweet is the writer's own word
  });
});
