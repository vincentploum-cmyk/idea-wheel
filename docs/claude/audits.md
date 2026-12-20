# Audits

- **The code review of 2026-11-30** (`docs/audits/2026-11-30-code-review.md`; Vincent: "Do a thorough code review and fix
  all bugs"): every source file read line by line plus six cross-cutting sweeps, each finding checked by a skeptic, about
  200 distinct bugs confirmed. The fixes went in test first. Held for Vincent and listed there by id: the confirmed
  defects in `model-core.js` and the model-mirroring parts of `NhlModel.jsx`, the Patterns refit's search and trees, the
  NFL touchdown rate's rounding and the NBA tip pairing. That file also lists the one-off steps after the deploy (the
  goalie rows rebuild, the NBA sheets' re-read, the NFL results refetch).
- `tools/audit/` (README there): the boards' reads replayed leak-free over the season from public data with
  the site's own functions, and one slate laid out game by game, graded. `npm run audit:nhl -- --date …` replays
  the plain-rate read (`picks-pure.js`: the goals read since 2026-10-27, the shots stand-in) over the NHL API's
  box scores with the variants beside it (the study's blends, the table blended / shrunk / last season's / none,
  the goal-rate shrink); `npm run audit:nba -- --date …` rebuilds the NBA board (`buildBoard` on a pull built from
  ESPN's logs, graded by `lib/picks/scorecard.js` as `gradeSlate` does; pseudo lines, no price). The store is not
  needed; the model run's shots λ is not in it (the History tab's export + `grade_blend.py`). Reports in
  `docs/audits/`. The first, 2026-10-27 (`docs/audits/2026-10-27-model-audit.md`, 6,505 NHL skater-games and
  30,532 NBA rungs): this season's opponent table at ten games reads 1.5–2.4× as wide as a season's and
  correlates 0.1–0.5 with it, so inside the formula it hurts (Brier 0.1501 against 0.1459 blended, the Best bets
  shots rows 62% said → 55% hit); the NBA matchup from a ≤ 5-game table costs 0.24 of MAE on every projection;
  the NBA ladder is over-confident above 60% (his spread ~1.4× too narrow, the hit-rate half unshrunk); "hot"
  plays hit 36% on a 55% said. No number was changed by the audit; the changes it asks for are listed there.
- The NBA cocktail (`docs/audits/2026-10-28-nba-cocktail.md`, `tools/audit/nba_cocktail.py` and the board replayed
  with `--cocktail old|site|<json>` on both seasons, `nba_ab.py` side by side): the windows, the matchup's damping, the
  hit-rate weights, the tail's share, the spread, the minutes cap and the vacated share tuned on 2025-26 and checked
  on 2026-27 from opening night, shipped as the NBA's `COCKTAIL` (above). The backtest, this season's 56 games night
  by night: the points projection missed by 5.39 on average (the board as it was 5.59, a plain last ten 5.43), every
  ladder but rebounds' and assists' a little better than the old board's. The windows on this season's games alone
  cost the first two weeks of a season (5.08 with last season's games behind them this week, 5.27 against 5.43 over
  2025-26's first two weeks) and nothing after; last season's playoffs themselves did no harm (the regular season
  alone behind them, `scope: 'regular'`, 5.11). Open: the team scale's ceiling helps this season and costs last
  season (most of a −1.05 points bias there); a per-minute rate. The book's game total and spread, home, rest and a
  stronger teammates-out read were measured and left out.
- The NBA projections, stat by stat (`docs/audits/2026-10-29-nba-projections.md`, `tools/audit/nba_stats.py report |
  pull`; Vincent, 2026-10-29: look at how far off the projected points / rebounds / assists / threes are, separately).
  This season with the pull, the average miss: points 5.09 (his typical figure 11.7), rebounds 2.06, assists 1.53,
  threes 1.01, PRA 6.79; last season even his whole season's average known in hindsight missed by 4.80 / 1.93 / 1.42
  / 0.99, the rest is the game's own swing. A sixth of the points miss is his minutes (12% of rebounds', 9% of
  assists', 7% of threes'); threes read off attempts × percentage (1.02 against 1.09 off the made count). Before the
  pull a player's first games ran to the ends (each projected point over the middle worth 0.77 this season, a three
  0.62), the pull's K fitted per stat on 2025-26's first two weeks. Window weights, the matchup and the minutes lift
  read the same way for every stat; the team ceiling splits (helps every stat this season, cost points, assists and PRA
  over 2025-26), kept and to read again at mid-season. Next lever: the minutes read. The same day the role went to
  his own opportunity (usage, rebound chances, potential assists; the replay computes usage from ESPN's box scores,
  `usg` on its rows): points 4.99 this season, PRA 6.70.
