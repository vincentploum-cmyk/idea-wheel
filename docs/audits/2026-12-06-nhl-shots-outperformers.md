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

## 6. The windows, rebuilt exactly (Vincent: "you can rebuild a last 5, last 10 and last 15 with the season data")

PropFinder's season table is stored for every slate, for the teams playing. Per-game figure × games played = the total
allowed going into that game; the difference between a team's totals at game k and game k − w, over w, is its last-w
table. Against the live L5 / L10 / L15 files (as of 12-06, the 12 teams on that slate, 48 cells a window): mean error
0.016 / 0.008 / 0.006 of a shot, largest 0.05 (STL to RW 7.68 against 7.7, OTT 7.91 against 7.9). So sections 2–3's
"rebuild" caveat is gone for what follows: 6,522 games since Nov 6 carry all four windows.

| Opponent rank at his position, 1–3 | Got / board | 3+ said → hit | Attempts / own average |
| --- | --- | --- | --- |
| Last 5 | 1.040 | 22.0 → 22.9 | 1.04 |
| Last 10 | 1.092 | 21.9 → 24.7 | 1.08 |
| Last 15 | 1.107 | 22.0 → 25.2 | 1.11 |
| Season | 1.139 | 21.9 → 26.8 | 1.14 |

(Everything else 1.02–1.05.) The windows agree most of the time; what matters is whether they all do:

| Windows (5 / 10 / 15 / season) with the opponent top 5 | Games | Got / board | 4+ |
| --- | --- | --- | --- |
| 0 | 4,653 | 1.035 | 9.8% |
| 1 | 778 | 0.991 | 8.0% |
| 2 | 307 | 1.002 | 10.1% |
| 3 | 386 | 1.012 | 10.1% |
| all 4 | 398 | 1.187 | 13.8% |

A last-10 top-three spot the season table ranks 6–12 (80 games) ran 0.98 — a hot ten games alone is nothing (OTT to RW
on 12-06: #1 over ten, #17 on the season). A season top-three spot with the last ten at 6–12 still ran 1.125 (68).

## 7. Missed shots (Vincent: "a player that had a great matchup but was not able to aim right is still a good read")

The stored rows carry them: `iff` (unblocked attempts) − `sog`. ESPN is not needed.

- The matchup shows cleaner in attempts than in shots: season rank 1–3 → 1.14× his own attempts, 30–32 → 0.91×. The share
  of attempts that reach the net is the same at every rank (0.65–0.69): the opponent moves volume, not aim.
- Aim goes back to the average, and the board does not know it: regulars (board 1.2+) who have put under 60% of their
  unblocked attempts on net ran **1.082×** the board (1,408 games), 74%+ ran **0.969×** (1,222).
- The recent version is weaker: on-net share over the last five 15+ points under his season, 1.057× (409); a last game
  with 2+ extra attempts and no extra shots, 1.064× (65).

## 8. The read with both, walked forward (trained on earlier dates only, refit every 4 days, Nov 16 – Dec 5, 4,348 games)

λ = board^0.90 × 1.07 × 1.16 (top 5 in all four windows) × (on-net share / 0.66)^−0.42

| Read | Poisson loss | Brier 3+ | The 5 a night it lifts most over the board (regulars, 85) |
| --- | --- | --- | --- |
| Board | 0.7797 | 0.15234 | – |
| + shrink | 0.7763 | 0.15185 | board 1.54, got 1.64 |
| + sustained spot | 0.7753 | 0.15185 | board 1.91, got 1.99 |
| + aim | 0.7742 | 0.15154 | **board 2.06, got 2.65; beat the board 60%, 3+ 52%** |

All regulars: beat the board 46%, 3+ 35%. Adding the line, ice time, LW and home terms made the loss worse.

Two-shot forwards (board 1.6–2.6, 1,545 games: 3+ 34%, 4+ 17%): top 5 in all four windows 45% / 27% (95); under 60% on
net 41% / 21% (225); 74%+ on net 29% / 13% (165). Shooters at 3.0+ (207) ran 0.94× whatever the spot.

Three weeks of test games and 85 calls: a lead worth wiring in behind a flag and grading nightly, not yet a number to
replace the board's.

## 9. Last season (Vincent: "can you test it on last season?")

2025-26 regular season, 36,199 skater-games (Nov 10 – Apr 16). PropFinder's daily tables are stored only from Feb 24, so the
opponent tables here are built from the site's stored rows (their positions, not PropFinder's labels), and the yardstick
is the skater's own average going in (no board read is stored for that season). The formula of section 8 is applied as
fitted on 2026-27, nothing refitted.

| | 2025-26 | 2026-27 (same method, Nov 6 – Dec 5) |
| --- | --- | --- |
| Opponent top 5 in all four windows, got / own average | 1.053 (1,315) | 1.189 (451) |
| … in two or three windows | 1.044 – 1.054 | 0.986 – 1.061 |
| Bottom 5 in all four windows | 0.871 (1,549) | 0.948 (302) |
| Under 60% of attempts on net (regulars) | 1.083 (2,542) | 1.124 (591) |
| 74%+ on net | 0.859 (1,589) | 0.851 (571) |
| The 5 the formula lifts most a night: got / average | 1.007 (620) | 1.299 (110) |
| … 3+ | 30.6% (all regulars 35.7%) | 41.8% (33.5%) |

