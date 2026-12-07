// The player card's "Exp TOI" (Vincent, 2026-12-07: "next to the avg toi, we should have an expected toi for that game
// … based on expected powerplays and his line"): the model's own projected minutes for the line he is posted on
// (`projectedToiFromLineup`, the 2026-11-07 fit: the line's constant + 0.345 · his last 5 + 0.442 · his season) plus
// what tonight's power plays are worth to a first-unit skater: the power plays his team should get over its usual
// (`specialTeamsRead`'s ppFor) × 0.39 net minutes each (the same audit: about a minute on the power play, 0.56 given
// back at even strength). The audit measured nothing for the second unit or a skater off the power play, so they get
// the line's read alone; the power-play part is small by nature (the forecast spans 2.7–3.3 power plays).
import { projectedToiFromLineup } from '../../components/nhl/model-core';

export const PP1_NET_MIN_PER_PP = 0.39;
const SLOTS = ['F1', 'F2', 'F3', 'F4', 'D1', 'D2', 'D3'];
const r2 = (v) => Math.round(v * 100) / 100;

/**
 * Every line's projection for one skater, the card picking tonight's: { byLine: { F1 … D3 }, l5, season, pp: { unit,
 * expected, usual, minutes } | null }, or null without minutes on record. `l5` / `season` are his average minutes;
 * `unit` his power-play unit (1, 2, null); `ppFor` the side's { expected, usual } power plays (null: no read).
 */
export function expectedToiRead({ l5, season, unit = null, ppFor = null }) {
  const a = Number(l5) > 0 ? Number(l5) : null; const s = Number(season) > 0 ? Number(season) : null;
  if (a == null && s == null) return null;
  const known = unit === 1 && ppFor?.expected != null && ppFor?.usual != null;
  const minutes = known ? r2(PP1_NET_MIN_PER_PP * (ppFor.expected - ppFor.usual)) : 0;
  const byLine = Object.fromEntries(SLOTS.map((k) => [k, r2(projectedToiFromLineup(k[0], Number(k[1]), null, a ?? s, s ?? a) + minutes)]));
  return { byLine, l5: a, season: s, pp: unit ? { unit, expected: ppFor?.expected ?? null, usual: ppFor?.usual ?? null, minutes } : null };
}

export { expectedToiAt } from './expected-toi-pure';