- The NBA ceiling read (`docs/audits/2026-10-31-nba-ceiling.md`, `nba-audit.mjs`'s "The ceiling read" section on both seasons;
  Vincent, 2026-10-31: "look at what a player is capable of and then determine the ceiling … I would expect our projections
  to be higher for him today"): on 2025-26's 125,045 projections a player beats his stated centre by the same third of a unit
  in the soft, middle and tough third of the matchup table and clears his ceiling (the top quarter of his nights) as often
  in each (26.7 / 27.5 / 27.6%); the centre moved toward his ceiling by 0.3 × where × his upside shaves the miss
  (2.513 → 2.505, the board's −0.74 bias behind it) and leaves the ladder as it was, by 1 × costs (2.542, the main rung's
  60–70% band 59% → 55%), toward his floor in a tough spot costs at every weight; this season's 1–8-game tables are noise
  undamped (2.704 → 2.732 at 0.3). Shipped at 0.3 with PropFinder's rank at gp / (gp + 10), the sheet's tile in full.
- The NBA projections, what else moves them (`docs/audits/2026-10-31-nba-accuracy.md`, `tools/audit/nba-fetch.mjs` for the
  raw feeds, `tools/audit/nba_minutes.py`; Vincent, 2026-10-31: "increase accuracy where possible"): this season's 71
  games replayed with the cocktail as shipped. The points miss is 5.00 (4.10 had the board known his minutes); last
  season's regular season behind the windows 5.03, a last-five window 5.01, the matchup / ceiling / lift each worth
  nothing measurable, the undamped matchup 5.46. Better minutes predictors exist (his season to date misses by 4.36
  minutes against the board's 4.75) but re-projecting on them moves no stat (points 5.05 against 5.03): the minutes are
  the night's own swing. A linear shrink of the spread overfits a week. A wider rung spread (`spreadA` 0.5) trades the
  main rung (Brier 0.2374 → 0.2350) for the tail rungs (the 20–35% band lands 21% instead of 25%), the ladder as a whole
  unmoved; the hit-rate half shrunk to ½ lands the 60–80% bands but drags the low rungs (0.152 against 0.1405). Nothing
  changed; the next audit is the site's own graded nights with real lines and prices, by market and edge.
- The game script, tested (`docs/audits/2026-10-28-game-script.md`, `tools/audit/nhl_game_script.py`; Vincent's
  question of 2026-10-28: a team strong at home against a visitor leaking over its last ten dominates, and the shots
  and goals divide by the opponent's weaknesses). On 2025-26 and 2026-27's box scores: a team's shots tonight follow
  its own volume (elasticity 0.99) and what the opponent allows (0.92), season to date, + 2.4% at home, ∓ 4% on a
  back-to-back; a team's own home split (half-season correlation −0.23) and the last ten add nothing; teams projected
  at 56%+ of a game's shots took 59% and won 69%, yet in one game shot share and goal share correlate 0.09 (score
  effects). Which position a defense gives its shots to is not a trait (C / LW / RW −0.09 to 0.13, D 0.40): the
  opponent's weakness is how much it allows, not to whom, so the volume divides by the skaters' own shares. The
  model's Stage 1 steps (−6% at most for a tight defense) lose to the fitted elasticity (deviance 1.47 vs 1.27 this
  season) and its team goals read loses to the league average early; the script read at the skater level puts the
  Best bets rows from 62% said → 55% hit to 60% → 58% (goals 40% → 35% to 39% → 39%). Proposals there; nothing changed.
- The NBA board's chances, calibrated (`docs/audits/2026-10-30-nba-calibration.md`, `nba-audit.mjs`'s walk-forward section;
  Vincent, 2026-10-30: "do the same calibration for the NBA board"). The replay is at stand-in lines without a price. Over
  2025-26, walked forward (refitted weekly, with the site's check), every market printed at or under its stated Brier
  (plays 0.2381 → 0.2366, rungs 0.1408 → 0.1404). The play read overstates (a stated 60–70% landed 55%; 57% as printed,
  b 0.52–0.68 for points, rebounds, assists, PRA). The rungs were near honest (b 0.82–0.88), steals and blocks less so
  (0.71–0.74). This season's first week overstated more than the nights after, so the check kept points, rebounds,
  assists and PRA rungs as stated through Oct 29. The site's own fit, on book lines, is the one the board prints.
- What it takes (`docs/audits/2026-10-30-nhl-what-it-takes.md`, `tools/predictors/thresholds.py`; Vincent, 2026-10-30:
  what a skater needs in stats and environment to get 3 / 4 / 5 / 6 shots and 1 / 2 / 3 goals, the last three weeks,
  then "forget about last season": this season's numbers alone). 5,159 skater-games, Oct 9–29, rules fitted on the
  first two weeks and checked on the third. Base rates 21.6% / 9.7% / 4.1% / 1.7% for 3+ … 6+ SOG, 15.1% / 2.0% / 13
  games for 1+ … 3+ goals. At 3.5+ shots a game: 3+ 52%, 4+ 34%, 5+ 22%, 6+ 11.5%, 1+ goal 33% (56% / 37% / 25% / 14% /
  35% with 5+ games behind the rate; a rate from one to four games reads well short). Attempts and shots a game sort
  the shot nights (AUC 0.71–0.82), scoring chances the goals (0.68–0.88). The opponent's position table, read against
  the league's at the position (the raw per-skater figure sorts forwards from defensemen), sorted nothing for shots or
  one goal (0.50–0.55); the opponent's goals against a game leaned toward the big shot nights (0.53–0.60), the shots it
  allows at the position toward multi-goal nights; the goalie's save % nothing; home a little. The rare marks' rules
  fell back to the base rate on the check week. Descriptive; nothing changed.
- Patterns (`docs/audits/2026-10-30-nhl-patterns.md`, `tools/predictors/patterns-rows.mjs` → `patterns.py`; Vincent, 2026-10-30:
  every data point, rules per line, pills; then "expand to October 16 through October 29", the check weeks): 6,648
  skater-games of this season (all 148 games), 239 figures each, a beam search of one- to three-condition rules per line
  on Oct 1–15 (12+ skaters a rule, every condition worth two points), checked on Oct 16–29 (3,370 skater-games): the
  check weeks kept 90% / 99% / 100% / 94% of the lift for 3+ / 4+ / 5+ / 6+ SOG and 90% / 66% for 1+ / 2+ goals. 3+ SOG
  is volume, minutes and a ceiling (a 6+ shot game on record, 18–20+ minutes lately, chances at the venue: 55–63%); 4+
  SOG attempts per 60 or unblocked attempts with minutes (36–44%); 1+ goal his volume at tonight's venue with first-line
  minutes (40–49%); the opponent's goals against L5 adds 3–5 points inside the shot rules; among 2+ shots-a-game skaters
  the opponent's attempts / chances / shots allowed move 3+ SOG 6–8 points bottom fifth to top on Oct 1–15 and 11–14 on
  Oct 16–29, as the tables fill; streaks are colour but for the point streak; one rule clears 20% for 5+ SOG, none the
  bar at 6+ SOG or 2+ goals (the 3.5+ shots-a-game tier fills 6+). The rules feed the Patterns tab (above).
- The season backtest (`docs/audits/2026-10-30-nhl-season-backtest.md`, `tools/predictors/patterns_backtest.py`; Vincent,
  2026-10-30: "did you backtest and improve / combine rules to get as close as possible to 100%", then "just backtest it on
  all games of the 26/27 season"): every night from Oct 8 graded with what was known that morning — the Patterns rules
  re-mined weekly on the weeks before, a logistic + boosted-trees model on all 239 figures retrained every morning, volume
  alone, Vincent's environment + streak picks, and the hindsight ceiling (Poisson at each skater's true season rate, his
  future games in). The ceiling's best three a night land 3+ SOG 61% and 1+ goal 35%: 100% is not on the table. The
  model's 60%+ calls landed 61% at 3+ SOG (8 a night), its 70%+ 66% (2 a night); the walk-forward pills' 50%+ picks
  landed 46% (30 a night), their 1+ goal picks 33% — the pills' figures run high. Environment + streak: for goals the
  environment adds a point on top of the run (a goal last game 21%, with a top-10 opponent 22%); for shots it adds 5–9
  (3+ SOG in two straight 41%, with a top-10 high-danger-chances opponent over its last five 50%).
- Patterns, six weeks in (`docs/audits/2026-11-12-nhl-patterns-model.md`, with `2026-11-12-nhl-patterns.md` and
  `2026-11-12-nhl-season-backtest.md`; Vincent, 2026-11-12: "how are the patterns performing", "we have way more games
  already"): the Oct 29 rules on the 13 nights after them landed 48% of 3+ SOG picks (said 60%), 33% at 4+ SOG and 1+
  goal (said 40%); walk-forward over 35 nights the filled pills landed 47% / 30% / 32%, the model on every figure 62%
  of its 60%+ 3+ SOG calls. Changed: the rules re-mined on Oct 2–21 / Oct 22 – Nov 11, and the 3+ SOG model added to
  the tab (`tools/predictors/patterns_model.py`; frozen fits landed 57–59% of their 50%+ calls on the weeks after).
  The season opened Sep 29: the shipped files are the weekly refit's first run, those 8 games in (1+ goal down to 5
  rules over its bar); refitted every Monday since (`nhl-patterns-refit.yml`).
- The top of the night (`docs/audits/2026-10-30-nhl-top-of-night.md`, `tools/predictors/precision_curve.py`; Vincent, 2026-10-30:
  "it's always 46%. I don't buy this"): on 2025-26 from November (40,524 skater-games, every rate a month in), the top 1–3
  picks a night land 3+ SOG 64–67% whatever the read (his rate, the model, his true rate in hindsight) and 1+ goal 37–48%;
  the league's best shooter (MacKinnon, 4.41 a game) went 3+ in 76% of his games, its best scorers scored in 42–49% of
  theirs. The 46% of the season backtest was every pick over the bar, 30 a night, not the top of the night.
- The model, checked on this season (`docs/audits/2026-10-30-nhl-model-check.md`, `tools/predictors/model_check.py` on the
  scorecard export; Vincent, 2026-10-30: "test whether the model still works on this season's games"): 158 games, 5,371
  skater-games against the run saved before each puck drop. It ranks the night right (3+ SOG: its top pick a night 73%,
  16 of 22) but overstates the top: 60%+ calls said 73% and landed 57%, 80%+ said 86% and landed 61%; 4+ SOG at 50%+ said
  61%, landed 43%. Its 1+ goal figure does not hold: 35%+ calls said 50%, landed 25%; 50–60% calls landed 18%. The
  study's read on the same rows says it straight (1+ goal at 35%+: 40% said, 37% landed). The same day Best bets and the
  shuffle print the board's chances calibrated (Vincent: "yes build the calibration and merge it"; the bullet
  "Calibration" under Automation): a logistic recalibration per height, fitted before Oct 22 and read after it, landed
  where it says (3+ SOG said 54% → landed 53%, said 45% → 50%; the run's own figures said 65% → 46%, 79% → 59%).

- The by-line read, checked (`docs/audits/2026-10-31-nhl-lines.md`, `tools/audit/nhl_lines.py` on the predictors' relabelled
  box scores, the slot = the ice-time rank inside the position that night; Vincent, 2026-10-31: "was it indeed true that the
  LW1 had the most shots in that game tonight?"): no. The skater at the opponent's softest slot was his team's top shooter in
  9.4% of 2,390 team-games last season, the slot's own base rate (9.6%; the softest slots named are mostly third- and
  fourth-line cells, where a handful of skater-games swings the rank); the highest own rate was the top shooter 32.5%. The
  slot table's soft third reads +2.8% shots over his own rate and its tough third −4.9%, the position table's +3.7% / −7.3%
  on the same rows; on top of his own rate and the position cell the slot cell carries −0.01 (z −0.3) for shots, 0.03 (z
  0.8) for goals; the slot cells persist at 0.21 odd / even last season (0.01 this season) against the position cells' 0.48.
  The rink's slot badges and the "softest line" head are colour, not a read; nothing changed.
- Special teams and the predicted score (`docs/audits/2026-10-31-nhl-special-teams-and-score.md`, `tools/audit/nhl_special_teams.py`
  on the NHL API's right-rail team stats, `tools/audit/nhl-pp-fetch.mjs`, and the predictors' box scores; Vincent, 2026-10-31):
  3,052 team-games of both seasons. Inside a game a power play is worth +0.99 shots and a kill −0.71, in goals +0.06 (power-play
  goals replace even-strength ones). Tonight's count is foreseeable a little (own drawn^0.46 × opponent gives^0.42, K = 10; the
  rates persist at 0.28 odd / even). On top of own volume × the opponent's allowed table the opponent's discipline moves a team's
  shots and goals by nothing (the mechanical factor 0.25, z 0.2; −0.46, z −1.1): the shots a leaky kill gives up are in the
  shots-allowed table already. The predicted score: the skaters' λ goals added up read 2% low and too wide; rescaled with the
  team's goals a game and the opponent's allowed (0.621 · log Σλ + 0.214 + 0.113) they miss a team's goals by 1.37 on 2026-27
  (the league's 1.38, own × allowed 1.40) and call the winner 58% (the bare sum 61%, ±4 points of noise on 128 games). Shipped
  as above (the special-teams bullet under Automation).
- Projected minutes, the line and the power plays (`docs/audits/2026-11-07-nhl-toi.md`, `tools/audit/nhl_toi.py` on the NHL
  stats API's game-by-game TOI split, `tools/audit/nhl-toi-fetch.sh`; Vincent, 2026-11-07: "can we predict how many minutes
  skaters are projected to get based on potential power plays … and the line he is playing?"): 56,445 skater-games of both
  seasons. The line matters (F1 19.4 minutes, F4 10.5; D1 23.2, D3 14.9), but mostly through his own recent minutes: it adds
  only when the lineup moves him (moved down: played 15.7 against a last 10 of 17.6; up: 17.3 against 15.5). The played
  line cuts the miss from 1.94 to 1.56 minutes, a ceiling, since that line is read from the result. The matchup's power plays add
  nothing: in hindsight a first-unit forward nets +0.39 minutes a power play (+0.98 on the power play, −0.56 at even strength),
  but the forecast spans only 2.7–3.3 and correlates 0.1 with the count (miss 1.511 → 1.510). `projectedToiFromLineup`'s
  max(L5, floor) ran +0.6 to +0.9 minutes high and never lowered a demoted skater. **Refitted on the posted lines and
  shipped** (Vincent, 2026-11-07: "yes, refit on the stored lineups and swap it in"; the lines rebuilt from GameDayTweets by
  `latestTeamLines`, up to 10 minutes past puck drop, `tools/audit/nhl-toi-lines.mjs`; 443 of 512 team-games from a tweet):
  `toi = the line's constant + 0.345 · L5 + 0.442 · season` (`TOI_FIT`: F1 4.05 · F2 3.60 · F3 3.07 · F4 2.16 · D1 5.04 ·
  D2 4.26 · D3 2.98), 1.82 minutes on the later half against the old rule's 2.08 (bias +0.05 against +0.84); the posted line
  itself is worth 0.04 over his own minutes, the rest is the floor's bias gone. The minute gates now pass about the share
  that plays them (F1 at 17: 100% → 76%, 69% played; D1 at 21: 100% → 73%).

- The NFL projections, backtested (`docs/audits/2026-11-01-nfl-backtest.md`, `tools/audit/nfl-fetch.mjs` → `nfl-audit.mjs`;
  Vincent, 2026-11-01: "Did you backtest and optimize it based on the last 7 week's matches?" — no — then "yes do the
  backtest and optimize it"): every week of 2025 and 2026 rebuilt from ESPN's box scores and lines with what was known that
  morning, through the site's own board and projections; tuned on 2025's weeks 4–18, checked unchanged on 2026's weeks 1–7.
  On the check weeks: receiving yards missed by 22.5 (23.2 before), rushing 21.7 (22.6), passing 67.5 (71.7); the floor /
  ceiling from a quarter under the floor to a fifth each side; touchdowns Brier 0.1472 → 0.1419 (said 56% landed 41% at
  the top before, 52% / 47% after). The defense table damped at gp / (gp + 8), the game script off the yards (the book's
  total and spread moved no projection for the better), the touchdown read on volume more than history with no position
  shift, a fitted calibration. Zero-stat games are not in ESPN's box score, so neither the replay's logs nor its grading
  carry them.
- The NFL projections on PropFinder's own data (`docs/audits/2026-11-01-nfl-propfinder-backtest.md`,
  `tools/audit/nfl-pf-audit.mjs`; Vincent, 2026-11-01: "Backtest it with the real PropFinder data"): the site's stored pulls
  exported read-only (`GET /api/nfl/propfinder?export=1` — the pull, the sheets, the schedule, the teams' published rows,
  gzipped; `?weeks=1` the stored weeks; `exportWeek` in `lib/nfl/store.js`; the `nfl-pf-export` workflow puts every week in
  a two-day artifact). Each pull carries every rostered player's PropFinder logs back to 2024, zeros in, so every week of
  2025 and 2026 replays on them with the defense tables rebuilt from the same logs (they match PropFinder's published
  season table at 0.99+). On 2026's weeks 1–7: receiving 22.9, rushing 21.6, passing 70.2, receptions 1.6, the floor /
  ceiling at a fifth each side, touchdowns Brier 0.1237; no re-searched constant beat the shipped ones. Week 7 on
  PropFinder's tables as published that Wednesday read the same as the rebuilt ones; the books' main lines that day landed
  a little nearer than the projections (receiving 23.7 against 24.3, rushing 25.1 / 26.8, passing 55 / 66.7) and their TD
  prices beat the TD read (Brier 0.1175 / 0.1214). Only that week could be graded on pre-game PropFinder files: each
  week's file is overwritten by the next day's pull.
- The NFL's big games (`docs/audits/2026-11-01-nfl-big-games.md`, `tools/audit/nfl_big.py` on `nfl-pf-audit.mjs --dump`;
  Vincent, 2026-11-01): 11,824 player-games of 2024–26 with everything known that morning; the board's chance plus one
  context per stat (implied points, target share, game total) beat the board and its recalibration on both checks, the
  defense table and the player's past big games did not, everything at once and the trees overfit, the rules mined on 2024
  fell from 70% to 22–35%. Shipped as the Big games tab.
- The NBA's big games (`docs/audits/2026-11-01-nba-big-games.md`, `tools/audit/nba_big.py` on `nba-audit.mjs`'s rows, `--big`
  grades the site's read): 31,014 player-game-stat rows of 2025-26 and 2026-27; unlike the NFL the player's own record over
  his last 20 games beats the board's chance on both checks (points, 12+ rebounds, 10+ assists, PRA), threes attempted for
  5+ threes; the matchup, pace, the line, home and back-to-backs did not; the rarest marks keep the board's chance. The
  site's read on Feb–Apr 2025-26: 30+ points said 10.0% landed 9.9%, the night's top five 35% / 34%; this season's first
  ten nights ran under it (30+ said 12.3%, landed 8.4%).

- What predicts each NBA stat (`docs/audits/2026-11-03-nba-stat-drivers.md`, `tools/audit/nba-box-fetch.mjs` → `nba_stat_drivers.py`;
  Vincent, 2026-11-03: "what can predict threes the best, rebounds the best, points the best and assists the best?"): ESPN's
  box scores of 2023-24 (history), 2024-25 (fit), 2025-26 and this season (checks), rotation players. Per stat his rate a
  minute over a decayed memory (half-life 15 games points / assists, 20 rebounds, 20–30 threes, across seasons, regular
  season) × this season's minutes (half-life 3, from his first game: last April's minutes read 2–4 high in October); the
  opponent's all-positions table beat the position cell for every stat (the split adds nothing on top), threes on the
  opponent's 3PA allowed (not 3P%), rebounds on its last ten; teammates out the biggest lever for points and assists; the
  head to head (against a control at the same dates), the venue split, home and rest predict nothing. Against the site's
  board replayed on the same player-games: 2025-26 points 5.08 → 4.96 (the board −1.37 low, the team ceiling), rebounds
  2.01 → 1.98, assists 1.50 → 1.48, threes 1.04 → 1.03; this season 5.05 → 4.99, 2.01 → 1.93, 1.51 → 1.45, 1.03 → 1.02.
  Built the same day as the NBA's cocktail (`RECIPE`, the bullet "The per-stat recipe" in `picks-core.md`) and replayed through
  the site's board piece by piece (`nba-audit.mjs --cocktail before | recipe | site+{json}`, `tools/audit/nba_ab_rows.py`): over
  2025-26 points 4.962 → 4.918, rebounds 1.989 → 1.966, assists 1.461 → 1.447, threes 1.012 → 1.005, PRA 6.52 → 6.42, every
  market's rung Brier lower; this season 4.89 → 4.83, 1.98 → 1.91, 1.48 → 1.40, threes level. The role pull off (it cost with the
  decayed memory in, both seasons), the team ceiling kept (without it the board runs high), the without split off; the
  all-positions matchup a little better than PropFinder's position cell; the teammates-out factor better on points and PRA.
