# Tables: the role-change lag (2026-12-15)

## Assists

7,235 projected player-games with a log (4,870 before 2026-11-24, 2,365 from it). The board's rate rebuilt from the logs (rate a minute, half-life 15, across seasons × this season's minutes) against the board's own `rate`: correlation 1.000, mean 2.64 against 2.64.

The weight the board's memory puts on this season's games: 34% on the fit nights, 56% on the check nights (the rest is last season and before).

| Rate a minute | Fit: deviance gain vs the board, ‰ | Check: deviance gain, ‰ | ± (95%, by night) | Check MAE | Check bias |
| --- | --- | --- | --- | --- | --- |
| The board (half-life 15, across seasons) | -0.0 | +0.0 | 0.0 | 1.307 | -0.028 |
| Half-life 10, across seasons | -4.1 | -1.6 | 3.9 | 1.307 | -0.022 |
| Half-life 8, across seasons | -9.0 | -5.0 | 6.6 | 1.308 | -0.018 |
| Half-life 5, across seasons | -27.2 | -19.9 | 13.8 | 1.314 | -0.007 |
| This season only, last season at 3 games' weight | -35.0 | -6.4 | 11.6 | 1.305 | -0.003 |
| This season only, last season at 5 games' weight | -20.7 | -1.4 | 8.9 | 1.303 | -0.006 |
| This season only, last season at 10 games' weight | -11.0 | +1.8 | 6.4 | 1.303 | -0.014 |
| This season only, last season at 20 games' weight | -11.4 | -1.9 | 6.8 | 1.309 | -0.024 |

What the board's miss follows (Poisson, the board's projection as the offset, each read alone; the elasticity is how much of the gap the board leaves on the table):

| Read | Elasticity on the fit (z) | Check: deviance gain, ‰ | ± | Elasticity on every night (z) |
| --- | --- | --- | --- | --- |
| this season over the memory | +0.00 (+0.1) | -3.2 | 3.0 | +0.02 (+0.8) |
| his last five over the memory | -0.02 (-0.5) | -3.6 | 3.1 | +0.01 (+0.4) |
| potAst last five over its memory | +0.12 (+2.5) | -1.6 | 4.2 | +0.13 (+3.4) |

The board's miss by how far this season's rate a minute sits from last season's (players with 8+ games this season and 20+ last season), every night:

| This season over last | Player-games | Players | Board projection | Got | Miss | Miss, check nights |
| --- | --- | --- | --- | --- | --- | --- |
| under 0.8 | 1,057 | 162 | 2.05 | 2.06 | +0.01 | -0.02 (474) |
| 0.8–0.9 | 549 | 144 | 3.13 | 3.11 | -0.02 | -0.11 (293) |
| 0.9–1.1 | 1,099 | 206 | 3.07 | 3.13 | +0.06 | -0.04 (525) |
| 1.1–1.25 | 467 | 124 | 2.82 | 2.73 | -0.10 | -0.02 (235) |
| 1.25 and up | 711 | 104 | 2.31 | 2.33 | +0.02 | -0.10 (336) |

The next game after a run: the board's miss by his last five over its memory (rate a minute; 5+ games this season), every night and the check nights:

| Last five over the memory | Player-games | Board projection | Got | Miss | Check: n | Check: miss | Opportunity's last five over its memory, same bins: n | miss |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| under 0.6 | 690 | 1.21 | 1.21 | +0.00 | 298 | -0.07 | 211 | -0.10 |
| 0.6–0.8 | 941 | 2.46 | 2.43 | -0.03 | 360 | -0.10 | 840 | -0.08 |
| 0.8–1.25 | 3,150 | 3.00 | 3.03 | +0.03 | 1,262 | -0.02 | 3,821 | +0.02 |
| 1.25–1.5 | 642 | 2.26 | 2.26 | +0.00 | 255 | -0.06 | 595 | +0.12 |
| 1.5 and up | 275 | 1.53 | 1.61 | +0.08 | 106 | +0.10 | 198 | +0.06 |

The top quarter by projection alone (projected 3.5+):

| Last five over the memory | Player-games | Board projection | Got | Miss | Check: n | Check: miss |
| --- | --- | --- | --- | --- | --- | --- |
| under 0.8 | 245 | 4.95 | 4.89 | -0.05 | 78 | +0.06 |
| 0.8–1.15 | 927 | 5.30 | 5.27 | -0.02 | 390 | +0.04 |
| 1.15–1.3 | 196 | 5.15 | 5.08 | -0.07 | 75 | +0.06 |
| 1.3 and up | 89 | 4.88 | 5.08 | +0.20 | 31 | +0.08 |

