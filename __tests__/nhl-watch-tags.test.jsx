import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const mockFiles = new Map();
jest.mock('../lib/nhl-store', () => ({
  ...jest.requireActual('../lib/nhl-store'),
  readJson: async (p) => mockFiles.get(p) ?? null,
  writeJson: async (p, v) => { mockFiles.set(p, JSON.parse(JSON.stringify(v))); },
}));
jest.mock('../lib/nhl-data/propfinder-api', () => ({ ...jest.requireActual('../lib/nhl-data/propfinder-api'), propfinderConfigured: () => true }));

const { sideTagger, tagBadge, tagReport } = require('../lib/nhl-data/tags-pure');
const { tagLogs, ensureTagLogs, stampTags, gradeTags, tagLogsPath, tagsPath } = require('../lib/nhl-data/tags-store');
const { slateWithBoardReads } = require('../lib/nhl-data/slate');
const { modelKey } = require('../lib/nhl-data/model-key');
const { WatchTag } = require('../components/nhl/flags');
const { TagsTable } = require('../components/nhl/Scorecard');

const DATE = '2026-12-22';
const day = (i) => `2026-12-${String(i).padStart(2, '0')}T00:30:00Z`; // the ET evening before
const log = (i, over = {}) => ({ season: 2026, seasonType: 'REG', gameDate: day(i), gameId: `g${i}`, teamCode: 'LA', individualXg: 0.2, powerplayTimeOnIce: '2:00', ...over });
const player = (name, over = {}, games = [2, 4, 6, 8, 10, 12]) => ({ name, positionGroup: 'F', team: { code: 'LA' }, stats: games.map((i) => log(i, over)) });
// Five power-play regulars at two minutes, thirteen others without a power-play role.
const PP = ['Adrian Kempe', 'Quinton Byfield', 'Kevin Fiala', 'Alex Laferriere', 'Matthew Boldy'].map((n) => player(n));
const REST = Array.from({ length: 14 }, (_, i) => player(`Depth Skater${String.fromCharCode(97 + i)}`, { powerplayTimeOnIce: '00:00' }));
const logs = () => tagLogs([...PP, ...REST, { ...player('A Goalie'), positionGroup: 'G' }], { season: 2026, date: DATE }).LAK;
const names = (list) => list.map((p) => p.name);

beforeEach(() => mockFiles.clear());

describe('the logs', () => {
  test('this season before the slate, goalies out, each skater’s share of the power-play time', () => {
    const t = logs();
    expect(t.games).toBe(6);
    expect(t.skaters).toHaveLength(19);
    expect(t.skaters[0]).toMatchObject({ name: 'Adrian Kempe', n: 6, xg: 0.2, pp: 2, share: 0.2 });
    const late = tagLogs([player('X Y', {}, [21, 23]), { ...player('Z W'), stats: [log(3, { season: 2025 }), log(5, { seasonType: 'PST' })] }], { season: 2026, date: DATE }).LAK;
    expect(late.skaters).toHaveLength(1);
    expect(late.skaters[0].n).toBe(1); // the 23rd in UTC is the slate's own night
  });
});