- The NBA's outlier nights (`docs/audits/2026-11-07-nba-outliers.md`, tables in `-tables.md`, `tools/audit/nba_spikes.py` on the
  board's replayed rows and the box scores; Vincent, 2026-11-07: projected 4–5 rebounds, got 10+, "that is where the money is"):
  83,447 projections of 2025-26 and this season. The board's normal tail said too little past his centre + 3 for every stat
  (threes + 3: 2.4% said, 3.5% landed); a count with the same centre and spread lands on it and scores better on every count
  stat's rungs, both seasons; points and PRA kept the normal. On top of the board's chance only tonight's start and the
  teammates out saw a spike coming (the opponent's misses and rebounds allowed, pace, his past spikes did not); a bench player
  starting tonight got 1.21–1.30× his projection over 2025-26, a demoted starter 0.89–0.92×. Shipped as `OUTLIERS` (count tail,
  lineup × 1.1 / × 0.9), then the same day his minutes from the lineup (`LINEUP_MINUTES`: the minutes' miss 4.75 → 4.65 over
  2025-26, 4.91 → 4.66 this season; the promoted 6.29 → 5.01, the demoted 6.11 → 4.69 on the replay; every stat and rung Brier
  better than the flat factor); the night's five likeliest rebound spikes landed 9.7% against 4.6% for everyone.
- The NBA's big players (`docs/audits/2026-11-13-nba-stars.md`, tables in `-stars-tables.md` and `-what-it-takes-tables.md`;
  `tools/audit/nba_stars.py` on `nba-audit.mjs --marks`, `tools/audit/nba_what_it_takes.py` on the box scores; Vincent,
  2026-11-13: "still too conservative … especially with the big players in favorable matchups as well as injury impacts",
  "what are the propfinder and player thresholds … to predict a particular player will have 3 threes"). The centre is not
  low: 20+ scorers 24.18 projected, 24.13 landed over 2025-26; in a soft third +0.84 high, with a teammate out +0.98 high
  (this season +0.53 and +0.76); a star's 30+ said 30.2%, landed 30.5%. Low only where the team ceiling cut 8%+ (−1.88,
  2025-26), and loosening it costs this season. The five softest defenses are worth + 3% to a star, the five tightest − 7%.
  3+ threes follows his attempts over his last ten (7–8.2 → 50%, 9.5+ → 68%), the opponent's rank moves it 5 points, and
  the board's chance by volume lands (6–8 attempts: 43.7% said, 43.8%). Tried and left: the ceiling capped / halved / off,
  the assists' matchup halved, stronger teammates-out exponents for rebounds and threes (better this season, worse over
  2025-26). The ceiling read off (`reach` 0) reads better on every stat both seasons (points 4.862 → 4.844, 4.783 → 4.766):
  Vincent's call, not changed. Nothing in the cocktail changed.
