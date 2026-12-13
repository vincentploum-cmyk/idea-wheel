import { describe, expect, test } from '@jest/globals';
import { defenseByPosition, defenseBySlot, seasonDefense } from '../lib/nhl-data/defense';
import { boardTables, overviewRows, matchupReads, rankDesc, groupKeyFor, shootersAt, figureFor, resultsAt, slotBoard, facingAt, linesOf, SLOT_LINES } from '../lib/nhl-data/defense-board';

// Three games: NYR at NJD, BOS at NJD, NJD at BOS. One skater per position per side.
const row = (date, gameId, team, opp, venue, pos, sog, g) => ({ date, gameId, team, opp, venue, pos, sog, g, a: 0, icf: sog, iff: sog, iscf: 0, ihdcf: 0 });
const side = (date, gameId, team, opp, venue, by) => Object.entries(by).map(([pos, [sog, g]]) => row(date, gameId, team, opp, venue, pos, sog, g));
const rows = [
  ...side('2026-10-01', 1, 'NYR', 'NJD', 'A', { C: [4, 1], LW: [3, 0], RW: [5, 2], D: [2, 0] }),
  ...side('2026-10-01', 1, 'NJD', 'NYR', 'H', { C: [2, 0], LW: [2, 0], RW: [2, 0], D: [1, 0] }),
  ...side('2026-10-03', 2, 'BOS', 'NJD', 'A', { C: [6, 1], LW: [1, 0], RW: [1, 0], D: [3, 1] }),
  ...side('2026-10-03', 2, 'NJD', 'BOS', 'H', { C: [3, 1], LW: [3, 0], RW: [3, 0], D: [3, 0] }),
  ...side('2026-10-05', 3, 'NJD', 'BOS', 'A', { C: [2, 0], LW: [2, 1], RW: [2, 0], D: [2, 0] }),
  ...side('2026-10-05', 3, 'BOS', 'NJD', 'H', { C: [1, 0], LW: [1, 0], RW: [1, 0], D: [1, 0] }),
];
const defense = defenseByPosition(rows);

