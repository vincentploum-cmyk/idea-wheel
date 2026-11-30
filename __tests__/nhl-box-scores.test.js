import { describe, expect, test, jest } from '@jest/globals';

const mockStored = new Map();
jest.mock('../lib/nhl-store', () => ({
  readJson: async (path) => mockStored.get(path) ?? null,
  writeJson: async (path, value) => { mockStored.set(path, value); },
  memoizeByInputs: (load, compute) => async (...args) => compute(...(await load(...args))),
}));

const XLSX = require('xlsx');
const { buildBoxScores, toBuffer } = require('../lib/nhl-data/build');
const { gamesPath } = require('../lib/nhl-data/ingest');
const { parseBoxScoresWorkbook } = require('../components/nhl/model-core');

const sk = (id, name, team, pos, g = 0, a = 0, sog = 1) => ({ id, name, team, pos, g, a, sog, pm: 0, iff: sog, isf: sog, blk: 0, pim: 0, hits: 0, tk: 0, gv: 0, shifts: 20, toi: 15 });
const gk = (name, team, toi = 60) => ({ name, team, toi, sa: 30, ga: 2 });

describe('the Box Scores workbook the site builds', () => {
  test("the model's Audit parser reads every skater under his own team, whatever the goalies above him", async () => {
    const game = (goalies) => ({
      away: { abbrev: 'NYR' }, home: { abbrev: 'PHI' },
      skaters: [sk(1, 'Artemi Panarin', 'NYR', 'LW', 1, 1, 4), sk(2, 'Adam Fox', 'NYR', 'D'), sk(3, 'Travis Konecny', 'PHI', 'RW', 0, 1, 3), sk(4, 'Travis Sanheim', 'PHI', 'D')],
      goalies,
    });
    // One goalie with ice time, two (a relief appearance), none recorded with minutes.
    for (const goalies of [[gk('Igor Shesterkin', 'NYR')], [gk('Igor Shesterkin', 'NYR', 40), gk('Jonathan Quick', 'NYR', 20)], [gk('Igor Shesterkin', 'NYR', 0)]]) {
      mockStored.set(gamesPath('2026-11-28'), { games: [game([...goalies, gk('Samuel Ersson', 'PHI')])] });
      const built = await buildBoxScores('2026-11-28');
      const parsed = parseBoxScoresWorkbook(XLSX.read(toBuffer(built.wb).toString('binary'), { type: 'binary' }));
      const teams = Object.fromEntries(Object.values(parsed).map((p) => [p.name, p.team]));
      expect(teams).toEqual({
        'Artemi Panarin': 'New York Rangers', 'Adam Fox': 'New York Rangers',
        'Travis Konecny': 'Philadelphia Flyers', 'Travis Sanheim': 'Philadelphia Flyers',
      });
      expect(Object.values(parsed).find((p) => p.name === 'Artemi Panarin')).toMatchObject({ goals: 1, assists: 1, shots: 4 });
    }
  });
});
