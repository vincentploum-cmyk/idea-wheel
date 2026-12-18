# The rink head's named skater, under Goals (2026-12-17)

**Asked** (Vincent, 2026-12-17, during SEA @ CBJ and LAK @ PIT): the rink head read "CBJ allows an average number of goals ·
most to the LW1 (0.38 a game, #9 at that slot) · tonight **Kakko**", above CBJ's L15 table with **Goals/G to LW #3**, and
Kakko scored. "This is something I want to get tested." Then a second case: "PIT … most to the LW2 (0.53 a game, **#1 at that
slot**) · tonight **Fiala**", PIT's L15 Goals/G to LW #6.

**The rule tested**: the skater the head names under Goals (the slot the opponent gives the most goals to a skater a game,
`most` in `slotBoard` / `linesOf`), with the opponent's Goals/G allowed to his position on the L15 table in the top 5. Then
the variants: the second-named skater, top 3 / 6 / 10, the slot's own rank (Fiala's #1), the season and L10 tables, the
team verdict, by line and by the size of the read.

## Verdict

**No edge over the board's read, and none over the book. Not built.** The board already reads these skaters at about 29%:
they are first-liners against a defense that gives their position goals. Over the season they scored 29.5% against a
28.6% read (302 games, +0.8 points, 95% range −4.1 to +5.8). The sign flips with the window: under the read before Nov 11
(×0.86), over it after (×1.17, z +1.4), October ×0.93, November ×1.16, December ×0.94. Every variant moves the same way
by half, because they are mostly the same games. Fiala's version (the named skater at a slot the opponent ranks #1 for
goals) took 25.1% on a 25.8% read over 219 games. Against the sportsbooks (Dec 7 on; earlier "prices" were pick'em figures,
see the data note), the rule's 43 priced games hit 30.2% at a 33.2% implied price: −16% flat.

The cut that read best after Nov 11 (named first and the opponent top 3 at the position: 103 games, 36.9% on a 29.5% read,
z +1.7) is one of about twenty looked at, so it is what chance throws up, not a finding. The rule fires about five times
a night: a real +3 points would need about 900 games to show at two standard errors, more than this season holds by
April. Re-run the tool when the slot cells are older (late January) before reading anything into the second half.

Kakko himself: the board had him at 14% (7 games this season, so a thin read), FanDuel +330 (23%). On Dec 10 he was the
same case against WSH (LW1, PropFinder L15 #1) on a 17% read and did not score. Fiala: the board 22%, FanDuel +350 (22%).

## Method (the site's stored data and code only)

- **The head, replayed leak-free** (`tools/audit/nhl-named-slot.mjs`): for every regular-season date, the stored rows
  strictly before it (`rowsBefore`, the store's `data/rows/<season>.json`), `slotBoard(defenseBySlot(rows, { season }))` →
  `linesOf` for "most to the …" and "2nd the …", `storedWindowTables(rows, 'l15')` for the L15 table by position (what stands
  in for PropFinder's on the page), the L10 and season tables and `teamAllowsBook` (L15). His slot tonight is his game row's
  `pos` + `line` (the lineup read). Checked on 2026-12-17: CBJ most LW1 0.375 #9, 2nd RW2 0.375 #6, allows 3.20 #14,
  as the page drew it.
- **The L15 rank**: PropFinder's dated tables are stored only from Dec 7 (`data/propfinder/history/<date>/`), so the season
  runs on the table rolled from the stored box scores; on Dec 7–17 it agrees with PropFinder's on whether a team is top 5 at
  a position in 91% of the 1,408 team-position cells and catches 82% of PropFinder's top 5 (median rank gap 2: position
  labels). The rule is also graded on PropFinder's own tables for Dec 7–16 (last section).
- **The read and the outcome**: the scorecard's `?rows=1` export (fetched five days a call: the whole season in one call
  passes Cloudflare's 100 s): `studyG`, the board's goals λ as it stood that morning, P(1+) = 1 − e^−λ; `g` the box score;
  `goalOdds` / `goalImplied` the stored anytime price. 15,133 of 19,800 skater-games carry a read (the rest are before the
  scorecard grades, or skaters without five games).
- **Data note, the prices of Dec 2–6**: the stored "anytime goal" prices those nights imply 30–47% on skaters read at 16%
  (Dec 7 on: 17–18%). The pulls then took PropFinder's one item a market (Underdog 323, Prophet X 88 of Dec 3's goal
  prices; the shots: Prophet X, Pick 6, Sleeper, Betr), before `withBookOdds` read the books' own odds. Only Dec 7 on is
  graded as a book here. The History tab's edge grade (`data/scorecard/edge.json`) still counts those nights.

Rerun:

```bash
node --import ./tools/audit/register.mjs tools/audit/nhl-named-slot.mjs --cur <store>/data/rows/20262027.json \
  --prev <store>/data/rows/20252026.json --out .nhl-data/audit/out/named-slot.csv
python3 -I tools/audit/nhl_named_slot.py --replay .nhl-data/audit/out/named-slot.csv --scorecard <dir of ?rows=1 chunks> \
  --pf <dir of <date>-<pos>-l15.json>
```

## Results

Read = the board's chance (P(1+) off the study's λ that morning); ratio = scored / read; z = (goals games − read) over
its standard error.

