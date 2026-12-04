# The goals read, refitted on this season (2026-12-04)

Vincent, 2026-12-04, after NYR scored 10 on SJS (Dec 3) with every left wing and centre of the top two lines scoring,
and the board at 27% for Miller and 23% for Zibanejad: *"Our predictions are off. My intuition is better than our
prediction ... I knew they would have a higher than normal chance to score against SJS who has been terrible lately."*
And: *"I don't care about last season."*

**What was wrong.** The board's goal read (`project` in `lib/nhl-data/picks-pure.js`) ran on coefficients fitted on
2024-25 and 2025-26, read no minutes or power-play role, and took the matchup from the goals the opponent allowed at
his position, a dozen goals per cell, which carries nothing. The chances the opponent gives up at his position (iSCF)
were not in the goals formula at all. So SJS, #1 in chances allowed to centres and #2 in goals against over its last
15, barely moved Miller.

**Data.** The public box scores of 2026-27 to Dec 3 (12,415 skater-games from each skater's fifth game; positions by
the draws taken), every input from the games before the date, with the site's own definitions. Script:
`tools/predictors/refit_goals.py`.

## Walked forward (each week fitted on this season's nights before it), graded Nov 1 - Dec 3

8,014 skater-games, 31 nights, 15.4% scored.

| Goal formula | log loss | Brier | top 10 a night scored | top 20 | rated 30%+: n · said · scored |
| --- | --- | --- | --- | --- | --- |
| Old `GOALS_FIT` (2024-26) | 0.3998 | 0.1225 | 35.2% | 31.8% | 655 · 36% · 33% |
| Refit, the old inputs | 0.4005 | 0.1227 | 34.5% | 30.6% | 743 · 35% · 32% |
| Rates + minutes + chances allowed | 0.3994 | 0.1224 | 35.5% | 33.4% | 849 · 36% · 32% |
| **+ power-play shots (shipped)** | **0.3992** | **0.1224** | **37.7%** | **32.9%** | 895 · 36% · 32% |

The 30%+ calls run about 3 points high; the board's calibration (refitted on the next scorecard build, which reads
the study through `studyRead` and so through the new formula) takes that out of the printed chance.

## Tried and left out (this season, walked forward the same way)

- **Form**: goals in the last 3 / 5 / 10, a scoring streak, last-5 shots and chances. Fitted on the whole season the
  multipliers are 0.97 .. 1.01 (all z under 1); added to the read they made the held-out weeks worse (log loss
  0.4016 against 0.4007 on the rates alone). A hot run is shooting luck that does not carry into the next game.
- **Team goals against, last 15** beside the position's chances: z 0.5 once the chances are in.
- **The stacked matchup** (top 6 in chances allowed at the position *and* top 6 in goals against): top-6 forwards in
  that cell scored 31% against 27% said (211 skater-games), but as fitted terms it hurt the held-out weeks: too thin
  for one season yet. The continuous chances read carries the matchup.

## Shipped (fitted on the whole season)

log λ = −4.5892 + 0.1745 log(goals a game shrunk + 0.05) + 0.2945 log iSCF + 0.0833 log SOG + 0.6753 log TOI L5
+ 0.4834 log TOI + 0.0694 log PP SOG + 0.039 home − 0.0713 back-to-back − 0.7741 D + 0.7917 log(opponent's chances
allowed per skater at his position / the league's, shrunk at games / (games + 5), 0.6 .. 1.6).

NYR vs SJS, Dec 3, through the site's code: Miller 27% → 37%, Zibanejad 23% → 31%; Lafrenière 31% → 34%,
Kartye 25% → 30%, Cuylle 26% → 29% (fitted through Dec 2). No pregame read calls seven Rangers scoring; it
puts the centres facing the league's softest centre matchup at the top of the goal board.

## Not done

- The points calibration (1+ point said 89% landed 65% at the top, 12% landed 20% at the bottom, all season) is a
  separate change, still open.
- Refit as the season grows (`refit_goals.py`); the coefficients carry about ±0.1 of noise on one season.
