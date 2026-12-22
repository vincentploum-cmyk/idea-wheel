import { describe, expect, test } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';
import { PriceGapsView, verdictText, patternText, betText } from '@/components/nhl/PriceGaps';
import { gapReport } from '@/lib/nhl-data/price-gap-grade';

const health = { lastOk: '2026-12-26T17:00:00Z', lastTry: '2026-12-26T17:00:00Z', pulls: 1, books: { FanDuel: 1 }, asked: 17, unmatched: [], error: null };
const page = (over = {}) => renderToStaticMarkup(<PriceGapsView data={{ date: '2026-12-26', from: '2026-12-26', tonight: { logged: true, games: 3, toStart: 3, gaps: [], others: [] }, report: gapReport([]), health, ...over }} />);
const gap = { id: 'x', player: 'Sidney Crosby', team: 'PIT', opp: 'BUF', start: '2026-12-27T00:00:00Z', market: 'goal', line: 0.5, side: 'over', book: 'FanDuel', price: 400, band: 'outlier', kind: 'one', n: 4, fair: null, fairPrice: null, ev: null, over: 0.2, at: health.lastOk, now: null, still: false, looked: false, held: null, status: 'in the lineup', pattern: 0.2, filled: false };

describe('the price-gaps page', () => {
  test('"No gaps right now" only when a pull came in; without one it says so', () => {
    expect(page()).toContain('No gaps right now');
    expect(page({ health: null, tonight: { logged: false, games: 3, toStart: 3, gaps: [], others: [] } })).not.toContain('No gaps right now');
    const failed = page({ health: { ...health, lastOk: null, error: 'PropFinder 429', errorAt: health.lastTry }, tonight: { logged: false, games: 3, toStart: 3, gaps: [], others: [] } });
    expect(failed).toContain('The last pull failed');
    expect(failed).not.toContain('No gaps right now');
  });
  test('a one-sided goal price shows no fair price and no value', () => {
    const html = page({ tonight: { logged: true, games: 1, toStart: 1, gaps: [gap], others: [] } });
    expect(html).toContain('price outlier, fair chance unknown');
    expect(html).not.toMatch(/fair \+|<small>value/);
  });
  test('the verdicts: locked shows the counts, promising stands beside the real return, nothing says "profitable"', () => {
    const v = { state: 'promising', flags: 120, nights: 15, closeEv: 0.02, ci: [0.01, 0.03], held: 0.6 };
    const all = ['promising', 'none', 'unproven', 'locked'].map((state) => { const t = verdictText({ ...v, state, needFlags: 100, needNights: 14 }, { ret: -0.031 }); return `${t.head} ${t.sub}`; });
    expect(all[0]).toMatch(/−3\.1%|-3\.1%/);
    expect(all[3]).toContain('120 of 100 gaps, 15 of 14 nights');
    expect(all.join(' ')).not.toMatch(/profitab|beats? the books/i);
    expect(patternText({ state: 'nothing' })).toMatch(/^No/);
    expect([betText({ market: 'sog', side: 'under', line: 2.5 }), betText({ market: 'goal', side: 'over', line: 0.5 })]).toEqual(['Under 2.5 shots', 'To score']);
  });
});
