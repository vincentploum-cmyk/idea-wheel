# The NFL: PropFinder's stored pages graded (2026-12-13)

Vincent, 2026-12-13, after the board selection audit (`2026-12-13-nfl-board-selection.md`) proposed leaning on the book:
"Then we are not using all propfinder data." He is right: since 2026-11-15 the pull keeps 31 PropFinder pages a week and
about a dozen are read by nothing (`docs/claude/nfl.md`, "PropFinder's cheat-sheet pages, kept"). This grades them.

**Data.** The site's own stores: each week's export (`GET /api/nfl/propfinder?export=1&season=2026&week=<N>&type=2`, the
pages whole) and the scorecard's graded rows (`GET /api/nfl/scorecard?…&rows=1`) for what landed. **A week's stored pages
describe the next week's games**: export week N was pulled on the Tuesday morning before week N+1 (Market Grades' and First
TD's game dates), so the pages of weeks 10–13 are graded on weeks 11–14 (14: the games played by Dec 13). Week 9 kept 12
pages, weeks 6–8 none. Every prop of PropFinder's props lists (`propsOver` / `propsUnder`, the first 500 a side) whose
player has a graded figure: 2,693 props (2,628 priced at their own line), each graded at its own line against the median
book's implied chance there. Scripts: `tools/audit/nfl_pf_ratings.py` → `nfl_pf_ratings_fit.py`, `tools/audit/nfl_pf_pages.py`.
Every test: landed ~ σ(a + b · logit(price) + c · feature), fitted on weeks 11–12 and read on 13–14, then the reverse.

## PropFinder's own verdicts: no

`pfRating` (its blend of the game total, matchup rank, L5 / season hit rates and averages), its L10 and season hit rates
and its matchup rank add nothing to the price on either half for touchdowns, yards / volume overs or unders (Brier equal
or worse). On the yards overs a higher rating lands *less* often (rating 10–19: 36%; 80–89: 41%; the price 55–57% at every
rating). Anytime touchdowns rated 70+ landed 69% against a price of 57% (77 props), but that is the price: with the price
in, the rating's weight is −0.17 on both halves. Our own chance at the same line adds nothing on overs and a hair on unders.
Market Grades (`edgesBoard`) carries 30–45 gap / pressure verdicts a week, too few to grade yet.

## The matchup pages beside the price

| Page (feature, signed for the side) | Receiving | Rushing | Passing |
| --- | --- | --- | --- |
| Alignment (the defense's weakness percentile on his route mix) | flat | worse, sign flips | — |
| Funnels (rank vs slot / wide / TE; the gaps' YPC rank) | worse, sign flips | worse, sign flips | — |
| **Team Tendencies** (his offense's PROE rank + the defense's EPA-allowed rank) | **0.2474 → 0.2457, 0.2490 → 0.2476** | **0.2504 → 0.2445, 0.2505 → 0.2461** | **0.2517 → 0.2476, 0.2489 → 0.2466** |
| Tendencies' pace | flat | flips | flips |
| Line Matchups (stuff rate / pressure rank) | — | flips | flips |

Tendencies is the only page that improves on the price in every group on both halves with the same sign (weights +0.20 /
+0.25, +0.34 / +0.34, +0.34 / +0.47). By its strength (yards / volume props, landed against the price, the return at the
median book's price):

| Tendencies feature | Receiving | Rushing | Passing |
| --- | --- | --- | --- |
| ≤ −0.75 (against the side) | 42% / 55%, −24% | 43% / 56%, −22% | 42% / 57%, −29% |
| −0.25 … +0.25 | 49% / 55%, −11% | 46% / 56%, −17% | 54% / 56%, −4% |
| ≥ +0.75 (for the side) | 58% / 56%, +5% (160) | 66% / 56%, +18% (110) | 63% / 57%, +10% (56) |

All groups at ≥ +0.75: 326 props, landed 61.3% against 55.9%, +10%; by week +8%, +2%, +10%, +51% (25 props). **Mostly the
unders**: 132 unders landed 74% (+33%), 194 overs 53% (−6%). Caveats: four weeks, about 60 games, a team's props in one game
move together, and the feature's form was set by hand (only its weight was fitted). A lead to log, not yet a rule.

## Found on the way

- **WR vs CB is stored for the wrong week.** The pull asks `/NFL/wr-cb-matchups?season=&week={week}` with the slate's week,
  so each stored file is the week already played, built after it (week 12's: generated Dec 1 for the games of Nov 26–30, every
  pairing "historical-pregame-snapshot-unavailable"). Never usable as stored; the route needs the next week.
- The props lists hold the first 500 a side of 640–650 (`totalCount`); the rest needs the page's `cursor`.

## Shipped (Vincent, the same day: "The season is almost done and you are telling me to wait")

- The lean on the board: the **Lean** tab lists every main line whose lean reaches 0.75, on that side, at the best book's
  price, with the books' no-vig chance moved by 0.285 × the lean (fitted on all four weeks pooled; left out a week at a time
  it beat the price on weeks 11 and 14, level on 13, a little worse on 12). Built from the pull's both-sided props, not the
  500-a-side list. Logged before each kickoff and graded (`GET /api/nfl/leans`). `docs/claude/nfl.md`, "The Lean tab".
- WR vs CB: the pull also asks the coming week (`wrCbMatchupsNext`).
- Not done: the book anchor on the board's own chances (the board selection audit) stays Vincent's call.