describe('the tags', () => {
  test('PP boost: a power-play regular with 20% of the time out, never one without the role', () => {
    const tag = sideTagger(logs(), names([...PP.slice(1), ...REST]));
    expect(tag({ name: 'Kevin Fiala', goals: 0.2 })).toEqual({ ppBoost: { min: 1.831, open: 0.2, out: ['Adrian Kempe'] } });
    expect(tag({ name: 'Depth Skatera', goals: 0.2 })).toBeNull();
    expect(sideTagger(logs(), names([...PP, ...REST]))({ name: 'Kevin Fiala', goals: 0.2 })).toBeNull();
  });
  test('a thin lineup, or a regular under another spelling, calls nobody out', () => {
    expect(sideTagger(logs(), names(PP.slice(1)))({ name: 'Kevin Fiala', goals: 0.2 })).toBeNull();
    for (const alias of ['Matt Boldy', 'Boldy', 'Zed Boldy']) expect(sideTagger(logs(), [...names([...PP.slice(0, 4), ...REST]), alias])({ name: 'Kevin Fiala', goals: 0.2 })).toBeNull();
  });
  test('Low xG: expected goals under 66% of the goals read, from the fifth game', () => {
    const tag = sideTagger(logs(), []);
    // 0.2 a game over six, read with five games at 0.2106.
    expect(tag({ name: 'Kevin Fiala', goals: 0.4 })).toEqual({ lowXg: { xg: 0.205, read: 0.4, ratio: 0.512 } });
    expect(tag({ name: 'Kevin Fiala', goals: 0.3 })).toBeNull();
    expect(tag({ name: 'Kevin Fiala', goals: null })).toBeNull();
    const four = tagLogs([player('New Man', {}, [2, 4, 6, 8])], { season: 2026, date: DATE }).LAK;
    expect(sideTagger(four, [])({ name: 'New Man', goals: 0.9 })).toBeNull();
    expect(sideTagger(null, [])({ name: 'New Man', goals: 0.9 })).toBeNull();
  });
  test('the badge: Low xG on goals from a 20% chance, PP boost on shots', () => {
    const tags = { lowXg: { xg: 0.24, read: 0.44, ratio: 0.545 }, ppBoost: { min: 3.1, open: 0.31, out: ['A Smith', 'B Jones'] } };
    expect(tagBadge(tags, 'g', 0.19)).toBeNull();
    expect(tagBadge(tags, 'g', 0.2).title).toContain('0.24 expected goals a game vs our 0.44 read (55%)');
    expect(tagBadge(tags, 'sog').title).toContain('A Smith, B Jones out: 31% of the team’s power-play time is open');
    expect(renderToStaticMarkup(<WatchTag tags={tags} stat="sog" />)).toContain('>PP boost<');
    expect(renderToStaticMarkup(<WatchTag tags={null} stat="g" p1g={0.5} />)).toBe('');
  });
  test('the rink’s chips take the tags with or without a run', () => {
    const p = { name: 'Kevin Fiala', team: 'LAK' };
    const slate = { games: [{ sides: [{ skaters: [p, { ...p, name: 'Other Man' }] }] }] };
    const out = slateWithBoardReads(slate, { [modelKey('LAK', 'Kevin Fiala')]: { tags: { ppBoost: {} }, p1g: 0.3 } }).games[0].sides[0].skaters;
    expect(out[0]).toMatchObject({ tags: { ppBoost: {} }, tagP1g: 0.3 });
    expect(out[1].tags).toBeUndefined();
  });
});

