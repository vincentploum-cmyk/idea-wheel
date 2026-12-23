# The NBA market read's trust cap (2026-12-23)

Vincent, 2026-12-23: "yes, build and test the trust cap", after the closing-line log showed 42 best bets on Dec 22's three
games (2 to 18 a night before it).

**Data.** The site's stored nights Dec 13–22 (every night with both sides' prices), copied through `/api/nhl/data/store` and
graded by the site's own `scorecardFor`: about 31,000 two-sided rungs to Dec 21, and the closing-line log of Dec 22. Scripts
were scratch and are not kept. Prices are each night's last stored pull, not the price a pick first showed.

## Why it jumped

The nightly relearn became eligible at 7 nights and was used on any gain at all: rebounds 0.20 → 0.66 (held-out Brier 0.1541 →
0.1535), threes 0.10 → 0.50 (0.1402 → 0.1391). It learns from every rung, mostly alternates. A best bet is made on the main
line. The trust fitted on each, Dec 13–21, standard errors clustered by player-night:

| Market | All rungs | Main lines only |
| --- | --- | --- |
| Points | 0.35 ± 0.11 | −0.10 ± 0.24 |
| Rebounds | 0.67 ± 0.12 | 0.28 ± 0.25 |
| Assists | 0.47 ± 0.12 | 0.43 ± 0.25 |
| Threes | 0.51 ± 0.13 | 0.02 ± 0.31 |
| PRA | 0.32 ± 0.13 | 0.11 ± 0.24 |

Held out on Dec 19–21, the refit's gain on main lines was −0.3 standard errors for rebounds and −0.2 for threes.

## What shipped

1. A fit needs 14 graded nights (was 7), the newest 7 held out (was 3).
2. It must beat the audit's trust on those nights' main lines by 1.64 standard errors (was: no worse, on every rung).
3. The trust stops 0.15 over the audit's. It may fall freely, to 0.
4. A fit stored under the old check is not read.

## Replay

- Dec 22's board rebuilt from the same stored files: 24 best bets on the old code, 1 on the new. From the closing-line log's
  first reads: 34 on the old trusts, 3 on the audit's. (The log's 42 counts every pick that showed at any time in the day.)
- Walk forward, Dec 17–22, main lines, each night on the nights before it:

| Read | Bets | Won | Return a unit | Main-line log loss |
| --- | ---: | ---: | ---: | ---: |
| Audit's trust (what the new rules use now) | 80 | 34 | −14.5% | 0.6807 |
| Relearned, no cap, no check | 575 | 295 | −0.4% | 0.6823 |
| Relearned, capped at +0.15, no check | 375 | 192 | −0.2% | 0.6816 |

The audit's trust gives the best chances. Its bets did worse in this window, but on 80 bets the standard error is about 11
points, so the returns do not separate the reads. Rebounds alone, uncapped, returned +11% on 188 bets (audit −21% on 13) with
its log loss level (0.6911 / 0.6910). That is the one to read again when the 14 nights are in.

## Open

- The refit's intercept `a` is not capped. At the +0.15 cap it took the bets from 232 to 375 by itself. It cannot go live
  without passing the main-line check.
- No stored market has 14 nights yet, so only the tests' made-up nights show a fit switching on.
