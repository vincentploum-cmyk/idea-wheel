import { describe, expect, test } from '@jest/globals';
import { lineChipTone, exportStamp, boardRanked, withRowIds, statedTitle, headlineField, allIdeasOf, sortSaveLines, signedEdge } from '../components/nhl/model-ui';
import { withBoardRows } from '../lib/nhl-data/board-reads';
import { boardPlays } from '../components/nhl/model-core';
import { fixLabel, autoLoadRequest } from '../components/nhl/AutomationPanel';
import { csvDownloadOf } from '../components/nhl/Scorecard';

describe('the Model tab’s display helpers', () => {
  test('the role chip is red only when the model moved the skater down', () => {
    const grey = { background: 'rgba(0,0,0,0.05)', color: '#4b4a5c' };
    // A second-pair defenseman at 20 minutes: posted pair 2, the forwards' TOI ladder says 1, the model sees no move.
    expect(lineChipTone({ pos: 'D', todayLine: 2, impliedLine: 1, lineBoost: 0 })).toEqual(grey);
    expect(lineChipTone({ pos: 'C', todayLine: 3, impliedLine: 2, lineBoost: 0 })).toEqual(grey);
    expect(lineChipTone({ lineBoost: -0.05 })).toEqual({ background: '#fee2e2', color: '#dc2626' });
    expect(lineChipTone({ lineBoost: 0.04 })).toEqual({ background: '#dcfce7', color: '#15803d' });
    expect(lineChipTone({})).toEqual(grey);
  });

  test('an export is stamped with the Eastern day, not the UTC one', () => {
    expect(exportStamp(new Date('2026-12-01T00:30:00Z'))).toBe('2026-11-30');   // 7:30 PM EST
    expect(exportStamp(new Date('2026-12-01T02:30:00Z'))).toBe('2026-11-30');
    expect(exportStamp(new Date('2026-11-30T17:00:00Z'))).toBe('2026-11-30');
    expect(exportStamp(new Date('2026-07-01T03:30:00Z'))).toBe('2026-06-30');   // EDT
  });

  test('the Top boards rank only the skaters the board read once its read is printed', () => {
    const base = { venue: 'vs TOR', game: 'TOR @ EDM', gateOpen: true, signalScore: 70, attackScore: 70 };
    const rows = [
      { ...base, team: 'EDM', name: 'Connor McDavid', lambdaS: 3.6, lambdaG: 0.5, p2s: 0.8, p3s: 0.7, p4s: 0.5, p5s: 0.3, p1g: 0.4, p2g: 0.1 },
      { ...base, team: 'EDM', name: 'Not Dressed', lambdaS: 3.4, lambdaG: 0.5, p2s: 0.8, p3s: 0.66, p4s: 0.42, p5s: 0.25, p1g: 0.39, p2g: 0.09 },
    ];
    const reads = { 'EDM|connor mcdavid': { lamS: 3.1, lamG: 0.36, p2: 0.7, p3: 0.58, p4: 0.38, p5: 0.2, p1g: 0.3, p2g: 0.05 } };
    const shown = withBoardRows(rows, reads);
    expect(shown.map((r) => r.board === null)).toEqual([false, true]);
    expect(boardRanked(shown).map((r) => r.name)).toEqual(['Connor McDavid']);
    // Fed the rows as shown, the unread skater's stated 4+ (42%) outranks the read one's calibrated 38%.
    const names = (list) => list.map((r) => r.name);
    expect(names(boardPlays(shown, 5).shots)[0]).toBe('Not Dressed');
    expect(names(boardPlays(boardRanked(shown), 5).shots)).not.toContain('Not Dressed');
    // No overlay: every row is ranked, as before.
    expect(boardRanked(rows)).toHaveLength(2);
    expect(boardRanked(null)).toBeNull();
  });

  test('two skaters of one name on one team get their own row ids', () => {
    const rows = [{ name: 'Elias Pettersson', venue: 'vs CGY', game: 'CGY @ VAN', pos: 'C' }, { name: 'Quinn Hughes', venue: 'vs CGY', game: 'CGY @ VAN' }, { name: 'Elias Pettersson', venue: 'vs CGY', game: 'CGY @ VAN', pos: 'D' }];
    expect(withRowIds(rows).map((r) => r.rowId)).toEqual(['Elias Pettersson-vs CGY-CGY @ VAN', 'Quinn Hughes-vs CGY-CGY @ VAN', 'Elias Pettersson-vs CGY-CGY @ VAN#2']);
    expect(withRowIds(rows)[2].pos).toBe('D');
    expect(withRowIds(null)).toEqual([]);
  });

  test('a Top 5 Shots hover compares the run’s 4+ with the 4+ printed, not with the 3+', () => {
    expect(headlineField('shots')).toBe('p4s');
    expect(headlineField('goals2')).toBe('p2g');
    expect(headlineField('goals')).toBe('p1g');
    // The run's 4+ is the one printed: it said the same (the old text compared it with max(4+, 3+) = 62% and said it differed).
    expect(statedTitle({ p4s: 0.41, p3s: 0.62, run: { p4s: 0.41, p3s: 0.7 } }, headlineField('shots'))).toBe('As Best bets prints it; the run said the same.');
    // The run's 4+ equals the board's 3+ by chance: it still differs from the 4+ printed.
    expect(statedTitle({ p4s: 0.41, p3s: 0.62, run: { p4s: 0.62 } }, headlineField('shots'))).toBe('The run as stated: 62%. Shown as Best bets prints it.');
    expect(statedTitle({ p4s: 0.41 }, 'p4s')).toBeUndefined();
  });

  test('“All Ideas” counts the cards it shows', () => {
    const ideas = (n, p) => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}`, combinedProb: p + i / 1000 }));
    const all = allIdeasOf(ideas(20, 0.5), ideas(20, 0.3), ideas(4, 0.2));
    expect(all).toHaveLength(40);   // 44 ideas, 40 shown: the tab said 44
    expect(all[0].combinedProb).toBeCloseTo(0.519);
    expect(allIdeasOf(ideas(3, 0.5), [], ideas(2, 0.2))).toHaveLength(5);
  });

  test('a goalie’s save lines sort on the edge they carry and a positive edge prints its plus', () => {
    const lines = [{ line: 24.5, prob: 0.7, edge: 3.7 }, { line: 26.5, prob: 0.55, edge: 1.7 }, { line: 22.5, prob: 0.82, edge: 5.7 }];
    expect(sortSaveLines(lines).map((l) => l.line)).toEqual([22.5, 24.5, 26.5]);
    expect(signedEdge(3.7)).toBe('+3.7');
    expect(signedEdge(-1.2)).toBe('-1.2');
    expect(signedEdge(0)).toBe('0');
  });
});

describe('Best bets’ data panel', () => {
  test('each stored-data row’s button names its own job', () => {
    expect(fixLabel('shotpropz')).toBe('Pull the boards');
    expect(fixLabel('moneypuck')).toBe('Load game logs');
    expect(fixLabel('rosters')).toBe('Update now');
    expect(fixLabel('media')).toBe('Copy missing');
  });

  test('a past slate is run without being saved; today’s is saved, and a saved run of the same inputs is replayed', () => {
    const slots = (d) => ({ season: { receivedAt: `${d}T14:17:00Z` }, l5: { receivedAt: `${d}T14:17:01Z` }, lineups: { fetchedAt: `${d}T23:00:00Z` }, boxScores: null });
    const files = { season: {}, l5: {} };
    const past = autoLoadRequest({ date: '2026-11-29', today: '2026-11-30', slots: slots('2026-11-29') }, [], files);
    expect(past).toMatchObject({ run: true, runId: null, meta: { source: 'auto', noSave: true } });
    const today = autoLoadRequest({ date: '2026-11-30', today: '2026-11-30', slots: slots('2026-11-30') }, [], files);
    expect(today.run).toBe(true);
    expect(today.meta).toEqual({ autoKey: '2026-11-30|2026-11-30T14:17:00Z|2026-11-30T14:17:01Z|2026-11-30T23:00:00Z|', source: 'auto' });
    expect(autoLoadRequest({ date: '2026-11-30', today: '2026-11-30', slots: slots('2026-11-30') }, [{ id: 'r1', autoKey: today.meta.autoKey }], files).runId).toBe('r1');
    expect(autoLoadRequest({ date: '2026-11-30', today: '2026-11-30', slots: slots('2026-11-30') }, [], files, { runIfReady: false }).run).toBe(false);
    expect(autoLoadRequest({ date: '2026-11-30', today: '2026-11-30', slots: slots('2026-11-30') }, [], { season: {} })).toMatchObject({ ready: false, run: false });
  });
});

describe('the scorecard’s CSV export', () => {
  test('a failed answer throws what the route said instead of saving an empty file', () => {
    expect(() => csvDownloadOf({ ok: false, status: 500 }, { error: 'scorecard_failed', detail: 'boom' })).toThrow('boom');
    expect(() => csvDownloadOf({ ok: false, status: 401 }, { error: 'unauthorized' })).toThrow('unauthorized');
    expect(() => csvDownloadOf({ ok: false, status: 504 }, null)).toThrow('Request failed (504)');
    expect(() => csvDownloadOf({ ok: true, status: 200 }, { from: '2026-10-07', to: '2026-11-29', rows: [] })).toThrow('No graded rows');
    expect(csvDownloadOf({ ok: true, status: 200 }, { from: '2026-10-07', to: '2026-11-29', rows: [{ name: 'A, B', sog: 3 }] })).toEqual({ name: 'nhl_scorecard_2026-10-07_2026-11-29.csv', csv: 'name,sog\n"A, B",3' });
  });
});