15133 skater-games with a board read (4667 without: before the scorecard grades, or no read yet)

### Whole season

| group | games | read | scored | ratio | z | priced (sportsbooks, from Dec 7) |
|---|---:|---:|---:|---:|---:|---|
| every graded skater-game | 15133 | 16.1% | 16.2% | x1.00 | +0.15 | 1990: book 17.8%, hit 15.7%, flat -14.1% |
| named first ("most to the …") | 901 | 27.7% | 25.7% | x0.93 | -1.34 | 118: book 31.1%, hit 28.8%, flat -5.7% |
| named second ("2nd the …") | 891 | 26.2% | 27.7% | x1.06 | +1.09 | 116: book 28.9%, hit 26.7%, flat -1.9% |
| L15 Goals/G top 5 at his position, anyone | 2991 | 16.5% | 16.5% | x1.00 | +0.00 | 480: book 17.1%, hit 14.4%, flat -23.6% |
| **RULE: named first + L15 Goals/G top 5** | 302 | 28.6% | 29.5% | x1.03 | +0.33 | 43: book 33.2%, hit 30.2%, flat -16.4% |
| named first or second + L15 top 5 | 517 | 28.0% | 28.6% | x1.02 | +0.35 | 71: book 31.8%, hit 28.2%, flat -16.2% |
| named first + L15 top 3 | 187 | 29.2% | 30.5% | x1.04 | +0.39 | 30: book 34.1%, hit 33.3%, flat -6.5% |
| named first + L15 top 6 | 357 | 28.7% | 28.6% | x0.99 | -0.06 | 50: book 33.3%, hit 30.0%, flat -18.2% |
| named first + L15 rank 6-32 | 599 | 27.2% | 23.9% | x0.88 | -1.89 | 75: book 29.8%, hit 28.0%, flat +0.4% |
| named 1st/2nd + L15 top 10 | 906 | 27.5% | 28.5% | x1.03 | +0.65 | 119: book 31.0%, hit 27.7%, flat -16.2% |
| named 1st/2nd at a slot ranked #1 (Fiala) | 219 | 25.8% | 25.1% | x0.97 | -0.25 | 25: book 31.0%, hit 28.0%, flat -20.0% |
| named 1st/2nd at a slot ranked top 3 | 541 | 26.4% | 25.7% | x0.97 | -0.39 | 67: book 30.2%, hit 25.4%, flat -23.4% |
| named 1st/2nd, slot top 3 + L15 top 6 | 335 | 28.0% | 29.3% | x1.05 | +0.54 | 46: book 31.9%, hit 32.6%, flat -0.9% |
| named first + season Goals/G top 5 | 294 | 27.9% | 25.2% | x0.90 | -1.08 | 38: book 31.4%, hit 23.7%, flat -34.1% |
| named first + L10 Goals/G top 5 | 282 | 28.2% | 28.0% | x0.99 | -0.08 | 35: book 32.6%, hit 28.6%, flat -19.9% |
| named first + team verdict top 5 (L15 goals) | 158 | 31.2% | 30.4% | x0.97 | -0.22 | 23: book 34.8%, hit 34.8%, flat -3.9% |
| RULE, read under 20% (Kakko 14%) | 54 | 15.7% | 18.5% | x1.18 | +0.56 | 6: book 22.1%, hit 16.7%, flat -43.3% |
| RULE, read 20-30% | 119 | 25.3% | 24.4% | x0.96 | -0.24 | 15: book 27.2%, hit 13.3%, flat -51.7% |
| RULE, read 30%+ | 129 | 37.0% | 38.8% | x1.05 | +0.41 | 22: book 40.4%, hit 45.5%, flat +15.0% |