A player's miss on the fit nights against his miss on the check nights (as a share of his projection; 262 players with 8+ and 5+ games): correlation -0.01, slope -0.01. The third most under-projected on the fit nights (got +26% over the board) got -5% on the check nights; the third most over-projected (-22%) got -4%.

His own running miss as a correction (the board × (got + K) / (projected + K) over his projected games this season before the night; K in the stat's units):

| K | Fit: deviance gain, ‰ | Check: deviance gain, ‰ | ± | Check MAE | Check bias |
| --- | --- | --- | --- | --- | --- |
| 5 | -69.8 | -42.6 | 20.4 | 1.347 | -0.150 |
| 10 | -42.1 | -30.3 | 15.9 | 1.337 | -0.136 |
| 20 | -22.8 | -19.3 | 11.7 | 1.327 | -0.118 |
| 40 | -11.0 | -10.7 | 8.1 | 1.319 | -0.098 |
| 80 | -4.7 | -4.8 | 5.3 | 1.313 | -0.078 |
| 160 | -1.8 | -1.7 | 3.3 | 1.309 | -0.061 |

The largest misses by player this season (projected player-games, his total got − projected, then a game):

| Player | Games | Projected a game | Got a game | Miss a game | This season / last, rate a minute | Last five a game |
| --- | --- | --- | --- | --- | --- | --- |
| franz wagner | 23 | 5.9 | 7.7 | +1.8 | 1.89 | 6.6 |
| immanuel quickley | 21 | 5.8 | 7.6 | +1.8 | 1.30 | 11.6 |
| cooper flagg | 22 | 5.6 | 7.0 | +1.4 | 1.51 | 8.6 |
| alperen sengun | 23 | 6.2 | 7.5 | +1.3 | 1.20 | 7.8 |
| davion mitchell | 24 | 7.6 | 8.6 | +1.0 | 1.09 | 8.6 |
| anthony black | 19 | 4.0 | 5.3 | +1.2 | 1.35 | 4.8 |
| fred vanvleet | 21 | 4.9 | 5.9 | +1.0 | — | 6.6 |
| amen thompson | 24 | 3.9 | 3.0 | -0.8 | 0.66 | 2.6 |
| ausar thompson | 22 | 4.8 | 5.6 | +0.9 | 1.64 | 7.2 |
| jusuf nurkic | 7 | 4.9 | 7.7 | +2.8 | 2.10 | 7.4 |
| josh giddey | 22 | 8.1 | 9.0 | +0.9 | 1.08 | 7.8 |
| jaden mcdaniels | 25 | 3.1 | 3.8 | +0.8 | 1.35 | 4.0 |
| keyonte george | 25 | 6.0 | 6.7 | +0.7 | 1.02 | 6.6 |
| kyrie irving | 19 | 4.1 | 5.0 | +0.9 | — | 6.4 |
| ja morant | 10 | 6.4 | 4.7 | -1.7 | 0.52 | 3.6 |

## Points

7,231 projected player-games with a log (4,866 before 2026-11-24, 2,365 from it). The board's rate rebuilt from the logs (rate a minute, half-life 15, across seasons × this season's minutes) against the board's own `rate`: correlation 1.000, mean 11.43 against 11.44.

The weight the board's memory puts on this season's games: 34% on the fit nights, 56% on the check nights (the rest is last season and before).

| Rate a minute | Fit: deviance gain vs the board, ‰ | Check: deviance gain, ‰ | ± (95%, by night) | Check MAE | Check bias |
| --- | --- | --- | --- | --- | --- |
| The board (half-life 15, across seasons) | +0.0 | -0.0 | 0.0 | 4.339 | +0.153 |
| Half-life 10, across seasons | -2.7 | +1.9 | 2.9 | 4.333 | +0.210 |
| Half-life 8, across seasons | -6.2 | +1.0 | 5.0 | 4.336 | +0.248 |
| Half-life 5, across seasons | -20.1 | -6.7 | 10.4 | 4.354 | +0.331 |
| This season only, last season at 3 games' weight | -31.6 | -0.0 | 10.1 | 4.333 | +0.353 |
| This season only, last season at 5 games' weight | -19.3 | +1.4 | 8.5 | 4.334 | +0.314 |
| This season only, last season at 10 games' weight | -10.5 | -0.8 | 6.7 | 4.343 | +0.242 |
| This season only, last season at 20 games' weight | -10.0 | -9.4 | 6.9 | 4.371 | +0.158 |

What the board's miss follows (Poisson, the board's projection as the offset, each read alone; the elasticity is how much of the gap the board leaves on the table):

