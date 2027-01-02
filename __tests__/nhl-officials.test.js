/** @jest-environment node */
import { describe, expect, test, jest, beforeEach } from '@jest/globals';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import seed from '../lib/nhl-data/seed/officials-2026.json';
import { ppBook, ppMark, refereesRead, refFactor, refereesOf, officialsRow, PP_MARK } from '../lib/nhl-data/officials-pure';
import { PpMark, Referees } from '../components/nhl/flags';

const mockStore = {}; const mockRails = {}; let mockDays = {};
jest.mock('../lib/nhl-store', () => ({ readJson: async (p) => mockStore[p] ?? null, writeJson: async (p, v) => { mockStore[p] = v; } }));
jest.mock('../lib/nhl-data/api', () => ({ isFinal: (s) => s === 'OFF' || s === 'FINAL', fetchSchedule: async (d) => mockDays[d] || [], fetchRightRail: async (id) => { if (mockRails[id] === 'down') throw new Error('down'); return mockRails[id] || null; } }));
const { refreshOfficials, refreshReferees, loadOfficials, officialsPath, refereesPath } = require('../lib/nhl-data/officials');

const rail = (a, h, refs) => ({ gameInfo: { referees: refs.map((n) => ({ fullName: { default: n } })) }, teamGameStats: [{ category: 'powerPlay', awayValue: a, homeValue: h }] });
beforeEach(() => { for (const o of [mockStore, mockRails]) for (const k of Object.keys(o)) delete o[k]; mockDays = {}; });

describe('the PP mark', () => {
  test('the season’s games, each read from the games before it: marked teams get 4+ more often than the rest', () => {
    const dates = [...new Set(Object.values(seed.games).map((g) => g[0]))].sort();
    let marked = 0; let hit = 0; let all = 0; let allHit = 0;
    for (const d of dates.filter((x) => x >= '2026-10-20')) {
      const book = ppBook(seed.games, d);
      for (const [, a, h, pa, ph, refs] of Object.values(seed.games).filter((g) => g[0] === d)) {
        for (const [t, o, n] of [[a, h, pa], [h, a, ph]]) {
          const m = ppMark(book, t, o, refs); if (!m) continue;
          all += 1; allHit += n >= 4 ? 1 : 0;
          if (m.strong) { marked += 1; hit += n >= 4 ? 1 : 0; }
        }
      }
    }
    expect(allHit / all).toBeCloseTo(0.3, 1);
    expect(hit / marked).toBeGreaterThan(0.37);
    if (process.env.PP_OUT) require('node:fs').writeFileSync(process.env.PP_OUT, `${marked} of ${all} marked, ${(100 * hit) / marked}% got 4+ against ${(100 * allHit) / all}%`);
  });
  test('a game never reads itself or a later one', () => {
    const before = Object.fromEntries(Object.entries(seed.games).filter(([, g]) => g[0] < '2026-12-01'));
    expect(ppBook(seed.games, '2026-12-01')).toEqual(ppBook(before, '2026-12-01'));
  });
  test('no referees or too few games: no mark; the referees move it', () => {
    const book = ppBook(seed.games, '2027-01-02');
    expect(ppMark(book, 'FLA', 'MTL', [])).toBeNull(); expect(ppMark(book, 'FLA', 'XXX', ['Jake Brenk'])).toBeNull();
    expect(refFactor(book, 'Jake Brenk')).toBeGreaterThan(1); expect(refFactor(book, 'Wes McCauley')).toBeLessThan(1); expect(refFactor(book, 'Nobody')).toBe(1);
    const many = ppMark(book, 'FLA', 'MTL', ['Jake Brenk', 'Chris Schlenker']); const few = ppMark(book, 'FLA', 'MTL', ['Wes McCauley', 'Jordan Samuels Thomas']);
    expect(many.expected).toBeGreaterThan(few.expected); expect(many.strong).toBe(many.expected >= PP_MARK);
    expect(few.strong).toBe(false); expect(many.title).toContain('Jake Brenk (3.4 a team over 36 games)');
  });
  test('the badge: only on a strong team', () => {
    expect(renderToStaticMarkup(React.createElement(PpMark, { mark: { strong: true, title: 'why' } }))).toBe('<i class="nhlx-rk-slot is-soft nhlx-b2b" title="why" aria-label="why">PP</i>');
    for (const mark of [null, undefined, { strong: false }]) expect(renderToStaticMarkup(React.createElement(PpMark, { mark }))).toBe('');
  });
});

