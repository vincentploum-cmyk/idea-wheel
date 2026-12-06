# The NBA rebounds, assists and threes: projections and chances calibrated (2026-12-02)

Vincent, 2026-12-02: "now do a calibration on rebounds, assists and threes" (after the points delta,
`docs/audits/2026-12-01-nba-points-delta.md`, and with the objective he set the same day: "find plays with + odds").

**Data.** The site's own boards, as for points: every graded rung of Oct 21 – Dec 1 (40 nights) from the scorecard
(`/api/nba/scorecard?rows=1`, three nights a call), each game's board (`/api/v1/picks/nba/<game>`) for the spread and the
tail's weight each ladder read at, and each player-night's projection parts. 114,290 rungs: rebounds 43,361, assists 38,759,
threes 32,170. The stated chance rebuilt from its parts lands within 0.0004 of the scorecard's (the negative binomial at the
centre and spread, the hit-rate half blended in at `wModel`, the rebounds' high-line fit kept as its move). Fitted on the 20
nights before Nov 11 (A), read on the 20 after (B). Script: `tools/audit/nba_count_shape.py` (inputs from
`tools/audit/nba-live-fetch.sh`).

## The projections (the centre)

| | Player-nights | MAE | Bias (proj − actual) | Hindsight season average |
| --- | ---: | ---: | ---: | ---: |
| Rebounds | 5,990 | 1.84 | −0.08 | 1.74 |
| Assists | 5,949 | 1.34 | −0.05 | 1.26 |
| Threes | 5,649 | 0.95 | −0.01 | 0.89 |

No bias in any size band (every band within 0.08). As for points, the centre is close and the miss is the night. Each factor
of the chain re-weighted on a grid (A fit, B read): the matchup, teammates out, the learned model, the opportunity weight, his
windows and recent minutes are flat or flip between halves. Two read the same way on both halves:

- **The ceiling read off** (`reach` 0): rebounds 1.886 → 1.884 | 1.801 → 1.800, assists 1.372 → 1.369 | 1.311 → 1.307, threes
  0.970 → 0.967 | 0.937 → 0.933 (A | B). Small, the same as points and the 2026-11-13 audit on two seasons. **Shipped.**
- The team scale to the 1.5th power: −0.003 to −0.006 on both halves, but the grid's edge and a change to the team ceiling every
  market shares. Not shipped.

A scale on the centre (× 0.94–0.97) lowers MAE on these skewed counts only because MAE rewards the median; it would bias the
chances, which read the mean. Not shipped.

## The chances (the ladder)

The stated chance against what landed, by the rung's distance from the centre (line − projection), all 40 nights:

| Rebounds | ≤ −3 | −3 to −1.5 | −1.5 to −0.5 | near | 0.5 to 1.5 | 1.5 to 3 | 3+ |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Landed | 88.9% | 80.3% | 62.4% | 45.1% | 29.2% | 15.9% | 6.5% |
| Stated | 88.8% | 77.5% | 59.3% | 41.8% | 27.6% | 15.3% | 6.2% |
| **New** | 90.6% | 79.7% | 61.1% | 42.2% | 27.8% | 15.7% | 6.5% |

| Assists | ≤ −3 | −3 to −1.5 | −1.5 to −0.5 | near | 0.5 to 1.5 | 1.5 to 3 | 3+ |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Landed | 91.7% | 82.8% | 66.3% | 43.2% | 23.8% | 9.9% | 3.2% |
| Stated | 90.4% | 80.5% | 62.8% | 39.9% | 22.5% | 10.8% | 4.3% |
| **New** | 92.0% | 82.5% | 64.9% | 41.5% | 22.1% | 9.3% | 2.9% |

| Threes | ≤ −3 | −3 to −1.5 | −1.5 to −0.5 | near | 0.5 to 1.5 | 1.5 to 3 | 3+ |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Landed | 87.5% | 87.1% | 68.4% | 38.6% | 17.9% | 5.8% | 1.3% |
| Stated | 94.8% | 85.4% | 66.2% | 35.7% | 17.1% | 6.8% | 2.1% |
| **New** | 97.2% | 88.6% | 70.5% | 38.0% | 16.5% | 5.4% | 1.2% |

