// The skater card's P1 · P2 · P3 boxes (Vincent, 2026-12-22): his shots on goal in the periods ticked, added up. Pure, shared by
// the profile (the split tiles' rates) and the card (the graph). A period set is a string of its digits, in order: '1', '13'.
export const PERIOD_LINES = [0.5, 1.5, 2.5, 3.5];
export const PERIOD_SETS = ['1', '2', '3', '12', '13', '23', '123'];

/** His shots in the periods of `set`, or null for a game stored without shots by period. */
export function periodShots(g, set) {
  let n = 0;
  for (const d of set) { const v = g?.[`sp${d}`]; if (v == null) return null; n += Number(v); }
  return n;
}

/** The games stored with shots by period, each carrying his shots in the set as `per`. */
export const withPeriodShots = (games, set) => (games || []).map((g) => ({ ...g, per: periodShots(g, set) })).filter((g) => g.per != null);

/** The set with period `d` ticked or unticked. */
export const togglePeriod = (set, d) => (set.includes(d) ? set.replace(d, '') : [...set, d].sort().join(''));

/** "P1", "P1 + P3". */
export const periodLabel = (set) => [...set].map((d) => `P${d}`).join(' + ');
