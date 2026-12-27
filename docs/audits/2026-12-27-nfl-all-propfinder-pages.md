# The NFL: every PropFinder page in the numbers, and why the Lean loses (2026-12-27)

Vincent, 2026-12-27: "Yes we need to use all propfinder data." Shipped after it: 1 and 2 under Proposed.

**Data.** Every main line of the pulls of export weeks 9-15 (each holds the next week's lines and pages), graded on weeks
10-16 (week 16: the games through Dec 25) off the players' logs; a player without a target, carry or attempt is left out.
2,382 yards / volume lines, 1,493 anytime TD, 1,360 first TD. Each page is one feature beside the no-vig price (TDs: the
raw price), fitted with a week left out at a time, errors clustered by game. `tools/audit/nfl_all_pages_rows.py`, `nfl_all_pages_fit.py`.

**Past boards leak.** A past week rebuilt by `/api/nfl/picks` reads the pull taken after its games: on the same 403 players
the rebuilt anytime TD Brier is 0.1350, the forecast frozen before kickoff 0.1409. Judge the final projection on the frozen
snapshots only (`GET /api/nfl/accuracy?season=2026&rows=1`, from 2026-12-20). The scorecard projection below may carry some of it too.

## The Lean tab

Live (`GET /api/nfl/leans`, logged before kickoff, weeks 14-16): 576 lines, 44.8% landed, the no-vig price 50.1%, our read
57.6%, -13.8%. Unders 42.9% (280), overs 46.6% (296). The ranks' direction, the sides and the grading are right: no bug.

- **The test was one good week.** The same rule on every main line: week 11 64.2% (151 lines, 11 games), weeks 12-14 45.6%
  (283), weeks 15-16 51.5% (99). The fair price is 50% throughout.
- **It graded PropFinder's lists, not the lines the tab shows.** The lists are the first 500 a side by last-ten hit rate. In
  weeks 12-14 a leaned line on the list for its side landed 50.0% (208); one that was not, 33% (75). The tab shows both.
- The audit of Dec 13 had week 14 only through Dec 13. The lists with week 14 whole: 57.1% of 468 against 55.9%, not 61% of 326.

## Every page beside the price

No page improves on the price past chance (about 60 tests, so a few near |z| 2 are expected; the never-graded pages reach 1.6 at most).

| Never graded before | Result (Brier gain x 1e-4, z of the weight, weeks better) |
| --- | --- |
| QB coverage splits x the defense's mix (passing) | -49, z +0.3, 2 of 6 |
| Coverage Players: the corners' / safeties' yards a target (receiving) | -9, z 0.0, 0 of 6 |
| the same, the whole secondary (passing) | -4, z +0.2, 2 of 6 |
| First TD: first-drive scoring, first TDs for / against, by position (first TD) | -0.6 to -5.6, no weight past z 1.6 |

Alignment, Funnels, Line Matchups, Role Matchups, route share, snap share, pace and Market Grades: nothing either.

**All of them at once** (ridge 100): receiving -63 (z -3.2, 0 of 6 weeks better), rushing -60 (z -2.6, 1 of 6), passing -43 (3 of 6),
anytime TD -1, first TD -2. On the scorecard's projections the average miss grows 1.2% receiving, 1.1% rushing, 0.4% passing.
Beside the board's raw anytime TD chance they gained (+15, z +1.6, 5 of 5 weeks); fitted on weeks 11-14 and put on the frozen
final chance of weeks 15-16 that was gone (-11, z -0.4, 271 players, 16 games).

## The pages the projection reads already (frozen, 19 games)

| Market | n | Error with the pages | Gain from the pages |
| --- | --- | --- | --- |
| Receiving yards | 357 | 15.13 | -0.01 yards (z -0.3) |
| Rushing yards | 245 | 11.09 | +0.10 yards (z +1.1) |
| Passing yards | 50 | 54.78 | -1.68 yards (z -1.3); worse both weeks |
| Anytime TD | 409 | 0.1384 | -0.0003 (z -0.4) |

Passing's cost was +1.4 on 2026 when the pages went in (`2026-11-08-nfl-matchup-pages.md`): the same sign twice.

## Proposed (1 and 2 shipped the same day, Vincent: "Yes")

1. The Lean tab hidden, its rows still logged and graded.
2. The pages' factor off the passing yards.
3. The unused pages stay out of the numbers; shown on the player card as information if wanted.

**Limits.** Six weeks, 60-80 games; WR vs CB's coming week has two weeks (80 lines, too few); each feature's form was set by hand.
