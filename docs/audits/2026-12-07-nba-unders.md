# NBA: the unders reverse-engineered (2026-12-07)

Vincent: "What if we look at the unders. So what requires a player to not get to his avg points, threes, assists,
rebounds? And we can then reverse engineer it that way."

`tools/audit/nba_busts.py` on `nba_blowups.py`'s rows: a **bust** is at most 60% of the board's number and 6 points
/ 3 rebounds / 3 assists / 2 threes under it, on a number worth an under (10+ points, 5+ rebounds, 4+ assists, 2+
threes). 2025-26 and 2026-27 to Dec 5.

## How many

| | points | rebounds | assists | threes |
| --- | --- | --- | --- | --- |
| 2025-26 | 1,616 of 11,052 (14.6%) | 931 of 6,516 (14.3%) | 423 of 4,146 (10.2%) | 620 of 4,717 (13.1%) |
| 2026-27 | 572 of 3,273 (17.5%) | 319 of 1,906 (16.7%) | 146 of 1,214 (12.0%) | 203 of 1,373 (14.8%) |

Six to seven times as common as the big games.

## Where the shortfall came from (the two seasons agree)

- **Lost minutes are a big part, and bigger than for the overs.** Points: board 15.4, got 5.7; minutes 29.7 → 24.2.
  40-43% of the busts played 6+ minutes under the board (14% of all games), about 20% played 10+ under (5%). Of the
  −9.7 points, minutes gave −2.8.
- The rest is the game itself: 0.32 shots a minute against 0.42, 28% made against 48%; threes 4.2 attempts for 0.2
  made against 6.9 attempts.
- A game decided by 15+: 39-43% of the busts, 32-37% of all games. Five fouls: no more than usual.

## What was known before the tip (leans the same way in both seasons)

| Condition | Points busts, 2025-26 | 2026-27 |
| --- | --- | --- |
| The board 15%+ **over** his season's average | 17.8% vs 14.6% | 21.3% vs 17.5% |
| Off the bench | 18.3% | 21.1% |
| Board minutes under 24 | 16.5% | 22.4% |
| Underdog by 10+ | 16.8% | 21.1% |
| Promoted to the five | 17.2% | 20.0% |
| The board 15%+ **under** his season's average | 11.1% | 11.0% |
| Board minutes 2+ under his last five | 12.6% | 13.1% |
| A full rotation dressed | 11.8% | 15.0% |

Rebounds: promoted to the five (17.8% vs 14.3%; 20.6% vs 16.7%), board minutes under 24, off the bench. Threes: an
underdog by 10+ (18.9% vs 13.1%; 19.2% vs 14.8%), board minutes under 24. Assists: nothing but the two below.
Did not repeat: the matchup, the opponent's pace or what it allows, the total, home or away, back-to-backs, a return
from an absence, hot or cold last five.

So the under is the **raised number**: a bench or newly promoted player whose projection was lifted over what he
has done this season (by the teammates out, the five, his last few games). The lowered number (a team ceiling cut,
a full rotation, fewer minutes than lately) busts least.

## The fix tried: a low number comes back toward his season's average (`SEASON_PULL`, off)

Where the board sat 15%+ under his season's average he landed between the two in 2025-26 on every stat (points
board 10.38, season 13.41, got 11.55). `seasonPull` { w: 0.3, min: 10 } in the board moves a number under his
season's average 0.3 of the way back.

| Replayed | 2025-26 | 2026-27 |
| --- | --- | --- |
| Points, all | 4.807 → 4.792 | 4.769 → 4.770 |
| Rebounds | 1.940 → 1.939 | 1.906 → 1.909 |
| Assists | 1.426 → 1.427 | 1.404 → 1.406 |
| Threes | 0.997 → 1.000 | 0.990 → 0.992 |
| PRA | 6.191 → 6.158 | 6.148 → 6.147 |
| The rows moved: points board → after (got) | 11.97 → 12.55 (12.81) | 12.37 → 12.74 (12.64) |
| The rows moved: rebounds | 4.30 → 4.50 (4.61) | 4.54 → 4.69 (4.52) |

It helps 2025-26's points and PRA and nothing this season: off (`COCKTAIL_SEASON_PULL`, `--cocktail seasonPull`).
The other side, a raised number, was right on average in 2025-26 (11.67, got 11.56) and high this season (11.79,
got 11.00): the busts are more frequent there but a cut does not hold across the seasons either.

## What it is good for

Not the number: the **side**. A raised number on a bench or promoted player is where the unders live (a fifth of
them bust against a seventh), and a lowered number is the safest over on the board.

## Blowouts by the line, his own blowout split, the other team's outs (same day)

Vincent: "We can determine a blowout in advance by looking at the money line … PropFinder shows performance when won
by x points or lost by x points … what I see other cappers do is compare the minutes a player had when another
player was out of both the own and opponent's team." `tools/audit/nba_blowout_minutes.py`, on ESPN's box scores and
closing spreads (not the site's store), both seasons.

1. **The line does call the blowout, from 10 points.** A game decided by 15+: 31-35% at a spread under 10, 46% at
   10-13.5 and 61% at 14+ (2025-26; 33% and 42% this season). The favourite's starters (28+ board minutes) at 10+
   played 1.5 and 1.2 minutes under the board's minutes and scored 0.7 and 0.4 under the other starters' miss
   (board 18.05, got 17.89; 18.30, got 17.83). A 3% cut on their points takes the miss on those rows 5.454 → 5.436
   and 5.674 → 5.644: right direction, 5% of the rows, 0.02-0.03. Rebounds, assists and threes: nothing in 2025-26.
   The underdog's starters lose the same minutes and not the points (2025-26 +0.2 … +0.6; this season −0.7 … −1.4).
   The scenario's minutes already carry a favourite's part (`fav10_s`); the replay's games carry no spread on the
   board, so it does not show there.
2. **His own blowout split says nothing.** Starters with 3+ blowouts behind them this season, in quarters by their
   own minutes in blowouts against their other games (−6.5 … −0.2): in tonight's blowouts each quarter played 2.2
   to 3.0 under the board. Slope of the minutes' miss on his own split at a line of 8+: −0.02 and −0.05. Everyone
   loses about 2.5 minutes in a blowout; who lost more before does not lose more next time.
3. **The other team's outs do not move his minutes or points** the same way twice: a big against a team missing 2+
   bigs played 0.5 fewer minutes and scored 0.7 more than usual in 2025-26 and the reverse this season; guards and
   wings the same. With 4+ of theirs out against 0-1: minutes −0.4 and +0.5, points +0.2 and +0.5.
4. **His minutes with a teammate out** is the with / without read: tested 2026-11-23 and again this morning
   (`2026-12-07-nba-same-company.md`), a tenth of the split comes true.
