# PropFinder's NHL pages against the board's shots, goals and saves (2026-12-22)

**Result: no model change.** None of PropFinder's stats, alone or together, improved the board's shots, goals or saves on
games they were not fitted to. The sportsbooks' prices are the one candidate worth a second window; they are not in the model.

## How it was graded

- 16,409 skater-games with a board read, Oct 9 to Dec 21, 2026; 966 goalie starts. This season only. Every figure built from
  games before the date being read.
- Base: the board's own read replayed per morning (`studyRead(...).at(date, lanes)`) with the posted position and line; it
  matches the scorecard's stored λ on all 16,409 to within rounding.
- Each signal goes on top of that λ (shots negative binomial 25, goals Poisson, saves squared error). It must gain on both
  halves when fitted on the other, gain week by week from Nov 10, and do so by more than luck (z about 2, by game). A few small
  ones gained on both halves (his xG on goals, shots per 5v5 minute, opponent's penalty-kill shots); none passed z 1.1.
- The signals are rebuilt from the NHL's play-by-play and shift sheets and PropFinder's player game logs, so they are close to
  PropFinder's figures, not copies: its pages have no past mornings to read.
- **The test can see a signal**: with the opponent and line taken out of the base, the same zone matchup reads z 5.0 on shots
  and 2.2 on goals. It adds nothing now because the board already carries what it knows (the opponent's shots and chances allowed).

## How PropFinder builds the two pages

- **Line Combinations**: time together from the shift sheets at 5v5 (F3, D2), 5v4 (PP5) and 4v5 (PK4), both goalies in;
  attempts, shots and goals for and against while together. Our rebuild matches to the second (a pair at 32,493 s in both).
- **Zone Matchups**: `usage` = the share of his season xG from each zone; `xgBaseline` = about his xG a game (r .97);
  `xgTonight = xgBaseline × (1 + Σ usage × goalie gap) × (1 + Σ usage × defense gap)` (r .98); the three scores are percentile
  ranks of those (ρ .97 to 1.00). The defense gap follows the opponent's shots on goal allowed in the zone a game against the
  league, shrunk (r .86). The goalie gap follows goals allowed over expected in the zone, heavily shrunk (r .68 at best: not fully decoded).
- Zone map, x toward the net from centre ice, a = |y|, feet: x ≥ 88 low; x < 48 centre point (a < 9) or point; 48–61 low
  point; a < 8.5 → 61–74 high slot, 74–80 slot, 80+ low slot; 61–75 inside circle (a < 22) or outside circle; 75+ side slot (a < 16.5) or low side.

## Results by page

Gain = log-likelihood week by week from Nov 10. For scale, the board's whole read gains 145 on shots and 101 on goals over his own average.

| Page | What was tried | Shots | Goals |
| --- | --- | --- | --- |
| Zone Matchups | defense by zone, shots | −1.2 (z −1.1) | −0.4 (z −0.6) |
| | its zone mix beyond the total | +2.5 (z 1.3), fails one half | −0.3 |
| | defense by zone, xG | −1.2 | −0.5 |
| | goalie by zone | −0.7 | −1.4 (z −1.1) |
| Line Combinations | his posted line's or pair's attempts, shots, goals, time together | −2.6 to −0.1 | −0.8 to −0.3 |
| | linemates' xG, attempts, assists | −1.3 to 0.0 | −1.0 to +0.7 |
| | first power-play unit's shots, goals, time (previous game's unit) | −1.6 to −0.9 | −2.1 to +0.4 |
| Skater Stats | xG, on-ice xG, high-danger, chances, power-play shots and minutes | −6.5 to +0.1 | −1.7 to +0.8 (xG, z 0.8) |
| | shots per 5v5 minute | +4.2 (z 1.1), sign negative | +0.2 |
| Volume Trends | last 5 / 10 attempts and shots | −3.2 to −1.0 | −1.8 to −0.4 |
| Period Splits | share of shots in the 1st / 3rd | −0.4 to −0.1 | −0.8 to −0.1 |
| Team Stats | power play, penalty kill, goals and shots for / against | −2.7 to −0.1 | −0.7 to +0.5 |
| Goalie Summary | starter's goals saved over expected | −1.4 | +0.2 (z 0.2) |
| All player, line and zone signals plus trends and periods | ridge / trees | −27.0 / −4.0 | −14.6 / −3.4 |

About 120 single tests were run, so a few would reach z 2 by luck; none of the stats did.

**Saves** (966 starts; board 23.6 said, 23.8 made, SD 6.8): opponent's and own side's attempts, unblocked, xG, power-play shots, last
10, the goalie's record against xG and his share of the net. Best walk-forward gain +0.4 (z 0.4).

**Not tested**: First Goalscorer (no past mornings, and it is a different market), the Hit Rate Matrix's own rates (they count
the shots and goals the board already reads) and Odds Discrepancies as a page (its prices were tested below).

