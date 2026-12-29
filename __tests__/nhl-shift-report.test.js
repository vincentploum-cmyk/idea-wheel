import { describe, expect, test, jest } from '@jest/globals';
import { parseShiftReport, evenStrength, linesFromPairs } from '../lib/nhl-data/shift-report';
import { linesAsPlayed } from '../lib/nhl-data/slot-fit';
import { centerRoles, centerRoleText } from '../lib/nhl-data/center-role';
import dal from './fixtures/nhl-shifts-dal-mtl.json';

const mockStored = new Map(); let mockPages = {};
jest.mock('../lib/nhl-store', () => ({
  readJson: async (path) => mockStored.get(path) ?? null,
  writeJson: async (path, value) => { mockStored.set(path, value); },
  memoizeByInputs: (load, compute) => async (...args) => compute(...(await load(...args))),
}));
jest.mock('../lib/nhl-data/api', () => ({ ...jest.requireActual('../lib/nhl-data/api'), fetchShiftReports: async () => mockPages }));

const clock = (t) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
// A page as NHL.com writes it: a heading a player, a row a shift.
const page = (men) => `<table>${men.map(([no, last, first, shifts]) => `<tr><td class="playerHeading">${no} ${last}, ${first}</td></tr><tr><td>Shift #</td><td>Per</td></tr>${shifts.map(([p, a, b], i) => `<tr><td>${i + 1}</td><td>${p}</td><td>${clock(a)} / ${clock(1200 - a)}</td><td>${clock(b)} / ${clock(1200 - b)}</td><td>${clock(b - a)}</td><td>&nbsp;</td></tr>`).join('')}`).join('')}</table>`;
const NAMES = ['Aho', 'B&#214;CK', 'Cole', 'Dahl', 'Ek'];
const side = (abbr, base, late = []) => ({
  skaters: ['Aho', 'Böck', 'Cole', 'Dahl', 'Ek'].map((n, i) => ({ id: base + i, name: `Al ${n}`, team: abbr, toi: 1 })),
  goalie: { id: base + 9, name: `Gus ${abbr}`, team: abbr },
  html: page([...NAMES.map((n, i) => [i + 2, n, 'AL', [[1, 0, i === 4 && late.length ? late[0] : 60]]]), [30, abbr, 'GUS', [[1, 0, 60]]]]),
});

describe('the league\'s shift reports', () => {
  test('a page reads as each man\'s shifts, accents and overtime included', () => {
    expect(parseShiftReport(page([[53, 'JOHNSTON', 'WYATT', [[1, 80, 137], ['OT', 0, 30]]], [10, 'B&#196;CK', 'OSKAR', [[2, 0, 5]]]]))).toEqual([
      { name: 'WYATT JOHNSTON', last: 'JOHNSTON', shifts: [{ period: 1, from: 80, to: 137 }, { period: 4, from: 0, to: 30 }] },
      { name: 'OSKAR BÄCK', last: 'BÄCK', shifts: [{ period: 2, from: 0, to: 5 }] },
    ]);
    expect(parseShiftReport('<html>not found</html>')).toEqual([]);
  });
  test('only five on five with both goalies in counts; a skater missing from the report voids the read', () => {
    const a = side('AAA', 10); const h = side('HHH', 20, [40]);   // the home side is a man short from 0:40
    const game = { away: { abbrev: 'AAA' }, home: { abbrev: 'HHH' }, skaters: [...a.skaters, ...h.skaters], goalies: [a.goalie, h.goalie] };
    const ev = evenStrength(game, a.html, h.html);
    expect(ev.secs[10]).toBe(40);
    expect(ev.pairs['10|11']).toBe(40);
    expect(ev.secs[19]).toBeUndefined();
    expect(evenStrength(game, a.html, '')).toBeNull();
    expect(evenStrength({ ...game, skaters: [...game.skaters, { id: 99, name: 'New Man', team: 'AAA', toi: 5 }] }, a.html, h.html)).toBeNull();
  });
  test('two men of one name are told apart by ice time, a nickname by his surname', () => {
    const a = side('AAA', 10); const h = side('HHH', 20);
    const men = [[2, 'PETTERSSON', 'ELIAS', [[1, 0, 60]]], [3, 'PETTERSSON', 'ELIAS', [[1, 0, 30]]], [4, 'GREER', 'ANTHONY JOHN (AJ)', [[1, 0, 60]]], [5, 'DAHL', 'AL', [[1, 0, 60]]], [6, 'EK', 'AL', [[1, 0, 60]]], [30, 'AAA', 'GUS', [[1, 0, 60]]]];
    const skaters = [{ id: 1, name: 'Elias Pettersson', toi: 0.5 }, { id: 2, name: 'Elias Pettersson', toi: 1 }, { id: 3, name: 'A.J. Greer', toi: 1 }, { id: 4, name: 'Al Dahl', toi: 1 }, { id: 5, name: 'Al Ek', toi: 1 }].map((s) => ({ ...s, team: 'AAA' }));
    const ev = evenStrength({ away: { abbrev: 'AAA' }, home: { abbrev: 'HHH' }, skaters: [...skaters, ...h.skaters], goalies: [a.goalie, h.goalie] }, page(men), h.html);
    expect(ev.secs).toMatchObject({ 1: 30, 2: 30, 3: 30 });
  });
  test('lines keep the most shared ice time, a short line last to fill', () => {
    const pairs = { '1|5': 300, '1|9': 300, '5|9': 300, '2|3': 200, '2|4': 200, '3|4': 200, '6|7': 90, '1|2': 50 };
    expect(linesFromPairs([1, 2, 3, 4, 5, 6, 7, 9], pairs).map((l) => l.join())).toEqual(expect.arrayContaining(['1,5,9', '2,3,4', '6,7']));
  });
});

