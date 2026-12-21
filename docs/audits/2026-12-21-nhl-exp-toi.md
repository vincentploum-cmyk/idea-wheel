# The card's expected minutes, refitted (2026-12-21)

Vincent, 2026-12-21: *The exp toi calculation is bs. It's barely different from avg toi.*

He was right. The card printed `line constant + 0.345 · last 5 + 0.442 · season`: within half a minute of the season
average on 52% of skater-games. It did not see a change of power-play unit or a missing teammate at all.

16,750 skater-games of 2026-27 (October 1 to December 20; five earlier games and a line slot each), from the site's
stored rows and RotoWire's stored units (from November 8). Every input is read from the games before the date.

| What changed tonight | n | played, against his season average | old card | new |
| --- | --- | --- | --- | --- |
| up a line or more on his last 5 | 1,172 | +1.22 | +0.80 | +1.15 |
| down a line or more | 1,040 | −0.70 | −0.45 | −0.72 |
| up on the power play | 594 | +0.99 | +0.18 | +0.91 |
| down on the power play | 573 | −0.44 | +0.04 | −0.48 |
| 6+ minutes open in his group (regulars out) | 3,447 | +0.98 | +0.30 | +0.96 |
| 6+ minutes over | 2,259 | −0.68 | −0.21 | −0.73 |

(That table is read on the fit's own games.) Fitted before each window and scored on it, the average miss in minutes:

| window | season average | old card | new | line movers, old → new | power-play movers, old → new |
| --- | --- | --- | --- | --- | --- |
| Nov 10-23 | 1.90 | 1.80 | 1.77 | 1.95 → 1.90 | 1.83 → 1.78 |
| Nov 24 - Dec 6 | 1.94 | 1.83 | 1.76 | 2.02 → 1.88 | 1.92 → 1.77 |
| Dec 7-20 | 1.81 | 1.72 | 1.68 | 1.88 → 1.79 | 1.74 → 1.69 |

The formula and its constants are `EXP_TOI_FIT` in `lib/nhl-data/expected-toi.js`. Back-to-backs, home ice and boosted
trees added nothing. **Most skaters still read close to their average**, because they play close to it when nothing
changes; a game's own swing (score, penalties, injuries) is the 1.7 minutes left, and nothing known before it reads that.

Limits: the stored lines are settled by the box score after the game, and the dressed eighteen are who played, so a
late change before puck drop costs the live figure a little of this. Display only: the model still uses
`projectedToiFromLineup`; moving it over changes its gates and wants its own test.
