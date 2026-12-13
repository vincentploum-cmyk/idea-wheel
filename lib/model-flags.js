// Experimental model changes, each behind its own flag so it can be compared with the model as it stands (Vincent,
// 2026-12-05: "Implement these three changes behind independent feature flags so we can compare them against the
// current model"; the audit's experiments, deliverables/model-audit-2026-12-04/{nhl,nba}/experiments/REPORT.md).
//
//   off     the model as it stands, nothing computed for the variant.
//   shadow  (default for NHL) the variant is computed and kept beside the current figure, which stays the one published:
//           the two-week parallel run logs both before the games (lib/picks/compare.js, the NHL scorecard's predictors).
//   on      (default for NBA since 2026-12-10) the variant is published, the current figure kept beside it.
//
// Each flag is a NEXT_PUBLIC_ variable, so the server and the browser's Model tab read the same value (Next writes it
// into the browser's bundle at build: a change on Render redeploys). Each is read written out whole, or Next would not
// inline it. Pure, client-safe.
export const MODES = ['off', 'shadow', 'on'];
const modeOf = (v, fallback = 'shadow') => {
  const s = String(v ?? '').trim().toLowerCase();
  return MODES.includes(s) ? s : fallback;
};

/** The three flags' modes: { nhlP1pCalibration, nbaVacatedMinutesHalf, nbaPraFromParts }. */
export function modelFlags() {
  return {
    nhlP1pCalibration: modeOf(process.env.NEXT_PUBLIC_NHL_P1P_CALIBRATION, 'shadow'),
    nbaVacatedMinutesHalf: modeOf(process.env.NEXT_PUBLIC_NBA_VACATED_MINUTES_HALF, 'on'),
    nbaPraFromParts: modeOf(process.env.NEXT_PUBLIC_NBA_PRA_FROM_PARTS, 'on'),
  };
}

/** A mode as given (a cocktail's or a test's), else 'off'. */
export const flagMode = (v) => (MODES.includes(v) ? v : 'off');
