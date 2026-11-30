// The feed's name-only match, a traded player's first game for his team, the suffixes in a short name and the panel's counts.
import { describe, expect, test } from '@jest/globals';
import fs from 'node:fs';
import path from 'node:path';
import { applyEspnInjuries, absentByTeam, teamRows, withoutOf, shortNames, injuryCounts } from '../lib/picks/injuries';
import { normName } from '../lib/nhl-data/names';
import { parseInjuries } from '../lib/nba/espn';
import { parseInjuries as parseNflInjuries } from '../lib/nfl/espn';

const fixture = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));

describe('the feed over the pull (applyEspnInjuries)', () => {
  const P = (name, team, extra = {}) => ({ id: `pf-${team}-${name}`, name, key: normName(name), team, pos: 'CB', games: [], props: [], ...extra });
  const row = (name, team, status) => ({ name, key: normName(name), team, status, date: '2026-11-29T15:00Z' });
  test('a namesake on another team is not the listed player', () => {
    const pf = { at: '2026-11-29T13:00:00Z', data: { players: [P('Byron Murphy II', 'MIN'), P('Byron Murphy II', 'SEA'), P('DJ Turner', 'LV'), P('DJ Turner II', 'CIN')], injuries: { rows: [] } } };
    const out = applyEspnInjuries(pf, { at: '2026-11-29T16:00:00Z', rows: [row('Byron Murphy II', 'SEA', 'Out'), row('DJ Turner II', 'CIN', 'IR')] });
    const by = Object.fromEntries(out.data.players.map((p) => [`${p.team}|${p.name}`, p.injury]));
    expect(by).toEqual({ 'MIN|Byron Murphy II': undefined, 'SEA|Byron Murphy II': 'Out', 'LV|DJ Turner': undefined, 'CIN|DJ Turner II': 'IR' });
    const absent = absentByTeam(out);
    expect(Object.keys(absent).sort()).toEqual(['CIN', 'SEA']);
  });
  test('a listed player the pull files under another team still matches by his name', () => {
    const pf = { at: '2026-11-29T13:00:00Z', data: { players: [P('Byron Murphy II', 'MIN')], injuries: { rows: [] } } };
    const out = applyEspnInjuries(pf, { at: '2026-11-29T16:00:00Z', rows: [row('Byron Murphy II', 'SEA', 'Out')] });
    expect(out.data.players[0]).toMatchObject({ injury: 'Out', injuryFrom: 'espn' });
  });
});

describe('his first game for this team (teamRows)', () => {
  const g = (id, date, ast, opp = 'X') => ({ gameId: id, date, season: date < '2025-10' ? 2024 : 2025, type: 'REG', opp, ast, min: 34 });
  const bane = { id: 'b', name: 'Desmond Bane', key: 'desmond bane', team: 'ORL', games: [
    g('o5', '2025-11-05', 1), g('o4', '2025-11-03', 2), g('o3', '2025-11-01', 6), g('o2', '2025-10-30', 4), g('o1', '2025-10-28', 3),
    g('m3', '2025-03-01', 7, 'PHX'), g('m2', '2025-02-01', 0, 'ORL'), g('m1', '2025-01-01', 6),
  ] };
  const pao = { id: 'p', name: 'Paolo Banchero', key: 'paolo banchero', team: 'ORL', injury: 'Out', games: [g('o3', '2025-11-01', 5), g('o2', '2025-10-30', 5), g('o1', '2025-10-28', 5)] };
  // Jones played for Phoenix in 2024-25 and met Memphis once (m3, the same game id); Orlando since.
  const jones = { id: 'j', name: 'Tyus Jones', key: 'tyus jones', team: 'ORL', games: [g('o5', '2025-11-05', 7), g('o4', '2025-11-03', 6), g('o3', '2025-11-01', 5), g('o2', '2025-10-30', 4), g('o1', '2025-10-28', 3), g('m3', '2025-03-01', 4, 'MEM')] };
  test('a game a current teammate played against his old club is no game for this team', () => {
    const absent = absentByTeam({ data: { players: [bane, pao, jones], injuries: { rows: [] } } });
    expect(teamRows(bane, absent.ORL.teamGames).map((x) => x.gameId)).toEqual(['o5', 'o4', 'o3', 'o2', 'o1']);
    expect(withoutOf(bane, absent.ORL).games.map((x) => x.gameId)).toEqual(['o5', 'o4']);
    expect(absent.ORL.teamGames.get('m3')).toEqual(new Set(['desmond bane', 'tyus jones']));   // the shape stays
  });
  test('rows without an opponent share a game as before', () => {
    const bare = (p) => ({ ...p, games: p.games.map(({ opp, ...x }) => x) });
    const absent = absentByTeam({ data: { players: [bare(bane), pao, bare(jones)], injuries: { rows: [] } } });
    expect(teamRows(bare(bane), absent.ORL.teamGames).map((x) => x.gameId)).toEqual(['o5', 'o4', 'o3', 'o2', 'o1', 'm3']);
  });
});

describe('short names', () => {
  test('a generational suffix is not the surname', () => {
    expect(shortNames([{ name: 'Jaren Jackson Jr.' }])).toEqual(['Jackson']);
    expect(shortNames([{ name: 'Trey Murphy III' }, { name: 'Michael Porter Jr.' }])).toEqual(['Murphy', 'Porter']);
    expect(shortNames([{ name: 'Jayson Tatum' }, { name: 'Jaxon Tatum' }])).toEqual(['J. Tatum', 'J. Tatum']);
  });
});

describe('the Data sources line counts by the board’s health classes (injuryCounts)', () => {
  test('the NFL feed: IR and Doubtful are out, Active is no game-time decision', () => {
    expect(injuryCounts(parseNflInjuries(fixture('espn-nfl-injuries.json')).rows)).toEqual({ out: 6, gtd: 14 });
  });
  test('the NBA feed reads as before', () => {
    const rows = parseInjuries(fixture('espn-nba-injuries.json')).rows;
    expect(injuryCounts(rows)).toEqual({ out: rows.filter((r) => r.status === 'Out').length, gtd: rows.filter((r) => r.status !== 'Out').length });
  });
});
