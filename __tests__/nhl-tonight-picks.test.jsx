import { describe, expect, test } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';
import { allowedRanks, caseFor, tonightPicks } from '../lib/nhl-data/tonight-picks-pure';
import { scoreOf } from '../lib/nhl-data/tonight-score';
import { TonightPicks } from '../components/nhl/PicksPanel';

const day = (n) => `2026-11-${String(n).padStart(2, '0')}`;
// Twelve games each against three opponents: SOF allows 6 shots and 6 chances to a center, MID 4, TUF 2.
const rows = [];
let gid = 1;
for (let n = 1; n <= 12; n += 1) {
  for (const [opp, v] of [['SOF', 6], ['MID', 4], ['TUF', 2]]) rows.push({ playerId: 100 + n, pos: 'C', opp, date: day(n), gameId: gid++, sog: v, iscf: v, g: 0 });
}
// The skater: ten games, 3+ shots and a goal in each of the four against SOF.
const mine = Array.from({ length: 10 }, (_, i) => ({ playerId: 1, pos: 'C', opp: i % 3 === 0 ? 'SOF' : 'TUF', date: day(13 + i), gameId: 900 + i, sog: i % 3 === 0 ? 4 : 1, iscf: 1, g: i % 3 === 0 ? 1 : 0 }));
const c = { id: 1, name: 'A Skater', team: 'AAA', opp: 'SOF', pos: 'C', line: 1, venue: 'H', p3: 0.6, lamS: 3, p1g: 0.4, lamG: 0.5, gameId: 7 };

describe('who to pick tonight', () => {
  test('ranks what each team allowed a position before the date, never the night itself', () => {
    const r = allowedRanks(rows);
    expect(r.read('SOF', 'C', day(13), 'sog')).toEqual({ rank: 1, value: 6, teams: 3, games: 10 });
    expect(r.read('TUF', 'C', day(13), 'iscf').rank).toBe(3);
    expect(r.read('SOF', 'C', day(8), 'sog')).toBeNull();     // seven games before it
    expect(r.read('SOF', 'D', day(13), 'sog')).toBeNull();
  });

  test('last ten, matchup and similar games ride beside the chance', () => {
    const k = caseFor(c, mine, allowedRanks(rows), day(23), 'shots');
    expect(k.form).toEqual({ hits: 4, games: 10, last: [4, 1, 1, 4, 1, 1, 4, 1, 1, 4] });
    expect(k.matchup.rank).toBe(1);
    expect(k.similar.games).toBe(10);                         // a three-team league: every opponent is within four places
    expect(caseFor(c, mine, allowedRanks(rows), day(14), 'goals').form).toEqual({ hits: 1, games: 1, last: [1] });
  });

  test('the order is the chance alone, five a list, whatever the form', () => {
    const cands = [0.3, 0.7, 0.5, 0.6, 0.4, 0.65].map((p3, i) => ({ ...c, id: 10 + i, p3, p1g: i === 0 ? null : p3 / 2 }));
    const t = tonightPicks(cands, { cur: { 10: mine }, curRows: rows, date: day(23) });
    expect(t.shots.map((x) => x.p3)).toEqual([0.7, 0.65, 0.6, 0.5, 0.4]);
    expect(t.goals).toHaveLength(5);
    expect(t.shots[0].case.form).toBeNull();
  });

  test('the score is the chance over the best of the season at that height, ten at most, in the chance’s order', () => {
    expect([scoreOf(0.73, 'p3'), scoreOf(0.35, 'p3'), scoreOf(0.46, 'p1g'), scoreOf(0.9, 'p4'), scoreOf(0, 'p5'), scoreOf(null, 'p3'), scoreOf(0.5, 'zz')]).toEqual([10, 5, 9, 10, 0, null, null]);
    const [x] = tonightPicks([{ ...c, p4: 0.4 }], { date: day(23) }).shots;
    expect(x.p5).toBeGreaterThan(0); expect(x.p5).toBeLessThanOrEqual(0.4);
    const html = renderToStaticMarkup(<TonightPicks tonight={{ goals: [], shots: [x] }} />);
    expect(html).toContain('<b>8</b><small>60%</small>'); expect(html).toContain('<b>7</b><small>40%</small>');
  });

  test('renders both lists, no price, and grades a final', () => {
    const t = tonightPicks([{ ...c, actual: { sog: 4, g: 0 }, book: { goal: { odds: 110 } } }], { cur: { 1: mine }, curRows: rows, date: day(23) });
    const html = renderToStaticMarkup(<TonightPicks tonight={t} />);
    expect(html).toContain('Who to pick tonight');
    expect(html).toContain('1st');
    expect(html).toContain('of 10');
    expect(html).not.toContain('+110');
    expect(html).toContain('is-hit');
    expect(html).toContain('is-miss');
    expect(renderToStaticMarkup(<TonightPicks tonight={null} />)).toBe('');
  });
});