- **Aim holds**, the same size in both seasons.
- **The sustained soft spot is worth about 5%, not 19%**: this season's figure is a hot month. The tough end was the
  larger effect in 2025-26 (−13%).
- **The five-a-night list does not repeat**: level with the average last season. It is not a list to bet from.
- The formula still scores a little better than the plain average in both seasons (loss 0.7376 → 0.7341 in 2025-26).

## 10. What changed (Vincent, 2026-12-06: "just incorporate it in the current site")

The aim term went into the shots read (`SHOTS_AIM`, `aimTerm` in `lib/nhl-data/picks-pure.js`): λ × (his on-net share /
0.655)^−0.40, the share held to 0.70 .. 1.35 of the league's (×1.15 .. ×0.89). Fitted over the shipped read on 12,622
skater-games of 2026-27 with a level term that was not kept (the board's level is the calibration's business); a shrink
of his share toward the league's (k = 10 .. 80 attempts) scored worse walked forward than none.

| On-net share (regulars) | Games | Got / read before | after (level left in) |
| --- | --- | --- | --- |
| under 60% | 1,408 | 1.082 | 1.01 |
| 60–67% | 2,592 | 1.023 | 1.01 |
| 67–74% | 2,392 | 0.998 | 1.03 |
| 74%+ | 1,222 | 0.969 | 1.04 |

Walked forward weekly from Nov 1 (8,145 games): loss 0.7559 → 0.7541, Brier on 3+ 0.14936 → 0.14911.

Not changed: the matchup terms (a sustained soft spot is worth ~5% over two seasons and the cell and team terms already
read the opponent), and no list was added (section 9: the five-a-night pick did not repeat on 2025-26). The goals read
is untouched.

## 11. Comparable players against that team at that venue (Vincent: "similar players that played against that team at that venue?")

For each game, the earlier games of other skaters at his position against tonight's opponent (8+ needed), as their
shots over their read; narrowed to the same venue, to his volume tier (under 1.3 / 1.3–2.2 / over), to his line tier.
Hottest fifth of comps against the coldest fifth, tonight's shots over the yardstick:

| Comps | 2026-27, over the board | 2025-26, over his average |
| --- | --- | --- |
| Everyone at his position, any venue | 1.090 / 1.012 | 1.038 / 0.930 |
| … same venue | 1.055 / 1.005 | 1.042 / 0.942 |
| Similar volume, any venue | 1.114 / 1.016 | 1.077 / 0.938 |
| Similar volume, same venue | 1.082 / 1.005 | 1.049 / 0.960 |
| Similar volume, the other venue | 1.073 / 1.051 | 1.083 / 0.946 |

Narrowing loses more in sample than it gains: the same-venue read carries over less than the any-venue one in both
seasons, and in 2025-26 the other venue's comps predicted as well as the same venue's. The widest group is the position
table the read already has. Nothing built.

## 12. From the other side: what precedes a short night (Vincent: "what is required for a player to not get to a goal / avg shots?")

Forwards averaging 2+ shots going in (10+ games), tables from the stored rows, yardstick his own average. A dud = 0 or 1
shots. 2025-26: 8,006 games, dud 31.6%, got / average 0.965. 2026-27 (Nov 6 – Dec 5): 1,454, 32.5%, 0.913.

What a dud night was: attempts at 0.59× his usual (0.55× this season); 47% of duds had 0–2 attempts, 32% had 4+ that
were blocked or missed; ice time 0.6 minutes under his season, and only 26% of duds came with 2+ minutes less. He mostly
did not shoot; he rarely lost the ice time.

| Going in (2025-26; 2026-27 beside it where the sample allows) | Games | Dud | Got / average |
| --- | --- | --- | --- |
| Opponent bottom 5 at his position in all four windows | 318 | 36.8% | 0.835 |
| Opponent 25–32 for shots allowed overall | 2,000 | 34.6% | 0.897 (0.869) |
| Opponent 1–8 | 2,046 | 28.7% | 1.017 (0.991) |
| On the third line tonight | 945 | 37.0% | 0.938 |
| On the fourth line | 108 | 48.1% | 0.792 |
| Ice time over his last five 1+ minutes under his season | 1,549 | 34.4% | 0.92 |
| Away | 4,023 | 32.3% | 0.933 (0.892) |
| Home | 3,983 | 30.9% | 0.998 (0.935) |
| Away on a back-to-back | 850 | 32.4% | 0.914 |
| 72%+ of attempts on net | 930 | 33.1% | 0.900 (0.843) |
| Opponent on a back-to-back | 1,318 | 28.5% | 1.008 (0.992) |
| Three or more days off | 484 | 29.1% | 1.019 |

Goals, forwards at 0.3+ a game (6,114 games, scored in 30.1%): third line 21.8%; a line below his usual 27.2%; ice time
down 1+ minute over five 27.1%; away on a back-to-back 28.2%; 72%+ on net 27.6%; three days off 33.3%. The opponent's
goals-allowed rank moved nothing (30.5% against the leakiest eight, 31.2% against the tightest), nor did a drought (no
goal in five: 30.9%).

Against the board this season (section 2) most of this is already in the read (ice time, home, back-to-back, the
opponent, now aim): what is left is ice time down 2+ minutes over five (0.98× the board against 1.04× for the rest),
away (1.02× against 1.06×) and the 3.0+ reads (0.93×). No condition takes a regular's dud rate past 37% short of a
fourth-line slot: a short night is mostly not visible before the game. Nothing built.
