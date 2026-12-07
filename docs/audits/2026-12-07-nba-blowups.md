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
- **Potential rebounds and potential assists** (corrected the same day: the first read said "not in the data"; they
  are). PropFinder's game rows carry `rebCh` on 55-69% of the rows and `potAst` on 68-82% (2024-25 to 2026-27; this
  season's newest games often lack them, the tracking lands late). The night's extra exposes the logs of the
  **unpriced** players alone, so the test ran on those (416 players, a fifth of the board's rows, bench players;
  `tools/audit/nba_chances.py`, joined to 2025-26's replayed board by name and date):
  - **Rebounds: nothing.** Rebounds "left" on his last five's chances, −0.8 … +0.8 a game: the board's miss +0.37,
    +0.66, +0.26, +0.34, +0.45 (± 0.15). His chances a minute up: the miss goes down, not up (+0.58 → +0.28).
  - **Assists: yes.** Assists "left" on his last five's potential assists, −0.8 … +0.7 a game: the miss −0.07, −0.03,
    +0.11, +0.29, +0.37 (± 0.10). Potential assists a minute against his season, ×0.69 … ×1.35: +0.06, +0.02, +0.08,
    +0.18, +0.33. About 1,440 player-games, bench players at 2-3 assists.
  - This season: 58 and 86 joined rows with five tracked games behind them, too few to read.
  The board's opportunity read (`OPPORTUNITY_READ`, `oppRatioOf`) is this idea already and waits on a learned weight;
  the live scorecard's `calibration.opportunity` is empty. To test the players who matter, `?part=logs&team=ABBR` on
  /api/nba/propfinder (`teamLogsFor`) returns every player's rows as the board reads them, once it is deployed.

### Every player (same day, after `?part=logs` went to `main`)

520 players, 37,574 regular-season rows (rebound chances on 70-74%, potential assists on 80-85%), joined to 10,864
board rows of 2025-26 and 3,144 of 2026-27.

| The board's miss by fifth, most over his chances → most left | 2025-26 | 2026-27 |
| --- | --- | --- |
| Rebounds left on his last five's chances | +0.55, +0.72, +0.65, +0.58, +0.60 (± 0.07) | +0.31, +0.02, +0.59, +0.33, +0.48 (± 0.17) |
| Rebound chances a minute against his season | +0.60, +0.60, +0.54, +0.62, +0.74 | +0.28, +0.53, +0.47, +0.25, +0.19 |
| Assists left on his last five's potential assists | +0.15, +0.25, +0.33, +0.32, +0.33 (± 0.05) | +0.07, +0.16, +0.12, +0.27, +0.09 (± 0.11) |
| Potential assists a minute against his season | +0.21, +0.31, +0.27, +0.29, +0.30 | +0.20, +0.16, +0.04, +0.12, +0.19 |

Rebounds: flat in both seasons. Assists: the bench players' gradient shrinks to 0.18 over 2025-26 (the players who
had more assists than their potential assists say come back down a little) and is gone in 2026-27. The opportunity
read stays off for both; the board's decayed rate already sits where the chances put him.
