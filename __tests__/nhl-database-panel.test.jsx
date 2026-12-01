import { describe, expect, test } from '@jest/globals';
import { preseasonDates } from '@/components/nhl/DatabasePanel';

describe('Database tab: the dates "Update preseason games" walks', () => {
  const at = (iso) => preseasonDates(new Date(iso));
  test('from January it is last autumn\'s preseason, September 15 to October 15', () => {
    const d = at('2027-01-10T15:00:00Z');
    expect(d).toHaveLength(31);
    expect([d[0], d[d.length - 1]]).toEqual(['2026-09-15', '2026-10-15']);
    expect(at('2027-06-30T23:00:00Z')).toEqual(d);
  });
  test('during the preseason it stops at today', () => {
    const d = at('2026-09-25T15:00:00Z');
    expect(d).toHaveLength(11);
    expect([d[0], d[d.length - 1]]).toEqual(['2026-09-15', '2026-09-25']);
  });
  test('after mid-October it stops at October 15, not today', () => {
    const d = at('2026-11-30T15:00:00Z');
    expect(d).toHaveLength(31);
    expect(d[d.length - 1]).toBe('2026-10-15');
  });
  test('from July to September 14 there is no preseason yet', () => {
    expect(at('2027-07-01T12:00:00Z')).toEqual([]);
    expect(at('2027-09-14T12:00:00Z')).toEqual([]);
  });
});
