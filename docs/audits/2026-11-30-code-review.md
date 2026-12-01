# Code review of the whole site, and what it fixed (2026-11-30)

Vincent, 2026-11-30: "Do a thorough code review and fix all bugs".

**Method.**
- 42 reviewers read every source file line by line, area by area, plus six sweeps across the site: security, the
  client / server contract, dates and time zones, React, async / store / cache, and numeric edges. Model-core and
  NhlModel.jsx were split into seven ranges. The offline studies in `tools/audit` and `tools/predictors` were out of
  scope, except the scripts a workflow runs.
- An independent skeptic then tried to refute every finding against the code, the notes and the tests, and reproduced
  it where the code could run alone.
- Of 284 reports: 213 confirmed (about 200 distinct bugs once the overlaps between reviewers are folded), 18 unreachable,
  7 uncertain and 46 duplicates.
- Each fix went in test first: the case fails on the old code and passes after.
- Four further reviewers read the fixes' own diff for regressions. They found ten: a "flips … with" tweet read as a swap,
  the server's auto run re-running after every Model-tab visit, a weaker PropFinder ask on a timeout, the manifests'
  expiry, "25+" lines on text cheat sheets, and others. All are fixed (the last commits).
- The suite grew from 151 files / 1,129 tests to 198 / 1,429. Lint and the build are clean.

## What changed, by area

The commit messages from `5f453b8` (`git log 5f453b8..`) hold the detail. The headlines:

- **Security.**
  - Signed-out `?only=` on `POST /api/nhl/data/refresh` named a store path, so any JSON object in the bucket could be
    overwritten.
  - Signed-out NFL refreshes could replace a real week's stored schedule.
  - Store keys are now refused outright when they would leave their folder.
  - The anonymous throttle was check-then-write, so a burst all passed.
- **Store.**
  - A failed read was taken for a missing file, so read-modify-write callers wrote empty data over good data.
  - Listings stopped at 1,000 names, so the newest runs vanished.
  - The NHL season scorecard read only the newest 400 runs.
- **NHL data.**
  - Power-play shots and goals counted 6-on-5 extra-attacker plays.
  - Shootout attempts were counted into iCF and its siblings.
  - The goalie rows were written under a season key nothing read.
  - The PropFinder pull never asked for odds, so no saves line, shots ladder or anytime price was stored.
  - MoneyPuck's special-teams rows were 60× too small.
  - Lineups:
    - change tweets read "X in for Y" as linemates;
    - a forwards-only read erased the remembered defense pairs;
    - carries put back scratched skaters;
    - the lineup file lost concurrent writes.
- **NBA / NFL boards.**
  - `withoutSplit: false` was ignored by the plays: the cocktail key had been renamed and the board still read the old
    one.
  - Namesakes on two teams shared logs, props and injury status.
  - Every Wednesday resolved to the finished NFL week.
  - The detailed sheet's week was never read from its own file name.
  - Finished NFL and NBA games lost their lines.
  - ESPN's first touchdown skipped defensive and return scores, and return touchdowns were counted twice.
  - The NBA cheat sheet filed each team's rank tiles under the wrong team.
- **Pages.**
  - Date pickers on every panel let a slower, earlier answer overwrite the date on screen, so latest-wins guards were
    added.
  - The NBA shuffles and First basket never re-read after Reload or a pull.
  - The player cards lost their slot, date and with / without glance.
  - The browser saved model runs built without lineups, and post-game runs for past dates.
- **Scheduler and workflows.**
  - The GitHub backstop fired an hour early in EST and was skipped against yesterday's slot.
  - A failed PropFinder pull counted as a run done.
  - The Patterns refit could fail green.
  - The NHL backfill looped forever on a reversed range.

## Held for Vincent (not changed)

These are confirmed, but each changes the NHL model's published numbers, a fitted output, or a model-mirroring tag. A
fix to `model-core.js` must be ported to `App.jsx` as a new group in `tools/port-model-core.mjs`. The verifier's
reasoning and fix plan for each id is in the review's notes; ask for one by id.

**The model, `components/nhl/model-core.js`:**
- `model-core-1#2` (1404): the "league's mean" that `matchupIcf` / `matchupIscf` / `defMult` divide by is the mean of
  tonight's slate teams, not the league's; short slates move every skater (Crosby p1g 0.37 vs 0.34 with one game added).
- `model-core-3#1` (4359, 4353): `goalsL5 || season`, so zero goals in five reads as the season rate (above one goal in
  five) and can flip the style.
