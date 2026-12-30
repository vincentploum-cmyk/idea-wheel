import { describe, expect, test } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';
import { allowedRanks, caseFor, tonightPicks } from '../lib/nhl-data/tonight-picks-pure';
import { seasonIcf } from '../lib/nhl-data/own-icf';
import { callOf } from '../lib/nhl-data/tonight-call';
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

  test('the word is read off the chance: Strong and Lean on 3+ and a goal, Ceiling on 5+, none below or at 4+', () => {
    expect([0.64, 0.63, 0.57, 0.56].map((p) => callOf(p, 'p3'))).toEqual(['Strong', 'Lean', 'Lean', null]);
    expect([0.48, 0.47, 0.38, 0.37].map((p) => callOf(p, 'p1g'))).toEqual(['Strong', 'Lean', 'Lean', null]);
    expect([callOf(0.29, 'p5'), callOf(0.28, 'p5'), callOf(0.9, 'p4'), callOf(null, 'p3')]).toEqual(['Ceiling', null, null, null]);
    const [x] = tonightPicks([{ ...c, p4: 0.4 }], { date: day(23) }).shots;
    expect(x.p5).toBeGreaterThan(0); expect(x.p5).toBeLessThanOrEqual(0.4);
    const html = renderToStaticMarkup(<TonightPicks tonight={{ goals: [], shots: [{ ...x, p5: 0.3 }] }} />);
    expect(html).toContain('<b>Lean</b><small>60%</small>'); expect(html).toContain('<span>40%</span>'); expect(html).toContain('<b>Ceiling</b><small>30%</small>');
  });

  test('his season ICF sits under the name, green over his line\'s 3+ shots bar, absent without one', () => {
    const at = (v) => seasonIcf({ year: 2026, windows: { 'season-2026': { v, n: 30 } } }, { pos: 'C', line: 1 });
    const draw = (icf) => renderToStaticMarkup(<TonightPicks tonight={{ goals: [], shots: [{ ...c, icf }] }} />);
    expect(draw(at(7))).toMatch(/nhlx-pk-icf is-over"[^>]*>7\.0 ICF</);
    expect(draw(at(5.5))).toMatch(/nhlx-pk-icf"[^>]*>5\.5 ICF</);
    expect(draw(seasonIcf({ year: 2026, windows: { 'season-2026': null } }, c))).not.toContain('ICF');
    expect(seasonIcf(null, c)).toBeNull();
    expect(draw(undefined)).not.toContain('ICF');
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
