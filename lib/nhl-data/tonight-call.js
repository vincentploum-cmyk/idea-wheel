// A chance in a word (Vincent, 2026-12-28: "should we use strong/lean/ceiling instead" of scores out of ten): what to do with
// it, the % printed under it. Strong and Lean are read on 3+ shots and on a goal; Ceiling is a tag of its own, a real chance at
// 5+ shots, so a skater can be Strong and Ceiling. Everyone else gets no word. Nov 6 - Dec 26, 12,157 skater-games: Strong 3+
// hit 82 of 117, Lean 3+ 118 of 202, Strong goal 22 of 35, Lean goal 127 of 295, Ceiling 21 of 61
// (docs/claude/nhl.md, "Strong, Lean, Ceiling"). Highest cut first; the chances are the board's, to the whole percent.
export const CALLS = {
  p3: [['Strong', 0.64], ['Lean', 0.57]],
  p1g: [['Strong', 0.48], ['Lean', 0.38]],
  p5: [['Ceiling', 0.29]],
};

/** The word for a chance at a height (`p3` | `p1g` | `p5`), null below its cuts and at any other height. */
export function callOf(p, field) {
  if (p == null || !Number.isFinite(Number(p))) return null;
  const pct = Math.round(Number(p) * 100);
  return CALLS[field]?.find(([, min]) => pct >= Math.round(min * 100))?.[0] || null;
}
