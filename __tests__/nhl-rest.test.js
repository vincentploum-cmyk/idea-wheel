/**
 * @jest-environment node
 */
// The second night of a back-to-back (Vincent, 2026-12-20: "Yes", to docs/audits/2026-12-20-b2b.md's two changes): the
// run's 1+ point cut × 0.85 as a rate (rest-points.js) for the teams that played last night (rest.js), and the saves
// read's shots against × 1.05 (goalies-pure.js SAVES_B2B).
import { describe, expect, test, jest, beforeEach } from '@jest/globals';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const mockStored = new Map();
const mockSchedule = new Map();
jest.mock('../lib/nhl-store', () => ({
  readJson: async (path) => mockStored.get(path) ?? null,
}));
jest.mock('../lib/nhl-data/api', () => ({
  fetchSchedule: async (date) => mockSchedule.get(date) ?? [],
}));

const { REST_POINTS, restPointsCut, applyRestPointsCut, withRestPointsCut } = require('../lib/nhl-data/rest-points');
const { teamsPlayedNightBefore, teamsOfGames } = require('../lib/nhl-data/rest');
const { shotsAgainst, shotsAgainstText, savesRow, SAVES_B2B } = require('../lib/nhl-data/goalies-pure');
const { b2bTeamsOf, boardReadsMeta } = require('../lib/nhl-data/board-reads');
const { pointsOf } = require('../lib/nhl-data/picks-pure');
const { B2bBadge } = require('../components/nhl/flags');

describe('the 1+ point on the second night of a back-to-back', () => {
  test('the cut is the rate behind the figure × 0.85: 40% → 35%, 60% → 54%, never up', () => {
    expect(REST_POINTS.rate).toBe(0.85);
    expect(restPointsCut(0.4)).toBeCloseTo(0.3522, 4);
    expect(restPointsCut(0.6)).toBeCloseTo(0.5411, 4);
    expect(restPointsCut(0)).toBe(0);
    expect(restPointsCut(null)).toBeNull();
    expect(restPointsCut('x')).toBeNull();
    for (const p of [0.05, 0.2, 0.33, 0.5, 0.75, 0.95, 1]) {
      expect(restPointsCut(p)).toBeLessThan(p);
      expect(restPointsCut(p)).toBeGreaterThan(0);
    }
    // the rate itself: −ln(1 − p) scales by 0.85
    expect(-Math.log(1 - restPointsCut(0.5))).toBeCloseTo(0.85 * -Math.log(0.5), 3);
  });

  test("only the teams that played last night, named as the run names them; the figure before rides on the row", () => {
    const rows = [
      { name: 'Kyle Connor', team: 'Jets', p1p: 0.6, p2p: 0.3, lambdaS: 3.3, p3s: 0.6, p1g: 0.4 },
      { name: 'Adam Fox', team: 'Rangers', p1p: 0.5, p2p: 0.2 },
      { name: 'Clayton Keller', team: 'Utah Mammoth', p1p: 0.5 },
      { name: 'No Figure', team: 'Jets', p1p: null },
    ];
    const out = applyRestPointsCut(rows, ['WPG', 'UTA']);
    expect(out).toMatchObject({ rows: 2, capped: 0, teams: ['UTA', 'WPG'], rate: 0.85 });
    expect(rows[0]).toMatchObject({ p1p: 0.5411, p1pRested: 0.6, restCut: 0.85, p2p: 0.3, lambdaS: 3.3, p3s: 0.6, p1g: 0.4 });
    expect(rows[1]).toEqual({ name: 'Adam Fox', team: 'Rangers', p1p: 0.5, p2p: 0.2 });
    expect(rows[2]).toMatchObject({ p1p: 0.4452, p1pRested: 0.5 });
    expect(rows[3].p1pRested).toBeUndefined();
  });

  test('applied once: a row already cut (a saved run read back) is left as it is', () => {
    const rows = [{ team: 'WPG', p1p: 0.6 }];
    applyRestPointsCut(rows, ['WPG']);
    const again = applyRestPointsCut(rows, new Set(['Winnipeg Jets']));
    expect(again.rows).toBe(0);
    expect(rows[0].p1p).toBe(0.5411);
  });

  test('2+ points stays under the cut 1+ (the model caps it at 48% of 1+, so this guards odd rows)', () => {
    const rows = [{ team: 'TOR', p1p: 0.1, p2p: 0.095 }];
    expect(applyRestPointsCut(rows, ['TOR'])).toMatchObject({ rows: 1, capped: 1 });
    expect(rows[0].p2p).toBe(rows[0].p1p);
    expect(rows[0].p2pRested).toBe(0.095);
  });

  test('no teams, no change; the display copy never touches the run as computed', () => {
    const rows = [{ team: 'TOR', p1p: 0.5 }];
    expect(applyRestPointsCut(rows, []).rows).toBe(0);
    expect(applyRestPointsCut(rows, null).rows).toBe(0);
    expect(rows[0].p1p).toBe(0.5);
    const shown = withRestPointsCut(rows, ['TOR']);
    expect(shown[0].p1p).toBe(0.4452);
    expect(rows[0].p1p).toBe(0.5);
    expect(withRestPointsCut(rows, ['BOS'])).toBe(rows);
    expect(withRestPointsCut(rows, [])).toBe(rows);
  });

  test("the board's points read off a cut run row carries the cut", () => {
    const row = { team: 'WPG', p1p: 0.6, p2p: 0.3, lambdaP: 1.2 };
    applyRestPointsCut([row], ['WPG']);
    expect(pointsOf({ pts: row.lambdaP, p1p: row.p1p, p2p: row.p2p })).toMatchObject({ p1: 0.541, p2: 0.3 });
  });
});