- The NBA's learned read (`docs/audits/2026-11-13-nba-model.md`, tables in `-model-tables.md`; `tools/audit/nba_model.py` for
  the headroom, `nba-audit.mjs --features | --model <file>` and `tools/audit/nba_model_fit.py` for the site's trees; Vincent,
  2026-11-13: "put in some REAL effort to improve our accuracy"). Boosted trees on ~130 pre-game figures beat the board by 1.8%
  on points over 2025-26 and 1.1% this season, nothing on the other stats alone; half and half with the board beats both on
  every stat. The gain is the teammates out and back and tonight's role; the opponent, pace, the book's spread and total, rest
  and home add nothing. Shipped as the cocktail's `model` (the bullet "The learned read" in `nba.md`): points 4.862 → 4.814
  and 4.783 → 4.737, PRA 6.239 → 6.143 and 6.178 → 6.099 on the replay, walk-forward. Not a test against the book.
- The NBA board against real prices (`docs/audits/2026-11-13-nba-odds.md`, `tools/audit/nba_odds.py` on the `nba-odds-export`
  workflow's artifact = the site's `scorecard?rows=1`; Vincent, 2026-11-13: "check whether the odds from propfinder can help
  us find opportunities"). 16,473 priced over rungs of 23 nights. The stored odds are overs only, one book, steep (implied
  61.3%, landed 51.6%): blind −16%. The board's edge orders the returns from −22.5% (edge under −15) to +6.7% and +21.6% (8–15
  and 15+, 234 bets, both halves). The price and the board read a line equally well and better together (Brier 0.2400 /
  0.2413 / 0.2357). The book's main line beats the board's projection for points and PRA: shipped as `LINE_BLEND` (points
  4.926 → 4.850, PRA 6.347 → 6.186 on the live site). Open: under prices and more books in the pull; the price in the chance.
