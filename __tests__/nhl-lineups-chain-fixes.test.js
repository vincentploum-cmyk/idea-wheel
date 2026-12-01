import { describe, expect, test } from '@jest/globals';
import { lastAutoRun } from '../lib/nhl-data/autorun';
import { nextHop, HOP_MIN } from '../lib/nhl-data/lines-chain';
import { opposingGoalie } from '../lib/nhl-data/goalie-alert';
import { goalieBook } from '../lib/nhl-data/goalies-pure';

describe('the automatic run is compared with the newest automatic run of the date', () => {
  test('lines that change and come back (A, B, A) are not "unchanged": the newest run holds B', () => {
    const runs = [ // newest first, as listRuns answers
      { id: 'manual', slateDate: '2026-11-20' },
      // The Model tab's run carries an autoKey of its own shape (date|receivedAt…): it is no automatic run.
      { id: 'browser', slateDate: '2026-11-20', autoKey: '2026-11-20|2026-11-20T14:00:00Z|2026-11-20T14:00:00Z||' },
      { id: 'r2', slateDate: '2026-11-20', autoKey: 'auto:B' },
      { id: 'other', slateDate: '2026-11-19', autoKey: 'auto:A' },
      { id: 'r1', slateDate: '2026-11-20', autoKey: 'auto:A' },
    ];
    expect(lastAutoRun(runs, '2026-11-20')).toMatchObject({ id: 'r2', autoKey: 'auto:B' });
    expect(lastAutoRun(runs, '2026-11-19').id).toBe('other');
    expect(lastAutoRun(runs, '2026-11-21')).toBeNull();
    expect(lastAutoRun(null, '2026-11-20')).toBeNull();
  });
});

describe('the lineups chain when the NHL schedule cannot be read', () => {
  const now = Date.parse('2026-11-20T23:35:00Z');
  test('a retry hop, not the end of the day', () => {
    expect(nextHop(null, now, 150, {}, { settled: ['2026020345'], settleHop: true })).toEqual({
      hop: true, sleepSec: HOP_MIN * 60, hopsLeft: 149, settle: true, settled: ['2026020345'], why: 'the NHL schedule could not be read',
    });
    expect(nextHop(null, now, 0, {}, { settled: ['2026020345'] })).toMatchObject({ hop: false, reason: 'no hops left', settled: ['2026020345'] });
  });
  test('a date with no games still ends the chain', () => {
    expect(nextHop([], now, 150, {})).toMatchObject({ hop: false });
  });
});

describe("a goalie judged on last season's rows (his team has no game yet)", () => {
  const rows = [];
  const add = (team, id, name, n, sa, ga, month) => { for (let i = 0; i < n; i++) rows.push({ date: `${month}-${String(1 + i).padStart(2, '0')}`, gameId: `${team}-${month}-${i}`, playerId: id, name, team, opp: 'XXX', venue: 'H', toi: 60, sa, ga, sv: sa - ga, starter: 1, decision: 'W' }); };
  for (let t = 0; t < 12; t++) add(`T${String(t).padStart(2, '0')}`, 100 + t, `Starter ${String.fromCharCode(65 + t)}son`, 8, 30, 2, '2026-10');
  add('BUF', 500, 'Ukko-Pekka Luukkonen', 15, 30, 5, '2026-03');
  const book = goalieBook(rows, 2026, { through: '2026-10-20' });

  test('never cold, and the line says the figures are last season\'s', () => {
    expect(book.teams.BUF.held).toBe(true);
    const g = opposingGoalie({ book, rw: null, opp: 'BUF', date: '2026-10-20' });
    expect(g.name).toBe('Ukko-Pekka Luukkonen');
    expect(g.cold).toBe(false); expect(g.weak).toBe(false); expect(g.reasons).toEqual([]);
    expect(g.text).toMatch(/in 15 games last season/);
    expect(g.text).not.toMatch(/this season|not ranked/);
    // A team with games this season is judged as before.
    const t = opposingGoalie({ book, rw: null, opp: 'T03', date: '2026-10-20' });
    expect(t.text).toMatch(/this season/);
  });
});