## The books' prices: the candidate

- **Anytime goal**, 2,827 priced, Dec 7 to 20, before puck drop: half board and half books (median price less the margin) gains 4.7
  (z 2.0); at a quarter, 3.0 (z 2.5). By week it is 0.7 (z 0.4) then 4.0 (z 2.2), so it rests on the second week. Brier .12266 → .12225.
- It did not help the picks: goal value plays (+3% and up) returned +10% on 703 with the board alone and +5% on 333 with the half
  blend; both ranges include a loss. A blend also moves the board toward the price, so every edge shown shrinks.
- **Shots**, 4,822 priced lines: at most +3.5 (z 1.0). No.
- **Saves**: 51 starts with a line. Mean miss 6.12 board, 5.96 half and half (z 1.5). Too few.
- Read again when January's prices are in; ship only if it holds on that window alone.

## The accuracy flags on a second window

| | Oct 9 to Nov 30 | Dec 1 to 21 |
| --- | --- | --- |
| D, 4+ shots | 230 said, 221 landed (×0.96) | 112 said, 134 landed (×1.20, z 2.3) |
| D, 2+ goals | 15 said, 15 landed | 7 said, 13 landed (z 2.3) |

Neither held on the earlier window: no change.

## A model rebuilt with the data inside it (same day)

Vincent: *What if we change our model and add the new data to see if we can increase the ceiling of our current model?*

The shots and goals reads rebuilt from raw rates, form, minutes, line, position and opponent, as a formula and as boosted trees, with and
without the zone, line, linemate, starter and skater stats (PF). Refitted each week on earlier games, scored on the next: 10,009
skater-games from Nov 10. Log-likelihood against the board; the board's own constants were chosen on many of these games, which flatters
it. The with / without comparison has no such edge.

| | Shots | Goals |
| --- | --- | --- |
| Rebuilt formula, without PF → with | −36.0 → −48.3 | −22.0 → −31.1 |
| Rebuilt trees, without PF → with | −59.4 → −73.3 | −46.5 → −43.2 |
| ¾ board, ¼ rebuilt, without PF → with | −0.1 → −0.6 | −2.3 → −0.8 |

**The ceiling.** If only luck (Poisson) were left, the correlation with results would be about .50 on shots (the board .43) and about
.26 on goals (the board .27, so at it, within noise). Knowing the minutes he went on to play would gain +137 on shots, about what the
whole read gains over his own average, and +9 on goals; part of that is a good night earning minutes. Minutes known beforehand do
not get there: a boosted minutes model misses by 1.80 without PF and 1.81 with it (season average 1.90), and feeding it to the
board gains under 1 on shots; his last-10 minutes gain +3.7 at best (z 1.3).

**New linemates**: skaters who spent under 25% of their last five games' 5v5 time with tonight's line or pair. Shots read right (×1.01).
Forwards scored 319 on 287 said (×1.11, z 1.9): ×1.14 to Nov 14, ×1.10 after. The under-10% group does not show it in the first window
(×0.83) and who the new mates are does not explain it. Watch it, no change.

