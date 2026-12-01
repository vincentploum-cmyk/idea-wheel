# The NBA points projections: how far off, and what moves the miss (2026-12-01)

Vincent, 2026-12-01: "for basketball, I want us to look at all projection of points per player and determine how much the
delta was... based on that we need to find levers to reduce the delta so that our projections are closer to the actuals."

**Data.** The site's own boards, not a replay: every graded points projection of Oct 21 – Nov 30 (39 nights, 300 games, 5,831
player-nights, 472 players) from the scorecard (`/api/nba/scorecard?rows=1`, three nights a call), each game's board with the
projection's parts from `/api/v1/picks/nba/<game>` (rate, matchup, team scale, teammates out, lineup, learned model, opportunity,
line read, ceiling read), and ESPN's box scores (minutes, overtime, who started). The boards are rebuilt by today's code on each
night's stored pull. The site's chain rebuilt from its parts lands within 0.03 points of the stated figure, so every factor can be
re-weighted exactly. Scripts: `tools/audit/nba-live-fetch.sh`, `tools/audit/nba_points_delta.py`. Every lever was fitted on the
nights before Nov 11 and read on Nov 11 – 30, then checked night-window by night-window.

## How far off

| | Player-nights | Projected | Scored | Miss (MAE) | Bias (proj − actual) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Every projection | 5,831 | 10.94 | 11.00 | **4.47** | −0.06 |
| Projected 0–5 | 1,039 | 3.5 | 3.4 | 2.88 | +0.09 |
| 5–10 | 2,032 | 7.7 | 7.6 | 4.06 | +0.10 |
| 10–15 | 1,424 | 12.4 | 12.5 | 4.87 | −0.09 |
| 15–20 | 747 | 17.5 | 17.8 | 5.58 | −0.36 |
| 20–25 | 464 | 22.5 | 22.7 | 6.34 | −0.27 |
| 25+ | 125 | 28.3 | 29.1 | 6.20 | −0.82 |
| The night's top ten | 390 | | | 6.17 | −0.49 |

By week the miss went 4.99 (opening week) → 4.90 → 4.32 → 4.45 → 4.36 → 4.22. 43% of projections land within 3 points, 66%
within 5. A player's actual against his projection: actual = −0.19 + 1.02 × projection. **The centre is not off; the miss is
the spread around it.**

**How much of that is reachable.** Even each player's whole-season average known in hindsight (future games included) misses by
**4.19**. His season points a minute × the minutes he actually played misses by 3.52; our projection × his actual minutes over
the projected ones, 3.87. So about 0.3 points of the 4.47 sit in the centre; the rest is the night (shooting, minutes).

**Where the miss sits.**
- Misses of 10+ points: 8% of nights, 24% of the total miss.
- Minutes collapses (played under 60% of the projected minutes: blowouts, fouls, in-game injuries): 566 nights (9.7%), 9.4%
  of the miss, projected 6.2, scored 2.1.
- Overtime: 261 nights, 5.3% of the miss, projected 11.5, scored 12.9.
- The projected minutes run 0.9 high (24.2 against 23.3; MAE 4.7 minutes), offset by the rate: the points carry no bias from it.

## Per player

308 players with 10+ nights. The biggest averages: Barnes 20.4 projected / 26.6 scored (−6.3 over 14 nights), Wembanyama
27.5 / 31.8, Davis 21.2 / 25.3, Curry 24.4 / 27.8; on the other side Mathurin 8.8 / 4.0, Hardaway 7.3 / 3.6, Sasser 6.7 / 3.1,
Hart 9.9 / 6.6. 16% of these players sit 2+ points off on average, about what chance gives with ~15 nights at a 5.8-point
spread. **Tested as a lever: his own past miss on our board as a correction** (shrunk, additive or as a ratio, any weight)
reads nothing on the later nights (4.373 → 4.376 at best). The per-player averages are noise; no per-player fudge.

## The levers, one at a time

Fitted on Oct 21 – Nov 10, read on Nov 11 – 30 (the site: 4.587 / 4.363).