| Read | Elasticity on the fit (z) | Check: deviance gain, ‰ | ± | Elasticity on every night (z) |
| --- | --- | --- | --- | --- |
| this season over the memory | -0.01 (-0.6) | +0.1 | 2.6 | +0.02 (+1.3) |
| his last five over the memory | +0.04 (+1.8) | +1.8 | 2.2 | +0.08 (+4.2) |
| usg last five over its memory | +0.06 (+1.5) | +1.7 | 2.3 | +0.13 (+4.5) |

The board's miss by how far this season's rate a minute sits from last season's (players with 8+ games this season and 20+ last season), every night:

| This season over last | Player-games | Players | Board projection | Got | Miss | Miss, check nights |
| --- | --- | --- | --- | --- | --- | --- |
| under 0.8 | 927 | 141 | 7.91 | 7.84 | -0.08 | -0.55 (406) |
| 0.8–0.9 | 765 | 160 | 11.20 | 11.66 | +0.45 | +0.30 (398) |
| 0.9–1.1 | 1,524 | 214 | 12.83 | 13.15 | +0.32 | +0.24 (725) |
| 1.1–1.25 | 469 | 105 | 12.00 | 12.54 | +0.53 | +0.73 (241) |
| 1.25 and up | 209 | 43 | 10.57 | 11.20 | +0.62 | +0.96 (98) |

The next game after a run: the board's miss by his last five over its memory (rate a minute; 5+ games this season), every night and the check nights:

| Last five over the memory | Player-games | Board projection | Got | Miss | Check: n | Check: miss | Opportunity's last five over its memory, same bins: n | miss |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| under 0.6 | 357 | 5.32 | 4.73 | -0.60 | 145 | -0.81 | 68 | -1.01 |
| 0.6–0.8 | 905 | 8.42 | 8.49 | +0.06 | 344 | -0.10 | 527 | +0.01 |
| 0.8–1.25 | 4,101 | 11.93 | 12.25 | +0.33 | 1,644 | +0.33 | 4,861 | +0.24 |
| 1.25–1.5 | 295 | 8.66 | 8.96 | +0.30 | 130 | +0.03 | 204 | +0.73 |
| 1.5 and up | 39 | 4.14 | 4.28 | +0.14 | 18 | -0.91 | 36 | +1.04 |

The top quarter by projection alone (projected 14.3+):

| Last five over the memory | Player-games | Board projection | Got | Miss | Check: n | Check: miss |
| --- | --- | --- | --- | --- | --- | --- |
| under 0.8 | 110 | 17.31 | 16.95 | -0.35 | 35 | -0.48 |
| 0.8–1.15 | 1,169 | 19.79 | 20.26 | +0.47 | 447 | +0.49 |
| 1.15–1.3 | 123 | 19.84 | 20.22 | +0.38 | 54 | +1.67 |
| 1.3 and up | 20 | 19.27 | 21.85 | +2.58 | 9 | +5.20 |

A player's miss on the fit nights against his miss on the check nights (as a share of his projection; 261 players with 8+ and 5+ games): correlation +0.03, slope +0.04. The third most under-projected on the fit nights (got +20% over the board) got -0% on the check nights; the third most over-projected (-13%) got +1%.

His own running miss as a correction (the board × (got + K) / (projected + K) over his projected games this season before the night; K in the stat's units):

| K | Fit: deviance gain, ‰ | Check: deviance gain, ‰ | ± | Check MAE | Check bias |
| --- | --- | --- | --- | --- | --- |
| 5 | -142.8 | -44.5 | 24.3 | 4.479 | -0.287 |
| 10 | -104.5 | -35.1 | 20.8 | 4.466 | -0.277 |
| 20 | -70.3 | -26.3 | 17.4 | 4.449 | -0.258 |
| 40 | -42.7 | -17.9 | 13.9 | 4.430 | -0.224 |
| 80 | -23.2 | -10.2 | 10.5 | 4.408 | -0.174 |
| 160 | -11.1 | -4.0 | 7.5 | 4.386 | -0.108 |

## Rebounds

7,230 projected player-games with a log (4,867 before 2026-11-24, 2,363 from it). The board's rate rebuilt from the logs (rate a minute, half-life 20, across seasons × this season's minutes) against the board's own `rate`: correlation 1.000, mean 4.26 against 4.26.

The weight the board's memory puts on this season's games: 29% on the fit nights, 48% on the check nights (the rest is last season and before).