describe('the referees under the head', () => {
  const draw = (p) => renderToStaticMarkup(React.createElement(Referees, p));
  test('the rate of each, coloured at the ends; said when not named, silent on a played game', () => {
    const refs = refereesRead(ppBook(seed.games, '2027-01-02'), ['Wes McCauley', 'Jake Brenk', 'Mike Sullivan', 'New Ref']);
    expect(refs.map((r) => [r.rate, r.word])).toEqual([[2.3, 'calls few'], [3.4, 'calls a lot'], [2.8, null], [null, null]]);
    const html = draw({ refs });
    expect(html).toContain('<b class="nhlx-edge is-tough">2.3 PP, calls few</b>'); expect(html).toContain('<b class="nhlx-edge is-soft">3.4 PP, calls a lot</b>'); expect(html).toContain('New Ref</span>');
    expect(refereesRead(null, undefined)).toEqual([]);
    expect(draw({ refs: [] })).toContain('Refs not named yet'); expect(draw({ refs: [], final: true })).toBe(''); expect(draw({})).toBe('');
  });
});

describe('the pulls', () => {
  test('the right rail: the referees and the count; no line, no row', () => {
    expect(refereesOf({ gameInfo: {} })).toEqual([]);
    expect(officialsRow({ date: '2027-01-02', away: 'MTL', home: 'FLA' }, rail('1/3', '0/5', ['A B', 'C D']))).toEqual(['2027-01-02', 'MTL', 'FLA', 3, 5, ['A B', 'C D']]);
    expect(officialsRow({ date: '2027-01-02', away: 'MTL', home: 'FLA' }, { gameInfo: {} })).toBeNull();
  });
  test('finished games are added once, over the seed; a failed one waits for the next run', async () => {
    mockDays = { '2027-01-02': [{ id: 9001, date: '2027-01-02', away: 'MTL', home: 'FLA', state: 'OFF' }, { id: 9002, date: '2027-01-02', away: 'EDM', home: 'DET', state: 'OFF' }, { id: 9003, date: '2027-01-02', away: 'A', home: 'B', state: 'LIVE' }] };
    mockRails[9001] = rail('1/3', '0/5', ['A B']); mockRails[9002] = 'down';
    expect(await refreshOfficials('2027-01-03')).toEqual({ missing: 2, stored: 1 });
    mockRails[9002] = rail('0/1', '0/2', ['A B']);
    expect(await refreshOfficials('2027-01-03')).toEqual({ missing: 1, stored: 1 });
    expect(Object.keys(mockStore[officialsPath(2026)].games)).toEqual(['9001', '9002']);
    const all = await loadOfficials(2026);
    expect(Object.keys(all)).toHaveLength(Object.keys(seed.games).length + 2); expect(await loadOfficials(2026)).toBe(all);
  });
  test('tonight’s referees: nothing written until named, then kept and not asked again', async () => {
    const games = [{ id: 1 }, { id: 2 }]; mockRails[1] = { gameInfo: {} };
    expect(await refreshReferees('2027-01-02', games)).toEqual({ games: 2, named: 0 }); expect(mockStore[refereesPath('2027-01-02')]).toBeUndefined();
    mockRails[1] = rail('0/0', '0/0', ['A B', 'C D']);
    expect(await refreshReferees('2027-01-02', games)).toEqual({ games: 2, named: 1 });
    mockRails[1] = 'down'; mockRails[2] = rail('0/0', '0/0', ['E F']);
    expect(await refreshReferees('2027-01-02', games)).toEqual({ games: 2, named: 2 });
    expect(mockStore[refereesPath('2027-01-02')].games).toEqual({ 1: ['A B', 'C D'], 2: ['E F'] });
  });
});