| Lever | Fit | Test | Verdict |
| --- | ---: | ---: | --- |
| Matchup weight 0 / 0.5 / **1** / 1.5 / 2 | 4.589 … 4.595 | 4.368 … 4.369 | flat: stays |
| Team ceiling ^0 / 0.5 / **1** / 1.5 | 4.721 / 4.635 / 4.588 / 4.576 | 4.494 / 4.412 / 4.365 / 4.351 | 1.5 better here, worse on Oct 21–31, raises the low bias, cost 2025-26 (Nov 13): stays |
| Teammates out ^0 … 2 | 4.603 … 4.594 | 4.354 … 4.436 | flips between halves: stays |
| Learned model ^0 / 0.5 / **1** / 1.5 | 4.652 / 4.607 / 4.588 / 4.591 | 4.381 / 4.366 / 4.365 / 4.381 | stays |
| Opportunity weight 0 … 1 (0.5 now) | 4.592 … 4.587 | 4.365 … 4.368 | flat: stays |
| Line share 0 … 1 (0.5 now) | 5.010 … 4.568 | 4.426 … 4.432 | see below |
| **Ceiling read** 1 → 0 | 4.588 → 4.583 | 4.365 → 4.352 | **off for points** |
| Blend toward his season / last five (box scores) | worse | 4.358 / 4.399 | no |
| His last three games' minutes over the projected | worse | 4.355 at 0.25 | no (fit says 0) |
| Scale toward the median (× 0.95–0.97) | 4.586 | 4.349 | no: puts the points 0.4–0.6 low for 0.3% |
| Starters × 1.02 / bench × 0.96 | 4.576 | 4.358 | flips window to window: no |
| **Line read at steeper prices** (band −160 → −250 / −400) | 4.580 / 4.574 | 4.339 / 4.342 | **yes, with its price** |

Segments with no lever in them (bias within ±0.5): back-to-backs (−0.33), home / away, the spread (0–3 through 12+), the team
ceiling's size, teammates out up to × 1.2, the learned model's factor, the opportunity ratio, his recent minutes, his season and
last-five averages against the projection, the matchup's size, how many games he has played. The few that stand out are small
or unforeseeable: teammates out over × 1.2 (73 nights, −1.15), the softest matchups over × 1.05 (162 nights, +0.85), overtime.

## The book's line, read with its price

The points centre moves half way to the book's main line only where the over is priced −160 to +130. The stored mains are one
pick'em book's overs: 1,651 of 4,283 are priced steeper than −160 (to −200: about 750; −200 to −250: 460; −250 to −400: 276;
past −400: 168), and those were not read at all. A −180 over at 19.5 says the book's middle is above 19.5, not at it. Read with its price: the over's
chance (PropFinder's no-vig chance where the books price both sides, else the over's implied chance less a hold), a normal
quantile with his spread, `beta` of the way: centre = line + beta · z(p) · sd. Grid (band low −160 / −250 / −400 / any,
beta 0 / 0.5 / 1, hold 0 / 0.04, share 0.5 / 0.75), the fit nights choose −400, beta 0.5, hold 0.04, share 0.75:
**4.468 → 4.438**, fit 4.587 → 4.555, test 4.363 → 4.335. Night window by window, against the site:

| | Oct 21–31 | Nov 1–10 | Nov 11–20 | Nov 21–30 |
| --- | ---: | ---: | ---: | ---: |
| The site | 4.943 | 4.287 | 4.387 | 4.336 |
| Priced line, to −400, ¾ | 4.894 | 4.269 | 4.368 | 4.297 |
| + ceiling read off for points | 4.887 | 4.269 | 4.360 | 4.281 |

beta 1 (the full quantile) overshoots (bias +0.3 to +0.6); the bare line at −250 helps less (4.452).

## Shipped

- `LINE_BLEND_PRICED` (`lib/nba/picks.js`): points 0.75 of the way to the book's line read with its price
  (`by.pts` = { band: [−400, 130], price: { beta: 0.5, hold: 0.04 } }, board.js `lineCentre`, `ranges.pts.lineRead.centre`);
  the 0.6–1.6× guard reads the priced centre. PRA keeps the half-way blend at −160 to +130 (not measured here).
- `reachBy: { pts: 0 }`: points take no ceiling read (the other stats keep `reach` 0.3). The 2026-11-13 audit found the ceiling
  read off better on every stat over both seasons; this is the points half of it.