describe('defense board by line', () => {
  // Three games each for NJD and BOS defending; the skaters logged with their line slot.
  const at = (date, gameId, team, opp, venue, slots) => Object.entries(slots).map(([slot, [sog, g]]) => ({ ...row(date, gameId, team, opp, venue, slot.replace(/\d/, ''), sog, g), line: Number(slot.slice(-1)) }));
  const lined = [
    ...at('2026-10-01', 1, 'NYR', 'NJD', 'A', { LW1: [3, 0], LW2: [4, 1], C1: [3, 0], D1: [1, 0] }),
    ...at('2026-10-03', 2, 'BOS', 'NJD', 'A', { LW1: [3, 1], LW2: [5, 0], C1: [2, 0], D1: [2, 0] }),
    ...at('2026-10-05', 3, 'NYR', 'NJD', 'H', { LW1: [4, 0], LW2: [3, 0], C1: [3, 1], D1: [1, 0] }),
    ...at('2026-10-01', 4, 'NJD', 'BOS', 'A', { LW1: [5, 0], LW2: [1, 0], C1: [4, 1], D1: [2, 1] }),
    ...at('2026-10-03', 5, 'NYR', 'BOS', 'A', { LW1: [4, 1], LW2: [1, 0], C1: [5, 0], D1: [3, 0] }),
    ...at('2026-10-05', 6, 'NJD', 'BOS', 'H', { LW1: [6, 0], LW2: [2, 0], C1: [3, 0], D1: [2, 0] }),
  ];
  const board = slotBoard(defenseBySlot(lined), { metric: 'sog' });
  const team = (abbr) => board.teams.find((t) => t.abbr === abbr);
  test('per skater at the slot a game, ranked per slot, the league mean beside it', () => {
    expect(team('NJD').cells.LW2).toMatchObject({ value: 4, n: 3, rank: 1, of: 2 });
    expect(team('BOS').cells.LW1).toMatchObject({ value: 5, rank: 1 });
    expect(board.league.LW2).toBe(2.667);
    expect(team('NJD').cells.LW2.ratio).toBe(1.5);
    expect(team('NJD').cells.RW1).toBeNull();   // nobody logged there
    expect(SLOT_LINES.flatMap(([, s]) => s)).toEqual(board.slots);
  });
  test('the softest line is the best rank, a tie to the slot furthest over the league, not the busiest line', () => {
    // BOS gives up more at LW1 than NJD (5 against 3.33); NJD leaks at LW2: 4 a game, 1.5× the league.
    expect(team('NJD').softest).toMatchObject({ slot: 'LW2', rank: 1, value: 4 });
    // BOS ranks first at LW1, C1 and D1: D1 runs furthest over the league (2.33 against 1.83).
    expect(team('BOS').softest.slot).toBe('D1');
    // The raw leader is another thing: BOS's softest slot by rank is D1, its busiest LW1 at 5 a game (the rink names both);
    // NJD's is LW2 either way (the rink names it once).
    expect(team('BOS').most).toMatchObject({ slot: 'LW1', rank: 1, value: 5 });
    expect(team('NJD').most).toMatchObject({ slot: 'LW2', value: 4 });
    // The second-highest raw figure rides beside it (Vincent, 2026-12-11), never the leader again.
    for (const t of board.teams) {
      if (!t.next) continue;
      expect(t.next.slot).not.toBe(t.most.slot);
      expect(t.next.value).toBeLessThanOrEqual(t.most.value);
      const others = Object.entries(t.cells).filter(([k, c]) => c && k !== t.most.slot).map(([, c]) => c.value);
      expect(t.next.value).toBe(Math.max(...others));
    }
    expect(slotBoard(defenseBySlot(lined), { metric: 'g' }).teams.find((t) => t.abbr === 'NJD').cells.LW2.value).toBeCloseTo(0.333, 3);
    expect(slotBoard(defenseBySlot(lined), { metric: 'sog', minSkaterGames: 4 }).teams[0].cells.LW1).toBeNull();
  });
  test('the rink reads one team\'s row per metric: its cells, its softest slot, the league beside it; null for a team without a row', () => {
    const boards = { sog: board, g: slotBoard(defenseBySlot(lined), { metric: 'g' }) };
    const lines = linesOf(boards, 'NJD');
    expect(lines.sog.cells.LW2).toMatchObject({ rank: team('NJD').cells.LW2.rank, of: 2 });
    expect(lines.sog.softest.slot).toBe(team('NJD').softest.slot);
    expect(lines.sog.most.slot).toBe('LW2');
    expect(lines.sog.next).toEqual(team('NJD').next);
    expect(linesOf(boards, 'BOS').sog).toMatchObject({ softest: { slot: 'D1' }, most: { slot: 'LW1', value: 5 } });
    expect(lines.sog.league.LW1).toBe(board.league.LW1);
    expect(lines.g.cells.LW2.value).toBeCloseTo(0.333, 3);
    expect(linesOf(boards, 'NYR')).toBeNull();
    expect(linesOf(null, 'NJD')).toBeNull();
  });
  test('who the defending team faces at a slot tonight', () => {
    const games = [{ away: 'NYR', home: 'NJD', sides: [{ team: 'NYR', skaters: [{ id: 1, name: 'A Winger', pos: 'LW', line: 2 }, { id: 2, name: 'C One', pos: 'C', line: 1 }] }, { team: 'NJD', skaters: [] }] }];
    expect(facingAt(games, 'NJD', 'LW2')).toMatchObject({ name: 'A Winger' });
    expect(facingAt(games, 'NJD', 'RW1')).toBeNull();
    expect(facingAt(games, 'BOS', 'LW2')).toBeNull();
  });
});