- The NFL's outlier games (`docs/audits/2026-11-08-nfl-outliers.md`, `tools/audit/nfl_outliers.py` on `nfl-audit.mjs --yards`;
  Vincent, 2026-11-08: "Build the same outlier functionality for NFL"): 11,273 graded yards rows of 2025 (weeks 4–18) and 2026
  (1–9). The board's chance at double the projection lands by the projection's size and runs high on each player's own spread
  (the week's top ten said 21%, landed 13%, receiving); half on his own spread and half on the spread usual for his
  projection lands (16.7 / 16.0% over 2025, 16.1 / 21.3% over 2026), log loss lower on both; a flat fit put a star's 209+ at
  8% and was dropped. Shipped as the Outliers view.
- The NFL's matchup pages on last season (`docs/audits/2026-11-08-nfl-coverage.md`, `tools/audit/nfl_coverage.py` on the
  PropFinder export; Vincent, 2026-11-08: "can't we backtest with last season's data?"): 2025's coverage and rushing profiles
  (PropFinder serves them, `…Prior` pages) graded on 2026's weeks 1–8, leak-free. The coverage fit (his 2025 yards per route by
  coverage × the opponent's 2025 coverage mix) ordered nothing (got ÷ average by fifth 0.95 / 0.94 / 1.02 / 0.94 / 0.97, the
  miss 23.89 → 24.19); the backs' run direction against the gaps the same (27.75 → 28.59). Nothing shipped.
- Goalie saves (`docs/audits/2026-11-08-nhl-saves.md`, tables in `-tables.md`, `tools/predictors/saves_rows.py` +
  `saves.py` on the public box scores; Vincent, 2026-11-08: "find something to predict saves"): 5,784 starts of 2024-25,
  2025-26 and this season, fitted on 2024-25. Saves are shots against (r 0.97); the read is both teams, the opponent's
  shots a game and his team's shots allowed, each blended into last season (ρ 0.25; the opponent alone 0.20, his own
  saves a start 0.12, his save % 0.04: the league's .900 does as well). Home −0.9, the rink ±half a save; rest, back to
  backs, penalties, goal difference and short windows nothing. The miss is 6.8 saves (the site's normal 5.4) and the
  site's shape runs a save high (the starter faces 97% of the team's shots against): it said 25+ at 55%, 47% landed.
  Against a stand-in line at his own saves a start, 2+ over it landed 66–78% overs, 2+ under 30–34%. Shipped the same day
  (Vincent: "yes, fix the Saves table"): `shotsAgainst` (both teams' rates, refitted on team-games: 0.89 / 0.87, home
  ∓0.53), × 0.97, `SAVES_SD` 6.8, PropFinder's goalie lines kept per date; the board's λ sum stays on the hover, since it
  already carries the team's side through each skater's matchup and could not be graded here. Replayed with the site's
  functions (`tools/predictors/saves-replay.mjs`): 2026-27 projected 23.57, made 23.65, 25+ said 44.9% landed 44.4%.
- The NFL's pick rules (`docs/audits/2026-11-08-nfl-picks.md`, `tools/audit/nfl_picks.py` on the PropFinder replay's dump;
  Vincent, 2026-11-08: "work on the pick rules"): every rung of 2024–26 by list, position and the week's top K. The top of each
  list lands as said after the shrink and the target share; a back's receiving, a back's and a quarterback's rushing said
  6–15 points too much every season and read curves of their own now (2026 strong: 55 → 61%, 58 → 62%, 54 → 59%); no ordering
  key (the rung's chance, volume, share, steadiness) picked better than the projection, and the rung's own chance over-says by
  10 points at the top. The touchdown list lands.
- The NFL's learned read (`docs/audits/2026-11-15-nfl-model.md`, `tools/audit/nfl_model.py` on `nfl-pf-audit.mjs --features`,
  `tools/audit/nfl_model_fit.py` for the site's trees; Vincent, 2026-11-15: "build us the best nfl prediction model"): boosted
  trees on 170 pre-game figures of PropFinder's logs (12,552 player-games of 2024–26), half and half with the board, beat it on
  four forward blocks for receiving (−0.24 yards a game), rushing (−0.48), receptions and the touchdown Brier; passing lost
  (+0.50) and is not blended. No feature group carries it, the regulars missing tonight add nothing, the settings barely
  matter. Against the books' early lines (weeks 7–10) the blend is level on yards. **Shipped** (`lib/nfl/model.js`,
  `PARAMS.MODEL`). A trap on the way: an export file's lines are the next week's, not its own.
- The NFL's matchup pages in the numbers (`docs/audits/2026-11-08-nfl-matchup-pages.md`; Vincent chose hand-set weights over the
  fitted ones): last season's coverage and rushing pages through the shipped factors on 2026's weeks 1–8 (`nfl-pf-audit.mjs
  --pages-prior`): receiving 22.60 → 22.64, rushing 21.28 → 21.32, touchdowns flat, passing 64.50 → 65.87 (−0.1 to +2.9). WR vs
  CB and TD Matchups have no last-season copy.
