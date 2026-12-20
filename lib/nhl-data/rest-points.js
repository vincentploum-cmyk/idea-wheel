// The second night of a back-to-back on the run's 1+ point read (Vincent, 2026-12-20: "Yes", to the 0.85 cut proposed by
// docs/audits/2026-12-20-b2b.md). On this season's stored rows a skater keeps his minutes and shots on the second night
// but scores less (points −10.5%, goals −11% against his own other games); the run's 1+ point, which has no rest input,
// landed 0.88 of the rested ratio on those nights (2,298 skater-games, 75 slates). As a rate on the figure,
// p → 1 − (1 − p)^k, a k fitted on either half of the season beat the read on the other (0.79 and 0.87; Brier 0.2016 →
// 0.2008 and 0.2135 → 0.2079), so the cut is 0.85: a 40% read becomes 35%, 60% becomes 54%.
//
// Applied last, after the model, the points fit (skater-points.js) and the 1+ point calibration (points-calibration.js),
// before the run is saved (lib/nhl-data/autorun.js, POST /api/nhl/runs) and on the Model tab's rows once the board names
// the teams (NhlModel.jsx). λ points, 2+ points and every shots and goals figure stay the model's: the audit found the 2+
// point and the run's 1+ goal mixed out of sample, and the board's 1+ goal (the study's read) carries its own term. 2+ is
// held under the cut 1+. Pure, client-safe; model-core.js is untouched, so nothing here is ported to App.jsx.
import { teamAbbrFromText } from './teams';

export const REST_POINTS = { rate: 0.85, version: 'b2b-2026-12-20' };

const isNum = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
const r4 = (v) => +v.toFixed(4);
const abbrOf = (team) => teamAbbrFromText(team) || String(team || '').toUpperCase();

/** The 1+ point figure `p` on the second night: the rate behind it × `rate`. A 0 stays 0 (no call); null for no figure. */
export function restPointsCut(p, rate = REST_POINTS.rate) {
  if (!isNum(p)) return null;
  const x = Number(p);
  if (x <= 0) return 0;
  return r4(1 - (1 - Math.min(x, 0.999)) ** rate);
}

/**
 * Cuts the 1+ point of every row whose team played the night before, in place. `teams`: abbreviations or names (an array
 * or a Set). A row already cut (`p1pRested` on it: a saved run read back, or the Model tab's rows a second time) is left as
 * it is, so the cut is applied once wherever the rows pass. Each cut row keeps its figure as `p1pRested` and carries
 * `restCut` (the rate); a 2+ point over the cut 1+ comes down to it (`p2pRested` keeps it). Returns
 * { rows, capped, teams, rate, version }.
 */
export function applyRestPointsCut(rows, teams, { rate = REST_POINTS.rate } = {}) {
  const set = new Set([...(teams || [])].map(abbrOf).filter(Boolean));
  const out = { rows: 0, capped: 0, teams: [...set].sort(), rate, version: REST_POINTS.version };
  if (!set.size) return out;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || r.p1pRested != null || !isNum(r.p1p) || !set.has(abbrOf(r.team))) continue;
    const base = Number(r.p1p);
    r.p1pRested = base;
    r.p1p = restPointsCut(base, rate);
    r.restCut = rate;
    out.rows++;
    if (isNum(r.p2p) && Number(r.p2p) > r.p1p) {
      r.p2pRested = Number(r.p2p);
      r.p2p = r.p1p;
      out.capped++;
    }
  }
  return out;
}

/** The same cut on a copy of each row (the Model tab's display, which never changes the run's own rows). */
export function withRestPointsCut(rows, teams, opts) {
  if (!Array.isArray(rows) || !teams || ![...teams].length) return rows;
  const copy = rows.map((r) => (r && typeof r === 'object' ? { ...r } : r));
  return applyRestPointsCut(copy, teams, opts).rows ? copy : rows;
}
