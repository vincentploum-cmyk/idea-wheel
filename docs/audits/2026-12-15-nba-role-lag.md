# The role-change lag (2026-12-15)

Vincent, 2026-12-14: *yes look at the role change lag*. The position test (`2026-12-14-nba-position-share.md`) found the
board under Immanuel Quickley's assists all season: 5.8 projected against 7.6 got over 21 games, and 9+ in six straight
(14, 14, 9, 10, 11, 11) while it said 6.3–7.1.

## The board's memory

His rate a minute uses a decayed memory: each older game counts half as much every 15 games (points and assists) or 20
(rebounds), across the seasons, regular season only (`decayRate` in `lib/picks/board.js`). It is multiplied by this
season's minutes (half-life 3). At 20 games into the season, 60% of the weight is on this season and 40% is still on last
season. Across this season's stored rows, the share on this season is 34% before Nov 24 and 56% after.

## The test

- **Data**: the board's own projections on the 52 stored nights of Oct 20 – Dec 13 (the rows of the position test, 7,235
  player-games that played). Each player's PropFinder game log comes from the latest stored pull that carries his team
  (Dec 10 – 13; `tools/audit/nba_night_cut.py logs`), cut to the games before each night.
- **The rebuild**: rebuilt from those logs, the board's rate matches its own `rate` on every row (correlation 1.000, mean
  2.64 against 2.64 for assists). Each alternative swaps the rate a minute and keeps the rest of the projection.
- **Scoring**: fitted on the nights before Nov 24, scored unchanged on Nov 24 – Dec 13 (2,365 player-games), Poisson
  deviance against the board with an interval by night. Tables: `2026-12-15-nba-role-lag-tables.md`
  (`tools/audit/nba_role_lag.py`).

## What it found (assists; points and rebounds agree)

1. **No other memory beats the board's.** On the check nights:
   - half-life 10: −1.6 per 1,000 (± 3.9)
   - half-life 8: −5.0
   - half-life 5: −19.9
   - this season only, with last season counting as 3 / 5 / 10 / 20 games: −6.4, −1.4, +1.8 (± 6.4), −1.9

   Rebounds lose more with a shorter memory (half-life 10: −12.2).
2. **Role changers are not under-projected as a group.** Take players whose rate a minute this season is 1.25× last
   season's or more (104 players, 711 player-games). The board's miss is +0.02 assists a game, and −0.10 on the check
   nights. Every band of this-season-over-last sits within ±0.1.
3. **A player's miss does not carry over.** For the 262 players with 8+ games before Nov 24 and 5+ after, the correlation
   between the two is −0.01. The third most under-projected early (+26% over the board) came in 5% *under* it later.
   Correcting each player by his own running miss, (got + K) / (projected + K), made the board worse at every K tried
   (5 to 160). Points (correlation +0.03) and rebounds (−0.18) show the same.
4. **The next game after a run follows the board, not the run.**
   - Last five's rate a minute at 1.5× the memory or more: the next game came in +0.08 assists over the board (275
     player-games, +0.10 on the check nights).
   - At 1.25–1.5×: 0.00.
   - For the top quarter by projection (3.5+ assists, Quickley's kind) after a 1.3× run: +0.20 (89 player-games), and
     −0.07 at 1.15–1.3×.
   - His last five as a read on top of the board: elasticity −0.02 (z −0.5).
   - Potential assists' last five: +0.12 (z +2.5 on the fit), but −1.6 per 1,000 on the check nights. The board's own
     opportunity read already carries potential assists.

## Quickley

His run comes with more opportunity:
- **More chances**: potential assists averaged about 11 a game to Nov 23, then 25, 15, 13, 13 and 17 in the five logged
  games since; passes went from about 48 to about 62.
- **A better rate on those chances**: assists per potential assist went from about 0.55 to about 0.70.
- **Teammates out, already in the number**: RJ Barrett and Kawhi Leonard were out for most of the stretch. The board's
  teammates-out factor lifted him 4% a game for that, and he kept the run after Barrett's return (11 and 11).

The board has moved with him: his rate went 6.1 (Nov 23) → 7.4 (Dec 13). On the season's evidence, the next games should
land nearer the board's ~7 than the run's 11. Players who ran hot like this came in about a fifth of an assist over the
board on average, not four.

## What changes

Nothing in the number. The memory stays at 15 / 20 games across the seasons (`RECIPE` in `lib/nba/picks.js`).

Two side notes to watch, not shipped:
- **Points of the top quarter after a run**: +1.67 on 54 check games at 1.15–1.3×, +5.20 on 9 at 1.3×. The samples are
  too small to act on, and the board already runs 0.47 points low on the top quarter in the middle band (the team
  ceiling's known low bias).
- **Rebounds lean on this season a little too much**: this season over the memory has elasticity −0.09 (z −3.0), so a
  player whose rebounding fell comes back. As a correction that is worth +0.7 per 1,000 (± 2.6) on the check nights,
  inside the noise.