describe('the lines as played, Dallas in Montreal, 2026-12-27', () => {
  const fit = () => new Map(dal.skaters.filter((s) => s.listed).map((s) => [s, { pos: s.read, line: s.listed, fix: null }]));
  const of = (m, n) => { const v = m.get(dal.skaters.find((s) => s.name === n)); return `${v.pos}${v.line}<${v.listed}`; };
  test('Johnston is the C1 with Benn and Hryckowian, Hintz the C2', () => {
    const m = linesAsPlayed(fit(), dal.skaters, dal.ev);
    expect(['Wyatt Johnston', 'Jamie Benn', 'Justin Hryckowian', 'Roope Hintz', 'Arttu Hyry', 'Sam Steel', 'Colin Blackwell'].map((n) => of(m, n))).toEqual(['C1<2', 'RW1<2', 'LW1<2', 'C2<1', 'RW2<1', 'C3<3', 'RW4<4']);
    expect(of(m, 'Esa Lindell')).toBe('D1<1');
  });
  test('a mate the read had on another line goes with the men he skated with', () => {
    const wrong = fit();
    for (const [s, v] of wrong) if (s.name === 'Jamie Benn') v.line = 1; else if (s.name === 'Arttu Hyry') v.line = 2;   // NHL.com's projection had Benn with Hintz
    expect(of(linesAsPlayed(wrong, dal.skaters, dal.ev), 'Jamie Benn')).toBe('RW1<1');
  });
  test('without the reports the listed lines are numbered by ice time', () => {
    expect(of(linesAsPlayed(fit(), dal.skaters, null), 'Wyatt Johnston')).toBe('C1<2');
  });
});

describe('a stored game gets its reports once', () => {
  test('stampShifts stores the time, re-stamps, and leaves a game whose pages are not up', async () => {
    const { stampShifts, gamesPath } = require('../lib/nhl-data/ingest');
    const a = side('AAA', 10); const h = side('HHH', 20);
    const game = { id: 2026020001, season: 20262027, date: '2026-12-01', away: { abbrev: 'AAA' }, home: { abbrev: 'HHH' }, skaters: [...a.skaters, ...h.skaters].map((s) => ({ ...s, pos: 'C' })), goalies: [a.goalie, h.goalie] };
    mockStored.set(gamesPath('2026-12-01'), { games: [game] });
    mockPages = { away: a.html, home: null };
    expect(await stampShifts('2026-12-01')).toMatchObject({ stamped: 0, missing: 1, restamp: null });
    mockPages = { away: a.html, home: h.html };
    expect(await stampShifts('2026-12-01')).toMatchObject({ stamped: 1, missing: 0 });
    expect(mockStored.get(gamesPath('2026-12-01')).games[0].ev.secs[10]).toBe(60);
    expect(await stampShifts('2026-12-01')).toMatchObject({ stamped: 0, missing: 0 });
  });
});

describe('the listed C2 who plays as the C1', () => {
  const games = (id, toi, n = 5) => Array.from({ length: n }, (_, i) => ({ playerId: id, date: `2026-12-1${i}`, toi }));
  const listed = [{ id: 1, line: 1 }, { id: 2, line: 2 }];
  test('by minutes over his last five, never off tonight\'s own game', () => {
    const roles = centerRoles(listed, [...games(1, 17), ...games(2, 21), { playerId: 1, date: '2026-12-20', toi: 50 }], '2026-12-20');
    expect(roles.get(2)).toEqual({ listed: 2, playing: 1, min: 21, games: 5 });
    expect(centerRoleText(roles.get(2))).toBe('playing as C1');
    expect(centerRoleText(roles.get(1))).toBeNull();
  });
  test('says nothing until every center has three games on record', () => {
    expect(centerRoles(listed, [...games(1, 17, 2), ...games(2, 21)], '2026-12-20').size).toBe(0);
  });
});
