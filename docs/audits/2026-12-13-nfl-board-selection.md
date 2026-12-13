# The NFL board's shown plays: what they say against what lands (2026-12-13)

Vincent, 2026-12-13: "did we already optimize the accuracy of the NFL model?", then "yes run the board selection audit".

**Data.** The site's own graded boards: `GET /api/nfl/scorecard?season=2026&from=<w>&to=<w>&rows=1`, weeks 6–14 (nine
slates, 115 games, 15,603 graded plays, 4,133 of them shown in a game's tables). Each play: the chance the board stated,
the price it was shown at, whether it made a table, whether it landed. Script: `tools/audit/nfl-board-selection.mjs` on a
directory of those weeks; it runs the site's own `calibrationOf` / `playChance` (`lib/picks/calibration.js`, what the NBA
prints through since 2026-11-20) walk-forward: weeks 9–13 (11,089 plays, 3,025 shown), each through the fits of the weeks
before it.

## The finding

The model is calibrated over every play (said 25.0%, landed 24.7%). The plays the board shows are not:

| Shown on the board | Plays | Said | Landed |
| --- | ---: | ---: | ---: |
| All nine slates | 4,133 | 38.8% | 26.7% |
| Stated 50–60% (weeks 9–13) | 556 | 56.5% | 44.4% |
| Stated 60–70% | 605 | 64.1% | 48.8% |
| Stated 70%+ | 136 | 73.8% | 46.3% |
| Yards / volume lines | 1,007 | 60.5% | 44.4% |
| Touchdowns | 1,760 | 22.2% | 14.3% |
| Defense / kicking | 258 | 53.8% | 38.8% |

Every week the same (said 36–51%, landed 24–34%). **The cause is the selection**: a table takes the plays whose stated
chance stands highest over the floor, which are the ones where our number sits furthest above the book's, and there the
book is right. **The NFL board prints its chances as stated**: `calibrate` is on for the NBA's store only, so the NFL has no
calibration and no book anchor (`board.calibration` is null on the live board).

## The price against our number

The anchor's fit (landed = σ(a + logit(price) + wModel · (logit(stated) − logit(price)))) on all the priced plays:
**wModel is 0 on every yards / volume market** (receiving yards, receptions, longest reception, rushing yards, attempts,
longest rush, rush + rec yards) and on the anytime touchdown; 0.02–0.18 on the first / period / 2+ touchdowns. Pooled by
group and refitted before each test week: yards / volume 0 every week, touchdowns 0.02–0.16, defense / kicking 0.07–0.10.
With the price known, our chance adds nothing on the lines the books price.

Walk-forward on weeks 9–13 (Brier; the price is the shown side's implied chance, vig in):

| | Every play: said / landed / Brier | Shown: said / landed / Brier |
| --- | --- | --- |
| As stated | 24.1 / 24.3 / 0.1433 | 37.7 / 26.4 / 0.1732 |
| The price | 25.4 / 24.3 / 0.1348 | 30.2 / 26.4 / 0.1585 |
| The site's calibration as built (per market, held-out gate) | 24.2 / 24.3 / 0.1423 | 36.0 / 26.4 / 0.1712 |
| The anchor pooled by group | 23.3 / 23.7 / 0.1330 | 27.9 / 25.8 / 0.1547 |

Shown plays by half: weeks 9–10 stated 0.1761, price 0.1610, pooled anchor 0.1529 (said 26.6%, landed 26.4%); weeks 11–13
0.1711, 0.1567, 0.1558 (said 28.7%, landed 26.4%). The pooled anchor's own buckets on the shown plays: 8.7% said / 6.9%
landed, 29.6 / 28.1, 47.6 / 43.9, 52.5 / 52.6 (30 plays over 60%: 62 / 40).

**The site's calibration as built moves little in nine weeks**: a market has a few hundred priced plays, the fit needs
`CAL_MIN` and the last three slates held out, so most plays of weeks 9–12 still print as stated (8,772 of 11,089); by week
13 the shown plays read 34.9% against 40.1% stated (landed 26.9%). On all eight full weeks the per-market anchor holds for
the touchdowns and the three receiving markets and is still off for the rushing ones. Pooled by group it holds from the
fourth week.

**No edge rule pays.** Stated chance over the price by any margin: 3,536 plays, said 38.8%, landed 29.0%, −16.9% (over
8 points: 1,093, −14.6%). Through the pooled anchor only 225 plays keep an edge and they lost −40.9%. On these weeks
the shown side's prices themselves run 1–4 points over what landed.

## Not changed (Vincent's call)

Nothing on the board moved. Proposed:

1. **Print the NFL's chances through the book anchor** (`calibrate: true` on the NFL store), fitted per group where a
   market is still thin. The shown plays would read 28% instead of 38% and land 26%.
2. **Fix the slate order first**: the NFL's slate keys are `2026/w6`, `2026/w13`, and `calibrationOf` sorts them as text
   (w10–w13 before w6), so its three held-out "newest" slates would be weeks 7–9.
3. **What the tables show**: with the price known our read is worth nothing on priced yards lines, so a table ranked by
   the stated chance ranks by disagreement with the book. Ranking by the anchored chance, or showing the price beside the
   projection without a "strong" word, is the honest read until a market's weight comes off 0.
4. The model's work then belongs where no book prices the line, and in the projection's centre (the November audits).