| Rate a minute | Fit: deviance gain vs the board, ‰ | Check: deviance gain, ‰ | ± (95%, by night) | Check MAE | Check bias |
| --- | --- | --- | --- | --- | --- |
| The board (half-life 20, across seasons) | +0.0 | +0.0 | 0.0 | 1.799 | +0.060 |
| Half-life 10, across seasons | -10.3 | -12.2 | 6.0 | 1.811 | +0.085 |
| Half-life 8, across seasons | -16.7 | -18.3 | 8.5 | 1.816 | +0.092 |
| Half-life 5, across seasons | -36.4 | -36.1 | 14.5 | 1.830 | +0.104 |
| This season only, last season at 3 games' weight | -40.9 | -23.9 | 10.1 | 1.820 | +0.087 |
| This season only, last season at 5 games' weight | -26.5 | -16.8 | 8.1 | 1.814 | +0.084 |
| This season only, last season at 10 games' weight | -14.7 | -8.7 | 6.2 | 1.807 | +0.077 |
| This season only, last season at 20 games' weight | -11.9 | -5.3 | 6.9 | 1.804 | +0.068 |

What the board's miss follows (Poisson, the board's projection as the offset, each read alone; the elasticity is how much of the gap the board leaves on the table):

| Read | Elasticity on the fit (z) | Check: deviance gain, ‰ | ± | Elasticity on every night (z) |
| --- | --- | --- | --- | --- |
| this season over the memory | -0.08 (-2.6) | +0.7 | 2.6 | -0.09 (-3.0) |
| his last five over the memory | -0.07 (-2.0) | -0.8 | 3.0 | -0.04 (-1.4) |
| rebCh last five over its memory | -0.02 (-0.5) | -0.3 | 2.4 | +0.03 (+0.6) |

The board's miss by how far this season's rate a minute sits from last season's (players with 8+ games this season and 20+ last season), every night:

| This season over last | Player-games | Players | Board projection | Got | Miss | Miss, check nights |
| --- | --- | --- | --- | --- | --- | --- |
| under 0.8 | 614 | 121 | 3.09 | 3.39 | +0.30 | +0.43 (262) |
| 0.8–0.9 | 747 | 158 | 4.27 | 4.34 | +0.06 | +0.10 (384) |
| 0.9–1.1 | 1,554 | 218 | 4.59 | 4.52 | -0.07 | -0.07 (790) |
| 1.1–1.25 | 573 | 125 | 4.75 | 4.72 | -0.03 | +0.09 (275) |
| 1.25 and up | 411 | 74 | 3.96 | 3.89 | -0.07 | -0.17 (160) |

The next game after a run: the board's miss by his last five over its memory (rate a minute; 5+ games this season), every night and the check nights:

| Last five over the memory | Player-games | Board projection | Got | Miss | Check: n | Check: miss | Opportunity's last five over its memory, same bins: n | miss |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| under 0.6 | 291 | 2.18 | 2.39 | +0.21 | 97 | +0.10 | 50 | +0.25 |
| 0.6–0.8 | 897 | 3.64 | 3.80 | +0.16 | 341 | +0.15 | 437 | +0.07 |
| 0.8–1.25 | 3,862 | 4.55 | 4.54 | -0.00 | 1,575 | -0.00 | 4,519 | +0.03 |
| 1.25–1.5 | 517 | 3.60 | 3.79 | +0.19 | 217 | +0.36 | 441 | +0.14 |
| 1.5 and up | 131 | 2.30 | 2.22 | -0.08 | 51 | -0.14 | 92 | +0.32 |

The top quarter by projection alone (projected 5.2+):

| Last five over the memory | Player-games | Board projection | Got | Miss | Check: n | Check: miss |
| --- | --- | --- | --- | --- | --- | --- |
| under 0.8 | 166 | 6.79 | 7.31 | +0.52 | 61 | +0.49 |
| 0.8–1.15 | 1,066 | 7.39 | 7.55 | +0.16 | 398 | +0.21 |
| 1.15–1.3 | 179 | 7.02 | 6.91 | -0.11 | 59 | +0.60 |
| 1.3 and up | 60 | 6.41 | 6.78 | +0.37 | 24 | +0.53 |

A player's miss on the fit nights against his miss on the check nights (as a share of his projection; 262 players with 8+ and 5+ games): correlation -0.18, slope -0.26. The third most under-projected on the fit nights (got +20% over the board) got -3% on the check nights; the third most over-projected (-14%) got +6%.

His own running miss as a correction (the board × (got + K) / (projected + K) over his projected games this season before the night; K in the stat's units):

| K | Fit: deviance gain, ‰ | Check: deviance gain, ‰ | ± | Check MAE | Check bias |
| --- | --- | --- | --- | --- | --- |
| 5 | -115.8 | -56.9 | 30.5 | 1.862 | -0.124 |
| 10 | -77.2 | -43.6 | 25.0 | 1.850 | -0.111 |
| 20 | -47.0 | -30.4 | 19.4 | 1.836 | -0.092 |
| 40 | -25.9 | -18.6 | 14.2 | 1.823 | -0.067 |
| 80 | -12.9 | -9.5 | 9.7 | 1.811 | -0.038 |
| 160 | -6.0 | -3.9 | 6.3 | 1.804 | -0.009 |

