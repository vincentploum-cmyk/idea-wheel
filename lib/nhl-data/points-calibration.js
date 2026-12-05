// NHL 1+ point calibration, an experiment behind its flag (NEXT_PUBLIC_NHL_P1P_CALIBRATION, lib/model-flags.js).
//
// The audit of 2026-12-04 (deliverables/model-audit-2026-12-04/nhl/experiments/REPORT.md, seven test slates) found the
// run's 1+ point figure too spread out: its high calls land under what they say and its low calls over. The fit
// it proposes is a logistic recalibration of the figure as the model leaves it:
//
//   p_new = sigmoid(a + b × logit(p_old)),  a = −0.117,  b = 0.53
//
// applied after buildProjections and before the run is saved (lib/nhl-data/autorun.js, the Model tab's run in
// NhlModel.jsx), so model-core's math, its λ points and every other market are untouched. With b = 0.53 the figure
// is pulled toward 47%: a 70% call becomes 58%, a 30% call 36%, and a 50% call 47% (the flame's 50% bar now needs a
// 55.5% figure from the model).
//
//   off     rows as the model leaves them.
//   shadow  `p1pBase` (the model's figure) and `p1pCal` ride on each row; `p1p` stays the model's.
//   on      `p1p` is the calibrated figure, `p1pBase` keeps the model's. 2+ points is checked against it: the model
//           caps 2+ at 48% of its 1+ figure, and the calibrated 1+ is above that for every figure (the curve sits over
//           0.48 × p everywhere), so 2+ ≤ 1+ holds; a row that broke it would have its 2+ cut to the 1+ (`p2pBase`
//           keeps the model's) and be counted in `capped`.
//
// Pure, client-safe.
export const P1P_CALIBRATION = { a: -0.117, b: 0.53, eps: 0.001 };

const isNum = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
const r4 = (v) => +v.toFixed(4);

/**
 * The calibrated 1+ point figure for the model's `p`, or null for no figure. `p` is held to [eps, 1 − eps] before the
 * logit. A 0 stays 0: model-core writes 0 for a skater it has no figure for (a non-finite p1p becomes 0), not a call.
 */
export function calibrateP1p(p, { a = P1P_CALIBRATION.a, b = P1P_CALIBRATION.b, eps = P1P_CALIBRATION.eps } = {}) {
  if (!isNum(p)) return null;
  const x = Number(p);
  if (x <= 0) return 0;
  const q = Math.min(1 - eps, Math.max(eps, x));
  const z = a + b * Math.log(q / (1 - q));
  return r4(1 / (1 + Math.exp(-z)));
}

/**
 * Applies the calibration to a run's result rows in place (the rows buildProjections just made), by `mode`.
 * Rows already carrying `p1pBase` are left as they are (a saved run read back). Returns what it did:
 * { mode, rows, capped } — rows calibrated, and rows whose 2+ points had to come down to the calibrated 1+.
 */
export function applyP1pCalibration(rows, mode) {
  const out = { mode, rows: 0, capped: 0 };
  if (mode !== 'shadow' && mode !== 'on') return out;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || !isNum(r.p1p) || r.p1pBase != null) continue;
    const base = Number(r.p1p);
    const cal = calibrateP1p(base);
    r.p1pBase = base;
    r.p1pCal = cal;
    out.rows++;
    if (mode !== 'on') continue;
    r.p1p = cal;
    if (isNum(r.p2p) && Number(r.p2p) > cal) {
      r.p2pBase = Number(r.p2p);
      r.p2p = cal;
      out.capped++;
    }
  }
  return out;
}