- Soft spots (`docs/audits/2026-11-10-nhl-soft-spots.md`, `tools/predictors/soft_spots.py` on the box scores; Vincent,
  2026-11-09: Marchment's four shots at NYI, "the L10 PropFinder stats said that the left wing of the Sharks was
  vulnerable"): 85,402 skater-games of 2024-25 to 2026-27. Against a top-3 defense at the position over its last ten a
  skater shot 1.054× his own rate, a top-5 1.04×, the bottom five 0.939× (low-volume left wings 1.101× / 0.950×): 3+ from
  about 27% to 30% for a 1.7-shot winger, never a favourite, and the board's season table already reads it. Shipped as
  the Soft spots list on Best bets (top 5, regulars) and the rinks' flame on a top-5 spot (its own green "RW #3" badge
  since 2026-11-12, the line-slot badge untinted); the same on the NBA board.
- Power-play shots and defensemen (`tools/predictors/pp_shots.py`, `pp_d.py`; Vincent, 2026-11-13: "pp shots from
  defensemen allowed could be a reason to take a defense man for shots?"): 14,599 defenseman-games of 2025-26 and 2026-27,
  the opponent's kill read leak-free (season to date, 10+ games). A team's PP SOG allowed a game (r 0.45) and the D share
  (r 0.52) hold half to half; the forwards' shares do not. But neither moves a defenseman's shots over his own rate: the
  power-play ones (83, 0.52 PP SOG a game) against the top third of kills by PP SOG allowed to D shot x0.99 their rate
  and 0.50 PP SOG against x0.94 and 0.43 in the bottom third, 3+ about a point apart, every CV gain's interval across 0.
  No Best bets list, no lift; the Defense tab keeps the D share (PP SOG to D) as a description, and the per-game
  figure went onto the rink's PP badge as its colour instead of a Defense-tab column (Vincent: "I only need the coloured pp").
- Shots / goals environment (`docs/audits/2026-11-12-nhl-shots-environment.md`, `tools/predictors/shots_env.py`;
  Vincent, 2026-11-12: "a combination of SHOTS/G ICF/G IFF/G ISCF/G … which should weigh more", "for goals, check whether
  ISCF/G should be included"): 2025-26 and 2026-27 to date, the opponent's L10 and season ranks at the position on top of
  the skater's own rate. Shots: Shots/G the best single read, ICF and IFF close, ISCF the weakest; fitted, Shots took
  about half, the rest ICF (L10) or IFF (season), ISCF none → the rink and the shots flag read Shots ×2 + ICF + IFF.
  Goals: Goals/G added nothing, ISCF/G took 93-98% of the fitted weight → the Goals tint and flag read ISCF.
- The drivers, the streak and the ceiling (`docs/audits/2026-11-13-nhl-drivers.md`, tables in `-tables.md`,
  `tools/predictors/drivers_frame.py` → `drivers.py`; Vincent, 2026-11-13: "find out when a goal hot streak predicts the
  next game of a goal … what the drivers are for shots, points and goals. Is it the environment. Is it toi? … the l5, l10,
  l15 season values that must hold true for 3 shots, 4 shots … Investigate every angle"): 105,577 skater-games of 2024-25
  to 2026-27 (309 games this season), the minutes split from the stats API. **The streak does not carry**: after goals in
  2+ straight skaters scored 27.2% and their numbers with the heat hidden said 26.4% (4+ straight 31.1% / 31.7%); 62 cuts
  of the streak find no condition; his raw goals a game overstates him by 3–7 points. **The driver is his own volume**:
  shots 16.7% of the deviance explained by the full read, 15.8 by his production alone; minutes and line next; the
  opponent ±6% on shots (its team shots allowed blended into last season the best single read, ahead of the position
  cell), ±7% on points, nothing on goals; rest, venue split, goalie, forecast power plays, regulars out, streaks, boosted
  trees nothing. **Minutes**: 75% role; shots follow tonight's minutes one for one (elasticity 0.99), a power-play minute
  is worth 2.2× an even one in shots and 3.2× in points; what moves them is the line he ends up on (30% alone), overtime,
  the power plays called (not foreseeable, r 0.1) and the score. **The ceiling**: a Poisson count leaves 72% / 90% / 85%
  of the variance in shots / goals / points to chance; the full read matches his true season rate in hindsight; the rest
  is tonight (his minutes +2.8 points on shots, his team's night +4.3 / +7.3 / +11.6). Best three a night: 3+ SOG 66%,
  4+ 47%, 1+ goal 39–42%, 1+ point 73–75%. **The averages**: 3+ at 50% needs 2.85 on the season, 2.9 L15, 3.0 L10, 3.4
  L5 (4+ at 40%: 3.3 / 3.4 / 3.6 / 4.0); position does not matter at the same average, the line (8–10 points F1 to F3),
  the first power-play unit (10 points) and home (2–4) do; all four windows at 3.0+ land 60%, at 3.5+ 64%; a screen's
  hit rates run 10–20 points high; the season average carries 71% of the weight, L15 27%, L5 / L10 none. **Proposed, not
  changed**: blend the plain-rate formula's rates into last season's (k ≈ 15: 13.2% → 15.8% explained on shots this
  season, calls said 60% landed 62% against said 61% landed 58%; reverses the 2026-10-27 call, fades by game 40); shots
  to follow projected minutes when the posted line moves him; the opponent's team shots allowed in the formula.
- The top 100 shooters, one by one (`docs/audits/2026-11-13-nhl-top-shooters.md`, tables in `-tables.md`,
  `tools/predictors/top_shooters.py`; Vincent, 2026-11-13: "don't average. your approach is not correct", "run it for the
  top 100 shooters"): their 9,233 games of 2025-26 and 2026-27, each skater against his own 3+ rate. 54% this season, 48%
  last; this season's 12 at 70%+ were at 63% last season, and last season's 80%+ first-20-game starts finished at 63%.
  Before the game only the defense (tough third −4.3 points, soft +3.4, read on team shots allowed), the rink (±1.7)
  and an opponent's back-to-back (+2.6) move him; form, his last game, his line, a teammate out nothing. Afterwards the
  misses are his team under 25 shots (34% against 65% at 35+) and his minutes cut (36% / 62%). A skater's own home / away
  or soft / tough split does not hold (r −0.02, 0.07 season to season). Of 2,365 rules the best that held both seasons
  land 71% at 3+ (season 3.5+ a game + last season 3.0+ + not a tough-third defense, or home), none 75%; the same rules
  land 87–94% at 2+. Descriptive; nothing changed.
- The opponent as a team, and shots that follow the posted line (`docs/audits/2026-11-13-nhl-formula-refit.md`,
  `tools/predictors/formula_refit.py`; Vincent, 2026-11-13: "no just 2 and 3" of the drivers study's list). Fitted
  against the shipped formula both were smaller and differently shaped than the study said. The team's shots allowed
  added beside the cell takes nothing (0.006); the cell at 0.687 was the fault (tightest fifth of cells shot 1.18× the
  formula, loosest 0.96×): fitted together the team takes 0.63 and 0.53 comes off the cell, stable on three fits,
  −9.9 per 1,000 on 2026-27 (−15.2 … −4.8), −2.2 on 2025-26 whole; 3+ calls said 61.4 → 60.6, landed 58.2 → 58.8.
  **Shipped** (`TEAM_SHOTS_FIT`). The model already lifted a promoted skater 6% a line (`lineBoost`), up only and on
  forwards' minute cuts; on 7,044 posted-line skater-games the move is symmetric and the size of the minutes (up one
  ×1.04, down one ×0.98, defensemen ×1.05 / ×0.95), exponent 0.70 (0.16 … 1.24) on the projected-minutes ratio.
  **Shipped** as `lineMoveMultiplier` (ratio ^0.8, both ways, defensemen on their own minutes); worth little overall
  (−0.9 per 1,000, interval across 0). The model's own run was not replayed (no scorecard export).
- The NBA stat lists' top 10 (`docs/audits/2026-11-24-nba-top10.md`, `tools/audit/nba_top10.py`; Vincent, 2026-11-24:
  "reduce the number of misses in the top 10"): the site's own boards rebuilt from a copy of the store (33 nights,
  `nba-store-dump.mjs` + `nba-store-top10.mjs`, the fs driver on `.nhl-data/nba`) beside 2025-26 replayed
  (`nba-audit.mjs --marks-all`). The tiers land at their chance or better; the misses are the chance playing out (thin is
  half) and lost minutes. The back-to-back costs points, rebounds and assists 6–9 points on the site's boards, and the
  board's own `b2b` flag turned out to fire on the team that played two nights ago (PropFinder's UTC log dates): fixed, a
  B2B tag on the lists; the chance shift left for Vincent.
- The NBA projections themselves and the big nights (`docs/audits/2026-11-24-nba-projections.md`, `tools/audit/nba_overs.py`):
  on the store's boards the points line blend read a window / alternate line as the main one on 175 of 2,136 blends; a
  0.6–1.6× guard (`LINE_BLEND.ratio`) took the top ten's points bias from +1.15 to +0.42. Big nights are shooting and rate
  surges (minutes +1.9 of a +14.3-point surplus); the reads that raise their odds before tip are already in the board's chances.
- The NBA points delta (`docs/audits/2026-12-01-nba-points-delta.md`, `tools/audit/nba-live-fetch.sh` → `nba_points_delta.py`;
  Vincent, 2026-12-01: "look at all projection of points per player and determine how much the delta was … find levers"): the
  site's own 5,831 graded points projections of Oct 21 – Nov 30 with their parts (`/api/v1/picks/nba/<game>`) and ESPN's box
  scores. MAE 4.47, bias −0.06; hindsight season average 4.19, with his real minutes 3.87; misses of 10+ carry 24% of the total,
  minutes collapses 9%, overtime 5%. Per-player past misses, the matchup / team / out / model / opportunity weights, his windows,
  recent minutes, a starter split and a median scale read nothing on the later nights. The points line read at any price to
  −400 with its price, ¾ of the way, and the ceiling read off for points: shipped, 4.468 → 4.430, every window better.
- The NBA rebounds, assists and threes calibration (`docs/audits/2026-12-02-nba-reb-ast-tpm-calibration.md`,
  `tools/audit/nba_count_shape.py`; Vincent, 2026-12-02): 114,290 graded rungs of Oct 21 – Dec 1 with each board's spread and
  tail weight. Centres unbiased; chances 2–4 points under from 30% to 80%. Shipped: the count's tail alone, a narrower spread
  either side of the centre per market, the ceiling read off; Brier better on both halves and every zone, the plus-money priced
  rungs closer to what landed.
- The NFL game's expected score (`docs/audits/2026-12-06-nfl-game-points.md`, `tools/audit/nfl_game_points.py`; Vincent,
  2026-12-06): 2026's 180 played games with DraftKings' closing lines from ESPN. A season-form points model lost to the line
  on every measure (team points 7.6 against 7.0, the spread called 47%). Shipped: the game row's expected score is the line's,
  with the touchdown engine's touchdowns; no model score of our own.
- The NFL board's shown plays (`docs/audits/2026-12-13-nfl-board-selection.md`, `tools/audit/nfl-board-selection.mjs`;
  Vincent, 2026-12-13): the tables' 4,133 plays of weeks 6–14 said 38.8% and landed 26.7%; the NFL prints as stated (no
  calibration, no book anchor) and beside the price our chance weighs 0 on yards lines. Proposed, not shipped: the anchor
  pooled by group (the shown plays 27.9% said, 25.8% landed, walk-forward).