### Before 2026-11-11

| group | games | read | scored | ratio | z | priced (sportsbooks, from Dec 7) |
|---|---:|---:|---:|---:|---:|---|
| every graded skater-game | 6633 | 16.4% | 16.5% | x1.00 | +0.07 |  |
| named first ("most to the …") | 400 | 27.3% | 21.5% | x0.79 | -2.67 |  |
| named second ("2nd the …") | 394 | 26.3% | 30.7% | x1.17 | +2.05 |  |
| L15 Goals/G top 5 at his position, anyone | 1289 | 17.1% | 16.7% | x0.98 | -0.40 |  |
| **RULE: named first + L15 Goals/G top 5** | 139 | 28.4% | 24.5% | x0.86 | -1.06 |  |
| named first or second + L15 top 5 | 236 | 28.2% | 26.7% | x0.95 | -0.54 |  |
| named first + L15 top 3 | 84 | 28.9% | 22.6% | x0.78 | -1.29 |  |
| named first + L15 top 6 | 161 | 28.3% | 23.0% | x0.81 | -1.52 |  |
| named first + L15 rank 6-32 | 261 | 26.7% | 19.9% | x0.75 | -2.54 |  |
| named 1st/2nd + L15 top 10 | 410 | 27.7% | 26.6% | x0.96 | -0.50 |  |
| named 1st/2nd at a slot ranked #1 (Fiala) | 101 | 24.4% | 23.8% | x0.97 | -0.16 |  |
| named 1st/2nd at a slot ranked top 3 | 254 | 25.6% | 22.0% | x0.86 | -1.32 |  |
| named 1st/2nd, slot top 3 + L15 top 6 | 151 | 27.3% | 24.5% | x0.90 | -0.79 |  |
| named first + season Goals/G top 5 | 137 | 27.5% | 20.4% | x0.74 | -1.89 |  |
| named first + L10 Goals/G top 5 | 129 | 27.5% | 24.0% | x0.87 | -0.90 |  |
| named first + team verdict top 5 (L15 goals) | 64 | 31.4% | 18.8% | x0.60 | -2.23 |  |
| RULE, read under 20% (Kakko 14%) | 23 | 16.3% | 17.4% | x1.07 | +0.14 |  |
| RULE, read 20-30% | 60 | 25.3% | 25.0% | x0.99 | -0.05 |  |
| RULE, read 30%+ | 56 | 36.8% | 26.8% | x0.73 | -1.57 |  |

### From 2026-11-11

