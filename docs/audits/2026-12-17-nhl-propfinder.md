# NHL skater forecasts, December 17, 2026

## Coverage

Run History exported 18,363 matched skater-games across 542 regular-season games on 75 dates through December 16. The separate study export joined 18,041 season and last-five PropFinder skater records by date, team and normalized name. There were 35 missing on October 12 and 287 on November 5. The seasonal defensive table matched 17,975 by date, opponent and position. The study projection existed on 15,124 rows. The availability of the skater and opponent inputs differs. Rates reflect the archived workbooks, which may have been refreshed after the saved run. Neither the old run times nor PP1 were in the original CSV.

## Points

Fit two L2 logistic regressions with C=0.05 on standardized features. Each uses the original 1+ point log odds, venue, PropFinder defenseman indicator, log season minutes and recent-to-season minutes ratio, and log rates for goals, assists, shots, attempts, unblocked attempts and scoring chances in both windows. The intercepts and weights in skater-points.js absorb standardization. The November check trains on October. The shipped fit uses the 14,130 October and November matches and was checked against December 1–16. No postgame role, opponent ranks, odds, or actual minutes from the predicted game enter this fit. The month splits are chronological but were examined during development.

| Test | N | Saved 1+ Brier | New 1+ | Saved 2+ Brier | New 2+ |
| --- | ---: | ---: | ---: | ---: | ---: |
| November | 6,767 | .21436 | .20508 | .07974 | .07828 |
| December | 3,911 | .21317 | .20585 | .07981 | .07743 |

Both months improved in aggregate for C, LW, RW and D and for each forward line separately. Grouping for evaluation uses the recorded slot, which can be corrected after a game. In December the paired change in Brier was −.00732 for 1+ and −.00238 for 2+. The 95% intervals from 5,000 game-level resamples were [−.01140, −.00345] and [−.00343, −.00130]. They do not account for repeated players across games or model selection. On 3,878 December rows where season and last-five shots matched both sources, the changes were −.00739 and −.00240. Fewer than five games has limited evidence. Do not infer gains for every player. The original curve alone was also beaten on both tests. Rank features had a small extra gain in 1+ but depended on corrected position, so they stay out.

NEXT_PUBLIC_NHL_SKATER_POINTS defaults to on. Set shadow to log both without publishing the new pair or off to return to the legacy path. Build again after changing it. Missing usable inputs retain the earlier path. Fitted runs keep the original pair, both new figures and the model version. Fitted 1+ and 2+ have priority over the legacy calibration, and are bounded by the corresponding run goal probabilities. Expected points and the original scoring mechanism for goals are unchanged. The shuffle uses fitted 1+ and 2+ on new runs, bounding its existing 3+ by 2+. Run history reports paired Brier on prospective rows only.

## Shots and goals

A green lane means top 11 in all four season ranks for shots, attempts, unblocked attempts and chances at a forward's position. Remove the 1.04 from the rounded study projection on affected rows to estimate the baseline. The 3+ chance uses the size-25 negative binomial. From October 20 to November 17, 469 top-six rows went from 39.57% to 41.69% against 42.22% observed. From November 18 to December 16, 547 went from 36.66% to 38.71% against 38.94%. The late count differs from the original 543 in the code comments. This is a fresh scorecard export with corrected slots, not an exact reproduction. Depth and defense changed direction across windows. A 4% red-lane cut worsened 3+ Brier in both windows. Keep the existing green rule. Neither a general goal uplift nor replacement goals regression is justified.

The study now subtracts 15% of the portion above 2.4 shots before the green bonus. A 3.4 neutral read becomes 3.25. In the 3.0+ group November moved from 3.44 to 3.29 against 3.29 actual (236), December from 3.37 to 3.23 against 3.10 (122). Overall December study MAE fell by only .00132. October 3+ group MSE worsened slightly. These exploratory estimates use rounded reconstructed rates and do not measure the final calibrated display. The original study replay lacked PP1 and used corrected slots. Automatic runs now store PP1 when available. The replay uses run position and line and excludes games with no verified start. Old PP1 is unknown. The export separates run inputs from postgame roles. Monitor fresh results before further changes.
