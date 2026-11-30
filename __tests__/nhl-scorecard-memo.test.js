import { describe, expect, test, jest, afterEach } from '@jest/globals';

// gradeRange keeps a range's graded rows for ten minutes; the ranges it holds are bounded.
jest.mock('../lib/nhl-store', () => ({
  ...jest.requireActual('../lib/nhl-store'),
  readJson: async () => null, writeJson: async () => {}, listNames: async () => [], listRuns: async () => [], getRun: async () => null, getRunResults: async () => null, runsRevision: () => 0,
}));
jest.mock('../lib/nhl-data/build', () => ({ loadRows: async () => [] }));

const { gradeRange, _memoSize } = require('../lib/nhl-data/scorecard');

describe('gradeRange’s memo', () => {
  afterEach(() => { jest.restoreAllMocks(); });
  test('an expired range is dropped, and never more than four are held', async () => {
    let now = Date.parse('2026-11-30T12:00:00Z');
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    for (let d = 1; d <= 10; d++) { await gradeRange({ from: '2026-11-01', to: `2026-11-${String(d).padStart(2, '0')}` }); now += 11 * 60 * 1000; }
    expect(_memoSize()).toBe(1);
    for (let d = 11; d <= 20; d++) await gradeRange({ from: '2026-11-01', to: `2026-11-${d}` });
    expect(_memoSize()).toBe(4);
    // A held range is still answered from the memo.
    const a = await gradeRange({ from: '2026-11-01', to: '2026-11-20' });
    expect(await gradeRange({ from: '2026-11-01', to: '2026-11-20' })).toBe(a);
  });
});