- The NFL's PropFinder pages graded (`docs/audits/2026-12-13-nfl-propfinder-pages.md`; Vincent, 2026-12-13): pfRating and the
  hit rates add nothing to the price; Team Tendencies does on both halves (strong side 61% landed against 56%, mostly unders);
  WR vs CB is stored for the week already played. Proposed, not shipped.
- This season: PropFinder's "allows a lot" and home / away (`docs/audits/2026-11-25-nhl-home-away-and-allows.md`,
  `tools/predictors/pf_allows.py` on the site's study export + the box scores; `home_away.py` and `allows_verdict.py`
  for last season; Vincent, 2026-11-25: "I only care about this season! And based on the stored propfinder data").
  9,824 skater-games against his own PropFinder season rate (5+ GP): the opponent's SOG rank at his position green
  1.073×, amber 0.961×, red 0.948× (green − red +12.5%, CI +7.5 to +16.9%, both months alike; the All row +9%); a 2.5+
  shooter's 3+ 57% / 51% / 47% at ~57% said. Goals: the G rank at his position nothing, the ISCF rank green 1.11× (1+
  17.3% against 15.6%). No book prices in the export. Home / away: 7 of 128 team splits at p < .05 against 6.4, 23 of
  477 skater shots splits against 24, none of last season's repeating; 3+ shot skaters +11% at home (both seasons)
  against the board's flat +3.5% (leak-free, the tier read from the games before, it shrinks to ≈ ±4% and saves nothing
  measurable over the board's term: home left as is, to look at again at mid-season). Which window of the environment
  (`pf_env_windows.py`): L5 the worst everywhere; shots at his position L10 / L15 / Season tie (deviance saved 14.9 /
  15.9 / 14.2), the team read and goals by ISCF want L15 or Season. Nothing changed.
