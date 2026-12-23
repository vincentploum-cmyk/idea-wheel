# NBA: teammates out, potential assists and rebound chances (2026-12-23)

Vincent, of Daniel Gafford's 6 assists at Golden State on 2026-12-22 (board: 2.0 projected, 2.3% for 6+): "Another capper had it
predicted pre game so you are missing something. Find out what", then "see if we can get potential assists and potential rebounds".

**Result: no change to the projection.** The proposed lift (centers with 8+ teammate assists out) did not hold.

## Data

- The site's boards replayed with today's code and calibration for Nov 10 – Dec 22 (41 nights), graded on the logs of the
  Dec 23 pull: 4,924 player-games (12+ minutes a game, 5+ games, Gafford's Dec 22 left out). Halves split at Dec 2.
- Missing production: the season averages of the players the board had out before tip-off (3+ games).
- PropFinder's potential assists are on ~92% of this season's 10+ minute games, rebound chances on ~84%. Both are pulled,
  on the player card, and in the projection already (`OPPORTUNITY_READ`, learned weight 0.6 on assists and rebounds).

## The first look was wrong

14 nights picked for having the most such games, "out" read from who did not play: low-assist centers with 8+ assists missing
made 1.28× their projection (62 games). On all 41 nights with the pre-game outs: 1.08× (137 games, 95% 0.96–1.21; halves 0.89 /
1.27), and the same centers with under 8 missing 1.09×.

## Actual over projection

| | Assists | Rebounds |
| --- | --- | --- |
| Centers, most production out (12+ ast / 18+ reb) | 1.15 (0.97–1.36), n 78 | 1.05 (0.97–1.13), n 111 |
| Forwards, same | 1.04 (0.95–1.13) | 1.02 (0.96–1.09) |
| Guards, same | 1.00 (0.92–1.10) | 1.00 (0.92–1.09) |
| Potential a minute up 7%+ in his games without them | 1.02 (0.96–1.08) | 0.97 (0.90–1.05) |
| Potential, last 5 at 1.2×+ his season | 1.01 (0.97–1.06) | 0.98 (0.92–1.03) |

A fit of all four reads on one half made the other half's MAE worse both ways round (assists 1.408 → 1.412 and 1.462 → 1.466;
rebounds 1.870 → 1.877 and 1.876 → 1.878).

## Seen on the long shots, not changed

Chances the board put at 0.5–10%. Found while looking at many cuts, so to be checked on new nights before a change:

| | Said | Landed | Ratio, 95% | Halves |
| --- | --- | --- | --- | --- |
| Center assists | 3.7% | 4.9% | 1.32 (1.05–1.65) | 1.46 / 1.18 |
| Center rebounds | 4.5% | 2.3% | 0.52 (0.33–0.73) | 0.83 / 0.36 |

Rebounds of every position said 6–20% landed about 0.86 of it (halves about 0.90 / 0.85).
