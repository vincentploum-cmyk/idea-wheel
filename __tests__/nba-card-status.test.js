import { describe, expect, test } from '@jest/globals';

// The card's status line names where his status tonight comes from on the hover (`statusTitle`).
describe('the card\'s status hover', () => {
  const { statusTitle } = require('../components/nba/NbaPlayerCard');

  // RotoWire's lineups put a player out (`applyLineupOuts`, lib/picks/injuries.js): a "may not play" listing or a
  // confirmed five without a regular starter. The report's own listing, when there was one, rides beside it.
  test('an out from RotoWire’s lineups says so, with the report’s listing', () => {
    expect(statusTitle({ injury: 'Out', injuryDetail: 'RotoWire: Out', injuryFrom: 'lineup' })).toBe('RotoWire’s lineups: Out');
    expect(statusTitle({ injury: 'Out', injuryDetail: 'not in RotoWire\'s confirmed five (started 9 of his last 10)', injuryFrom: 'lineup', injuryListed: { status: 'Questionable', detail: 'Ankle', from: 'report' } }))
      .toBe('RotoWire’s lineups: not in RotoWire\'s confirmed five (started 9 of his last 10) · the report listed him Questionable (Ankle)');
  });

  test('the other sources read as before', () => {
    expect(statusTitle({ injury: 'Out', injuryFrom: 'report', injuryRaw: 'Out', injuryDate: '2026-11-30T15:00:00Z' })).toBe('PropFinder’s injury report: listed Out on 2026-11-30');
    expect(statusTitle({ injury: 'Out', injuryFrom: 'override', override: { at: '2026-11-30T18:05:00Z' } })).toBe('Marked Out by hand on 2026-11-30 18:05');
    expect(statusTitle({ injury: null })).toBe('Nothing listed on PropFinder’s injury report');
  });
});