describe('the teams that played last night', () => {
  beforeEach(() => { mockStored.clear(); mockSchedule.clear(); });

  test("the night's finals and its stored schedule together: a late game still on counts", async () => {
    mockStored.set('data/games/2026-12-19.json', { games: [
      { gameType: 2, away: { abbrev: 'BOS' }, home: { abbrev: 'NJD' } },
      { gameType: 2, away: { abbrev: 'DAL' }, home: { abbrev: 'WPG' } },
    ] });
    mockStored.set('data/lineups/2026-12-19.json', { games: [
      { gameId: 1, away: 'BOS', home: 'NJD' }, { gameId: 2, away: 'DAL', home: 'WPG' }, { gameId: 3, away: 'SJS', home: 'VAN' },
    ] });
    const r = await teamsPlayedNightBefore('2026-12-20');
    expect(r).toEqual({ date: '2026-12-19', teams: ['BOS', 'DAL', 'NJD', 'SJS', 'VAN', 'WPG'], source: 'finals+lineups' });
  });

  test("neither stored: the NHL's schedule; no games: nobody", async () => {
    mockSchedule.set('2026-11-30', [{ gameType: 2, away: 'TOR', home: 'MTL' }]);
    expect(await teamsPlayedNightBefore('2026-12-01')).toEqual({ date: '2026-11-30', teams: ['MTL', 'TOR'], source: 'schedule' });
    expect((await teamsPlayedNightBefore('2026-12-25')).teams).toEqual([]);
  });

  test('a preseason game is not a back-to-back', () => {
    expect([...teamsOfGames([{ gameType: 1, away: 'TOR', home: 'MTL' }, { gameType: 2, away: { abbrev: 'BOS' }, home: { abbrev: 'NYR' } }])].sort()).toEqual(['BOS', 'NYR']);
  });

  test("the board names tonight's second-night teams for the Model tab, from its skaters and goalies", () => {
    const payload = { date: '2026-12-20', games: [
      { all: [{ team: 'WPG', b2b: true }, { team: 'DAL', b2b: false }], saves: [{ team: 'WPG', b2b: true }, { team: 'DAL', b2b: false }] },
      { shots: [{ team: 'SJS', b2b: true }], goals: [], saves: [{ team: 'VAN', b2b: false }, { team: 'SJS', b2b: true }] },
    ] };
    expect(b2bTeamsOf(payload)).toEqual(['SJS', 'WPG']);
    expect(boardReadsMeta(payload, {}).b2bTeams).toEqual(['SJS', 'WPG']);
    expect(b2bTeamsOf(null)).toEqual([]);
  });
});

describe('the saves read on the second night', () => {
  const book = { league: { cur: 28, prev: 28 }, teams: { TOR: { cur: { games: 20, sf: 30, sa: 27 } }, MTL: { cur: { games: 20, sf: 29, sa: 31 } } } };

  test('the team that played last night allows 5% more shots; otherwise the read is as before', () => {
    expect(SAVES_B2B.mult).toBe(1.05);
    const rested = shotsAgainst(book, 'MTL', 'TOR', 'H');
    const tired = shotsAgainst(book, 'MTL', 'TOR', 'H', { b2b: true });
    expect(rested.b2b).toBe(false);
    expect(tired.b2b).toBe(true);
    expect(tired.shots).toBeCloseTo(rested.shots * 1.05, 0);
    expect(tired.shots / rested.shots).toBeGreaterThan(1.045);
    expect(tired.shots / rested.shots).toBeLessThan(1.055);
    expect(shotsAgainst(book, 'MTL', 'TOR', 'H', { b2b: false }).shots).toBe(rested.shots);
    expect(shotsAgainstText(tired)).toContain('MTL on the second night of a back-to-back (×1.05)');
    expect(shotsAgainstText(rested)).not.toContain('back-to-back');
  });

  test('the saves follow the shots: the same goalie, more saves expected', () => {
    const starter = { goalie: { id: 1, name: 'Sam Montembeault', svPct: 0.9, starts: 20, gp: 22 }, reason: 'x', b2b: true };
    const lo = savesRow({ team: 'MTL', opp: 'TOR', venue: 'H', starter, shots: shotsAgainst(book, 'MTL', 'TOR', 'H').shots, shotsFrom: '' });
    const hi = savesRow({ team: 'MTL', opp: 'TOR', venue: 'H', starter, shots: shotsAgainst(book, 'MTL', 'TOR', 'H', { b2b: true }).shots, shotsFrom: '' });
    expect(hi.lam).toBeGreaterThan(lo.lam);
    expect(hi.p25).toBeGreaterThan(lo.p25);
  });

  test("the badge's hover says what the second night is worth now", () => {
    const road = renderToStaticMarkup(React.createElement(B2bBadge, { team: 'TOR', b2b: true, venue: 'A' }));
    expect(road).toContain('score about 10% less');
    expect(road).toContain('about 5% more shots');
  });
});
