import { describe, expect, test } from '@jest/globals';
import { usualSides, sidesFromRows } from '../lib/nhl-data/positions';

// Vincent, 2027-01-01: "Forsberg is never an rw1". NHL.com's Nashville lines that day: Stamkos -- O'Reilly -- Forsberg.
const line = (l, r, n = 1) => ({ l: { name: 'L', id: l, pos: 'LW', line: n }, c: { name: 'C', id: 9, pos: 'C', line: n }, r: { name: 'R', id: r, pos: 'RW', line: n } });
const at = (x) => [x.players.l.pos, x.players.r.pos];
const played = (o) => new Map(Object.entries(o).map(([id, [LW, RW]]) => [Number(id), { LW, RW }]));

describe('a side a winger never plays', () => {
  test('Forsberg (39-0 LW) goes back left, Stamkos (38-1) takes the right', () => {
    const x = usualSides(line(1, 2), played({ 1: [38, 1], 2: [39, 0] }));
    expect(at(x)).toEqual(['RW', 'LW']);
    expect(x.sides).toEqual([['R', 'L']]);
  });
  test('two who have never played the other side, few games, or a side he has played: as listed', () => {
    for (const p of [{ 1: [38, 0], 2: [39, 0] }, { 1: [3, 3], 2: [14, 0] }, { 1: [30, 5], 2: [35, 1] }, {}]) expect(at(usualSides(line(1, 2), played(p)))).toEqual(['LW', 'RW']);
  });
  test('a writer who has the pair as listed keeps it', () => {
    expect(at(usualSides(line(1, 2), played({ 1: [38, 1], 2: [39, 0] }), () => true))).toEqual(['LW', 'RW']);
  });
  test('the sides come off the lineup slots before the date', () => {
    const fields = ['date', 'playerId', 'pos', 'posSrc'];
    const rows = [['2026-12-01', 1, 'LW', 'lineup'], ['2026-12-02', 1, 'RW', 'lineup'], ['2026-12-03', 1, 'RW', 'box'], ['2027-01-01', 1, 'RW', 'lineup'], ['2026-12-02', 2, 'D', 'lineup']];
    expect([...sidesFromRows({ fields, rows }, '2027-01-01')]).toEqual([[1, { LW: 1, RW: 1 }]]);
  });
});