describe('the stored files', () => {
  const now = Date.parse('2026-12-22T17:00:00Z');
  test('the logs: today only, without the odds filter, kept five hours, a failed read keeping the stored file', async () => {
    const asked = [];
    const get = async (p) => { asked.push(p); return p === '/NHL/teams' ? [{ id: 'la', code: 'LA' }, { id: 'x', code: 'BOS' }] : [...PP, ...REST]; };
    const schedule = [{ away: 'LAK', home: 'SEA' }];
    expect(await ensureTagLogs('2026-12-23', { now, get, schedule })).toBeNull();
    expect(await ensureTagLogs(DATE, { now, get, schedule })).toEqual({ teams: 1, missing: ['SEA'] });
    expect(asked[1]).toContain('teamIds=la'); expect(asked[1]).not.toMatch(/withOddsOnly|teamIds=x/);
    expect(await ensureTagLogs(DATE, { now: now + 3600e3, get, schedule })).toBeNull();
    const kept = mockFiles.get(tagLogsPath(DATE));
    const bad = async () => { throw new Error('down'); };
    await expect(ensureTagLogs(DATE, { now: now + 6 * 3600e3, get: bad, schedule })).rejects.toThrow('down');
    expect(await ensureTagLogs(DATE, { now: now + 6.1 * 3600e3, get, schedule })).toBeNull(); // tried again after half an hour
    expect(mockFiles.get(tagLogsPath(DATE))).toEqual(kept);
  });
  test('the stamp stops at puck drop and the grade reads it against the box score', async () => {
    const row = (id, over = {}) => ({ id, name: `P${id}`, team: 'LAK', lamS: 2, lamG: 0.4, chances: { p3: 0.4, p1g: 0.3 }, tags: null, ...over });
    const g = { id: 7, tagged: true, startTimeUTC: '2026-12-22T18:00:00Z', all: [row(1, { tags: { lowXg: { ratio: 0.5 } } }), row(2, { tags: { ppBoost: { open: 0.3 } } }), row(3), row(4)] };
    expect(await stampTags(DATE, { games: [g, { ...g, id: 8, tagged: false }] }, { now, today: DATE })).toEqual({ stored: 1 });
    expect(await stampTags(DATE, { games: [{ ...g, all: [row(9)] }] }, { now: now + 2 * 3600e3, today: DATE })).toEqual({ stored: 0 });
    const kept = mockFiles.get(tagsPath(DATE)).games;
    expect(Object.keys(kept)).toEqual(['7']);
    const rows = gradeTags(DATE, kept[7], { id: 7, skaters: [{ id: 1, sog: 1, g: 0 }, { id: 2, sog: 3, g: 1 }, { id: 3, sog: 2, g: 1 }] });
    expect(rows).toHaveLength(3); // the fourth did not play
    const rep = tagReport(rows);
    expect(rep).toMatchObject({ from: DATE, to: DATE });
    expect(rep.tags[0]).toMatchObject({ key: 'lowXg', tagged: { n: 1, expected: 0.4, actual: 0, ratio: 0, said: 0.3, hit: 0 }, rest: { n: 2, expected: 0.8, actual: 2 } });
    expect(rep.tags[1]).toMatchObject({ key: 'ppBoost', tagged: { n: 1, expected: 2, actual: 3, ratio: 1.5, said: 0.4, hit: 1 }, rest: { n: 2, actual: 3 } });
    const html = renderToStaticMarkup(<TagsTable tags={rep} />);
    expect(html).toContain('Without PP boost'); expect(html).toContain('+50%');
    expect(tagReport([])).toBeNull();
    expect(renderToStaticMarkup(<TagsTable tags={null} />)).toContain('No tagged night graded yet');
  });
});

