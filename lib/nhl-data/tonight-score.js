// A chance as a score from 0 to 10 (Vincent, 2026-12-28: "should we work with scores from 0/10 for 3 shots 4 shots 5 shots and
// goals instead of %"). The chance over the best one a skater gets all season at that height, so 10 is as good as it gets: the
// largest chances from Nov 6 to Dec 26 were 73% for 3+, 54% for 4+, 36% for 5+, and 54% for a goal at the 1-in-1,000 mark (18% for two goals). The
// order is the chance's own; each height has its own scale, so an 8 for a goal is a smaller chance than an 8 for 3+ shots and
// the % is always printed under the score. Hit rates by score: docs/claude/nhl.md, "Scores out of ten".
export const SCORE_TOP = { p3: 0.75, p4: 0.55, p5: 0.38, p1g: 0.5, p2g: 0.18 };

/** The score for a chance at a height (`p3` | `p4` | `p5` | `p1g` | `p2g`); null without either. */
export function scoreOf(p, field) {
  const top = SCORE_TOP[field];
  if (p == null || !top || !Number.isFinite(Number(p))) return null;
  return Math.max(0, Math.min(10, Math.round((Number(p) / top) * 10)));
}