| group | games | read | scored | ratio | z | priced (sportsbooks, from Dec 7) |
|---|---:|---:|---:|---:|---:|---|
| every graded skater-game | 8500 | 15.9% | 15.9% | x1.00 | +0.14 | 1990: book 17.8%, hit 15.7%, flat -14.1% |
| named first ("most to the …") | 501 | 28.0% | 29.1% | x1.04 | +0.58 | 118: book 31.1%, hit 28.8%, flat -5.7% |
| named second ("2nd the …") | 497 | 26.1% | 25.4% | x0.97 | -0.36 | 116: book 28.9%, hit 26.7%, flat -1.9% |
| L15 Goals/G top 5 at his position, anyone | 1702 | 16.1% | 16.4% | x1.02 | +0.36 | 480: book 17.1%, hit 14.4%, flat -23.6% |
| **RULE: named first + L15 Goals/G top 5** | 163 | 28.8% | 33.7% | x1.17 | +1.43 | 43: book 33.2%, hit 30.2%, flat -16.4% |
| named first or second + L15 top 5 | 281 | 27.7% | 30.2% | x1.09 | +0.97 | 71: book 31.8%, hit 28.2%, flat -16.2% |
| named first + L15 top 3 | 103 | 29.5% | 36.9% | x1.25 | +1.69 | 30: book 34.1%, hit 33.3%, flat -6.5% |
| named first + L15 top 6 | 196 | 29.1% | 33.2% | x1.14 | +1.28 | 50: book 33.3%, hit 30.0%, flat -18.2% |
| named first + L15 rank 6-32 | 338 | 27.6% | 26.9% | x0.97 | -0.30 | 75: book 29.8%, hit 28.0%, flat +0.4% |
| named 1st/2nd + L15 top 10 | 496 | 27.4% | 30.0% | x1.09 | +1.33 | 119: book 31.0%, hit 27.7%, flat -16.2% |
| named 1st/2nd at a slot ranked #1 (Fiala) | 118 | 27.0% | 26.3% | x0.97 | -0.19 | 25: book 31.0%, hit 28.0%, flat -20.0% |
| named 1st/2nd at a slot ranked top 3 | 287 | 27.2% | 28.9% | x1.06 | +0.69 | 67: book 30.2%, hit 25.4%, flat -23.4% |
| named 1st/2nd, slot top 3 + L15 top 6 | 184 | 28.5% | 33.2% | x1.16 | +1.43 | 46: book 31.9%, hit 32.6%, flat -0.9% |
| named first + season Goals/G top 5 | 157 | 28.3% | 29.3% | x1.03 | +0.28 | 38: book 31.4%, hit 23.7%, flat -34.1% |
| named first + L10 Goals/G top 5 | 153 | 28.9% | 31.4% | x1.09 | +0.70 | 35: book 32.6%, hit 28.6%, flat -19.9% |
| named first + team verdict top 5 (L15 goals) | 94 | 31.0% | 38.3% | x1.23 | +1.56 | 23: book 34.8%, hit 34.8%, flat -3.9% |
| RULE, read under 20% (Kakko 14%) | 31 | 15.3% | 19.4% | x1.26 | +0.63 | 6: book 22.1%, hit 16.7%, flat -43.3% |
| RULE, read 20-30% | 59 | 25.4% | 23.7% | x0.93 | -0.29 | 15: book 27.2%, hit 13.3%, flat -51.7% |
| RULE, read 30%+ | 73 | 37.2% | 47.9% | x1.29 | +1.91 | 22: book 40.4%, hit 45.5%, flat +15.0% |

### The rule by month

| group | games | read | scored | ratio | z | priced (sportsbooks, from Dec 7) |
|---|---:|---:|---:|---:|---:|---|
| 2026-10 | 95 | 28.2% | 26.3% | x0.93 | -0.42 |  |
| 2026-11 | 127 | 28.6% | 33.1% | x1.16 | +1.14 |  |
| 2026-12 | 80 | 29.1% | 27.5% | x0.94 | -0.33 | 43: book 33.2%, hit 30.2%, flat -16.4% |

The rule: 302 games on 62 nights; scored 29.5% against a 28.6% read, +0.8 points (95% range -4.1 to +5.8); a real +3 points needs about 908 games to show at 2 standard errors.

### On PropFinder's own L15 tables (2026-12-07 – 2026-12-16)

| group | games | read | scored | ratio | z | priced (sportsbooks, from Dec 7) |
|---|---:|---:|---:|---:|---:|---|
| every graded skater-game | 2300 | 15.8% | 16.2% | x1.03 | +0.59 | 1990: book 17.8%, hit 15.7%, flat -14.1% |
| named first | 136 | 28.1% | 27.9% | x1.00 | -0.03 | 118: book 31.1%, hit 28.8%, flat -5.7% |
| PF L15 Goals/G top 5, anyone | 498 | 15.4% | 14.7% | x0.95 | -0.46 | 432: book 17.7%, hit 15.0%, flat -30.6% |
| **RULE: named first + PF L15 top 5** | 38 | 29.7% | 31.6% | x1.06 | +0.27 | 33: book 33.2%, hit 33.3%, flat -3.6% |
| named first or second + PF L15 top 5 | 70 | 28.3% | 34.3% | x1.21 | +1.15 | 62: book 32.0%, hit 35.5%, flat +12.3% |
