/**
 * @jest-environment node
 */
// The Without a player tab (Vincent, 2026-12-23: "For nba, I need to have a without player x tab").
import { describe, expect, test } from '@jest/globals';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { teamWithout, outBoostsOf, outLabels, outGroup, outTiles, teamSeason } from '../lib/picks/out-boosts';
import { tierRows } from '../components/nba/NbaGames';
import { splitGames } from '../components/nba/NbaPlayerCard';
import { splitFor, woBadge, woLine } from '../lib/picks/without-glance';
import { WithoutTable, firstPick } from '../components/nba/NbaWithout';

const log = (i, min, pts, extra = {}) => ({ gameId: `x${i}`, date: `2026-11-${String(28 - i).padStart(2, '0')}`, season: 2026, type: 'REG', opp: 'NY', min, pts, reb: 3, ast: 3, tpm: 1, pra: pts + 6, ...extra });
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
const player = (name, games, extra = {}) => ({ id: name, name, key: name.toLowerCase(), team: 'LAL', pos: 'SG', games, props: [], ...extra });
// Star sat games 0-1; Mate played all ten; Late was traded in: games 0-4 for LAL, y5-y9 for his old club.
const star = player('Star', range(2, 10).map((i) => log(i, 35, 28)));
const mate = player('Mate', range(0, 10).map((i) => (i < 2 ? log(i, 36, 24) : log(i, 28, 14))));
const late = player('Late', [...range(0, 5).map((i) => log(i, i < 2 ? 30 : 20, 10)), ...range(5, 10).map((i) => log(i, 38, 30, { gameId: `y${i}`, opp: 'UTA' }))]);
const list = teamWithout([star, mate, late, player('Other', [log(0, 30, 10)], { team: 'BOS' })], 'LAL', 2026);
const by = (k) => list.find((p) => p.key === k);