- The shipped code replayed on the same 5,831 projections (the stored parts through `lineCentre`): **4.468 → 4.430**, every
  window better (4.943 → 4.887, 4.287 → 4.269, 4.387 → 4.361, 4.336 → 4.280); RMSE 5.823 → 5.796; within 3 points 43.1% → 44.0%;
  the night's top ten 6.17 → 6.14. The line now reaches 3,903 projections instead of 2,381; the 1,526 newly read go 4.88 → 4.78.
  The bias goes −0.06 → −0.25 (−0.45 at 10–15 projected): the absolute miss is smallest a little under the mean on a skewed
  stat, so the fit leans there. The cocktail before is `COCKTAIL_BEFORE_POINTS_DELTA`.

## Plus-money plays (the same day)

Vincent, after the above: "The objective is to find plays with + odds." `tools/audit/nba_plus_money.py` on the same nights.

**What reaches the board.** Every priced rung of the 39 nights is an over (28,794; not one under price), one book a line
(`books` 1 throughout). Before Nov 24 the prices are one pick'em product's; from Nov 24 the pull carries sportsbook rungs
(2,775 of 4,365 priced rungs Nov 24–30) but still overs only. The scheduler's record of the Dec 1 pull lists Betano, Betsafe,
BetRivers, PrizePicks, DraftKings Pick 6 … with **0 unders each**, while the NFL pull through the same code gets unders (Novig
1,025, Fliff 234 on its Dec 1 pull). The NBA call asks `sportsbooks=` the five books and gets other books back, the NFL's asks
none: why PropFinder answers the NBA without unders cannot be read from here (its API needs the account's sign-in).

**Plus-money overs, graded** (junk period-sized points lines out; fit Oct 21 – Nov 10 = A, Nov 11–30 = B):

| | A: n / hit / priced / ROI | B: n / hit / priced / ROI |
| --- | --- | --- |
| Every plus-money over | 2,139 / 30.3% / 38.9% / −22% | 2,082 / 30.4% / 39.2% / −24% |
| Board edge > 3 points | 123 / 43.1% / 41.2% / +6% | 89 / 33.7% / 42.5% / −22% |
| +100 to +130 and the board's edge > 0 | 110 / 48.2% / 46.9% / +3% | 93 / 41.9% / 47.0% / −11% |
| +100 to +130 and his projection over the line | 216 / 45.4% / 47.4% / −5% | 207 / 44.4% / 47.6% / −7% |
| L10 hit rate 70%+ | 174 / 35.1% / 44.0% / −23% | 45 / 48.9% / 45.0% / +7% |

No rule pays on both halves (also tried: the hit rate or the learned chance over the price, L5, each market, starters). The
hold on plus-money overs is about 9 points (priced 39%, landed 30%). The board's chance at plus money runs too wide: said
54% → landed 44%, said 13% → landed 20%, so its plus-money "edges" are mostly its own overstatement. The site's plays by edge
(81,785, all overs or yes) order the returns (the bigger the edge, the better) but no band is positive on both halves; the
best plus-money band, edge 15+: +8.9% on A, −7.3% on B.

**Against the books' consensus line** (`vsBookRows`, Nov 24–30, 2,803 player-markets): the board's figure and the line are
equally close to what happened (points 4.64 / 4.64, assists 1.53 / 1.58, threes 1.06 / 1.09); where they disagree by a point
or more the player lands on the board's side 55–61% (points 2+: 65%), at a consensus chance of 63–66% on that side, so no
profit at the price. The stored `fairOver` is the vig split only where a book prices both sides, else the over's vigged
price (`lineConsensus`): with no unders in the pull it averages 61% where overs landed 55%, which makes every under look
like +17% blind. Those under prices were never offered; the board's own unders add 3 points to blind (noise on 633).

**So**: with overs only and one book a line, the stored prices hold no plus-money play that pays. The plus-money value the
objective asks for needs (1) under prices and (2) several books on the same line to shop, i.e. the NBA pull answering like the
NFL's. Nothing changed in the board for this; the points changes above do not touch the best bets' edges, which read the
board's number before the book's line moves it (`edgeLadders`), except that points no longer take the ceiling read.

## Next

- **First**: the NBA pull's unders (above). The pull still stores one book's overs (`books: 1`, no under price) on Nov 29, after the five-books change of Nov 24: with both
  sides, `lineCentre` reads PropFinder's no-vig chance with no hold, and beta / share should be fitted again on those nights.
- PRA through the same read; the minutes read (0.9 high) on its own, for the minutes shown, though the points carry no bias from it.
- Re-run `nba_points_delta.py` in two weeks on the new cocktail's own nights.
