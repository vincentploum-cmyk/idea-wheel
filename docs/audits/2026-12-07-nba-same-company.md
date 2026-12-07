# NBA: his games in tonight's company (2026-12-07)

Vincent's question after Mara's 14 rebounds (board 6.7): the players who are out tonight were out before, so
read what he did then, in the same role, and apply tonight's matchup.

## What was built

`tools/audit/nba_context.py` gives every player-game his earlier games this season with, per game, how close the
company was to tonight's (`sim`: share of the rotation teammates in the same played / sat state, weighted by
minutes, same position group counted twice), whether his role (start / bench) was the same, and how long ago.
`tools/audit/nba_context_score.py` weights his past games by that closeness (`exp(-(1 - sim) / tau)`, role
mismatch x `rho`, half-life 20 team games), reads minutes, points, rebounds, assists and threes in that company,
and scores the read against the replayed board (matchup kept) on 2025-26 (17,488 player-games) and 2026-27
(4,208).

## What it says

- **In place of his recent form, it loses.** Tight match (tau 0.05), no shrink: points MAE 4.795 -> 5.231,
  rebounds 1.947 -> 2.088, minutes 4.754 -> 5.311 (2025-26; the same in 2026-27).
- **About a tenth of the lift is real.** Where the company read says 15%+ more rebounds (5+ like games): board
  4.41, company 5.56, got 4.64. Points: 11.37, 14.50, 11.88. Minutes: 25.9, 32.2, 26.0. The slope of
  (actual - board) on the company lift is 0.08-0.15 for the stats.
- **On top of the live board** a 10-30% share of the lift moves MAE by 0.001-0.01 in both seasons (PRA 6.175 ->
  6.168, 6.115 -> 6.103): the right direction, the size of noise.
- **Mara, 2026-12-06**: his six closest games (same outs, Hartenstein in) were 25, 26, 26, 21, 18, 27 minutes
  and 5, 10, 13, 8, 7, 8 rebounds: the company read is 8.7 rebounds in 23 minutes against 7.5 in all recent
  games. Put through the board it says 7.8, not 6.7. He got 14, more than any of those games.

## Why

The board's out multiplier (`outRule: 'overlap'`) and the decayed recent games already carry most of it: the
same players have usually been out for the last several games, so "recent" and "same company" are the same
games. Where they differ the sample is 3-8 games and the stat noise per game (rebounds sd ~3) swamps the split.

## Decision

Not in the numbers. Nothing in the cocktail changed.