describe('line and power-play moves', () => {
  const { moveTags, ppShares, tagBadges, unitTonight } = require('../lib/nhl-data/tags-pure');
  const rows = (...lines) => lines.map((line) => ({ line }));
  test('tonight’s line against his last five games, his last ten beside it', () => {
    expect(moveTags({ line: 1, rows: rows(2, 2, 2, 2, 2, 3, 3, 3, 2, 3) })).toEqual({ lineUp: { now: 1, last5: 2.8, last10: 2.4 } });
    expect(moveTags({ line: 3, rows: rows(1, 1, 1, 2, 1) })).toEqual({ lineDown: { now: 3, last5: 1.2, last10: 1.2 } });
    expect(moveTags({ line: 2, rows: rows(3, 3, 3, 2, 2, 2, 2, 2) })).toBeNull(); // settled there
    expect(moveTags({ line: 1, rows: rows(3, 3, 3, 3) })).toBeNull();             // under five games
    expect(moveTags({ line: null, rows: rows(3, 3, 3, 3, 3) })).toBeNull();
  });
  test('tonight’s unit against the power-play time he really played', () => {
    expect(moveTags({ unit: 1, ppOn: 0.3 })).toEqual({ ppUp: { now: 1, was: 0.3 } });
    expect(moveTags({ unit: 1, ppOn: 0.6 })).toBeNull();
    expect(moveTags({ unit: 2, ppOn: 0.62 })).toEqual({ ppDown: { now: 2, was: 0.62 } });
    expect(moveTags({ unit: 2, ppOn: 0.05 })).toBeNull();  // joining the second unit: no better than a guess
    expect(moveTags({ unit: 0, ppOn: 0.31 })).toEqual({ ppDown: { now: 0, was: 0.31 } });
    expect(moveTags({ unit: null, ppOn: 0.6 })).toBeNull(); // no units posted tonight
    expect(moveTags({ unit: 1, ppOn: null })).toBeNull();
  });
  test('the share is his own last five games’, five men a unit', () => {
    const t = logs(); // five regulars at two minutes: each on for the whole power play
    expect(ppShares(t)('Kevin Fiala')).toBe(1);
    expect(ppShares(t)('Depth Skatera')).toBe(0);
    expect(ppShares(t)('Nobody Here')).toBeNull();
    const late = tagLogs([...PP, ...REST, player('New Man', {}, [10, 12])], { season: 2026, date: DATE }).LAK;
    expect(ppShares(late)('New Man')).toBeNull();            // under three games
    const back = tagLogs([...PP.slice(1), player('Back Again', { powerplayTimeOnIce: '1:00' }, [2, 4, 6]), ...REST], { season: 2026, date: DATE }).LAK;
    expect(ppShares(back)('Back Again')).toBeCloseTo(0.556, 2); // the games he missed do not count against him
  });
  test('a team read with no units posted is unknown, never off the power play', () => {
    const read = { pp1: [{ name: 'Kevin Fiala' }], pp2: [] };
    expect(unitTonight(read, 'Kevin Fiala')).toBe(1);
    expect(unitTonight(read, 'Other Man')).toBe(0);
    expect(unitTonight({ pp1: [], pp2: [] }, 'Kevin Fiala')).toBeNull();
    expect(unitTonight(null, 'Kevin Fiala')).toBeNull();
  });
  test('the badges sit beside the others on both stats, and the report grades each', () => {
    const tags = { ...moveTags({ line: 1, rows: rows(3, 3, 3, 3, 3), unit: 0, ppOn: 0.6 }), ppBoost: { min: 3, open: 0.3, out: [] } };
    expect(tagBadges(tags, 'sog').map((b) => b.text)).toEqual(['Line up', 'PP down', 'PP boost']);
    expect(tagBadges(tags, 'g', 0.3).map((b) => b.text)).toEqual(['Line up', 'PP down']);
    expect(tagBadges(tags, 'sog')[0].title).toContain('on line 1 tonight. His last 5 games averaged line 3.0');
    expect(tagBadges(null, 'sog')).toEqual([]);
    const rep = tagReport([{ date: DATE, lamS: 2, lamG: 0.2, p3: 0.4, p1g: 0.2, sog: 4, g: 1, tags }, { date: DATE, lamS: 2, lamG: 0.2, p3: 0.4, p1g: 0.2, sog: 1, g: 0 }]);
    expect(rep.tags.filter((t) => t.key === 'lineUp').map((t) => [t.unit, t.tagged.actual, t.rest.actual])).toEqual([['shots', 4, 1], ['goals', 1, 0]]);
    const html = renderToStaticMarkup(<TagsTable tags={rep} />);
    expect(html).toContain('Without Line up');
  });
});

test('New linemates: a goals badge that says the number moved, graded on goals', () => {
  const { matesTag, tagBadges, tagReport } = require('../lib/nhl-data/tags-pure');
  expect(matesTag(null)).toEqual({}); expect(matesTag(0.5)).toEqual({});
  const tags = matesTag(0.1);
  expect(tags).toEqual({ newMates: { share: 0.1 } });
  expect(tagBadges(tags, 'sog')).toEqual([]);
  const [b] = tagBadges(tags, 'g', 0.1);
  expect(b.text).toBe('New linemates'); expect(b.title).toContain('10% of his last 5 games'); expect(b.title).toContain('up 10%');
  expect(tagBadges(matesTag(0), 'g')[0].title).toContain('neither');
  expect(tagReport([{ date: 'd', lamG: 0.3, lamS: 2, tags, g: 1, sog: 2 }]).tags.find((t) => t.key === 'newMates').tagged.actual).toBe(1);
});
