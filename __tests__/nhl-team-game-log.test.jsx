import { describe, expect, test } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';
import TeamGameLog, { slotMatches } from '@/components/nhl/TeamGameLog';
import { DEF_SLOTS, gameLogAgainst } from '@/lib/nhl-data/defense';

// One skater per line slot (LW1 … RW4, D1 … D3) against TOR, plus a defenceman logged with no line (a box score).
const row = (gameId, playerId, pos, line) => ({ date: '2026-11-20', gameId, playerId, name: `P${playerId}`, team: 'BUF', opp: 'TOR', venue: 'A', pos, line, toi: 15, g: 0, a: 0, sog: 2, hits: 0, blk: 0, icf: 3, iff: 2, isf: 2, iscf: 1, ihdcf: 0, result: 'W' });
const rows = [
  ...DEF_SLOTS.map((s, i) => row(1, 100 + i, s.slice(0, -1), Number(s.slice(-1)))),
  row(1, 200, 'D', null),
];
const log = gameLogAgainst(rows, 'TOR');
const slotsOf = (slot) => log.filter((r) => slotMatches(r, slot)).map((r) => r.slot).sort();

describe('team game log: the Slot filter', () => {
  test('every line slot lists its own skater, the two-character ones (C1-C4, D1-D3) included', () => {
    for (const s of DEF_SLOTS) expect(slotsOf(s)).toEqual([s]);
  });
  test('a position lists every slot at it; box lists the rows without a line; no filter lists all', () => {
    expect(slotsOf('C')).toEqual(['C1', 'C2', 'C3', 'C4']);
    expect(slotsOf('D')).toEqual([null, 'D1', 'D2', 'D3'].sort());
    expect(slotsOf('box')).toEqual([null]);
    expect(slotsOf('')).toHaveLength(DEF_SLOTS.length + 1);
  });
  test('the heading names a line slot as itself and a position in the plural', () => {
    const title = (slot) => renderToStaticMarkup(<TeamGameLog abbr="TOR" initial={{ slot }} />).match(/<h4>(.*?)<\/h4>/)[1];
    expect(title('C1')).toBe('C1 vs TOR');
    expect(title('D3')).toBe('D3 vs TOR');
    expect(title('LW2')).toBe('LW2 vs TOR');
    expect(title('C')).toBe('Cs vs TOR');
    expect(title('box')).toBe('Box-score positions vs TOR');
  });
});

describe('team game log: shots by period', () => {
  test('each row carries his shots in the three periods, null when the game was stored without them', () => {
    const got = gameLogAgainst([{ ...row(2, 1, 'LW', 1), sp1: 0, sp2: 1, sp3: 1 }, row(1, 1, 'LW', 1)], 'TOR');
    expect(got.map((r) => [r.sp1, r.sp2, r.sp3])).toEqual([[0, 1, 1], [null, null, null]]);
  });
});