describe('a team without each of its players', () => {
  test('the pick’s missed games and each teammate with and without him', () => {
    expect(list.map((p) => p.key)).not.toContain('other');
    expect(by('star')).toMatchObject({ played: 8, min: 35 });
    expect(by('star').missed.map((g) => g.gameId)).toEqual(['x0', 'x1']);
    const m = by('star').rows.find((r) => r.key === 'mate');
    expect(m).toMatchObject({ gpWith: 8, gpWithout: 2, big: true });
    expect(m.stats.pts).toEqual({ with: 14, without: 24, gap: 10 });
  });

  test('a traded player’s games for his old club are not games without the pick', () => {
    const l = by('star').rows.find((r) => r.key === 'late');
    expect(l).toMatchObject({ gpWith: 3, gpWithout: 2 });
    expect(l.stats.min).toEqual({ with: 20, without: 30, gap: 10 });
    expect(by('late').played).toBe(5);
  });

  test('Teammates out reads the same figures', () => {
    const games = [{ id: 'g', sides: { LAL: { team: 'LAL', opp: 'NY', out: [{ key: 'star', name: 'Star' }], players: [{ key: 'late', player: 'Late' }] } } }];
    const [row] = outBoostsOf(games, [star, mate, late], 2026);
    const same = by('star').rows.find((r) => r.key === 'late');
    expect([row.gpWith, row.gpWithout, row.stats]).toEqual([same.gpWith, same.gpWithout, same.stats]);
  });

  test('the card’s tile per teammate out: his games without that one', () => {
    const roster = teamSeason([star, mate, late], 'LAL', 2026);
    const tiles = outTiles(roster, 'mate', (p) => p.key !== 'mate', 2026);
    // Star (8 minutes more without him) leads; Late sat five of LAL's games.
    expect(tiles.map((x) => [x.label, x.gameIds])).toEqual([['Star', ['x0', 'x1']], ['Late', ['x5', 'x6', 'x7', 'x8', 'x9']]]);
    expect(tiles[0]).toMatchObject({ gpWith: 8, gpWithout: 2, big: true, stats: { pts: { with: 14, without: 24, gap: 10 } } });
    expect(outTiles(teamSeason([{ ...star, name: 'Moussa Diabaté' }, mate], 'LAL', 2026), 'mate', (p) => p.key === 'star', 2026)[0].label).toBe('Diabate');
    expect(splitGames(mate.games, 'wo:star', { withoutEach: tiles }).map((g) => g.pts)).toEqual([24, 24]);
    expect(splitGames(mate.games, 'wo:nobody', { withoutEach: tiles })).toEqual([]);
    expect(outTiles(roster, 'star', (p) => p.key === 'mate', 2026)).toEqual([]);   // Mate never sat
    expect(outTiles(roster, 'mate', () => false, 2026)).toEqual([]);
  });

  test('the group tile: the most teammates who sat the same 2+ of his games', () => {
    const sat = (name, ...out) => player(name, range(0, 10).filter((i) => !out.includes(i)).map((i) => log(i, 30, 15)));
    const group = (...outs) => { const r = teamSeason([mate, ...outs], 'LAL', 2026); return outGroup(r, 'mate', outTiles(r, 'mate', (p) => p.key !== 'mate', 2026), 2026); };
    // Wagner and Richardson share games 0-1; Bitadze sat with neither twice.
    const g = group(sat('Wagner', 0, 1, 2), sat('Richardson', 0, 1, 5, 6), sat('Bitadze', 2, 7));
    expect(g.group.sort()).toEqual(['richardson', 'wagner']);
    expect(g).toMatchObject({ gameIds: ['x0', 'x1'], gpWithout: 2, gpWith: 8, stats: { pts: { with: 14, without: 24, gap: 10 } } });
    expect(woLine({ ...g, names: [g.label] })).toContain('Other games (8): ');   // some of them without one of the two
    expect(woLine({ ...g, group: undefined, names: ['Wagner'] })).toContain('With (8 games): ');
    expect(splitGames(mate.games, `wo:${g.key}`, { withoutEach: [g] })).toHaveLength(2);
    expect(group(sat('Wagner', 0), sat('Richardson', 0, 5))).toBeNull();   // one shared game
    expect(group(sat('A', 0, 1), sat('B', 0, 1), sat('C', 0, 1), sat('D', 4, 5, 6)).group).toHaveLength(3);
  });

  test('two out players of one surname are told apart', () => {
    const l = (...n) => outLabels(n.map((name) => ({ name })));
    expect(l('Jalen Williams', 'Jaylin Williams', 'Cason Wallace')).toEqual(['Jalen Williams', 'Jaylin Williams', 'Wallace']);
    expect(l('Moussa Diabaté', 'Kenrich Williams', 'Jalen Williams')).toEqual(['Diabate', 'K. Williams', 'J. Williams']);
  });

  test('each stat’s list has its own badge: rebounds alone moved (Towns without Shamet)', () => {
    const big = player('Big', range(0, 10).map((i) => log(i, 33, 20, { reb: i < 2 ? 15 : 11, pra: 34 })));
    const sides = { LAL: { team: 'LAL', opp: 'NY', out: [{ key: 'star', name: 'Star' }], players: [{ key: 'big', player: 'Big' }] } };
    outBoostsOf([{ id: 'g', sides }], [star, big], 2026);
    const p = sides.LAL.players[0];
    expect(p.woSplit).toBeNull();
    expect(woBadge(splitFor(p, 'reb'))).toMatchObject({ text: 'w/o Star +4 reb', tone: 'soft' });
    expect(splitFor(p, 'pts')).toBeNull();
  });

  test('the lists’ rows carry the chip’s badge', () => {
    const woSplit = { names: ['Star'], gpWith: 8, gpWithout: 2, big: true, stats: by('star').rows.find((r) => r.key === 'mate').stats };
    const p = (key, extra) => ({ key, player: key, team: 'LAL', ranges: { pts: { exp: 15 } }, ladders: { pts: [{ line: 14.5, p: 0.5, main: true }] }, plays: [], ...extra });
    const board = { date: '2026-11-28', games: [{ id: 'g', away: 'LAL', home: 'NY', sides: { LAL: { team: 'LAL', opp: 'NY', venue: 'A', players: [p('mate', { woSplit }), p('other')] }, NY: { team: 'NY', opp: 'LAL', venue: 'H', players: [] } } }] };
    const rows = tierRows(board, null, 'pts');
    expect(rows.find((r) => r.key === 'mate').woSplit).toMatchObject({ text: 'w/o Star +8 min', tone: 'soft' });
    expect(rows.find((r) => r.key === 'other').woSplit).toBeNull();
  });

  test('the card’s Home / Away tile counts the season tile’s games', () => {
    const g = (season, home) => ({ season, home });
    const logs = [...Array(12).fill(g(2026, true)), ...Array(12).fill(g(2026, false)), ...Array(40).fill(g(2025, true))];
    expect(splitGames(logs, 'venue', { season: 2026, venue: 'H' })).toHaveLength(12);
    // PropFinder leaves an away game's flag blank.
    expect(splitGames([...logs, g(2026, null)], 'venue', { season: 2026, venue: 'A' })).toHaveLength(13);
  });

  test('last season, the preseason and a night without minutes are left out', () => {
    const p = player('Star', [...star.games, log(0, 0, 0), log(20, 30, 20, { season: 2025 }), log(21, 30, 20, { type: 'PRE' })]);
    const again = teamWithout([p, mate], 'LAL', 2026).find((x) => x.key === 'star');
    expect(again.played).toBe(8);
    expect(again.missed).toHaveLength(2);
  });

  test('the tab opens on a player out tonight, else the most minutes with a game missed', () => {
    expect(firstPick(list)).toBe('star');
    expect(firstPick(list, new Set(['late']))).toBe('late');
    expect(firstPick([])).toBe('');
  });

  test('the table: the averages, tonight’s projection, and that the board does not assume he sits', () => {
    const side = { out: [], players: [{ key: 'mate', player: 'Mate', ranges: { pts: { exp: 15.2, line: 14.5 } } }] };
    const html = renderToStaticMarkup(React.createElement(WithoutTable, { pick: by('star'), side }));
    expect(html).toContain('14 → <b>24</b>');
    expect(html).toContain('15.2');
    expect(html).toContain('does not assume Star sits');
    expect(renderToStaticMarkup(React.createElement(WithoutTable, { pick: by('star'), side: { ...side, out: [{ key: 'star' }] } }))).toContain('He is out tonight');
    expect(renderToStaticMarkup(React.createElement(WithoutTable, { pick: by('mate'), side }))).toContain('has not missed a game');
  });
});
