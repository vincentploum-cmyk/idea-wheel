# New linemates in the goals number (2026-12-22)

Vincent: *Implement the new linemates logic.* Shipped: x1.10 goals for a forward whose two linemates tonight shared his line in 25% or less of his
last five games (`NEW_MATES`). 16,409 skater-games of 2026-27, Oct 9 to Dec 21; posted lines.

The first look used 5v5 time together. The posted lines of the stored games say the same (correlation 0.94) and are there every morning.

**Forwards with both linemates known, goals against the board (its x1.25 promotion bump in)**

| Shared of his last five | Games | Goals | Said | |
| --- | --- | --- | --- | --- |
| none | 481 | 105 | 106.0 | x0.99 |
| up to 20% | 882 | 226 | 192.5 | x1.17 |
| 21 to 40% | 1,219 | 289 | 264.7 | x1.09 |
| 41 to 60% | 2,100 | 513 | 503.4 | x1.02 |
| 61 to 80% | 1,663 | 408 | 408.3 | x1.00 |
| over 80% | 2,637 | 669 | 722.9 | x0.93 |

- At 25% or less: 331 on 298.5 (x1.11, z 1.6); by stretch x1.18, 0.85, 1.18, 1.12. Line 1 x1.29, line 2 x1.08, line 3 x1.02, line 4 x0.86.
- Dealt at random among forwards on the same line the same night, a trend this steep comes up 0.8% of the time.
- Shots x1.01, defensemen's goals x0.93: left alone.

**As a change** (Poisson log score, on all skaters or forwards as noted)

- Fixed x1.10, all skaters: +0.71 on the first half, +0.99 on the second (z 0.9). x1.05 +0.53 / +0.70, x1.15 +0.56 / +0.92.
- The factor learned on one half and scored on the other: +0.74 / +1.01 (forwards).
- **Learned week by week on earlier games only: -0.84, 6 weeks of 10. No gain.** October's factor was too high (1.30, then 1.17).
- The night's top five scored 42.5% against 42.8%, the top ten 39.4% both, the top three 44.0% against 45.8% (3 to 4 men over 72 nights).
- Sliding with the share, cutting settled lines too: week by week +1.86 (z 0.6), but +2.92 / +0.04 by half and the top ten 38.4% against
  39.4%. Not taken; the next form to try with more games.

So the effect is likely, its size is not settled, and the number moves little: about 19 forwards a night, 0.30 to 0.33. The live code replayed
over the season bumps 1,360 games, 331 goals on 298.2, 328.0 with the bump.
