# NBA: every game a player beat the board by a lot (2026-12-07)

Vincent, after the same-company read lost: "we are looking at the wrong conditions. Reverse engineer every single
player this season when he outperformed the model with 10+ points, 6+ rebounds, 6+ assists and 4+ threes."

`tools/audit/nba_blowups.py` (the replay's rows, the box scores, `nba_context.py`'s outs by position group) lists
them and, for each market, says where the extra came from and which things known before the tip were more common
than in all games. 2026-27 to Dec 5 (5,806 player-games) and 2025-26 (19,212) as the check.

## How many

| | points +10 | rebounds +6 | assists +6 | threes +4 |
| --- | --- | --- | --- | --- |
| 2026-27 | 327 (5.6%) | 130 (2.2%) | 57 (1.0%) | 58 (1.1%) |
| 2025-26 | 1,363 (7.1%) | 450 (2.3%) | 215 (1.1%) | 215 (1.2%) |

## Where the extra came from (2026-27; 2025-26 is the same to a decimal)

- **His rate in the game, not his minutes.** Points: board 14.4, got 28.3; minutes 27.4 → 32.2 gave +2.4 of the
  +14.0. Rebounds: 5.8 → 13.2, minutes gave +1.1 of +7.4. Assists +0.7 of +7.4, threes +0.3 of +4.9.
- A third of them played 6+ minutes over the board (12% of all games); another third were within 3 minutes.
- Points: 17.0 shots and 5.6 free throws, 0.53 shots a minute against 0.35 in all games. Threes: 11.2 attempts,
  62% made (36% in all games). Rebounds: 98 missed shots in the game against 95; 3.8 of the 13.2 offensive.
- Overtime: 5-11% of them, 4% of all games.

## What was known before the tip

In both seasons the same list, and it is the player's level, not the night: a high board number (×1.6-3.0), a
starter (×1.2-1.5), 30+ board minutes, a big for rebounds (×1.8-2.1), a guard for assists and threes (×1.4), "he
has reached that number before this season" (×1.1-2.5). A bench player is ×0.2-0.7.

What did **not** repeat across the seasons: the board's matchup, the opponent's pace, missed shots, rebounds /
assists / threes allowed, the spread, the total, the opponent's players out, home or away, minutes against his
last five.

The one condition of the night that repeats: **players of his own position group out.** Per rotation player out,
left over after the board's out lift: a big's points +3.1% ± 1.0 and rebounds +2.9% ± 1.1 (2025-26; +2.8 and +2.3
in 2026-27), a wing's rebounds +3% per big out, a guard's points +1.6% ± 0.6 (+2.8). A starting big's rebounds
with 0 / 1 / 2 / 3+ bigs out: board low by 3.5% / 5.5% / 9.0% / 15.4% (2025-26), +6 rate 5.6% → 6.9%.

## Replayed on the board (`--cocktail groupOut`)

| | 2025-26 before → after | 2026-27 before → after |
| --- | --- | --- |
| A big's rebounds, a big out (1,613 / 397) | board 6.31 → 6.53, got 6.47; miss 2.455 → 2.468 | 6.31 → 6.53, got 6.52; 2.445 → 2.440 |
| A big's points, a big out | 10.99 → 11.37, got 11.45; 4.592 → 4.601 | 10.65 → 11.02, got 10.77; 4.487 → 4.538 |
| A guard's points, a guard out (4,519 / 1,030) | 12.42 → 12.76, got 12.90; 4.982 → 4.994 | 12.86 → 13.20, got 12.77; 4.979 → 5.013 |
| All rebounds | 1.940 → 1.942 | 1.906 → 1.907 |
| All points | 4.807 → 4.810 | 4.769 → 4.779 |

The averages close, the miss does not: the under-read is a few big games (the mean), not the typical game. Mara
on Dec 2 moves 6.4 → 6.6.

## Decision

`groupOut` stays in the code (`GROUP_OUT`, `COCKTAIL_GROUP_OUT`) and off the board. The big games are the tail of
his own distribution: who has them is known (level, role, has done it before, his group short), which night is
not, on anything in the box scores, the lines or the injury report.

The board's `groupOf` for the scenario's same-group reads was shadowed by the positions' G / F / C in `sidesOf`;
it now reads minutes-scenario.js's (B / G / W) as fitted. Replays unchanged to three decimals.

## Was the volume there on a bad night? (same day)

Vincent: "What about potential rebounds, potential assists, 2 pt attempts and 3 pts attempt. It could be that the
volume is there, but he just had a bad night." `tools/audit/nba_volume_luck.py` on the same rows.

- **Shot attempts** (box scores, both seasons): his last five games' shots at his season's conversion against what
  he scored ("points a game left"), and his shots, two-point attempts and three-point attempts a minute against his
  season's. The board's miss is flat across the fifths of each in both seasons (points left −2.1 … +2.1 a game:
  miss +0.38 … +0.60 in 2025-26, +0.18 … −0.02 in 2026-27; threes left −0.5 … +0.5: +0.10 … +0.04 and 0.00 … 0.00).
  The decayed rate and the threes' volume read (`volumeOf`: attempts × his shrunk percentage) already carry it. The
  big games sit at both ends (cold and hot fifths 7-9% against 5-6% in the middle): streaky shooters, not a bounce.
- **Potential rebounds and potential assists**: not in the data. PropFinder's game rows do not carry
  `reboundChances` / `potentialAssists` in a real pull (the scorecard's "His role" predictor: n = 0 on Dec 1-5; a
  player's extra fields hold `averageReboundDistance` and the quarters only), and ESPN's box scores have neither.
  The board's opportunity read (`OPPORTUNITY_READ`) is built and waits for them. NBA.com's tracking pages have both
  per game; not fetched from here.