## Looked at differently: from the misses, and learners that are not averages times adjustments (same day)

Vincent: *you rebuilt the model based on what you already know from the old model. You have not tried to look at the data differently.*
He was right: the rebuild used the same ingredients.

**Do our misses repeat?** The covariance of (landed − said) between different games of the same group, no cause assumed, for 20
groupings: player, team, opponent, opponent × position, opponent × line, team × line, arena, goalie, home / road, player × opponent, rest,
weekday, start hour and so on. No shots grouping passes z 1.8; goals' largest is opponent × line at −2.0 (misses that reverse). A
man's miss says nothing about his miss 1 to 20 games later. What is shared is the night: linemates' shots swing together by about
16% in the same game, teammates' by 8%.

**New views, from the shift sheets and play-by-play** (none was in the model): the opponents he should face at 5v5 from who has played
against his line slot, how much those men allow, regulars missing on either side, expected score script, pace, score-adjusted attempts,
empty-net time, and how much more he shoots when trailing. None helped shots. On goals one did in both halves:

- **Trailing shooters**: skaters whose attempts come mostly when behind score less than said (the top fifth landed ×0.85, ×0.97, ×0.89
  in three windows). +8.2 over the two halves, and 40 shuffles between players never passed 2.5; but frozen early and scored later it gains
  only +0.4 to +2.5 (z 0.1 to 1.5). Lead, not proven.

**Other learners**, from Nov 10 against the board:

| | Shots alone | Shots, 15% mixed in | Goals alone | Goals, 15% mixed in |
| --- | --- | --- | --- | --- |
| 400 most alike past skater-games | −122.3 | −3.1 | −37.6 | −0.5 |
| Random forest on raw games | −46.4 | +0.7 | −33.2 | +0.1 |
| Neural net on his and the opponent's last eight raw games (12 nets) | about −113 | **+4.8 (z 1.8)** | about −49 | +1.1 (z 0.7) |
| Asked 3+ / 4+ shots or 1+ goal directly | −35.5 / −29.1 | | −17.8 | |

- **The raw-games net** is the other lead: on shots it gained in November (+2.7) and December (+2.2). It is small, about 3% of what the
  board gains over a man's average, and the mix was picked after seeing the scores.

No model change. Both leads want games they have not seen.

## A new model taught on last season (same day): lost, stopped

Vincent said yes to one exception to this-season-only: last season's games may teach how recent games, ice time and opponent turn into shots
and goals; every player's and team's own numbers still start from zero this season. The exception is this study's, not the site's.

- 114 inputs a skater-game, all from before the date: his season, recent and raw last-eight figures, his place among tonight's dressed men by
  earlier minutes and shots, minutes open in his group, opponent and own team by position. The stored line was left out: it is settled after the game.
- Settings chosen on last season alone (learn October to January, score February to April): boosted trees, a neural net and a Poisson formula,
  geometric mean. Then one scoring on this season, refitted weekly on earlier games: 10,009 skater-games, 40 nights, Nov 10 to Dec 21.
- Bar set beforehand: beat the board's top-10 rate on shots or goals without losing the other, and be more accurate overall.

| | Shots accuracy against the board | Shots top 10 (3+) | Goals accuracy | Goals top 10 |
| --- | --- | --- | --- | --- |
| Board | 0 | 59.5% | 0 | 41.0% |
| New model | −0.5 (z −0.1) | 58.0% | −11.9 (z −1.8) | 41.2% |
| New model, this season only | −20.9 (z −2.4) | 58.8% | −18.0 (z −2.4) | 40.0% |
| Half and half (fixed beforehand) | +6.5 (z 1.9) | 59.5% | −0.8 (z −0.3) | 40.8% |

Last season's games did help it learn (+20 on shots, +6 on goals), up to level with the board on shots and short of it on goals. The board has two
advantages here: its constants were chosen on many of these nights, and it knows the posted line. No model change.