- `model-core-4#2` (4966): three gates are sent `dynamicLineShare` but read `lineShare`, so their low-share cuts never run.
- `model-core-4#3` (4892): the hot-role override is never given the matchup, so it needs all four spikes and its goal
  route is unreachable.
- `model-core-4#4` (5348): the published λ points for forwards is read before six later adjustments.
- `model-core-4#1` (4889): line share pools the defense pair into the forward line of the same number.
- `model-core-4#7` (4942): the opportunity maps group by workbook position, the per-skater read by lineup position.
- `model-core-3#5` (4303): `buildCeilingEngine` reads `teamPos.shots` where the field is `shotsAllowed`.
- `model-core-4#6` (6208): `bestBetLabel` applies the hot-role shots bonus when the role is not active.
- `model-core-4#9` (5503): the shots pace ceiling is handed the goal ranks.
- `model-core-2#2` / `#3` (2185, 3055): a team with no defense table gets a leak score near -4,800, and its defensemen
  read the toughest possible table.
- `model-core-2#4` (1845): the history's role layer is inert. Column 2 of the Player stats workbook holds the name, so
  the role buckets are keyed by player. The fix belongs in the builder, `build.js:300`, but it switches on a layer that
  was never graded.
- `model-core-2#5` (2604): the finisher model compares an in-team rank with 32-team thresholds, so `matchupGood` is
  always true.
- `model-core-2#1` (2048), `model-core-4#12` (5931): text only. The narrative never gets `lineShare`, and the hot-names
  list reads a field the row lacks.
- `model-core-3#4` (4668): two skaters of one name on a team share every key (VAN's Pettersson; already in the notes
  as open).

**The Model tab's model-mirroring parts, `components/nhl/NhlModel.jsx`:**
- `nhlmodel-1#1` (850): the expanded row and the export print the selection score as the chance.
- `nhlmodel-1#3` (298), `nhlmodel-2#6` (2555): the LADDER TARGET tag can never be given.
- `nhlmodel-1#4` (160): a slate rank is read against 32-team thresholds.
- `nhlmodel-3#2` (3699): the goalie board's Pressure takes its edge term from the goalie's own teammates.
- `nhlmodel-2#9` is uncertain: the Best by Game points ranking adds the 3+ shots history rate.

**Fitted outputs and other model reads:**
- `tools-refit#1` (`tools/predictors/patterns.py:46`): RAW_OPP swallows the `_x` / `_rk` columns, so the weekly rules
  search never reads the opponent figures. Fixing it changes the rules that ship.
- `tools-refit#4` (`patterns_model.py:58`): the shipped 3+ SOG trees use early stopping above 10,000 rows, not the 200
  rounds the audit used.
- `nfl-projections#5` (`lib/nfl/projections.js:671`): the touchdown rate reaches the read rounded to 0.1. RATE_K,
  TD_CAL and the trees were fitted through the rounding, so re-run `tools/audit/nfl-pf-audit.mjs` with any fix.
- `nba-lib-b#7` (`lib/nba/firstbasket.js:118`): the two teams' chances of first possession are computed apart and do
  not add to one (log5 pairing).
- `nhl-propfinder#3`, part: adding a priced slate's unpriced roster skaters to the model's workbooks.

## After the deploy, once

- `POST /api/nhl/data/refresh?only=goalies` (and `&season=2025`). The goalie book was frozen since the 10-31 rebuild.
  Then delete `data/goalie-rows/20262027.json`.
- NBA cheat sheets already stored: `POST /api/nba/sheets?reread=<id>`, so their tiles are filed the right way round.
- NFL results stored with a wrong first TD or doubled return TDs: delete and refetch `results/<id>.json` for
  401873083, 401872925, 401873084 and 401872658, then bump `FIRST_TD_REPLAY`. Finals stored without odds stay without
  them unless backfilled from each summary's pickcenter.
- NHL shootout games: `?date=<d>&only=games&force=1` for each date with a shootout, to restate iCF and its siblings.
  Stored ppSog / ppG refresh the same way.
- The NBA / NFL calibration was fitted on plays that carried the without-teammate blend: relearn it once nights
  accumulate.
- After the first NHL PropFinder pull, read `data/meta/propfinder-pull.json` (`hydrate`, `oddsBooksSent`,
  `skaterProps`) and the stored `sample`. The NHL odds item spellings are still unseen.
