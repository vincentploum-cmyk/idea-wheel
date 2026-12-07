# The NBA's minutes by scenario

Vincent, 2026-12-06, of Aday Mara (OKC): 14 rebounds at 6.7 said, 26 minutes at 20 said — "we were too conservative AGAIN",
then "we need to be better at predicting minutes like this. Look at the past, think of scenarios bc that is how we will beat
the books".

## What shipped

1. **A starter moved to the bench keeps more of his rebounds than of his minutes** (`LINEUP_MINUTES.statExp`, the lineup's
   factor to the power 0.65 on a demoted player's rebounds). Mara's 6.7 was his rate 8.1 × 0.86 (Hartenstein took the start)
   × 0.946 (the team ceiling). The demoted ran 0.19 ± 0.08 rebounds low over 2025-26 (993 nights) and 0.25 ± 0.16 this season
   (190); points, assists, PRA and the promoted land on the full factor. The ceiling's cut measured unbiased and stays.
2. **His minutes by scenario** (`SCENARIO` in `lib/nba/picks.js`, `lib/picks/minutes-scenario.js`): the minutes shown are the
   board's plus what the night around him says. The replayed board's minutes miss 4.79 → 4.62 over 2025-26 and 4.71 → 4.54
   this season; the 1.7 and 1.4 minutes the board ran high are gone (−0.05, −0.35).
3. **The projections follow one scenario: his first game after three or more missed** (× the minutes' move to the power 0.6).
   Over 2025-26 the board said PRA 17.18 for those 398 player-nights and they got 16.09 (now 16.12); this season 14.66 said,
   12.30 got (now 13.77, 46 nights). Every stat's miss is level or a hair better in both seasons.

## What the past says, scenario by scenario

21,859 rated player-games (2025-26 and 2026-27 to Dec 5), the starters as tonight's five and who did not play as tonight's
outs. The board's minutes ran 1.7 high on everyone (27.2 said, 25.5 played: the players it rates are the ones whose recent
minutes were highest, and a 35-minute starter gets 32.6), so each row reads against that.

| Scenario | 2025-26: said → played | 2026-27: said → played |
| --- | --- | --- |
| Everyone | 27.2 → 25.5 | 26.8 → 25.2 |
| Back after 1–2 games missed, bench | 18.4 → 15.8 | 16.5 → 12.6 |
| Back after 3–9 missed, starter | 31.2 → 26.4 | (9 nights) |
| Back after 10+ missed, starter | 32.1 → 25.0 | — |
| 6 or fewer rotation players dressed, bench | 18.3 → 21.5 | 18.6 → 19.0 |
| 7 dressed, bench | 20.6 → 20.7 | 19.8 → 20.2 |
| 10+ dressed, bench | 20.7 → 18.1 | 20.1 → 17.3 |
| A rotation player of his group newly out (25–40 min), bench | 21.0 → 20.8 | 20.3 → 19.2 |
| A rotation player of his group back (25+ min), bench | 21.5 → 19.0 | 21.2 → 17.9 |
| Back-to-back, a 32+ minute starter | 35.5 → 32.2 | 35.7 → 32.6 |
| Favourite by 10+, a 30+ minute starter | 34.6 → 30.4 | 33.8 → 31.2 |
| Underdog by 10+, bench | 21.6 → 20.5 | 19.8 → 17.6 |
| Promoted into the five | 27.6 → 28.2 | 26.6 → 27.4 |
| Out of the five (demoted) | 20.9 → 21.3 | 20.1 → 20.9 |

"His minutes in the games the key player of his group missed" (the scenario seen before) is no better than the board on its
own (4.93 against 4.88) and helps at half weight (4.67); it is not in the fit.

Fitted on 2025-26 and scored on 2026-27, the correction takes the minutes miss from 4.52 to 4.24 (gradient-boosted trees on
27 reads: 4.04). The coefficients as shipped are fitted on both seasons (`scenario.w`, minutes): back 1–2 games −0.7, 3–9 −2.2,
10+ −3.5; each rotation player short of nine dressed +1.0 off the bench and +0.3 for a starter, each one over nine −0.5 / −0.7;
ten minutes of his group newly out +0.35 / +0.17, back −0.3 / −0.14; a back-to-back at 32+ −0.7; a favourite by 10+ −1.5 for
a starter; an underdog by 10+ −0.8 for a starter, +0.6 off the bench; every minute over 30 −0.5; off the bench −2.0.

## Better minutes do not make better projections, except for the return

The same finding as 2026-10-31, now by scenario. With every stat following the scenario's minutes, the replayed board's miss
was level or worse on every stat in both seasons (2025-26 points 4.808 → 4.822, PRA 6.194 → 6.225). The board's stats are
already level where its minutes are not: its out read lifts the teammates of a player out, and a player on fewer minutes
produces more per minute. What the board said and what they got, per scenario (PRA, the replayed board before the change):

| Scenario | 2025-26 | 2026-27 |
| --- | --- | --- |
| Back after 1–2 missed | 18.48 → 18.85 (+2%) | 19.61 → 18.47 (−6%) |
| Back after 3–9 missed | 16.70 → 15.83 (−5%) | 14.80 → 12.53 (−15%) |
| Back after 10+ missed | 18.80 → 16.95 (−10%) | — |
| Short-handed (a minute or more added) | 16.26 → 16.02 (−1%) | 14.24 → 13.76 (−3%) |
| A full rotation | 16.99 → 18.64 (+10%) | 17.63 → 17.25 (−2%) |
| His group newly out | 18.99 → 19.25 (+1%) | 18.06 → 18.06 (0%) |
| His group back | 15.87 → 16.51 (+4%) | 16.18 → 16.08 (−1%) |
| Back-to-back at 32+ | 28.76 → 28.59 (−1%) | 29.38 → 28.03 (−5%) |

Only the return after three or more games reads the same way twice. Leads not shipped: assists with a rotation player of his
group newly out (+6% and +9%), rebounds the same (+3%, +6%); the back-to-back's stars this season.

## Mara's night

No scenario in two seasons calls 26 minutes for him: the scenario's read is 17.7 (OKC dressed ten rotation players even with
five out, and a bench player runs two minutes under the board). With the rebound fix his 6.7 reads 7.1. A 14-rebound night
from a 6–7.5 projection lands 3.8% of the time (453 such nights this season) and the ladder said 5%.

## How to run it

```bash
node tools/audit/nba-fetch.mjs --from 2025-10-21 --to 2026-04-12 --raw .nhl-data/audit/nba25 --season 2025
node tools/audit/nba-fetch.mjs --from 2026-10-20 --to 2026-12-05 --raw .nhl-data/audit/nba --season 2026
node --import ./tools/audit/register.mjs tools/audit/nba-audit.mjs --raw .nhl-data/audit/nba25 --out .nhl-data/audit/out25 --date 2026-04-12 --season 2025 --cocktail beforeScenario --tag -base
npm run audit:nba -- --date 2026-12-05 --cocktail beforeScenario --tag -base
python3 -I tools/audit/nba_minutes_scenarios.py --season .nhl-data/audit/nba25:.nhl-data/audit/out25/nba-2026-04-12-base-rows.csv \
    --season .nhl-data/audit/nba:.nhl-data/audit/out/nba-2026-12-05-base-rows.csv
```

The replay's rows carry `minBefore` and each part (`scen_back`, `scen_short` …). Limits: the replay has no spread (the
favourite's part is fitted on the box scores' lines and reads live, not in the replay), and it knows who sat from ESPN's
report, the fit from who did not play.