describe('defense board', () => {
  test('ranks share ties and 1 is the most', () => {
    expect(rankDesc([{ v: 2 }, { v: 5 }, { v: 5 }, { v: 1 }], 'v').map((r) => [r.v, r.rank])).toEqual([[5, 1], [5, 1], [2, 3], [1, 4]]);
  });
  test('per-position tables: NJD gives up the most to centres, every team listed once', () => {
    const t = boardTables(defense, { metric: 'sog', venue: 'ALL', group: 'pos' });
    // NJD defended three games (two at home, one away): C shots 4, 6 and 1.
    expect(t.C.rows.map((r) => [r.abbr, r.value, r.rank])).toEqual([['NJD', 3.667, 1], ['BOS', 2.5, 2], ['NYR', 2, 3]]);
    expect(t.C.league).toBeCloseTo(2.722, 3);
    expect(t.C.n).toBe(3);
    expect(t.D.rows[0]).toMatchObject({ abbr: 'BOS', value: 2.5, gp: 2 });
  });
  test('wings combine per skater: BOS gives up the most to wingers, NJD and NYR tie behind', () => {
    const t = boardTables(defense, { metric: 'sog', group: 'cwd' });
    // One LW and one RW a side, so a winger's figure is the two positions' mean: BOS (3 + 2) / 2.
    expect(t.W.rows.map((r) => [r.abbr, r.value, r.rank])).toEqual([['BOS', 2.5, 1], ['NJD', 2, 2], ['NYR', 2, 2]]);
    expect(boardTables(defense, { metric: 'sog', group: 'fd' }).F.rows[0]).toMatchObject({ abbr: 'NJD', value: 2.556 });
  });
  test('the figure is per skater: two wingers sharing the shots do not double the read', () => {
    // NJD faces two LWs with 2 shots each in one game, then one LW with 4: 4 a game either night, 2.67 per skater.
    const two = [
      ...side('2026-10-01', 1, 'NYR', 'NJD', 'A', { LW: [2, 0] }), row('2026-10-01', 1, 'NYR', 'NJD', 'A', 'LW', 2, 0),
      ...side('2026-10-03', 2, 'BOS', 'NJD', 'A', { LW: [4, 0] }),
    ];
    const d = defenseByPosition(two);
    expect(d.teams.NJD.ALL.LW).toMatchObject({ gp: 2, sog: 4, skaters: 1.5 });
    expect(d.teams.NJD.ALL.LW.per.sog).toBeCloseTo(2.667, 3);
    expect(boardTables(d, { metric: 'sog' }).LW.rows[0]).toMatchObject({ abbr: 'NJD', value: 2.667, gp: 2, base: 0 });
  });
  test('the season table: this season’s stored games alone, last season’s standing in until a team’s first game', () => {
    // Last season: NJD allowed its centres 2 shots and 0.2 goals a game over 20 games; this season 6 and 1 over 2 games.
    const prev = [];
    for (let i = 0; i < 20; i++) prev.push(row('2025-11-01', 100 + i, 'BOS', 'NJD', 'A', 'C', 2, i < 4 ? 1 : 0));
    const cur = [row('2026-10-01', 1, 'NYR', 'NJD', 'A', 'C', 6, 1), row('2026-10-03', 2, 'BOS', 'NJD', 'A', 'C', 6, 1)];
    const b = seasonDefense([...prev, ...cur], '2026-10-05');
    const c = b.teams.NJD.ALL.C;
    // This season's two games alone: no blend with last season's 2 a game.
    expect(c).toMatchObject({ gp: 2, base: 0, skaters: 1, sog: 6, g: 1 });
    expect(c.per.sog).toBe(6);
    expect(c.per.g).toBe(1);
    expect(c.held).toBeUndefined();
    expect(b.season).toBe(2026);
    // The shooters were away, so NJD defended at home only: no away table this season, and last season's was away too.
    expect(b.teams.NJD.A.C).toBeUndefined();
    expect(b.teams.NJD.H.C.gp).toBe(2);
    expect(b.teams.NYR).toBeUndefined();
    expect(boardTables(b, { metric: 'sog' }).C.rows[0]).toMatchObject({ abbr: 'NJD', gp: 2, base: 0, value: 6, rank: 1 });
    // The same rows a season on (nothing of 2027-28 stored yet): two games last season are under the 10-game base, so nothing stands in.
    const none = seasonDefense([...prev, ...cur], '2027-10-05');
    expect(none.teams.NJD.ALL.C).toBeUndefined();
    expect(none.season).toBe(2027);
    // Nothing this season yet and a 20-game last season: last season's cell, gp 0, base 20; under 10 games it stands in for nothing.
    const early = seasonDefense(prev, '2026-10-05');
    expect(early.teams.NJD.ALL.C).toMatchObject({ gp: 0, base: 20, held: true });
    expect(early.teams.NJD.ALL.C.per.sog).toBe(2);
    expect(boardTables(early, { metric: 'sog' }).C.rows[0]).toMatchObject({ abbr: 'NJD', gp: 0, base: 20, value: 2 });
    expect(seasonDefense(prev.slice(0, 5), '2026-10-05').teams.NJD.ALL.C).toBeUndefined();
    // defenseByPosition with a season counts that season's rows alone; without one, every row.
    expect(defenseByPosition([...prev, ...cur], { season: 2026 }).teams.NJD.ALL.C.gp).toBe(2);
    expect(defenseByPosition([...prev, ...cur], { season: 2025 }).teams.NJD.ALL.C.gp).toBe(20);
    expect(defenseByPosition([...prev, ...cur]).teams.NJD.ALL.C.gp).toBe(22);
  });
  test('the venue is where the defender played; a team with no game there is left out', () => {
    const home = boardTables(defense, { metric: 'g', venue: 'H' });
    expect(home.C.rows.map((r) => r.abbr)).toEqual(['NJD', 'BOS']); // NYR never defended at home
    expect(home.C.rows[0]).toMatchObject({ gp: 2, value: 1 });
  });
  test('the shooters at a softest spot come from the side\'s lineup, the best for the metric first, grouped the way the tables are', () => {
    const side = { team: 'BUF', skaters: [
      { id: 1, name: 'Tage Thompson', pos: 'C', line: 1, lamS: 3.9 }, { id: 2, name: 'Jack Quinn', pos: 'RW', line: 1 }, { id: 3, name: 'Josh Norris', pos: 'C', line: 2, lamS: 2.1 },
      { id: 4, name: 'Zach Benson', pos: 'LW', line: 2 }, { id: 5, name: 'Rasmus Dahlin', pos: 'D', line: 1 }, { id: 6, name: 'Peyton Krebs', pos: 'C', line: null, lamS: 1 },
    ] };
    expect(shootersAt(side, 'C').map((p) => p.name)).toEqual(['Tage Thompson', 'Josh Norris', 'Peyton Krebs']);
    // A third-line centre who shoots more than the second-line one lists ahead of him; without a run the stored rate orders them, then the line.
    const byRate = { skaters: [{ id: 1, name: 'A', pos: 'C', line: 2, sog: 1.8, gp: 20 }, { id: 2, name: 'B', pos: 'C', line: 3, sog: 2.6, gp: 20 }, { id: 3, name: 'C', pos: 'C', line: 1, sog: 2.6, gp: 20 }, { id: 4, name: 'D', pos: 'C', line: 4 }] };
    expect(shootersAt(byRate, 'C').map((p) => p.name)).toEqual(['C', 'B', 'A', 'D']);
    expect(figureFor(byRate.skaters[1])).toEqual({ value: 2.6, source: 'rate' });
    expect(figureFor({ lamS: 3.1, sog: 2 , gp: 9 })).toEqual({ value: 3.1, source: 'run' });
    expect(figureFor({ lamG: 0.4, g: 0.2, gp: 9 }, 'g')).toEqual({ value: 0.4, source: 'run' });
    expect(figureFor({ sog: 2, gp: 0 })).toBeNull();
    // Within a line the run's λ for the metric orders the names: shots under 'sog', goals under 'g'.
    const tied = { skaters: [{ id: 1, name: 'A', pos: 'RW', line: 1, lamS: 2, lamG: 0.5 }, { id: 2, name: 'B', pos: 'RW', line: 1, lamS: 3, lamG: 0.3 }] };
    expect(shootersAt(tied, 'RW', 'pos', 'sog').map((p) => p.name)).toEqual(['B', 'A']);
    expect(shootersAt(tied, 'RW', 'pos', 'g').map((p) => p.name)).toEqual(['A', 'B']);
    expect(shootersAt(side, 'W', 'cwd').map((p) => p.name)).toEqual(['Jack Quinn', 'Zach Benson']);
    expect(shootersAt(side, 'F', 'fd').map((p) => p.name)).toEqual(['Tage Thompson', 'Josh Norris', 'Peyton Krebs', 'Jack Quinn', 'Zach Benson']);
    expect(shootersAt(side, 'D', 'fd').map((p) => p.id)).toEqual([5]);
    expect(shootersAt(null, 'C')).toEqual([]);
    expect(groupKeyFor('RW', 'cwd')).toBe('W');
    expect(groupKeyFor('D', 'fd')).toBe('D');
    expect(groupKeyFor('G')).toBeNull();
  });
  test('overview rows rank each column on its own, MoneyPuck figures included', () => {
    const o = overviewRows(defense, { NJD: { xga60: 3.1, pace60: 120 }, BOS: { xga60: 2.4, pace60: 110 } });
    const njd = o.find((r) => r.abbr === 'NJD');
    expect(njd).toMatchObject({ gp: 3, sog: 9.67, g: 1.67, xga60: 3.1, hdsa60: null });
    expect(njd.rank).toMatchObject({ sog: 2, g: 1, xga60: 1, pace60: 1 }); // BOS allows 10 shots a game, NJD 9.67
    expect(njd.rank.hdsa60).toBeUndefined();
    expect(o.find((r) => r.abbr === 'NYR').rank.xga60).toBeUndefined();
  });
  test("tonight's reads come off the defender's venue table, softest first", () => {
    const tables = { ALL: boardTables(defense), H: boardTables(defense, { venue: 'H' }), A: boardTables(defense, { venue: 'A' }) };
    const all = matchupReads([{ id: 9, away: 'BOS', home: 'NJD' }], tables);
    expect(all[0].cells.C).toMatchObject({ abbr: 'NJD', value: 3.667, n: 3 }); // every game NJD defended
    const reads = matchupReads([{ id: 9, away: 'BOS', home: 'NJD' }], tables, { venueMatched: true });
    expect(reads[0]).toMatchObject({ team: 'BOS', opp: 'NJD', venue: 'A', best: { key: 'C', rank: 1 } });
    expect(reads[0].cells.C).toMatchObject({ abbr: 'NJD', value: 5, rank: 1, n: 2 });
    expect(reads[1]).toMatchObject({ team: 'NJD', opp: 'BOS', venue: 'H' });
    expect(reads[1].cells.C).toMatchObject({ abbr: 'BOS', value: 3 }); // BOS away: the one game at NJD
  });
  test('the listed shooters graded against the stored box score: 3+ SOG under shots, 1+ goal under goals, DNP without a row', () => {
    const list = [{ id: 1, name: 'Cutter Gauthier', pos: 'LW', line: 1 }, { id: 2, name: 'Ross Johnston', pos: 'LW', line: 4 }, { id: 3, name: 'Frank Vatrano', pos: 'LW', line: 2 }];
    const result = { score: { away: 3, home: 2 }, skaters: { 1: { sog: 5, g: 1 }, 2: { sog: 2, g: 0 } } };
    expect(resultsAt(list, null, 'sog')).toBeNull();
    const shots = resultsAt(list, result, 'sog');
    expect(shots.rows.map((r) => [r.got, r.hit])).toEqual([[5, true], [2, false], [null, null]]);
    expect(shots).toMatchObject({ hits: 1, graded: 2, floor: 3, stat: 'sog' });
    const goals = resultsAt(list, result, 'g');
    expect(goals.rows.map((r) => [r.got, r.hit])).toEqual([[1, true], [0, false], [null, null]]);
    expect(goals).toMatchObject({ hits: 1, graded: 2, floor: 1 });
    expect(resultsAt([], result, 'sog')).toMatchObject({ rows: [], hits: 0, graded: 0 });
  });
});
