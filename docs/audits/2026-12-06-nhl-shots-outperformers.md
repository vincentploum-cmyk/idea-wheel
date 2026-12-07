# NHL shots: who beat the board, and why (2026-12-06)

Vincent, 2026-12-06, after Benson (7 at SEA), Bourque (4 at STL), Slafkovský (5 v OTT), Sennecke (4) and Gauthier (2 v WPG):
"make sure that we can predict this pregame" and "reverse engineer every single player that outperformed the model this year".

Data: the site's own. `data/rows/20262027.json` (17,100 skater rows), the scorecard's graded player-games with the board's
shots read (`studyS`, the read Best bets runs on at weight 1; 15,428 joined, Oct 1 – Dec 5), and PropFinder's season
table by position as stored per slate (`data/slates/<date>/season.xlsx`). The last-10 table was not kept per day until
this date (`PF_OPPONENTS_DAY`), so every last-10 figure here is a rebuild and is marked so.

## 1. Players

587 skaters with 12+ graded games. Board total 22,185 shots, actual 23,005 (+3.7%).

- Beyond chance (z ≥ 2, Poisson with 1.25 overdispersion): **8 over, 0 under**; chance alone gives about 14 each. The
  spread of z is 0.74, narrower than luck. Over: Kartye, Christiansen, Martone, Beck, C. Brown, C. Hutson, Toews, Jankowski.
- No persistence: first-half ratio against second-half ratio correlates at −0.27. The 122 players 20%+ over in their first
  half ran 0.96× in the second; the 122 who were 15%+ under ran 1.16×. The read catches up by itself.
- What the over group shares: ice time rising through the season (+1.2 minutes second half over first for z ≥ 2, +0.7 for
  z 1–2, 0.0 for the middle). Nothing else separates them (line, PP shots, attempts per shot).

So there is no list of players the board cannot see. A per-player correction would chase noise.

## 2. Games: where the board is off (12,622 games, 5+ played going in; baseline +4%)

| Cut | Games | Got / board |
| --- | --- | --- |
| PropFinder season rank at his position 1–3 | 1,204 | 1.086 |
| … 4–5 | 801 | 1.042 |
| … 6–8 | 1,236 | 1.020 |
| … 30–32 | 1,173 | 1.039 |
| Forward a full line above his usual | 600 | 1.111 |
| Last game's ice time 3+ minutes over his season | 1,108 | 1.076 |
| Left wings (C 1.023, RW 1.015, D 1.041) | 2,836 | 1.078 |
| Home (away 1.023) | 6,267 | 1.055 |
| Board under 1.0 | 3,103 | 1.185 |
| Board 3.0+ | 454 | 0.930 |
| Shots cold, last 3 under 60% of season | 1,173 | 1.085 |

- The matchup is priced except at the very top: a top-three spot is worth about 5% more than the board gives, ranks 4–8
  nothing. The tough end is priced right on the board (the raw run was 7 points low there; the board is not).
- The board is too spread: low reads run over, 3.0+ reads run 7% under (3+ said 66%, hit 60%).
- A cold run does not carry: cold shooters ran over the board, not under.

## 3. A correction, walked forward (weekly from Nov 1, 8,145 test games)

| Read | Poisson loss | Brier 3+ | Top 10 a night, 3+ | 50%+ calls: said / hit |
| --- | --- | --- | --- | --- |
| Board | 0.7559 | 0.14936 | 59.6% | 59.7 / 56.1 (522) |
| Scale + shrink (λ^0.856 × 1.11) | 0.7541 | 0.14901 | 59.6% | 58.0 / 56.9 (406) |
| + top-3 spot, line up, ice time up | 0.7539 | 0.14898 | 60.0% | 58.0 / 56.9 (411) |
| + LW, home, D, cold, ice time down | 0.7540 | 0.14893 | 62.7% | 58.4 / 56.4 (433) |

Each factor is worth 3–6% on λ. Together they move the loss in the fourth decimal; the top-ten gain is 8 hits on 260.
Nothing here turns a 2-shot winger into a 50% play: in a top-three spot he lands 3+ about 39–42% and 4+ about 21–23%
(32% and 15% otherwise), which is a price play from about +150 and +355.

## 4. The five games

| Player | Spot (PropFinder last 10, as on the rink) | Soft spots | Board | 3+ | Got |
| --- | --- | --- | --- | --- | --- |
| Slafkovský | OTT #1 to RW | listed | 1.99 | 33% | 5 |
| Bourque | STL #6 to RW | no (cut is top 5) | – | – | 4 |
| Benson | SEA #8 to LW | no | 2.38 | 41% | 7 |
| Sennecke | – | no | 2.69 | 48% | 4 |
| Gauthier | WPG #15 to LW | no | 3.80 | 67% | 2 |

## 5. What was wrong in the session

The first answers were given off NHL box scores and rebuilt tables, not the site's PropFinder tables: Bourque's matchup
was called neutral when the site showed RW #6 and the RW1 slot #4. The store read route and the token on GETs
(`docs/claude/nhl.md`) exist so that does not happen again. Rebuilt last-10 tables differ from PropFinder's on 23 of 128
cells by more than half a shot (site rows) — never use one where the stored table exists.

No model number changed.