- What a skater needs and what the matchup is worth, shots / goals / points (`docs/audits/2026-11-27-nhl-icf-thresholds.md`,
  `tools/predictors/icf_thresholds.py`, `iscf_thresholds.py`, `points_thresholds.py`, `points_env_fit.py`; Vincent,
  2026-11-27, after asking for players who still shot and scored against elite defenses). 45,455 leak-free skater-games of
  2025-26 and 2026-27. Elite defenses cost the top shooters ×0.89 and scorers ×0.90, and beating them does not repeat
  (r ≈ 0 half to half and season to season). Shots: an even-money 3+ for a forward takes ~5.5 attempts a game, 6.1 against
  the toughest iCF-allowed defenses and 5.1 against the softest (matchup worth iCF × env^0.73); defensemen need ~6.8 and
  move as much per game (held out, +59.6; their 3+ grid only looked flat, too few reach 3+). Goals: chances allowed carry it (iSCF × env^0.74; goals allowed 0.32). Points: ~0.4 assists a game for an
  even-money 1+; the opponent's iSCF allowed saves 68.5 deviance against 30.3 for assists allowed, and the cheat sheet's
  assists steps were worse than no read. Changed: `matchupIcf` (±0.5; forwards, then defensemen at 0.65) and `matchupIscf` (±0.25, forwards) on the gates,
  `iscfPointMultiplier` and the iSCF ratio in `pointDefenseMult` (port groups 8 to 10, `docs/claude/nhl.md`).
  Goalie saves the same day ("now do the same for goalies saves", `tools/predictors/saves_env.py`, 5,514 starts): the
  saves read is already the environment (`SAVES_SHOTS_FIT` 0.89 / 0.87 / 0.53); refitted on 2024-25 and 2025-26 it lands on
  0.886 / 0.870 / 0.517, and on 2026-27's starts the shipped formula is best or within noise (MAE 4.958, r 0.212); attempts,
  chances and last-10 windows do worse. An even-money 25+ takes ~28.5 projected shots against, 28+ ~31. Nothing changed.
- The goals read refitted on this season (`docs/audits/2026-12-04-nhl-goals-refit.md`, `tools/predictors/refit_goals.py`; Vincent,
  2026-12-04, after NYR 10 on SJS: "our predictions are off", "I don't care about last season"): this season's 12,415
  skater-games, walked forward a week at a time; the opponent's chances allowed at the position (0.79) replaces its goals
  allowed (noise), his minutes and power-play shots come in, form (recent goals, streaks) adds nothing. Top 10 a night
  37.7% against 35.2%. Changed: `GOALS_FIT`, `positionAllowed`'s `iscfRatio`, `blendRates`' `ppSog` (`picks-pure.js`).
- `docs/audits/2026-12-06-nhl-shots-outperformers.md`: every skater against the board's shots read on this season's stored rows; no player effect beyond chance, the factors that are left (top-three spot, a line up, ice time up, left wings, home) at 3–6% each, a walked-forward correction that moves the loss in the fourth decimal. No number changed. Sections 6–8: the L5 / L10 / L15 tables rebuilt exactly from the stored season tables (total at game k minus total at game k − w), the sustained spot (top 5 in all four windows, 1.19× the board; one window alone nothing) and aim (under 60% of unblocked attempts on net 1.08×, 74%+ 0.97×; misses = `iff` − `sog` on the stored rows), walked forward.
- The NBA position split (`docs/audits/2026-12-14-nba-position-share.md`, `tools/audit/nba-night-fetch.sh` →
  `nba-position-share.mjs` → `nba_position_share.py`; Vincent, 2026-12-14: "the share to PG should be higher because that is
  a weakness", "store nightly positions then run the PG test"): the 52 stored nights of Oct 20 – Dec 13 with the board's own
  projections (6,994 player-games), each night's positions (`lib/nba/night-positions.js`), PropFinder's table as stored with
  each pull. The night's position differs from the card's season book on 26% of player-games; with nightly positions CHA
  gives PGs 9.7 a game (the card said 8.8), 37.9% of its assists against the league's 33.7%. Given the board's projection the
  opponent's share at his spot adds nothing (assists −0.05, z −0.4; at PG −0.36, z −1.4; PGs against defenses in the top
  third by PG share −0.02 under the board), the cell at his spot reads weaker than all positions (+0.22 against +0.83), and
  no refit beat the board on Nov 24 – Dec 13. Rebounds the same. The number unchanged; the card reads nightly positions.
- The back-to-back, both leagues (`docs/audits/2026-12-20-b2b.md`, `tools/audit/b2b/`: `pull.py` → `nhl_replay.mjs` →
  `nhl_runs.mjs` → `nhl.py` / `nhl_board.py` / `nhl_points.py`, `nba_build.py` → `nba.py`; Vincent, 2026-12-20: "Can you
  check if players perform worse if they are on a b2b?"): the store only, this season. NHL, each skater against himself
  (player fixed effects, 2,700 second-night skater-games): minutes +0.5%, shots −0.9%, goals −11%, points −10.5% [−18.7,
  −1.2]; a team's goals −13%, shots −2%. Against the board's runs (75 slates) the second night lands 1+ point 0.88 [0.80,
  0.96] of the rested ratio, goals 0.86, shots 0.97; the study's goals read (its −6.9% in) lands 0.98, its shots (−2.6% in)
  1.03. A rate factor on the 1+ point (fitted 0.79 / 0.87 on each half) beat the read on the other half both ways (Brier
  0.2016 → 0.2008, 0.2135 → 0.2079); 2+ points and the run's 1+ goal mixed. The second-night goalie faces +4.9% shots, saves
  +5.7%, save % unchanged; the No. 1 starts 33% of second nights. NBA (58 nights): a player who plays does not do less
  (30+ minutes: points +0.7% [−4, +5]; the bench +11% minutes as the stars sit, 4.9% DNP against 1.3%); the pre-tip lines'
  overs land the same on second nights. Shipped the same day (Vincent: "Yes"): the 1+ point × rate 0.85 on the second
  night (`rest-points.js`; replayed on the stored runs 0.882 → 0.991 of the rested ratio) and the saves read × 1.05
  (`SAVES_B2B`; second nights allowed 1.047 of the read's rested ratio, `nhl_saves.mjs`). Skater by skater the same day
  ("Are there particular players that have a significant reduction in [number] of shots when on a b/b? If so, we should label
  them", `nhl_players.py`): none. 290 skaters with 4+ second nights, each against his other nights' read, permutation p-values:
  15 at p < 0.05 where chance gives 14.5, best q 0.58; a drop to Nov 15 does not repeat after (r −0.04, the biggest early
  droppers 1.13 of their read after); the spread beyond chance is upward (18 above +1.96, 4 below, ~7 each by chance). No label.
- The opponent's rank at the slot, again on this season (`docs/audits/2026-12-20-nhl-slot-rank.md`,
  `tools/audit/slot-rank/`: `nhl_slot_rank.mjs` replays every slate's `defenseBySlot` / `slotBoard` from the stored rows
  and the posted lines, `nhl_slot_rank.py` grades; Vincent, 2026-12-20, of the head's "most to the C3 (0.38 a game, #1 at
  that slot)": "in what extent it makes an impact of where the opponent is listed"): none over the board. Against the
  board's read #1-4 at the slot shot 1.007 and #29-32 0.997, goals 1.003 and 1.046. The slot cell's term is -0.004
  [-0.06, +0.06] for shots and -0.04 [-0.11, +0.04] for goals. Against his own rate the shots rank sorts (+4.9% / -5.7%), but that
  is the position table the read carries (the slot term -0.02 with the position cell beside). The head's two skaters land
  at their read (shots 0.988 / 0.995, goals 0.895 / 1.038). The share of the teams' spread that is real: shots 0.23 at the
  slot against 0.53 at the position; goals 0.10 (odd / even games r -0.02). WPG's C3 2.17x shrinks to about 1.1-1.4x.
  Nothing changed.