(Threes ≤ −3 is a handful of rungs.) **The stated chance ran 2–4 points under what landed from 30% to 80%** in all three
markets, and assists and threes ran high on the far rungs over the centre. Two causes:

1. **The hit-rate half pulls every rung toward the middle.** A rung's chance was 70–80% the count's tail and the rest how often
   he cleared it (`ladderModel` 0.7, shrunk by `empK`); on these nights the tail alone beats every mix on both halves.
2. **The spread is too wide.** His nights' standard deviation (floored at a quarter of the centre, widened in his first
   games) runs wider than his nights land, most of all for the lines under the centre (the heavy favourites); for assists and
   threes the far rungs over the centre too, while the rebounds' far tail is right as it is.

The nightly calibration (σ(a + b · logit), refit walk-forward, each night on the nights before it) did not fix it: Brier
rebounds 0.1556 → 0.1556, assists 0.1326 → 0.1324, threes 0.1103 → 0.1104 (its last fits a ≈ 0.1, b ≈ 1).

### The fit

The tail's share and the spread × below / × above the centre, gridded on A, read on B (Brier):

| | Stated A | Stated B | New A | New B |
| --- | ---: | ---: | ---: | ---: |
| Rebounds: tail alone, × 0.9 below, × 1.0 above | 0.1588 | 0.1552 | 0.1577 | **0.1543** |
| Assists: tail alone, × 0.9 below, × 0.8 above | 0.1362 | 0.1315 | 0.1349 | **0.1308** |
| Threes: tail alone, × 0.8 either side | 0.1127 | 0.1092 | 0.1117 | **0.1084** |

The grid's best on A was a little narrower under the centre (× 0.7 rebounds and assists, × 0.5–0.6 threes) for 0.0001–0.0002
more; those read the heavy favourites 3–4 points over what landed, so the shipped shape stops at × 0.9 / × 0.8 where the
bands stay within ~2 points. Over the centre the rebounds keep their spread: narrowed, the far rungs (the plus-money ones)
read under what landed (× 0.85, 3–5 over the centre: 5.1% against 7.0%).

**The plus-money priced rungs** (over priced +100 or longer): rebounds 90 landed 45.6%, stated 39.7%, new 40.7%; assists 394
landed 38.1%, stated 37.0%, new 38.9%; threes 655 landed 34.0%, stated 30.7%, new 32.7%. Every one closer to what landed,
none over it.

Replayed through the shipped code (`projection.js shapedSd`, `countTail`, `highLineFit` on the stored rungs): the old cocktail
reproduces the stored chances within 0.0004; the new one is better on every half and every zone of all three markets.

## Shipped (`lib/nba/picks.js` `COCKTAIL`; before: `COCKTAIL_BEFORE_COUNT_SHAPE`)

- `ladderModelBy: { reb: 1, ast: 1, tpm: 1 }`: these rungs read the count's tail alone; the hit rates stay on the card beside
  it (`emp`, `rates`), not in the chance. Points and the combos keep the 0.7 mix.
- `rungShape: { reb: { below: 0.9, above: 1 }, ast: { below: 0.9, above: 0.8 }, tpm: { below: 0.8, above: 0.8 } }`: the tail's
  spread either side of the centre (`board.js ladderOf` through `projection.js shapedSd`); the rung carries `shape` and the
  shuffle's recentred tail reads the same (`shuffle.js tailOf`). The range's floor and ceiling and the big-game / outlier marks
  keep his spread (their own fits).
- `reachBy: { pts: 0, reb: 0, ast: 0, tpm: 0 }`: the ceiling read off for the three as for points.

The printed chance goes through the nightly calibration and the book anchor as before. The scorecard replays every graded
night with the current code, so the next relearn (the 2:11 AM job) fits them on the new chances; until then the stored fit,
learned on the old ones, sits on top (rebounds and threes rungs carry a stated-only fit, assists' priced rungs the anchor).

## Next

- The plus-money objective still waits on the NBA pull: the books' unders (none in any Dec 1 or Dec 2 pull) and several books
  a line, so a plus-money over can be read against a no-vig price.
- Steals and blocks ladders read the same count tail and were not measured here.
