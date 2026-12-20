# The opponent's rank at the slot, checked on this season (2026-12-20)

Vincent, 2026-12-20, of the rink head "WPG allows few goals · 2.67 a game over its last 15 · #26 of 32 · most to the C3
(0.38 a game, #1 at that slot) · tonight Steel · 2nd the C1 (0.32 a game, #21 at that slot) · tonight Johnston": *can you
check in what extent it makes an impact of where the opponent is listed in terms of allowed goals / shots for that
position?*

The site's stored rows only (`data/rows/2026-27`, 80 nights, Sep 29 to Dec 19, 20,664 skater-games, pulled by
`tools/audit/b2b/pull.py`), this season only. Every night was replayed as the slate built it that morning
(`tools/audit/slot-rank/nhl_slot_rank.mjs`):

- **The slot table:** `defenseBySlot` + `slotBoard`, this season's games before the date, both venues, a cell from 3
  skater-games, rank 1 = gives the most. The slot is the posted line (`pos` + `line` on the row).
- **The position table** beside it (`positionAllowed`).
- **Two reads of the skater:**
  - **his own rate:** `project` with no opponent;
  - **the board's read:** the study read with the opponent's position table and team in it. This is what Best bets, the
    chips and the shuffle print (`board-reads.js`).

The replay gives the Dec 20 slate's head exactly: WPG's C3 0.378 (#1 of 32), C1 0.324 (#21), 2.67 goals over its last 15
(#26). The grading script is `tools/audit/slot-rank/nhl_slot_rank.py`. Nothing on the site changed.

The "#N at that slot" figure reads the team's **season to date**. Only the verdict before it ("2.67 a game over its last
15") is on the last 15 games (`ALLOWS_LAST_N`).

## In one paragraph

**It makes no difference beyond what the board already prints.**

- **Shots:** skaters facing a team ranked #1-4 at their slot shot 1.007 of the board's read. Skaters facing #29-32 shot
  0.997.
- **Goals:** 1.003 against 1.046 of the board's read.
- **Against his own rate alone,** the shots rank does sort: +4.9% at #1-4, -5.7% at #29-32. That comes from the opponent's
  position table, which the board's read already carries. With the position cell beside it, the slot cell's term is
  -0.02 [-0.10, +0.06].
- **The goals rank** does not sort even against his own rate (+6.5%, -5.3%, +5.9%, -0.8% … +0.2% down the bands).
- **The two skaters the head names** land at the board's read: shots 0.988 and 0.995, 3+ SOG said 37.7% and landed 37.2%.
  The goals "most" skater landed 0.895 of his read.
- **Most of the gap between teams at a slot is luck.** About a quarter of it is real for shots and a tenth for goals. For
  goals, a team's odd games against its even games correlate -0.02 at the slot.
- **WPG's C3:** 0.38 goals a game is 14 goals in 37 skater-games where the league's C3 gives 6.5. Once the luck is out it
  is about 1.1-1.4× the league, not 2.2×.

## A. Shots, by the opponent's rank at the slot

Skater-games against a ranked cell (28+ teams ranked), the whole season. `cell / lg` is the median of the opponent's cell
over the league's mean at that slot:

| Rank | Skater-games | Cell / lg | Shots | His own rate | Actual / own | Board's read | Actual / board |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1-4 | 2,172 | 1.31 | 1.628 | 1.552 | 1.049 | 1.617 | 1.007 |
| 5-8 | 2,136 | 1.16 | 1.563 | 1.548 | 1.010 | 1.579 | 0.990 |
| 9-12 | 2,108 | 1.09 | 1.624 | 1.570 | 1.035 | 1.586 | 1.024 |
| 13-16 | 2,155 | 1.02 | 1.544 | 1.561 | 0.990 | 1.565 | 0.987 |
| 17-20 | 2,021 | 0.96 | 1.563 | 1.555 | 1.005 | 1.550 | 1.008 |
| 21-24 | 2,043 | 0.90 | 1.543 | 1.571 | 0.982 | 1.549 | 0.996 |
| 25-28 | 2,024 | 0.83 | 1.497 | 1.549 | 0.967 | 1.507 | 0.994 |
| 29-32 | 2,018 | 0.69 | 1.460 | 1.549 | 0.943 | 1.464 | 0.997 |

- **The board's read already moves with the rank** (1.617 down to 1.464 on own rates that are flat at 1.55). It moves by
  as much as the actual shots do.
- **From Nov 15** (cells of 15-37 games, as now): #1-4 read 1.087 of his own rate and 1.042 of the board's, #29-32 0.958 and
  1.013. The #1 rank alone read 0.948 of the board's to Nov 14 and 1.100 after. #1-3 read 0.957 and 1.047. The sign flips
  between the halves.

## B. Goals, by the opponent's rank at the slot (goals allowed)

| Rank | Skater-games | Cell / lg | Goals | His own rate | Actual / own | Board's read | Actual / board |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1-4 | 2,303 | 1.91 | 0.187 | 0.176 | 1.065 | 0.187 | 1.003 |
| 5-8 | 2,288 | 1.43 | 0.174 | 0.184 | 0.947 | 0.186 | 0.934 |
| 9-12 | 2,195 | 1.17 | 0.191 | 0.180 | 1.059 | 0.180 | 1.060 |
| 13-16 | 2,117 | 0.99 | 0.178 | 0.179 | 0.992 | 0.176 | 1.007 |
| 17-20 | 2,215 | 0.83 | 0.163 | 0.180 | 0.908 | 0.176 | 0.931 |
| 21-24 | 2,147 | 0.66 | 0.177 | 0.180 | 0.987 | 0.176 | 1.011 |
| 25-28 | 1,920 | 0.50 | 0.189 | 0.190 | 0.998 | 0.184 | 1.026 |
| 29-32 | 1,492 | 0.29 | 0.195 | 0.195 | 1.002 | 0.186 | 1.046 |

- **The cells span 0.29× to 1.91× the league,** and the goals that followed do not move with them.
- **From Nov 15** #1-4 read 1.163 of his own rate and 1.099 of the board's. But #5-8 read 0.942 and 0.934, and #29-32
  1.008 and 1.063. #1-3 read 0.925 of the board's to Nov 14 and 1.062 after. #30-32 read 1.137 and 1.102, more than the
  read in both halves, the wrong way for the rank.

## C. The fit

A Poisson fit of the night's count on the log of the opponent's slot cell over the league's, offset by each read. 95%
intervals are from a date-cluster bootstrap.

| Stat | Over | Slot cell alone | Slot cell, position cell beside | Position cell |
| --- | --- | --- | --- | --- |
| Shots | his own rate | +0.114 [+0.052, +0.177] | -0.017 [-0.099, +0.055] | +0.387 [+0.245, +0.518] |
| Shots | the board's read | -0.004 [-0.063, +0.055] | -0.018 [-0.099, +0.053] | +0.043 [-0.099, +0.171] |
| Goals | his own rate | +0.016 [-0.054, +0.096] | +0.006 [-0.075, +0.098] | +0.034 [-0.144, +0.216] |
| Goals | the board's read | -0.040 [-0.106, +0.038] | -0.002 [-0.080, +0.089] | -0.132 [-0.290, +0.031] |

- **Shots:** the slot cell is a noisier copy of the position cell. It carries +0.114 alone and nothing once the position
  cell sits beside it.
- **The board's read** leaves nothing for either cell to add.
- **The halves agree:** shots over the board -0.024 to Nov 14 and +0.043 from Nov 15, both intervals across zero. Goals
  -0.054 and -0.019.

## D. The two skaters the rink head names

Each team's two highest raw cells, against the board's read:

| Stat | Skater | Skater-games | Read | Actual / read | By half | Said | Landed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Shots | most | 966 | 2.22 | 0.988 [0.950, 1.027] | 0.996 · 0.979 | 3+ 37.7% | 37.2% |
| Shots | 2nd | 963 | 2.17 | 0.995 [0.949, 1.048] | 0.986 · 1.004 | 3+ 36.6% | 36.6% |
| Shots | the rest | 14,748 | 1.47 | 1.002 [0.989, 1.015] | 0.999 · 1.005 | 3+ 19.4% | 20.1% |
| Goals | most | 970 | 0.33 | 0.895 [0.793, 0.987] | 0.760 · 1.025 | 1+ 27.6% | 25.6% |
| Goals | 2nd | 962 | 0.31 | 1.038 [0.927, 1.166] | 1.099 · 0.978 | 1+ 26.2% | 27.9% |
| Goals | the rest | 14,745 | 0.16 | 1.009 [0.968, 1.047] | 1.012 · 1.005 | 1+ 14.5% | 14.5% |

- **The head's skaters are the good ones** (a 2.2-shot read against 1.5) because the raw leader is mostly a first-line or
  top-pair slot, where the shots go against every team. They land where the board says.
- **The goals "most" skater** landed under his read, 0.76 to Nov 14 and 1.03 after.

## E. How much of the spread between teams is real

On the season to Dec 19 (the table the Dec 20 slate read), cells of 10+ skater-games. **Reliability** is the share of the
cells' variance across teams that is left once the scatter their skater-games alone would give is taken out. **Odd / even**
correlates each team's odd-numbered games against its even ones.

| Stat | Table | Reliability | By cell | Odd / even r |
| --- | --- | --- | --- | --- |
| Shots | slot | 0.23 | 0.00 (C4, RW3) to 0.44 (RW2) | 0.14 |
| Shots | position | 0.53 | 0.47 to 0.65 (D) | 0.40 |
| Goals | slot | 0.10 | 0.00 at 9 of 15 slots, 0.30 at C3 | -0.02 |
| Goals | position | 0.14 | 0.00 (C, D) to 0.39 (RW) | 0.10 |

**Each slot's #1 cell, shrunk by its reliability** (raw over the league's mean, then shrunk):

| Stat | The #1 cells |
| --- | --- |
| Shots | WPG at the C3 1.43 → 1.05; SJS at the C1 1.38 → 1.05; STL at the D2 1.45 → 1.16 |
| Goals | WPG at the C3 2.17 → 1.36 on the C3 column's own 0.30, or about 1.12 on the pooled 0.10 |
| Goals | eight #1 cells shrink to 1.00: SJS C1, C2; CHI C4; CGY D1; PHI D3; SEA LW1; CHI RW2; WPG RW4 |

A #1 at a slot is mostly the team that had the luckiest 35 skater-games there.

## What to do with it

- **The slot ranks in the rink head are information, not a signal.** The board's read already carries what is real
  in them (the opponent's position table). A #1 or a #21 at the slot should not move a pick in either direction.
  The 2026-10-31 audit found the same on last season's box scores. This season's posted lines say it again.
- **Goals are luck.** "Allows the most goals to the C3" leans on about 14 goals, and nine of the fifteen goal columns have no
  team-to-team difference beyond chance this season.
- **Nothing changed.** If the head should carry less weight, the cheapest change is to print the cell shrunk by its
  reliability (WPG C3 "1.1-1.4× the league" in place of "#1"). Or drop the goals rank from the head. That is Vincent's call.
