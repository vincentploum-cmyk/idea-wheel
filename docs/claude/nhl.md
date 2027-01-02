# NHL app (`/nhl`): automation, data and model

- `lib/nhl-data/*` pulls NHL API data into Supabase Storage and builds the model's
  input workbooks in the model's existing formats. Never change the model's
  parsers to fit the automation; change the builders instead. Every builder has a round-trip test
  through the model's own parser (`__tests__/nhl-pace.test.js`, `nhl-player-stats.test.js`): the
  home / away workbook once ran one column short of `parsePlayerHomeAway`'s map, which fed a
  skater's games-played count in as his away shot base and his shots as goals.
- Scheduled by `.github/workflows/nhl-data.yml` (daily results + lineups) and
  `nhl-lineups.yml` (hourly pre-game lineup reads); Mac folder sync in `tools/mac-sync`.
- Signed-in page = nine hash tabs (`#teams`, `#matchups`, `#defense`, `#firstgoal`, `#model`, `#shuffle`, `#patterns`, `#league`,
  `#history`); it opens on Matchups. The Defense tab (`components/nhl/DefensePanel.jsx`, helpers in `lib/nhl-data/defense-board.js`, data from
  `/api/nhl/data/defense`, which also carries the date's games and MoneyPuck's team rates; a failed read keeps the controls and
  the last tables with Try again) is the ShotPropz-style cheat sheet:
  what every team gives up to each position group (C / LW / RW / D, C / W / D, F / D) in shots or goals **per skater at the
  position** a game (the study's read, section 13; `per` on every `defenseByPosition` cell, groups weighted by the skaters they
  carry), the Season span = `seasonDefense`: this season's stored games alone (Vincent, 2026-10-27; last season's table
  stands in for a team without a game yet at the venue, GP "last season"; the games / (games + 15) blend is gone from the
  tab, the study's λ keeps its own in `picks-pure.js`; the slot and first-goal Season tables, and the stored-games season
  tables behind the rinks, verdicts and characteristics, are this season's rows too — `season` on `defenseTablesFor`,
  the last-N windows and the head to head still across the boundary), L10 / L5 the newest stored regular-season games across the seasons (last season's playoff rows are not
  loaded, `loadRows`), by where the
  defender plays, rank 1 = the most allowed with ties shared, tinted by rank thirds; above the tables
  tonight's matchups read off the same tables (`matchupReads`, each shooting side's softest spot first, with the shooters the
  slate's lineup has at that spot named and clickable, `shootersAt`; the API's `tonight` games carry `sides[].skaters` from
  `buildSlate` and, once the game is stored, `result` = the score and every skater's shots and goals by id, which the
  Result column on the right grades per listed shooter at 3+ SOG / 1+ goal with a tally, `resultsAt`; the shooters and Result cells wrap between shooters, never inside one (`.nhlx-df-item`), so the whole row fits the card at 1440 instead of the Result column running off its right edge — Vincent, 2026-11-28; a shooter hot for goals going into the date wears the flame icon (`ICON.hot`, `HotGoals` in `DefensePanel.jsx`), the number beside it his run of straight games with a goal when 2+ (`gStreak`; none on the flame of a hot shooter blanked last game or scoring in one, the hover says which): hot = a goal over his last three games played, consecutive or not (`HOT_GOALS` = { min: 1, last: 3 }, not the site's 3+-in-five `FORM.hotGoals`, which the Best bets flame keeps; `hotGoalsGoingIn` in `streaks.js` → `hotG` / `gStreak` on each side skater; games before the date only so a stored result does not feed its own flame; last season's games fill in under three this season); colour only, in Shots and Goals alike. Vincent, 2026-11-28: first "who is on a goal streak indicated by a flame" (shipped as 2+ straight games), then "3 or more goals in his last 5 played. Doesn't have to be a consecutive streak", then "a flame with a nr next to it to indicate his hot streak which are consecutive games with 1 or more goals", then "change the flame to 1 or more goals in the last 3 games"; under Goals each shooter also shows his line this season going into the date, "9 in 27" (goals in games played; `seasonLinesGoingIn` in `streaks.js` → `season` { gp, g, sog } on each side skater, the hover on his name giving goals and shots a game in both views). Vincent, 2026-11-28, after a study of 31,053 forward-games (2025-26 and this season to 11-27, 10+ games in) found goals in the last five add nothing once the season rate is known (cross-validated log loss +0.04 per 1,000 with them; 3+ in five scored 27% against the 31% their rate said): "but i don't know the fucking scoring rate"), a track record (`lib/nhl-data/defense-grade.js`, `/api/nhl/data/defense/grade?to=`: every stored skater-game
  of the season replayed against each span's table as it stood that morning, by third of the opponent's table at the skater's
  position and at the side's softest spot, lift against the skaters' own blended rates and the 3+ SOG / 1+ G rate, and by the
  opponent's rank — `ranks` per span and metric, each rank's read with `top`, ranks 1 through it together, drawn as the strip
  under the thirds table so the tab says how far down the table the soft read holds; **since 2026-12-31 switching to Goals puts
  the Span back on Season, and under Goals a side's softest spot is highlighted (bold, underline, box) only at #1 or #2**,
  `spotStandsOut` / `GOALS_SPOT_TOP` in `defense-board.js`, Shots unchanged — Vincent's OK after the tab's own goals record
  through 2026-12-27, 21,646 skater-games: soft-to-tough spread Season 5.4 pts, L10 -0.7, L5 2.5 (about ±8 each); ranks 1-2
  together +9% / +18% / +11%, L10's #3 to #5 alone -6 / -4 / -1%; the softest-spot shooters -0.3 / -2.1 / +1.8%. The L10 #1-2
  read is unchecked on a second window and feeds no number), **by line** (Vincent, 2026-10-30:
  "against which line a team allows the most goals / shots, LW1, LW2 …"; `LineTable` off the API's `slots` =
  `defenseBySlot` for the span, `slotBoard` / `facingAt` / `SLOT_LINES` in `defense-board.js`): every team's shots or
  goals given up to the skater at each slot a game, LW1 … RW4 under their line and D1 … D3 under the pairs, every column
  ranked and tinted by third, a cell from 3 skater-games, and first **the slot the team gives the most to** (`most` on each
  `slotBoard` team: the raw leader with its figure and its rank against the league at that slot, the teams sorted by the
  figure; Vincent, 2026-10-31, after the rink head's line: the rank-based `softest` — the slot where the team ranks highest
  against the league, a tie to the one furthest over the league's mean — stays on the board for the sort it gave and names
  nothing on the page) with the opponent's skater at that slot tonight, clickable to his card, and once the game is stored his shots
  (goals under Goals) beside his name, green at 3+ SOG / 1+ goal, red under, DNP without a row (`FacingResult`; Vincent, 2026-12-31:
  "I need to see the results here also"); a slot's header sorts by it
  (`__tests__/nhl-defense-line-table.test.jsx`), and a team overview
  (GA / GP, SA / GP from the stored box scores; xGA / 60, high-danger shots against and pace from MoneyPuck; **PP SOG to D**,
  the share of the power-play shots on goal the team allowed that defensemen took over the span and venue picked, rank 1 = the
  biggest, the counts and the league's share on the hover, 10+ power-play shots at the least, `PP_SHARE_MIN` — Vincent,
  2026-11-12: "add D share of PP shots to the Defense tab"; the one power-play split that held from one half of 2025-26 to the
  next, r 0.52, the forwards' shares r ≈ 0, `tools/predictors/pp_shots.py`), each column ranked;
  between them "Running hot" (`lib/nhl-data/streaks.js`, `streaks` in the defense API): every skater's current goal / point /
  3+ SOG streak from this season's stored games, his last game and tonight's opponent read off the same tables at his
  position (the study found no carry-over from a goal last game, so the streak is colour, the Tonight cell the matchup). The 1st goal tab (`lib/nhl-data/firstgoal.js`, `/api/nhl/data/firstgoal`, `FirstGoalPanel.jsx`) ranks
  tonight's skaters as first-goal candidates: own first-goal record from the rows' `fg` flag, the opponent's first
  goals given up to the position and slot at the venue, head to head, and the 1+ goal odds as Best bets prints them for
  the saved run (the board's read, `slateWithBoardReads`; the run's own on the hover) (score 0–100). Its **Record** view
  (`lib/nhl-data/firstgoal-results.js`, `/api/nhl/data/firstgoal/results`, `components/picks/FirstResults.jsx` over
  `lib/picks/first-results.js`; Vincent, 2026-11-14: "the season track record for all three") is the season's record of
  that list: the top pick, top 3 and top 5 against who scored first, the stated chances against what landed, the games one
  by one. Each past night is graded once and kept at `data/firstgoal/results/<date>.json` (`{ version, date, builtAt,
  games, slateGames, withRun, skipped }`; graded again, its stored copy standing till then, when the rows hold more of
  its games than `slateGames`: a load between the 00:41 ET read and the morning's has the late games unstored,
  2026-11-30), 3 missing nights a load (`FIRST_GOAL_BACKFILL`, `?backfill=` up to 10), the
  newest first. Leak-free is the rule: a night's list is rebuilt (`candidatesAsOf`), never read off `buildFirstGoalBoard`
  for the past date — the rows before the date only, the lineup snapshot when it was read before the puck drop (a game
  on a tweet posted after it, or without a snapshot, is skipped and named in `skipped`), and the 1+ goal chance of the
  newest run saved for the date before that game's start (`runBefore`; none → the board's goals-a-game fallback). Best
  bets' printed figure and PropFinder's table in the goals edge are left out (neither exists as of a past morning), so
  the record grades the run as stated. A candidate's chance is his score over his game's total (the board gives a score,
  not a chance). The stored data (rosters, media, game history, league, MoneyPuck) is kept fresh by the
  morning run and shown, with repair buttons and the backfill, under Best bets → "Data sources"
  (`/api/nhl/data/setup`); there is no setup tab.
  Positions are captured per game from the newest lineup dated at or before it
  (`lib/nhl-data/positions.js`, `data/positions/<date>.json`; nothing is frozen: every read
  re-captures every game, a tweet posted more than 4 hours after puck drop belongs to the next
  game (`gdtCutoffs`), and games never snapshotted get the NHL.com preview at ingest). Stored
  box scores follow the latest read: `restampPositions` (after every lineup read, `ingestGames`
  with nothing new, `?only=restamp`) rewrites the day's games and season rows when a position or
  line changed; the morning run settles yesterday first (`ingestLineups(…, { settle: true })`,
  `?only=settle`) and posted GameDayTweets pages also settle the previous day's games
  (`settleGdtPages`). The stored skater rows carry the position plus its source (`posSrc`,
  `boxPos`) and the line slot (`line`: forward line 1-4 or defense pair 1-3, null for a
  box-score position), so results are logged per line (LW1, LW2, LW3 …; `defenseBySlot` in
  `lib/nhl-data/defense.js`, `slots` in `/api/nhl/data/defense`). **The box score settles the read** (`fitTeamSlots` in
  `lib/nhl-data/slot-fit.js`, called by `applyPositions`; Vincent, 2026-12-14: "fix the lineup reader and re-store the
  season"): 760 of 17,208 skater-games of 2026-27 to 2026-12-13 (4.4%) were stored with no line — a name the read never tied
  to the roster ("Pageau", "D’Astous", "M.Foligno", "MBN", "D Petey", "Mølgaard": the real player read as out), a late change,
  a read a pair or a line short (COL 2026-12-12, the OCR dropped Makar and Toews), a defenseman the writers had up front (TBL
  2026-12-13, "Hedman stays up front"). Once final, each team's read is matched to who dressed: by id, by name, then the
  read's leftover names against the dressed skaters (`rosterMatcher(…, { loose: true })`: a surname one edit off counts
  among one game's eighteen); a slot in the other group stands only when the skater's own group is full of dressed skaters
  without him (Hedman RW2, Bauer RW4; else it is a misread and his seat is free); a seat whose listed skater did not dress
  goes to the one who did (`swap`); units the read dropped whole are made from the skaters missing, most ice time first, and
  slot in among the read's units by ice time, the read's own units keeping the writer's order (`order` on a unit moved down,
  `short` on the new one: backtested on every fully read tweet, ice time puts a dropped pair back where the writer listed it
  73% of the time and a line 66%, against 33% / 25% for the bottom); a group the read left out (a forwards-only tweet, a
  graphic read one pair) takes the team's previous game's seats (`prev`, `prevSlotsFromRows` off the season rows); a seat
  carried from an old lineup (`carried`) is no read, so one whose skater did not dress is empty. The fix is `slotFix` on
  the game record's skater (not a row column), `noLine` / `fixes` in the stamp's result and in the lineup audit (which uses
  the same fit). Before the fit, the tweet the snapshot stands on is read again with today's reader against the team's roster
  plus who dressed (`rereadSnapshot` in `ingest.js`; not a graphic, a "same lineup" or a line-change tweet) and kept per
  group where it places more skaters as written (`pickRead`); the snapshot file is never rewritten. Re-storing a season is
  `only=restamp` for every date oldest first (each game's fit is the next one's previous game); done on production
  2026-12-14 (74 dates, Vincent's go): 760 → 61 regular-season skater-games with no line (all seventh defensemen on an 11-and-7 night, no pair to sit on), 133 slotted skaters moved (a line the read
  dropped had pushed every line below it up one: STL 2026-10-03 read Buchnevich at LW1, the tweet has him LW2). **`line` is the final
  line, `listed` (last row column) the line the read gave him**: `line` feeds the by-line defense tables, logs and cards;
  everything set beside tonight's posted line or grading a pre-game read takes `listed` through `listedLine` (`usualLine`,
  expected minutes, the line-move tags, the patterns' own-line figure, `prevSlotsFromRows`, the scorecard and accuracy groups).
  **A line's number is the team's posted order, never ice time** (Vincent, 2026-12-30: "Nazar was never c1 on 12/18"). From
  2026-12-29 to 12-30 the center with the most minutes was the C1, after Johnston in Montreal on 12-27 ("Johnston was c1 against
  Montreal. Not c2", listed second everywhere, 21:38 to Hintz's 17:22): it changed the C1 of 324 of 1,250 team-games and was
  wrong. Ice time, five-on-five time and the opening shift all fail to name the C1. Johnston's game is held as Vincent's own
  correction (`FIRST_CENTER` in `slot-fit.js`); add one there when he names another. **The lines come off the league's shift
  reports** (`shift-report.js`, `linesAsPlayed` in `slot-fit.js`; Vincent, 2026-12-29: "We need a more reliable source for
  lineups. Find it on the internet"): NHL.com's `scores/htmlreports/<season>/TV|TH<game>.HTM`, read at ingest onto the game
  record (`ev`: five-on-five seconds and pairs) and by `only=shifts` for a stored date; all 1,250 pages of the season read (the
  JSON shift feed was empty for 73 of 140 December games). The men who shared the most five-on-five time make the lines and the pairs;
  a line takes the number its center was listed on, a pair its men's; without the reports the listed lines stand. Listed linemates against them, Dec 8 - 28:
  game-day tweets 95% right, NHL.com 83%, Daily Faceoff before the game 77%, PropFinder's depth chart 70% (its four stored
  days, tweets 94%); every source's C1 led its centers in five-on-five time only 55-62% of nights. No label on the
  site says so (Vincent, the same day: "I want the final lineup per game stored ... No labeling"). Season rows have one writer at a time
  (`writeSeasonRows`), and a re-stamp rewrites rows that fell behind their games (`rowsRepaired`). The model's
  box-score workbook keeps the box score's forward / defense split (`buildBoxScores`); the position tables and the profiles
  read the slot played. Every skater row carries his power-play shots on goal
  (`ppSog`, the last row column since 2026-11-12: `ppShotsOf` / `stampPpShots` in `game.js` off each play's situationCode, the
  shooter's side up a skater with the other goalie in net, the shootout out (out of iCF / iFF / iSF / iSCF / iHDCF too since 2026-11-30: each shootout attempt added one; shootout
  games stored earlier keep the old values until `only=games&force=1` for their dates), an extra attacker for his own pulled goalie
  not counted since 2026-11-30 (6-on-5, a delayed penalty, a penalty shot; the box scores' power-play goals); null on rows stored before it until the
  `firstgoals` backfill mode stamps them, which `stampFirstGoals` now also does; `ppSog` is a `DEF_METRICS` column, so every
  defense table has it per position; **`ppG`, his power-play goals, the same way and the last column since 2026-11-14**:
  `ppGoalsOf`, stamped by `stampPpShots`, backfilled by the same `firstgoals` mode, a `DEF_METRICS` column). Each game record carries its
  first goal (`firstGoal`, scorer's row flagged `fg`; shootouts excluded) and `firstGoalsAllowed`
  reads first goals given up per defending team by venue, position and line slot (the defense
  card's "1st goal" column, `firstGoals` in the defense API); games logged without it get it
  from the play-by-play via `stampFirstGoals` (`ingestGames` with nothing new, `?only=firstgoals`). The
  Matchups tab (`lib/nhl-data/slate.js`; each game drawn as two rinks in
  `components/nhl/Rink.jsx`, ice bands tinted by the opponent's rank per position (**since 2026-11-12**, graded in
  `docs/audits/2026-11-12-nhl-shots-environment.md`: under Shots its Shots/G, ICF/G and IFF/G ranks weighted 2 : 1 : 1,
  `shotsEnvRank`; under Goals its ISCF/G rank, `goalsEnvRank`, Goals/G having predicted nothing; both in
  `propfinder-csv.js`, read by `tintRank` in `Rink.jsx` and by `spotFromTab`'s soft flags; the band label reads
  `#8 shots · #13 ISCF`, every column on its hover; before, the SOG-allowed or goals-allowed rank) (the slate-wide
  Shots / Goals switch above each rink, `metric` state in `MatchupsPanel`; the band labels and the chips'
  h2h mark follow it: scorers (`h2hHot`) under Goals, shooters (`h2hShotsHot`) under Shots)
  for the window picked above the rink — home / away / L5 / L10 / L5 home / L5 away, opening on L10 since
  2026-10-31 (tonight's venue before, still marked with a dot) —
  above each rink the opponent's PropFinder defense table (`propfinderDefenseTabs` in
  `lib/nhl-data/propfinder.js`, drawn by `PropfinderDefense` in `components/nhl/Propfinder.jsx`:
  All/C/LW/RW/D rows, season tabs then L5 / L10 / L15, per game or total, PropFinder's ranks, sortable; **the table
  and the PropFinder tint open on the L10 tab** whenever the team has one (Vincent, 2026-10-31: "make sure that last 10
  is the default when loading the matchup view"; **since 2026-11-25 the tab follows the Shots / Goals switch: L10 under
  Shots, L15 under Goals** — Vincent: "when I select shots, it should automatically select L10. If I select goals, L15
  should be selected automatically", after the window study (`docs/audits/2026-11-25-nhl-home-away-and-allows.md` §4:
  L5 the worst read, shots at the position L10 / L15 / Season alike, goals and the team read best on L15 / Season);
  `defaultDefenseTab(tabs, metric)`, the switch (`pickMetric` in `MatchupsPanel`) drops the tabs pressed before and
  each `Rink` puts its stored-games picker back on the metric's window (`l15` added to the slate's stored windows and
  the picker), the defense card and skater table under the rink, the shuffle's Matchup column (its bar) and the
  goals half of the soft-spot flag (`spotFromTabs`: shots off L10, goals off L15, `tabG`) follow;
  `__tests__/nhl-matchup-windows.test.js`. Before: `defaultDefenseTab` in `propfinder-csv.js`: L10, else this season's,
  else last season's — the stored window stands in for an L10 PropFinder has not published, so a team without it is
  rare; from 2026-10-27 until then this season's table led, Vincent's call that the teams on the ice are this season's,
  and `seasonDefenseTab` keeps that read for the matchup profile's Allows stand-in, whose Last 10 row carries the window
  already); the same default opens the rink's own stored-games window picker on L10 (the venue window keeps its dot, and
  stands in while the tables lack an L10 window), the shuffle's "Matchup from" column, the fold's defense card and the
  soft-spot flags, since they all read the tab the rink opens on; colour only, no number moves with it. The rink's tint
  defaults to PropFinder (that tab) when the opponent has a table, else to the Rink's stored games;
  **each chip carries the skater's own season ICF a game under his photo, with ▲ / ▼ when the window picked above the rink is
  30%+ above / below it** (Vincent, 2026-12-30: "display the icf in the player's card on the rink and let it change based on the
  toggle l5, l10 etc", then "should the [ICF] be changing along with the period? What does the data say?" and yes to a fixed
  season figure; `icfWindows` / `icfAt` / `ICF_MOVE` in `lib/nhl-data/own-icf.js`, `icf` on the slate's skaters). On 8,458
  skater-games (Nov 11 – Dec 28, 20+ GP), what each own average saved on his next game's shots, season ICF = 100: L15 95, season
  at tonight's venue 93, L10 90, L5 79, L5 at the venue 75; season IFF 99 (a tie), shots 95, ISCF 83, high-danger 37. The window
  is the PropFinder tab when that tints the ice, else the Rink's; no arrow on a season tab or under five games; the windows read
  this season only (H2H both), "home" / "away" are his own venue, not the opponent's; the figures are on the hover. **The figure is
  green over his line's bar, the letters with it** (Vincent, 2026-12-30: "color the icf green per line if it passes 3+ shots for that line";
  `ICF_BARS`): the season ICF where that line reaches 3+ shots half the time, fitted per line on 14,907 skater-games of 10+ GP
  (Oct 19 – Dec 28): line 1 5.6 (58% over it, 513 games; 34% under), line 2 5.3 (62%, 334; 28%), pair 1 6.2 (60%, 104; 20%).
  Bars set on one half and graded on the other: 57%, 60%, 52%. No bar on line 3 (36% of 28), line 4 (11 games), pairs 2 and 3
  (23 and 1): too few get there, so those cards never turn green. The toggle's note is one short
  sentence that wraps in its card (unwrapped, it ran into the other rink, 2026-12-31), and the LW / C / RW labels drop the PF badge to
  fit side by side. **Best bets prints the same figure**
  under every skater's name, green by the same bar (Vincent, 2026-12-30: "mention the icf on the best bet view"; `seasonIcf`,
  `icf` on the picks payload's candidates). Display only,
  no number reads it. Under the photo because a line of its own ran a phone's chips into the row below
  (`__tests__/nhl-rink-icf.test.jsx`);
  **tinted from PropFinder, the ice takes the table's split** (`bandTone` in `Rink.jsx` → `rankThird` in `pf-ui.jsx`:
  the tint rank at 1–11 green, 12–22 amber, 23–32 red of 32, the colours of the cells above), so the ice reads the way
  the table does; tinted from the Rink's stored games the bands keep `zoneTone`'s 11 / 10 / 11, as do the rink head's
  verdict and the shuffle (Vincent, 2026-11-12, of WSH's LW at #22 SOG, amber in the table and red on the ice: "the rink
  should be colored as per the table when 'propfinder' is selected"; `__tests__/nhl-rank-third.test.js`);
  a window PropFinder's API has not published for the current season is rolled from the stored
  box scores across the season boundary by `withStoredWindows`, the way PropFinder's own L5 counts; a window
  published for the league that lacks a team short of its games this season — CBJ had L5 and L15 and no L10
  above its rink on 2026-10-27 — gets that team's row from the stored window, ranked among the table's teams,
  `stood` on the table and the tab marked `source: 'stored'`, `withStoodTeams`),
  **the by-line read on the ice** (Vincent, 2026-10-31, of the Defense tab's slot badges LW1 · C2 · D2: "How can we
  make this visible on the matchup view?"): every chip carries his slot tonight as a badge (`SlotBadge` in `Rink.jsx`,
  `.nhlx-rk-slot`) tinted by the opponent's rank against that slot for the rink's metric — the Defense tab's by-line
  table, `slotBoard(defenseBySlot(rows, { season }))` at both venues, read once a slate in `buildSlate` and carried per
  side as `side.lines = linesOf(boards, opp)` ({ sog, g } → { gp, cells, softest, league }, `linesOf` in
  `defense-board.js`), green = top third, red = bottom third, grey = no record (the hover: the figure, the rank, the
  league's mean, the skater-games); **untinted since 2026-11-12** (Vincent, of a red RW1 beside a soft-spot flame: "But
  the red RW1 means a bad matchup, no?" — the slot table predicted nothing over a skater's rate, the audit below, so the
  badge is a plain label and the figure stays on its hover, the rink head's slot too) — and **the rink head names the slot the opponent gives the most to** ("PIT gives the most shots to the C1 · 2.9 a game ·
  #3 of 32 at that slot · tonight Kapanen": `most` on each `slotBoard` team and on `linesOf`'s read, the raw leader with its
  rank against the league at that slot and this side's skater there, `SoftestLine`, click to his card; the hover says the
  cell is a dozen skater-games that say where the shots went, not where they will go; `__tests__/nhl-rink-line.test.jsx`.
  Vincent, 2026-10-31, twice: "leaks most to the C3" on a #7 rank at 1.8 shots while the C1 took 2.9 a game, then the
  rank read and the raw leader side by side were confusing, and "some teams allow more shots against lines 2 or 3" —
  6 of 32 teams led at a second-line slot on the season's box scores — so the rank-based `softest` stays on the Defense
  tab's by-line table and off the rink head); colour only, no number moves — and checked the same
  day on both seasons' box scores (`docs/audits/2026-10-31-nhl-lines.md`, under Audits): the softest slot's skater was the
  top shooter at the slot's base rate (9.4%), the slot cell adds nothing to the position table, so the badges stay colour;
  **the PP badge beside the slot badge** (Vincent, 2026-11-08, of the profile's Power play and Discipline rows: "we should
  know whether there will be a lot of powerplays... Then, we need to find out who is on the powerplay ... Rotowire is the
  only website that gives insight in the powerplay lineups ... a small PP symbol next to the players on the rink that are
  predicted to get a lot of powerplay minutes"; `PpBadge` in `Rink.jsx`, `.nhlx-rk-pp`, `p.pp` from `ppRead` in
  `lib/nhl-data/pp-units.js`): RotoWire's POWER PLAY #1 / #2 (`lib/nhl-data/rotowire.js`, `parseNhlLineups` on
  https://www.rotowire.com/hockey/nhl-lineups.php — goalie and his Confirmed / Expected word, both five-man units, the
  injuries; the page serves today alone, so `ingestLineups` stores it for today's date at `data/rotowire/<date>.json`
  through `refreshRotowire`, every lineup read, a team the new page lacks keeping its entry; **since 2026-11-14 the
  same read stores tomorrow's page too** (`?date=tomorrow`, served whole now; `pageFor` picks the page whose date is the
  one asked, RotoWire's day turning before the Eastern one; `rotowire.tomorrow` on the refresh response), so tomorrow's
  slate has its PP badges; the slate reads the file,
  `side.ppUnits` the names) × the power plays the team should get tonight (`specialTeamsRead`'s `ppFor.expected`, the
  profile's "tonight ≈ 3.6"; the league's 3.2 without ShotPropz) × a unit skater's minutes per power play
  (`PP_MIN_PER_PP`, the 2026-11-07 TOI audit's section B: forwards 0.98 / 0.48, defensemen 0.95 / 0.45 on the first /
  second unit). Drawn from `PP_SHOW` = 2.0 minutes (the first unit nearly always, the second on a 4.2+ power-play
  night); **the second unit is always drawn since 2026-11-14**, dimmed (`.is-dim`) while under `PP_SHOW` (Vincent: "show pp2
  for every second-unit player"; `PpBadge`, `pp.show` unchanged); **coloured by the opponent since 2026-11-13** (Vincent: "I want to know per team 1) if they allow a lot of
  powerplays and if so, to which position are they allowing the most shots. Based on this, you should mark the pp in the
  rink either amber, green or red"): `ppAllowedBook` / `ppAllowedAt` in `pp-units.js` off the slate's season table, the
  opponent's power-play shots on goal allowed a game to his position this season (both venues, the rows' `ppSog`), ranked
  1 = the most among the teams with `PP_ALLOWED_MIN_GAMES` = 5 games, green / amber / red by the rink's thirds (`ppTone`;
  grey without a ranked read), the hover leading with it ("MTL gives a lot of power-play shots to LW: 2.18 a game, #1 of
  32 · 6.65 … in all · 33% of them to LW (league 24%), the most to LW"); per game to a position answers both at once (a
  kill short a lot gives every position more; the share says where); **under the rink's Goals switch the badge reads the
  opponent's power-play goals allowed a game to his position instead** (Vincent, 2026-11-14: "the pp should color based on
  the toggle shots/ goals"; `ppAllowedAt(book, opp, pos, 'g')` off the rows' `ppG`, `pp.toneG` / `pp.textG`, `PpBadge`'s
  `metric`; grey until the stored rows carry `ppG`, i.e. until the backfill has run, and a thin read: a team allows a
  handful of power-play goals to a position), and it is colour only — the 2026-11-13 study
  (`pp_d.py`, audits) found the kill's read does not move a defenseman's shots over his rate, and a forward position's
  share does not carry half to half; until then green meant `PP_LOT` = 3.5 minutes, which stays on the read as `lot`; "PP"
  for the first unit, "PP2" the second; the read on the hover and in the chip's title. Matched by full name, then last
  name with the first initial (`ppUnitOf`). Descriptive only: the model's power-play share stays `PP_WEIGHTS` by line
  slot; `__tests__/nhl-pp-units.test.jsx` (the page as served 2026-11-08, `fixtures/rotowire-nhl-lineups.html`);
  **the rink head's verdict first** (Vincent, 2026-11-10: "rephrase the shooting headline for each team so that I can
  quickly see if the specific team allows shots or not"; `SoftestLine` in `Rink.jsx`, `.nhlx-rk-verdict`, `side.allows`
  from `allowsOf(teamAllowsBook(rows, season), opp)` in `defense-board.js`): "CHI **allows a lot of shots** · 30.1 a game
  · #1 of 32 · most to the C1 (2.9 a game, #3 at that slot) · tonight Celebrini" — the opponent's shots (goals under the
  Goals switch) allowed a game this season from the stored rows, ranked among the teams with `ALLOWS_MIN_GAMES` = 3,
  the verdict tinted by third (green "a lot of", amber "an average number of", red "few"); the slot part follows as
  before, and stands alone in its old words ("PIT gives the most shots to the C1 …") while the team has no rank;
  `__tests__/nhl-rink-line.test.jsx`; **since 2026-11-25 the verdict reads each team's last 15 games this season**
  (`ALLOWS_LAST_N`, `teamAllowsBook(rows, season, { lastN })`, its season to date until it has 15; "· 30.1 a game over its
  last 15"; Vincent: "switch the team and goals reads to L15"), and so does Best bets' team column (`oppRank` / `oppSog`
  off `teamDefenseTab`, PropFinder's L15 All row);
  **the slot given the second most follows the leader** (Vincent, 2026-12-11: "I need the second ranked as well above the
  rink for both shots and goals"; `next` beside `most` in `slotBoard` / `linesOf`, the second-highest raw figure a
  skater a game): "… · most to the C1 (2.9 a game, #3 at that slot) · tonight Celebrini · 2nd the RW1 (2.4 a game, #8 at
  that slot) · tonight Smith", under Shots and Goals alike; not drawn when the head falls back to the softest slot;
  **the filter at the top of Matchups** (Vincent, 2026-12-29: "I need filters at the top of the matchup tab. For example l5
  and over 2.0 goals allowed per game to centers"; `defense-filter.js`, `MatchupFilter.jsx`): window, stat, position,
  at least / at most and a number, read off the opponent's PropFinder table as printed (a team's total to the position, not per
  skater), one filter only ("I don't need the and allows"); at least / at most, the number itself included as
  printed (1.6 finds 1.60; it was strictly over for an hour), an empty number filters nothing. A game stays while a defense in
  it matches, with only the rink facing that defense, its PropFinder table and the ice straight under the game's head ("I should see the
  PropFinder tables of the teams that match along with the rinks below that"), the profile after them; the matches (or the closest three)
  are listed first. **While the
  filter has a window, everything the rink says of the opponent stands on it** ("If I select goals last 5, all the rinks,
  PropFinder tables etc should be aligned", "Only when I use the filters"; `alignSide`): the table's tab, the ice, the
  verdict (off the table's All row, its rank and thirds), the slots given the most and the slot badges (`linesBy`, five
  windows on the slate), the soft-spot badges, the defense card; Goals or Shots sets the rinks' switch. The filter opens
  empty and Clear empties it: the page then keeps its own windows (L10 / L15, the verdict on L15). It moves no number;
  **no legend under the rinks** since 2026-12-11 (Vincent, of the long key under each game: "Remove all this text";
  `RinkLegend` deleted; the chips and badges keep their hovers);
  **the team's league rank and last seven beside its name** (Vincent, 2026-12-12: "the ranking of each team … if they
  are on a winning streak or not by showing w and L for their last 7 games"; `lib/nhl-data/team-form.js`, pure:
  `resultsBook(rows, season, date)` = each team's results this season before the slate date, one per game, preseason
  out; `teamFormOf(book, standings, team)` → `side.form` { last, streak, standing }; `TeamForm` in `Rink.jsx`): "#4"
  is `leagueRank` off the stored standings snapshot (`data/league/standings.json`, the morning ingest's
  `refreshLeague`), then W / L oldest to latest, green / red, the games, the current streak and the points on the
  hover. An overtime or shootout loss is an L (the rows' `result` is the box score's winner), so a streak can run
  longer than the NHL's own code, which counts OT losses apart; checked 2026-12-12 against the standings: games and
  wins match for all 32 teams; `__tests__/nhl-team-form.test.jsx`;
  **the 1 · 2 · 3 period badges beside the PP badge** (Vincent, 2026-11-10, after a look at shots by period: "a simple
  1, 2, 3 next to the player on the board colored in green / amber / red to define the match up (opposing team allows +
  own production)"; `PeriodBadges` in `Rink.jsx`, `.nhlx-rk-per`, `p.periods` from `periodRead(periodBook(rows, season), id,
  opp)` in `lib/nhl-data/periods-pure.js`): per regulation period the opponent's shots allowed a game in that period
  ranked among the teams with `MIN_TEAM_GAMES` = 3 (top third +1, bottom third -1) plus the skater's own shots a game in
  it ranked among his position group, forwards or defensemen, with `MIN_SKATER_GAMES` = 5; the sum reads green (+1 or
  more), amber (0) or red (-1 or less); a side short of games counts 0 and says so on the hover; no badges while neither
  side ranks. This season's rows only. The data: `sp` = [p1, p2, p3] shots on goal (goals in, overtime and shootout out)
  on every skater of a game record (`periodShotsOf` / `stampPeriodShots` in `game.js`, every new ingest) and `sp1` /
  `sp2` / `sp3` at the end of `ROW_FIELDS` (older rows read null and are skipped); games stored before 2026-11-10 get
  them from the play-by-play through `stampFirstGoals` (the backfill workflow's `firstgoals` mode, which now also stamps
  any game whose skaters lack `sp`). Colour only, no number moves. The 2026-11-10 look (274 games): the league takes
  8.8 / 9.6 / 8.7 shots a team by period; a team's period table is ~150 shots after a month, so ±1 a game is within the
  noise; `__tests__/nhl-periods.test.jsx`;
  chips carrying the latest saved model run's λ shots / goals for the slate date from
  `lib/nhl-data/model-runs.js` — printed as the board reads them since 2026-10-31 (`slateWithBoardReads`, the bullet
  "One number per skater" under Automation; the run's own on the hover) —, or a matchup read when no run exists; at the
  top of each rink card **the best plays on the toggle's market** (Vincent, 2026-12-14: "Above each rink, I need to see
  the best shots plays and best goal plays when switching the toggle from shots to goals"; `bestPlaysOf` /
  `bestPlaysBySide` in `board-reads.js`, `side.best` on the slate route, `BestPlays` in `Rink.jsx`): under Shots the side's
  three likeliest 3+ SOG, under Goals its three likeliest 1+ G, on the chance Best bets prints (the picks payload's `all`
  rows), each with the odds that chance is worth (`fairOdds`) and the book's price on the same bet (the o2.5 rung for 3+,
  FanDuel's first as `prop-lines.js` picks it, else the best book's; the anytime price for a goal, a pick'em figure never)
  and the edge in points, green (`is-value`) at 3+ points over the price (`BEST_PLAYS.value`; the plays that beat the price
  by 3+ points paid on the 2026-12-14 book check, under it they lost; books post a 3+ line on few skaters under 25% and
  rarely past +300); "no price yet" before the morning's pull; ringed on the ice; graded on the box score once the game
  is in. On Dec 14's payload 58 of 60 plays carried a price, 4 at value (Suzuki and Reinhart 3+ at +122). **Under Shots
  a 3+ row and a 4+ row** (Vincent, 2026-12-15: "I need best 3+ shots and best 4+ shots displayed"; `best.shots4`, the
  three likeliest on `chances.p4`, priced at the o3.5 rung or a main line at 3.5, never the o2.5 price; each row led by
  its market, `nhlx-plays-market`; graded across both rows, so "x of 6 hit"). FanDuel's stored ladder has no o3.5 rung,
  so the 4+ price is the best other book's (Fanatics, DraftKings). Checked before it shipped, on the site's printed reads:
  each team's top three at 4+ this season, board 25% against 24% landed (×0.96, z −1.1; ×0.93 from Nov 22, ×0.98 from
  Dec 1), no flag; the 4+ row is nearly always the 3+ row's players (40 of 2,316 differ). On the stored prices (Dec 3–12)
  books need 24% at 4+ where priced forwards landed 16%, and the 11 4+ bets the board beat by 3+ points went 0 for 11:
  too few to act on, but a green 4+ mark is the long shot it looks. Tonight (Dec 15) 66 of 66 4+ plays priced, 2 at
  value. Without the
  board's payload the model's strip stands: the model's plays for that team (`sidePlays` in `slate.js`, `ModelPlays` in
  `Rink.jsx`): the Best bets boards' rule, `boardPlays` in `model-core.js` (shared with the Model tab's boards and the scorecard's
  replay), two shots plays and two goal plays at most from the saved run on the board's figures, each on the floor it cleared with the attack-score tier, the picked skaters ringed on the ice,
  each play washed green (hit the floor) or red (fell short) with the box-score figure once the game is stored, dashed and dimmed when the skater has no box-score row, nothing shown without a run; finished games show the
  box score; above each game's team verdicts a game-total read, `gameTotalRead` in
  `lib/nhl-data/verdict.js`: the stored meetings' totals blended with MoneyPuck's expected
  goals and pace, high / low half a goal either side of the league average; and above both, the **matchup
  profile** (`lib/nhl-data/matchup-profile.js`, `matchupProfile`, `profile` on every slate game; drawn by
  `components/nhl/MatchupProfile.jsx`; Vincent, 2026-10-30, with a soccer first-half profile as the form: "remove this
  and replace it with a summary of data from both the rink and propfinder", then "the summary needs to be compact. 5 rows
  max."): the two teams side by side, **five rows at tonight's venue** — Shooting (shots and goals a game), Allows (shots
  and goals allowed), Power play (PP% and the power plays drawn a game), **Discipline** (the power plays the team gives away a
  game, its times short-handed, ShotPropz's `ppoa`: rank 1 = gives the most, the words Very disciplined · Disciplined ·
  Average · Undisciplined · Very undisciplined, green when it gives many; then "≈ 3.0 tonight" and its PK% as a plain
  figure; left out without a ShotPropz snapshot since PropFinder's table has no power plays given. It was a Penalty kill
  row worded on PK% with "softest" ranks until 2026-11-08, Vincent: "a penalty kill is the ability to prevent powerplay
  goals... What I want to know is whether a team is giving away a lot of powerplays or whether they more disciplined"),
  Last 10 (shots for and against over the last ten), and since 2026-10-31 **Saves** between
  Allows and Power play (Vincent: "I should be able to see the projected goalkeeper saves for NHL games in the short game
  summary"): the shots the team is expected to allow (the goalie's `shotsAgainst`, the Saves table's read below, since
  2026-11-08; without a goalie on record the saved run's λ shots summed over the opponent's lineup, ten skaters at least,
  else ShotPropz's boards: the opponent's shots a game at its venue and the team's shots allowed at its own, the geometric
  mean) × the 97% a starter faces (`STARTER_SHARE`) × his save percentage, the team's this season until he has three
  starts (`spzSavePct` in
  `shotpropz-pure.js`: 1 − GA/SA on the defense board, all games, ranked 1 = the best, the `goalie` kind's words, a
  strong goalie red; the rink's venue table without a snapshot, unranked). The boards carry no goalies, so the team's
  figure stands for the starter's and the hover says so — each cell a word over one line of
  figures: Elite · Strong · Average · Weak · Poor for an attack, Elite · Tight · Average · Leaky · Very leaky for a
  defense (`levelOf`: the top three, the top quarter, the bottom quarter, the bottom three; the word on the shots),
  Rising / Steady / Falling for the last ten against the season (`FORM_EDGE` a tenth). **Green = more shots and goals
  likely in the game from that side's angle, red = fewer** (a strong attack and a leaky defense green, a tight defense
  and a strong kill red), the rink's one colour rule. **Drawn as strengths and weaknesses, extremes only** (Vincent, 2026-11-27: "average doesn't help me … steady for last 10 doesn't tell me anything. I only need the extremes", then WhoScored's club Strengths / Weaknesses card as the format, without the style of play): `MatchupProfile` turns the rows into each team's two lists (`traitsOf`: elite / strong / rising a strength, weak / poor / falling a weakness, Average and Steady left out, the most extreme first), a line each — a phrase per row (`PHRASES`: Shooting a lot, Giving up a lot, Goaltending, Dangerous / Struggling power play, Taking penalties, Shooting more lately…), the builder's `short` figure under it ("Scores on 27.8% of its power plays" (reworded 2027-01-02, Vincent: "more descriptive"), "Swayman .905 · ~24 saves tonight") and the row's word as the badge — on the characteristics card's grid and classes (`.nhlx-char-*`, `ICON` from `Characteristics.jsx`). **In this card the badge colours the team's quality** (a strength green, a weakness red) and the team's verdict pill is neutral; the NBA and NFL cards draw the same way (no `short`, the phrase only). **Discipline is always on the card** (Vincent, 2027-01-02: "I always need a line in either the weakness of strength tab for pps allowed"): a team in the middle of the league carries `lean` and goes under the half it is in, badge Fairly disciplined / Slightly undisciplined, uncoloured; the line reads "Gives up 3.3 power plays a game". Tonight's expected counts left both lines the same day (Vincent: "all … between 2.5 and 3.2? It's useless"); the hovers keep them. **The Home / road line** (Vincent, 2027-01-02: "mark the teams that significantly perform worst or better based on venue in the strengths and weaknesses section"): `teamVenueSplits(rows, season)` keeps only a team whose own shots a game differ by `VENUE_EDGE` = 3.5 between home and road over `VENUE_GAMES` = 15 games at each, the same way in both halves of its season (regular season only), and the card says it at tonight's venue ("Shoots less on the road · 24.6 a game, 29.3 at home", badge Better / Worse; the cell's own `phrase`). On 654 games it marks FLA, MTL, TBL and VGK (more at home) and WPG (more on the road). **Shots only**: no team's goals, wins or shots-allowed gap was bigger than luck (half-split correlation of the goal gap 0.04, of shots for 0.41), so goals ride on the hover. It is a mark, not a model input, and the gaps do fade: of the teams passing at 2026-12-10 (the same gap and halves, 8 games at each), MTL, VGK, TBL and WPG (by 0.6) kept the direction, LAK and NYI turned round. The builder still writes every cell; the full line and its sources are the line's hover. **ShotPropz's team boards lead every row** (`lib/nhl-data/shotpropz.js`;
  Vincent, 2026-10-30: "get the offensive and defensive stats from shotpropz.com … whether the team is good at home in
  powerplay kill, how many powerplays they are getting, whether they shoot a lot, whether they allow a lot"): the free
  Team Offensive / Defensive Stat Overview pages (server-rendered HTML, four tables a page — GF/GP, SF/GP, power plays
  for a game, PP%; GA/GP, SA/GP, power plays against a game, PK% — ranked 1 = the most / the softest, with
  `?season=26_27&span=YTD|recent&location=All|Home|Away`; the server echoes the filters it applied in the selects,
  `parseOverview` reads them and `refreshShotpropz` refuses a page served on other filters) are read as a browser twelve
  pages at a time (2 boards × 3 locations × 2 spans, a pause between) by the morning refresh (`dailyRefresh`, after
  MoneyPuck), `POST /api/nhl/data/refresh?only=shotpropz`, `POST /api/nhl/data/shotpropz` (the Data sources row's button;
  `GET` returns the snapshot) and stored at `data/shotpropz/<year>.json` (`boards[offense|defense][all|home|away][ytd|l10][stat]
  = { teams: { ABBR: { gp, value, rank } }, count }`, `pageUpdated` the page's "Last updated" stamp; `loadShotpropz`
  memoised on the file, last season's standing in; the first pull ran 2026-10-30, 12 of 12 pages from Render). The profile
  reads it through `spzTeamRead` in `shotpropz-pure.js` (client-safe: the builder is bundled by the client): per stat the
  venue cell, the all-games cell and the last ten, **the venue cell leading from `SPZ_MIN_VENUE_GAMES` = 4 games there**,
  all games until then (the head says "all games until four there"). Without a snapshot the rink and PropFinder stand
  in: the team's own stored shots and goals a game (`teamRates`, from `MIN_OWN_GAMES` = 5 this season, PropFinder's team
  table before that), PropFinder's table above the rink for Allows (the stored venue table without one), PropFinder's
  season PP% (its PK% only in the Discipline hover), the stored last ten; every source rides on the cell's hover (`title`), nothing else is drawn. The
  game-total read and the verdicts fold under it as "The numbers behind the reads". **Tonight's power plays end the Power
  play and Discipline rows** ("tonight ≈ 3.6", "≈ 2.9 tonight"; `lib/nhl-data/special-teams.js`, `specialTeamsRead`,
  the bullet under Automation) and **the predicted score is the head pill** (`ProjectedScore` in `MatchupProfile.jsx`: "MTL
  2.8 – 3.3 DAL · 6.1 goals · DAL 56%", the final beside the pre-game projection stored before puck drop once the game is
  stored, green when it called the winner; `projected` on every slate game, which `app/api/nhl/data/slate/route.js` takes
  from `buildPicks`; the same line sits beside the time in every game head on Best bets; off the Matchups heads since 2027-01-02, Vincent: "Remove this next to team's name"). Tests:
  `__tests__/nhl-matchup-profile.test.js` (the builder on the MTL @ DAL fixture, `fixtures/matchup-profile-mtl-dal.js`,
  with and without the snapshot), `nhl-matchup-profile-render.test.js` (the card server-rendered; with `MOCK_OUT=<dir>` it
  writes standalone mock-up pages that `tools/mock/screenshot-profile.mjs` photographs at 1440 and 390 — the `.jsx` files
  go through Next's SWC transformer in `jest.config.js`) and `nhl-shotpropz.test.js` (the two boards as served on
  2026-10-30, `fixtures/shotpropz-offense.html`, `-defense.html`). The former card, each team's **characteristics** (`lib/nhl-data/characteristics.js`,
  `teamCharacteristics`; drawn by `components/nhl/Characteristics.jsx`, WhoScored's layout), stays on the Teams tab and
  the picks boards: its
  strengths and weaknesses as traits with a badge (`levelOf` in `lib/picks/levels.js`: the top quarter of the league
  Strong, the top three Very strong, the bottom quarter Weak, the bottom three Very weak — thirds and a top four
  wore a dozen badges on a bad team, 2026-10-27; no number in the line, the figures ride on the trait as `detail`
  for the hover; each list shows its three most telling lines, `SHOWN`, with "View more (n)" per team for the rest) — shot volume, creating chances, high-danger
  chances, controlling the puck, finishing (GF over xGF, `ratioRanks`, 10 games), limiting chances /
  high-danger chances, goaltending (GA under xGA) from MoneyPuck; limiting shots / goals at tonight's
  venue, the positions it leaks to and holds (one line each way), its last ten against the season
  (loosening / tightening at five ranks' drift) and conceding the first goal at the venue from the
  stored tables — and its **style of play** as plain traits (fast pace / slow game; where its shots come
  from — the point, the wingers, the centres —, the top line carrying the scoring or scoring spread
  across the lines, shooting from dangerous areas or the perimeter, scoring first or chasing games;
  `shotProfiles` from the team's own stored rows, this season from ten games, last season's until
  then, judged against the league's shares at `PROFILE_EDGE` = 15%); the Matchups tab shows the two
  teams side by side under the game head with the total's pill and folds the game-total read and the
  verdicts under "The numbers behind the reads" (Vincent, 2026-10-27: the bullets, and a prose script
  tried the same day, were too much to digest into how the game would go; WhoScored's strengths /
  weaknesses / style was the ask); the Teams tab carries the same card for the picked team with an
  At home / Away switch (`TeamCharacteristicsCard` → `GET /api/nhl/data/characteristics?team=XXX[&date=]`,
  games through the date, both venues with the verdict's headline; the side's defense object comes
  from `opponentDefense(opp, defVenue, tables, vs)` and `defenseTablesFor(rows, pf)` in `slate.js`, the
  same builders `buildSlate` uses for every side, `moneypuckBlock` the MoneyPuck block) and the per-team defense card
  (`lib/nhl-data/defense.js`) are descriptive views over the stored rows; the model's
  own math stays in `NhlModel.jsx`. In the Matchups fold "Defense tables and all skaters" the defense card and the
  skater table's Opp S/G read PropFinder's table above the rink **on the tab the rink is on** (`defenseCardFromTabs` in
  `propfinder-csv.js`; the rink's tab is lifted into `MatchupsPanel` as `pfKeys`, `Rink` taking `pfKey` / `onPfKey`;
  the card's L10 column is PropFinder's L10 tab, the first-goal column and the MoneyPuck line stay the stored games'
  and MoneyPuck's; the stored venue table stands in, named, for a team without a table), and `edge()` in `slate.js`
  reads PropFinder's per-position season table first (the stored venue table standing in, `thin` under 10 games), so
  the skater table's edges and the slate's matchup read (`vs`, `projSog` / `projG`: the chips without a run, `top`)
  sit on the same table as the ice, the flags and the shuffle (Vincent, 2026-10-27: "fold the defense card into the
  same table too"; until then the stored venue table led once it had 10 games). The verdicts and the
  characteristics still read `side.defense`, the venue table, as the prose reads they are. Logos/headshots are copied into `data/media/*` and
  served by `/api/nhl/data/media`; standings/leaders live in `data/league/*`.
- The night's games are listed earliest puck drop first on every tab (`byStartTime` in `slate.js`, applied in `gamesFor`,
  which `buildSlate` and the defense API read; a game without a start time after the ones with one, ties by game id;
  Vincent, 2026-11-14: "sort the games on time. the earliest first"; `__tests__/nhl-games-order.test.js`).
- **The rink's weak-goalie alert** (`lib/nhl-data/goalie-alert.js`, `side.oppGoalie` on the slate, `GoalieAlert` under the
  rink's head in `Rink.jsx`; Vincent, 2026-11-14: "can we have a weak goalie alert added to the rink?"): the goalie this
  side shoots at — RotoWire's named starter for the opponent ("Confirmed" / "Expected", matched to the goalie book by
  name), else `likelyStarter` ("likely") — and a green "weak goalie" line when his shrunk save % this season is in the
  bottom quarter of the goalies with `GOALIE_MIN_STARTS` = 4 starts (`goalieRanks`), or his last five starts are at
  `GOALIE_COLD_PCT` = .880 or under while his season is under the league's; "backup" when he is not the usual starter;
  nothing drawn for any other goalie; the figures on the hover. **An alert only**: the opposing starter's save % added
  nothing to a skater's goals over his rate on 2025-26 and 2026-27 (the drivers audit), so no pick, tint or λ reads it.
  `__tests__/nhl-goalie-alert.test.jsx`.
- Tonight's picks (`lib/nhl-data/picks.js` + `picks-pure.js`, `/api/nhl/data/picks`, `components/nhl/PicksPanel.jsx`,
  the list at the top of Best bets; no explanatory paragraph above the tables, Vincent 2026-12-15: "it needs to be simple
  to digest", then "remove this" of it): the best shots plays and the best goal plays in every game: every skater over
  the floor (P(3+ SOG) 50%, P(1+ G) 35%), three to four a table (fill-ins marked `under`, the rest on a "next" line; a run row whose 3+ / 4+ pair is inverted is read off its λ; the run carries no 2+, it is read off the λ), with the break-even price, and the notes
  (softest spots, richest game, environment plays, near-ties, thin games, lineup sources) written from the picks
  (the lineup sources name Daily Faceoff's lines since 2026-11-30; an environment note per opponent; near-ties in whole points).
  The shots numbers are the model's: with a run saved for the date, each row is the run's λ and 2+ / 3+ / 4+ SOG
  probabilities (`fromModel`) and only skaters the run projected are listed; the 1+ G is the study's read since
  2026-10-27 (`studyWeightGoals`, the scorecard bullet below); the study's plain-rate read (fixed
  Poisson coefficients fitted on 2024-25 + 2025-26 by `tools/predictors/replay.py`, log features: the skater's rate,
  attempts, chances and TOI, this season's alone from his fifth game (`blendRates`; last season's regular season stands
  in until then, `held`; his goal rate shrunk toward the league's at his position at n / (n + 8) within the season,
  `GOAL_RATE_SHRINK` in `project`, a held rate not shrunk — the 2026-10-27 replay had raw this-season reads over 40%
  running 5–10 points high, 0.6+ scorers said .39 and hit .31 / .35, calibrated at k = 8); home ice; back-to-back; and what the opponent allows **per skater at his position** this season
  (`positionAllowed`; last season's regular season only for a team with no game yet, `held`). Vincent's call, 2026-10-27,
  twice over: this season's rate and this season's table — the study's n / (n + 18), n / (n + 40) and games / (games + 15),
  games / (games + 40) blends stay on record in sections 3, 13, 15 and 16 and in no number; **since 2026-11-13 the
  opponent is read as a team beside the cell** — `project`'s `oppTeam` (`shotsAllowed` of this season's rows: its shots
  allowed a game over the league's, to the power 0.63, its games shrunk to the league at games / (games + 5), and 0.53
  off the cell's 0.687: `TEAM_SHOTS_FIT`; shots only; Vincent: "no just 2 and 3"; the cell alone had skaters against the
  tightest fifth of cells shooting 1.18× the formula, `docs/audits/2026-11-13-nhl-formula-refit.md`; `picks.js` and the
  scorecard's `studyRead` pass it, without it the formula is as it was); **since 2026-12-17 two shots rules ride on top**
  (Vincent, after Connelly, Lehkonen 8 SOG and Gauthier 8 SOG against green lanes: "Yes build the shots/ goals fixes to
  improve the accuracy"; every scenario on this season's graded games was found on one half and checked on the other):
  the **green shots lane** (`SHOT_LANE`, `isShotLane`): a line 1–2 forward whose opponent is top 11 (rank 1 = allows the
  most) on all four shots cells of **PropFinder's season table at his position** (Shots/G, ICF/G, IFF/G, iSCF/G) reads
  ×1.04 shots — `picks.js` reads it off the side's season tab (`seasonDefenseTab`, this season's only), the scorecard's
  `studyRead` off that night's stored workbook (`seasonLanes` → `data/slates/<date>/season.xlsx`, `seasonRanksOf` in
  `study-export.js`), so the History tab and the calibration grade what the board printed. Fitted as a term over the
  board's read (Oct 20 – Nov 17: 469 lane games took 2.39 SOG against 2.32 → 2.41, 3+ 42.2% against 39.7% → 41.8%;
  Nov 18 – Dec 16: 543 games, 2.25 against 2.19 → 2.28, 3+ 38.9% against 36.9% → 38.9%; about 22% of line 1–2 forward
  games). Lines 3–4 and D showed nothing; the full six-cell lane lifted goals about +30% over his own average, but a goals
  term on top of the read did not hold out of sample, so goals are as they were; L5 lanes are noise; the form chips predict
  nothing. The **shooting D** (`D_SHOOTER`): a D the read puts at 1.6+ shots no longer takes the opponent team's cut below
  neutral (the team part of `TEAM_SHOTS_FIT`; a loose team still lifts him) and reads ×1.05 — at 1.6+ against a team
  allowing few shots he was read 1.94 and took 2.25 (the cut put him at 0.85 of his own average; he shot 0.99 of it);
  learned on one half and scored on the other, deviance −5.3 / −7.9, the D 1.6+ read 1.98 → 2.12 (took 2.10) and 1.97 →
  2.10 (took 2.11). Forwards showed nothing beyond chance across ~30,000 checks (8 found, about 9 expected); a gradient-boosted
  model was worse than the read out of sample. Both studies read PropFinder's pre-game tables (the study export) and the
  stored scorecard rows, Oct 20 – Dec 16; **since 2026-12-04 the goals read is refitted on this season alone**
  (`GOALS_FIT`; Vincent, after NYR's 10 on SJS with Miller at 27% and Zibanejad at 23%: "our predictions are off ... I knew they
  would have a higher than normal chance against SJS who has been terrible lately", and "I don't care about last season"): his
  goals (shrunk as before), chances and shots a game, his minutes (last five and season), his power-play shots a game (`ppSog` in
  `blendRates`, five rows carrying it, else `LEAGUE_PP_SOG` at his position), home, back-to-back, a defenseman's level, and the
  **chances the opponent gives up per skater at his position** over the league's (`iscfRatio` on each `positionAllowed` cell, games
  shrunk at games / (games + 5), 0.6 .. 1.6) at 0.79 — the goals allowed at the position (the old `pos` term) is out, it was
  noise; recent goals (L3 / L5 / L10, a streak) were tried and add nothing (multipliers 0.97 .. 1.01); fitted on 12,415
  skater-games of 2026-27, walked forward a week at a time from Nov 1 (top 10 a night 37.7% against 35.2%), refit as the
  season grows with `tools/predictors/refit_goals.py`; the old formula is `GOALS_FIT_V1` for the audit tools;
  `docs/audits/2026-12-04-nhl-goals-refit.md`) rides on
  each API row as `study` and stands in when no run exists, but the panel shows one set of numbers only: player,
  2+ / 3+ / 4+ (1+ G) with the break-even price, and Got once final — no study, rate or opponent columns (the user
  wants the plays readable at a glance; the comparison lives on the History tab's scorecard). Beside the name, for
  the table's market: a flame for his hot form (`formOf` in `picks-pure.js`, `heat` on the row: shots hot at
  1.4× his blended rate over his last five; goals hot at 3+ in his last five; **no snowflake for a cold streak**: Vincent,
  2026-12-31, "Remove the snowflake for cold streak since it's not used for our projections"; `formOf` still carries
  `coldS` / `coldG`, drawn nowhere) and a green rink when the opponent is in the soft third at his position **on PropFinder's table
  above the rink on Matchups, the tab it opens on** (`spot` on every slate skater, candidate and play: `spotFromTab` in
  `propfinder-csv.js` off `defaultDefenseTab`, PropFinder's rank, soft = the top third of the tab's teams; Vincent,
  2026-10-27, after the shuffle's Matchup column moved to that table: one environment read everywhere it is colour). The
  study's per-skater table (`oppPos`, `isSoftThird`) stays the study λ's environment and stands in for a team without a
  PropFinder table, named in the flag's hover. The notes' softest spots and environment plays read PropFinder's All row the
  same way (`oppRank` / `oppSog` on the candidate, `allowed.notesFrom` on the payload, the stored team totals when no team
  has a table), rank 1 = allows the most — until 2026-10-27 the softest-spots note read rank 32 as the most and named the
  three stingiest teams. Colour only: the study found a streak adds nothing once the rate is in, so no number moves.
  The same flags (`components/nhl/flags.jsx`, `Flags`) sit on the Matchups tab: on each rink chip for the rink's
  metric (flame only, `soft={false}`: the ice band under the chip already shows the environment, and by
  the picked window rather than the season table); **a top-5 soft spot wears its own badge** beside the flags,
  `TopSpotBadge` in `flags.jsx` ("RW #3", green, the slot badge's shape): the opponent in the top `SOFT_TOP` = 5 at his
  position for the metric on the same PropFinder table (`topSpot` / `topSpotText` in `picks-pure.js`), the read on its
  hover. Vincent, 2026-11-10: "mark the players in the rinks with the same flame as players that are on a hot streak",
  shipped as the flame; 2026-11-12 its own badge ("Sure"), since one flame for a streak and a matchup could not be told
  apart on a phone: the flame is the hot streak alone, on the plays strip per play, and in the all-skaters table's
  L5 S/G and Goals cells. **On a rink chip the flame also follows the Shot form / Goal form tag** (Vincent, 2026-12-06:
  "if the shot form is hot, a flame should appear in the rink for that player. Same for goals"): `Flags … form` →
  `flagsFor(c, stat, { form: true })` lights it when `form.shots` (Shots) or `form.goals` (Goals) is Hot (`formTag` in
  `profile.js`, the "Hot shots" / "Hot goals" chip of the Matchups table and the player card: shots Hot = over his last
  five, 4+ in half or 5+ in 30% or 3+ in 70% with 4+ in 40%; goals Hot = a goal in 60%, or in 40% and 15 points over his
  base), as well as on the streak read (`heat`); one flame, the hover naming each read that is hot; a Hot tag over a
  cold streak read shows the flame. Cold tags add nothing (the tag's Cold, under 4+ in 30% and 3+ in half, is most of a
  lineup). Elsewhere (Best bets, the plays strip, the table cells) the
  flame is `heat` alone. **The model's points flag is a badge, not a flame** (Vincent, 2026-11-27, of a cold
  Rantanen wearing a 🔥 on the rink: "how can there be a flame for this player?", then "replace the badge"): the model's
  on-fire rule (`isOnFire` in `model-core.js`: 1+ point ≥ 50%, 2.0+ iSCF/G, 16+ min; a projection and usage read, no
  form in it) shows as `PointBadge` in `flags.jsx`, "1P 55%" in rink blue (`is-info`) on the chip; in the Model tab's
  table a "1P" pill in the 1+ point cell (it sat in the 1+ G cell before); off the First goal panel (a goals table). No
  🔥 is left on the NHL pages but the player card's Hot form chip; `buildSlate` puts
  `heat` and `oppPos` on every skater and `sidePlays` carries them onto the plays. A stored game grades the rows
  (`withActuals` / `hitOf` in `picks-pure.js`: each skater's box-score SOG and goals ride on his row as `actual`,
  null when he did not play): every probability cell green when he reached that market's floor, red when he fell
  short, the row on its lead market, a "Got" column with the figure and a tally in the game head. The model's math is untouched.
  Study: `docs/shots-goals-predictors.md` (section 13 is the every-angle scan and the replay; `tools/predictors/run.sh <year>`
  rebuilds it, `explain.py` reads one skater-game).
  **Soft spots** (Vincent, 2026-11-10, after Marchment's four shots at NYI off the board: "do 1 but the top 5 worst
  defenses"; `docs/audits/2026-11-10-nhl-soft-spots.md`): a list atop Best bets (`SoftSpotsTable` in `PicksPanel.jsx`,
  `softSpots` on the payload = `softSpotPlays` over every graded candidate of the slate in `picks.js`): the skaters whose
  opponent ranks in the top `SOFT_TOP` = 5 at their position for shots (`topSpot`: the flag's PropFinder table, the tab
  the rink opens on, the study's `oppPos` for a team without one), regulars only (`SOFT_SPOT_MIN_SOG` = 1.5 shots a game
  on `rates.sog`, line ≤ `SOFT_SPOT_MAX_LINE` = 2; no slot read lets him in), the board's 3+ first, with the spot ("#3 ·
  NYI to LW", the hover in words), his rate, the board's 2+ / 3+ / 4+, the book's line and Got; graded on 3+, a tally in
  the head; twelve rows then "Show all". The figures are the board's: a top-five spot is worth +5% shots (+10% for a
  low-volume winger) on three seasons' box scores, which the board's λ already reads, so these are plus-money tries.
  **Soft spots' three checks** (Vincent, 2026-12-31: "combine it with the own icf of the player and the player's line to determine the nr of
  shots he can get tonight", as "a simple filter format"; then "don't we have this already on the best bets tab?" and "Upgrade Soft spots", in
  place of a finder on Matchups; `lib/nhl-data/shots-checks.js`, `shotChecks` on every candidate): the table prints the board's expected shots
  (`lamS`) and the ICF the opponent allows his position a game this season (stored box scores), ticked at C 14, LW 13, RW 14, D 19
  (`ALLOWED_ICF`). **"Passes all 3"** lists `allThree` on the payload: his own season ICF 5+ (D 6+), line 1 or 2 (D the top pair) and the tick,
  a skater outside the top-five spot included. A filter: no chance or expected shots moves. Nov 1 - Dec 30: forwards passing got 3+ in 213 of
  353 (60% in each half), the same forwards against the rest 403 of 775 (52%); top-pair D 21 of 33 against 69 of 124. 3+ by anyone at the
  position over / under the tick: C 75 / 67%, LW 71 / 64, RW 78 / 67, D 70 / 62. The bars were picked on those games: recheck in January.
  Own ICF x line x ICF allowed as a shots formula of its own read worse than the board in both halves, so the number stays the board's. The green
  ICF under a name keeps its own bar (`ICF_BARS`, half the time to 3+), stricter than the check's. Tests: `nhl-shots-checks.test.jsx`.
  **Goalies and the Saves table** (`lib/nhl-data/goalies-pure.js` + `goalies.js`; Vincent, 2026-10-31: "record the saves as part
  of the box scores … they should be listed as a best bet if it's applicable"): the game records have carried every goalie's
  line since the first ingest (`game.goalies` in `game.js`: shots against `sa`, saves `sv`, goals against `ga`, `toi`, the
  `starter` flag, the `decision`); `writeGoalieRows` (every `ingestGames`) indexes them per season at
  `data/goalie-rows/<season>.json` (`GOALIE_ROW_FIELDS`, the skater rows' shape) and `POST /api/nhl/data/refresh?only=goalies
  [&season=]` rebuilds a season's file from every stored game (`rebuildGoalieRows`, run once on 2026-10-31 for 2026; the
  file is keyed by the season's start year by the ingest's `writeGoalieRows`, the rebuild and the loader alike: until
  2026-11-30 the ingest keyed it by the game's 8-digit `season`, `20262027.json`, read by nothing, so the goalie book stood
  still after each rebuild; re-run `?only=goalies` once after that fix);
  `loadGoalieRows(date)` reads this season's and last season's. `goalieBook(rows, season, { through })` reads every team's
  goalies before the date (appearances, starts, shots, saves, the raw and the **shrunk save percentage** — his own toward
  the league's at shots / (shots + `SV_K` = 150), the league's this season from 2,000 shots, `LEAGUE_SV` = .900 before —,
  saves a start, his last five starts, starts in the team's last `STARTER_WINDOW` = 10 games; last season's goalies stand in
  for a team without a game, `held`) and `likelyStarter(book, team, date)` names the goalie likely in net: the most starts
  over the team's last ten, **the other goalie on the second night of a back-to-back when the usual one started last night**
  (`reason` says which; no confirmed starter is read anywhere — the beat writers' goalie lines are skipped by the lineup
  parser, so the rink's "in net" is a read, not a report). The slate puts him on every side as `goalie` (with `other`, the
  team's second goalie) and the stored game's goalie lines on `log.goalies`. **The profile's Saves row** reads his own
  percentage from three starts (the team's from ShotPropz until then), names him ("Montembeault likely · .908 over 7
  starts") and, once stored, the goalie who played and his line ("got Oettinger 30 of 33"). **Best bets' Saves table**
  (`saves` on every board game in `picks.js`, `SavesTable` in `PicksPanel.jsx`, the third table of the grid): each side's
  likely starter facing the shots his team is expected to allow × the 97% a starter faces × his save percentage = the
  projected saves (`savesRow` / `savesFrom`), the chance of 25 / 30 / 35 saves (`savesChance`: a normal around the
  projection, `SAVES_SD` = 6.8 saves) with the break-even price. **The shots read since 2026-11-08** (Vincent: "yes, fix
  the Saves table", on `docs/audits/2026-11-08-nhl-saves.md`): `teamShotBook(rows, season)` (every team's shots for and
  against a game this season and last from the stored skater rows) and `shotsAgainst(book, team, opp, venue)` = the
  league's shots a team a game + `SAVES_SHOTS_FIT` 0.89 × the opponent's shots-a-game gap to the league + 0.87 × the
  team's shots-allowed gap (each this season blended into last season's gap at games / (games + `SHOTS_BLEND_K` = 10))
  ∓ 0.53 at home / on the road; the slate puts it on each side's `goalie.shotsAgainst`, `shotsAgainstText` words it for the
  hovers. Saves are shots (r 0.97 with the shots faced); both teams' rates rank the night at ρ 0.25 against 0.20 for the
  opponent's alone and 0.12 for his saves a start, and his save % predicts nothing (the shrunk figure stays, harmless).
  Until then the read was the board's λ shots summed × the save %, at a normal of 6 × save % (5.4): it ran about a save
  high (the starter faces 97% of the shots: `STARTER_SHARE`) and too sure (25+ said 55%, landed 47%). The board's λ sum
  rides on the row as `boardShots` for the hover (it carries the opponent's side and, through each skater's matchup
  table and home ice, much of the team's; its level could not be graded without the scorecard). Replayed with the site's
  functions (`tools/predictors/saves-replay.mjs`): 2026-27 projected 23.57 a start, made 23.65, 25+ said 44.9% landed
  44.4%. **25+ the play without a book line** (`SAVES_LEAD`, 30 until 2026-11-08: Vincent, "change the fallback to 25"; 30
  saves is a one-in-five night this season, 25+ lands 44% of starts; replayed, the 25+ calls at 50% were a third of
  2026-27's starts, said 59.8%, landed 54.9%, and 48% of 2025-26's, said 59.7%, landed 57.7%;
  a row under `SAVES_FLOOR` = 50% there is dimmed as under the floor, `pickSaves`); once the game is stored the goalie's
  own line grades the row (`withSavesActuals`: over the line, else 25+, hit or miss, "another goalie played" when the read was on the wrong
  man, `played: false`), and the game head's tally counts the saves plays with the shots and goal plays. **The book's saves lines come from PropFinder's
  pull** (`lib/nhl-data/goalie-props.js`, the ladder reader shared with the skaters' lines in `prop-lines.js` since 2026-10-31; Vincent, 2026-10-31: "pull the goalie saves lines from PropFinder and show the
  edge... I just need over x saves with a %"): the odds-only players call lists the goalies with their props, `goalieSavesProps`
  reads the items whose market names saves (a period's or a window's left out) with the NBA reader's spellings, the main
  line the one priced nearest a coin flip, and the pull stores them at `data/propfinder/goalie-props.json` and, since 2026-11-08, per date at
  `data/propfinder/goalie-props/<date>.json` (`goaliePropsPath`; the slate reads the date's file, else the latest one made for the date) ({ at, date,
  goalies: [{ pfId, name, key, team, line, odds, underOdds, book, books, implied, lines }], withLines, `sample` = the
  first goalie's raw items for the spelling check — no NHL goalie item had been seen when it shipped; the pull meta's
  `goalieProps` counts show under Data sources). The slate puts the line on each side's `goalie.prop` (`savesLineFor`,
  the NHL name against PropFinder's through `normName`, the surname on the team as the fallback; only a pull made for
  the slate's date), `savesRow` reads it (`line`, `mark` = o27.5 → 28+, `pLine` his chance of clearing it, `odds`,
  `implied`, `edge` = pLine − implied, the ladder as `lines`): **the over is the play when the edge is positive**
  (`isSavesPlay`; the 50% floor on the line without a price, the 25-save mark without a line), `pickSaves` orders by the
  edge, `savesHit` grades over the line. The Saves table shows one Over cell ("o27.5 · 61%", the price and the edge
  under it) when any row has a line, the three marks otherwise; the profile's Saves row appends "o25.5 59% at -120",
  green on an edge. The lines arrive with the next pull. `__tests__/nhl-goalies.test.js`, `nhl-goalie-props.test.js`.
  The **shuffle** on its own tab (`#shuffle`, `components/nhl/ShufflePanel.jsx` with its own slate-date picker, the
  date riding on every card open; `GET /api/nhl/data/shuffle?date=` → `buildShuffle` in `picks.js`, which is
  `buildPicks(date, { withSkaters: true })` reshaped; the pure readers in `lib/nhl-data/shuffle-pure.js`): a bar for
  shots (1+ … 8+, starts at 3+, floor 50%) and one for goals (1+ … 4+, 1+, 35%). **A points bar** since 2026-12-12 (1+ … 3+, 1+, 50%;
  Vincent: "add the points to the shuffle"): the run's λ points (`row.points.lam`, `pointsOf`) read as its Poisson tail,
  uncalibrated (`lambdaOf` / `tailOf` for `pts`), his own windows counting goals + assists (`ownOf` → `pts`), the study
  and Model · matchup reads standing in with the board's (they have no points), the Matchup column on the goals table
  (`mMarket`, PropFinder has no points column), graded on the box row's `pts`. Not the run's own 1+ / 2+ figures: graded
  Oct 10 – Dec 11 (14,278 skater-nights, `/api/nhl/data/shuffle?date=` against the stored rows), the run's 1+ landed as
  stated to 60% but ran high above it (60-70% → 60%, 70-80% → 61%, 80%+ → 73%; Hughes read 97% on 12-12) while the λ's
  tail held (70-80% → 72%; Brier 0.2134 against 0.2146; 2+ alike at 0.0798). **Open flag**: the parlay builder's points
  legs and the rinks' 1P badge still read the run's 1+ as stated; proposed to Vincent to read them off the λ's tail too.
  `__tests__/nhl-shuffle-points.test.js`. Every skater of every game is read at every height off the board's own λ (`skaterRow`: lamS / lamG,
  the study's λ beside them, `ownOf` = his last 5 / 10 / 20 and this season's mean shots and goals from the stored
  rows with how many of his last ten and of this season's games reached each height, the opponent's rank at his
  position, `heat`, `actual` once final), the chance at a height the Poisson tail of the λ (`chanceAt`: 3+ here is
  the board's 3+ figure, 6+ the same λ further up), survivors at the floor sorted by the projected figure, the board's λ, the highest on top (Vincent, 2026-10-27; by the chance before), then the chance, with the break-even
  price, how often he reached the bar, his projected shots or goals (the board's λ with its unit: the Projected column that
  replaced Thins out on 2026-10-27; the Centre column, the λ the chance is read from, shows only when the read is not the
  board's) and Got once final; the fallen strip under it, each with the bar he still clears. The **Matchup column reads the
  opponent's PropFinder defense table**, the one above each rink on Matchups, on the same tabs (a "Matchup from" row under
  Read from: last season, this season, L5, L10, L15, L5 home, L5 away, opening on the Matchups tab's default, L10 since 2026-10-31;
  `defense` on the shuffle payload = each team's table trimmed, keyed by the defending team, `trimDefenseTabs` /
  `matchupTabs` / `matchupTabOf` / `matchupOf` in `shuffle-pure.js`), so the rank it shows is the rank that tab shows on
  Matchups (Vincent, 2026-10-27: the shuffle read Boldy at UTA as #25 RW off the study's per-skater table while the Matchups
  tab's L10 read #20 — two tables and two units, per skater against per game, for one matchup); the study's per-skater table
  (`oppPos`, what the study's λ reads) stands in for a team without one, marked "stored" and named in the hover; colour only,
  no number moves with the tab, and the row carries no soft-spot flag (the cell shows the environment, as the ice does under
  a rink chip). Beside "Matchup from", **Position** (`POSITIONS` / `atPosition` in `shuffle-pure.js`: All · C · LW ·
  RW · D; Vincent's ask, 2026-10-27, to shuffle the defensemen or the left wings alone): the bars' counts, the curve,
  the list and the fallen strip read the picked position's skaters alone, and every row carries his line slot tonight
  (LW1, D2, the rink chip's badge; the position alone when the lineup has no slot for him). "Read
  from" (`READ_FROM`) moves the λ to the study's or a window of his own results (a window he lacks falls back to the
  board's; Last 5 / Last 10 need the full five / ten games since 2026-11-30, as the scorecard's own5 / own10), or, on the goals bar, to the run's own goal λ with the opponent in it ("Model · matchup",
  `goalOpportunityLambda` on the result rows → `gOpp` in `indexModelRows` → `lamGOpp` on the candidate and the shuffle
  row): the published λ goals (`lambdaGDisplay` in `model-core.js`) is the points λ × his finisher share × 0.9, so the
  opponent's goals table reaches the board's 1+ G only through the points step's defense multiplier (45% of a
  multiplier damped by tier and capped at 1.02–1.20, beside 0.35 × the assists allowed, which pull the other way when
  a team is soft on goals and tight on assists) and his last-five goal form multiplier (`l5GoalFormMult`) not at all
  (his last five reach it as points only, at 0.35); `goalOpportunityLambda` carries both. Not graded as of 2026-10-27: the scorecard's "Windows and sources" table scores
  it beside the board's λ (`modelOpp`), and nothing on the board reads it until that table says it predicts better.
  The panel opens on the read the History tab's scorecard rates best for the active bar (`readFromOf`: the
  tab pressed this session, else the verdict, else the board's λ), that tab green (`is-best`), the note saying which
  is on and why. The verdict is stored (`lib/nhl-data/best-read.js`, `data/scorecard/best-read.json`: one
  `bestReadFrom` result per bar — each read's Brier at the bar's floor height, the scorecard's model / matchup (`modelOpp`, goals only) / study / own5 /
  own10 / ownSeason predictors (`READ_FROM_PREDICTOR`) on the rows every predictor covers, 100 at least — written by every season-range
  `buildScorecard`, i.e. the History tab's first grade and the morning refresh in the background after `dailyRefresh`,
  never rewritten unchanged since a write drops the per-state builds; the scorecard itself reads every stored game and
  run, tens of seconds on a cold server, so the shuffle never waits for it) and rides on `GET /api/nhl/data/shuffle`
  as `bestRead`, so the tab is green on first paint and the note says when the verdict was built; only without a
  stored verdict does the panel build the scorecard live, once a page load, with "grading…" on the row meanwhile
  (2026-10-27: the tab stayed uncoloured while that build ran). It follows the verdict until a tab is pressed, the
  figures in the note under the tabs. One request a slate, every bar move local; no
  number on the board changes. The chance at 1+ G is the
  run's own 1+ G figure (`fromModel` keeps the run's three-decimal λ), the Model tab's Top goals board ranks by that
  same figure (`scoreTopBoardRow` in `NhlModel.jsx`: shots by 3+, goals by 1+, points by 1+, the next rung breaking
  ties; the tags are pills only, since 2026-10-27 — before that the tag bonuses put a 43% scorer first while the
  shuffle listed him fourth), and the panel's head says when `NHL_PICKS_STUDY_WEIGHT` blends the study into the λ;
  only the Top 5 boards, the rinks' strips and the scorecard's replay keep `boardPlays`' rule (4+ / 5+ with the attack
  score, 1+ / 2+ with a slice of it), so they can reorder near-ties.
  **The parlay builder** under the shuffle (`components/nhl/ParlayBuilder.jsx`, pure in `lib/nhl-data/parlays-pure.js`,
  `__tests__/nhl-parlays.test.js`; Vincent, 2026-12-01: "help me control the number of parlays and avoid duplicates"):
  the legs come from the builder's own menu (`LEG_TYPES`, Vincent, 2026-12-01: "add 4+ shots, 5+ shots, 2+ goals, 1+
  and 2+ points": 3+ / 4+ / 5+ SOG, 1+ / 2+ G, 1+ / 2+ PTS, each switched on or off with its own floor, defaults 3+ SOG
  at 50% and 1+ G at 35% on, kept in the rules' `legs`; `legsFor` / `legRead`): shots and goals on each bar's read as the
  shuffle has it (calibrated on the board's λ), points on the saved run's own 1+ / 2+ figures as stated (`pointsOf` in
  `picks-pure.js` off the model row's `pts` / `p1p` / `p2p` → `points` on the candidate and the shuffle row; no run, no
  points legs; the calibration covers shots and goals only); the position picked applies, the bars and their floors
  do not; a game under way is left out while any game is still to start. A points leg grades on goals + assists
  (`withActuals` puts `pts` on the row when the box row has `a`; open otherwise). `buildParlays` makes them one at a time, each the highest joint chance (the legs' chances
  multiplied as if apart, the break-even price beside it) that keeps the rules against the ones before it: one leg a
  skater, `maxPerGame` legs a game, `maxShared` skaters in common between any two parlays (under the size, so never the
  same parlay twice), `maxUses` parlays a skater; branch and bound over the pool likeliest first (`NODE_BUDGET` steps a
  parlay, `capped` said on the panel when hit). Greedy and deterministic, so building N is the first N of building 50
  (`PARLAY_CAP`): one run gives the parlays and `room`, how many the rules allow, which the head prints ("room for 17").
  The rules are kept on the device (`ir:nhl:parlay-rules`, defaults 5 parlays of 3, up to 1 shared, 2 a skater, 1 a game);
  **Place** keeps a parlay per date (`ir:nhl:parlays:<date>`): placed parlays count toward the total, the uses and the
  overlap, and are never built again, so moving a bar rebuilds the rest around them. Expected to land = Σ joint chances;
  legs and parlays grade off the box scores once final; Copy / Copy all give the slip as text. No number on the board moves.
- **Special teams and the predicted score** (`lib/nhl-data/special-teams.js`, `score.js`, `scores-store.js`; Vincent,
  2026-10-31: "if a team allows a lot of penalties, the other team gets a lot of extra minutes on the ice … I bet it has an
  impact on shots / goals prediction", and "a predicted score based on all the data available, that way I can test whether
  our predictions for goals make sense"; measured first on both seasons' box scores, `tools/audit/nhl_special_teams.py`,
  `docs/audits/2026-10-31-nhl-special-teams-and-score.md`). **The special-teams read** (`specialTeamsRead(spz, team, opp)`,
  from ShotPropz's all-games boards): the power plays a side should get tonight = the league's rate × its drawn rate^0.46
  × the opponent's given rate^0.42 (each ratio shrunk toward 1 at gp / (gp + `ST.K` = 10), the elasticities a Poisson fit on
  2025-26 checked on 2026-27 — the forecast beats the league rate; the rates are weak traits, odd / even games 0.28; exponents and league rate refitted 2027-01-02, below), the
  same for the kills (a side's kills are the opponent's power plays: its drawn rate^0.46 × the side's given rate^0.42, the usual the given rate^0.42 alone; until 2026-11-30 the exponents were swapped on the kills, in the audit's `mech` too), the opponent's kill leak (goals allowed per kill, shrunk at 40 kills), and what the difference is
  worth inside a game (`ST.worth`: +0.99 shots a power play, −0.71 a kill, +0.06 goals a power play — power-play goals
  replace even-strength ones). **Measured on top of own volume × the opponent's allowed table it moves a team's shots and
  goals by nothing** (the mechanical factor's coefficient 0.25, z 0.2, for shots; −0.46, z −1.1, for goals: the shots a
  leaky kill gives up are already in the shots-allowed table every read carries), so `ST.teamWeight` = 0 and the read is a
  **redistribution inside the team** (`splitSpecialTeams`, `withSpecialTeams` in `computePicks`, before the calibration):
  the shots and power-play goals the forecast moves go to the skaters by power-play slot (`PP_WEIGHTS`: F1 1.0 · F2 0.65
  · F3 0.3 · F4 0.05; D1 0.8 · D2 0.35 · D3 0.05) and the same comes off everyone evenly, Σ λ unchanged (a first-unit
  forward against the most undisciplined opponent +0.05 shots, a fourth-liner −0.02); `st` on the candidate and the
  shuffle row ({ dS, dG, w, share }), `stTeam` the side's read, `beforeSt` the figures before it; the Best bets and
  shuffle hovers spell it out. **The PP mark** (Vincent, 2027-01-02: "Just put a pp symbol next to
  the teams in case it's strong for 4+ pps"; `officials-pure.js` `ppBook` / `ppMark`, `PpMark` in `flags.jsx`): a green "PP" beside a
  team on the game head when its forecast × the two referees' factor (their calls against what the teams in their games were forecast,
  shrunk at `REF_K` = 40, averaged) is `PP_MARK` = 3.1 or more. On 654 games, each read from the games before it, marked teams got 4+ in
  39% against 30% of all (since 2026-11-21: 38% of 37 against 25%). **The teams alone do not find them** (the top tenth of each month: 30%
  got 4+, with the referees 41%, better in every month), so there is no mark until the NHL names the referees. True spread is small:
  about 0.2 power plays a game between teams and between referees, the rest luck. Data: `data/officials/season-<year>.json` (last night's counts and
  referees, `refreshOfficials` in the daily refresh, a week's look-back) over `seed/officials-2026.json`, and `data/officials/<date>.json`
  (`refreshReferees`, every lineup read of today until each game has them; when the NHL posts them is not yet known). No number moves with it. **The referees are named under each game head** (Vincent: "Add the refs"; `refereesRead`, `Referees`): the power plays a team gets in each one's games, coloured from `REF_EDGE` = 5% over / under the teams' forecast ("calls a lot" / "calls few"), "Refs not named yet" until posted. A
  power-play-goal chance (count × conversion × kill) was tried and did no better than one figure for all. **Refitted on this season alone** (Vincent, 2027-01-02: the count "should be based on data", then
  yes to the refit; `tools/audit/nhl_pp_refit.py`, the NHL's own counts from `nhl-pp-fetch.mjs`, all 654 games, which match
  ShotPropz's boards at r 0.997): drawn^0.51 × opponent gives^0.60 at K 10 (± 0.21 each, so last season's 0.46 / 0.42 were
  inside the error and scored the same out of sample; K 5 to 30 too), and **the league's rate is now the teams' last ten
  games** (`leagueNow`, ShotPropz's last-ten board once 24 teams have ten games; a team's ratio stays on the season's), which is
  where the gain is: the season's rate ran high as calls fell (December said 2.98, got 2.73, now 2.72). Deviance a
  team-game 0.7415 against 0.7577 walked forward by week (t −2.2), 0.7327 against 0.7482 across halves (t −2.7), better in both halves;
  one game still misses by 1.1 on average. On 2027-01-02's slate the counts fell about 0.25 a team and no skater's 3+ shots or
  goal chance moved by more than 0.1 point. `ST.worth` and `ST.conv` are still the two-season figures. **The predicted score** (`gameScore`, `projected` on every picks game and every slate game):
  each team's goals = exp(0.448 + 0.621 · log Σλ + 0.214 · log(own GF / L) + 0.113 · log(opp GA / L)) — Σλ the dressed
  skaters' λ goals added up (`sumSkaters`, a skater without a read at `LEAGUE_POS[pos].g`), the team reads from ShotPropz's
  boards (the stored `teamRates` standing in) shrunk at gp / (gp + 10), home ice and the special-teams terms at 0 (home ice
  is in the skaters' λ, the special teams measured nothing); fitted on 2025-26's team-games, checked on 2026-27 (MAE 1.37 a
  team against the league's 1.38; the skaters' sum rescaled alone read 1.364, within noise, the team reads kept for the
  goaltending they carry) — the total, each side's win chance (`winProbability`: a Poisson race, a tie split in half) with
  the fair price, MoneyPuck's expected goals on the hover as a comparison. **Scaled by `SCORE.level`, 1.10 from 2026-11-27 to 2026-12-22** (Vincent: "check the score prediction per game over the last 40 games and see if we need to adjust"; `docs/audits/2026-11-27-nhl-score-level.md`): the stored projections read 5.67 goals a game against 6.40 over the season's first 173 graded games and 5.61 against 6.03 over the last 40, the fit being 2025-26's lower-scoring league; the spread between teams (SD 0.3 goals a team, correlation with the goals scored ≈ 0.05 over the last 40) was left alone, too few games to refit it.
  **Back to 1.00 since 2026-12-22** (Vincent: "Set score level to 1.00"): the goals reads changed after it (the 2026-12-04
  refit and the terms that followed), so the skaters' Σλ went from about 5.2 a game to 6.3 and the 1.10 counted the shortfall
  twice. Over 128 stored projections (Dec 5 – 21) the total ran +0.59 a game high (+0.40 / +0.83 / +0.73 by stretch); the level
  that matches is 1.007 and 1.00 takes the total's miss from 1.97 to 1.90. Recheck the level whenever the goals read is
  refitted. **Stored before puck drop** (`stampProjectedScores`
  in `ingest.js` after every lineup read and model run → `stampScores`, `data/scores/<date>.json`: a game still to start
  takes the newest projection, a started or final game keeps its entry) and **graded on the History tab's scorecard**
  (`scoresReport` in `scorecard.js`, `scores` on the report: the stored projections, the run's Σ λ goals over the graded
  skaters of each side and the study's, `MIN_GRADED` = 14 a side, each against the finals — bias and miss per team, the
  total's, the winner called, the Brier of the home chance — and the last thirty graded games; `ScoresTable` in
  `Scorecard.jsx`). Tests: `__tests__/nhl-special-teams.test.js`, `nhl-score.test.js`, `nhl-scores-store.test.js`,
  `nhl-picks-score.test.js` (computePicks end to end on a synthetic slate), the scorecard's "predicted scores graded".
- **Calibration** (`lib/nhl-data/calibration-pure.js` + `calibration.js`; Vincent, 2026-10-30, after the model's own figures
  were graded on this season — its 60%+ 3+ SOG calls said 73% and landed 57%, its 35%+ goal calls said 50% and landed
  25% —: "yes build the calibration and merge it"): **Best bets and the shuffle print the board's chances calibrated** to
  what the same stated chance has landed this season. Per read (`board` = the run's λ blended with the study's at the
  board's weights, `study` = the study's alone, for a slate without a run) and per height (1+ … 8+ SOG, 1+ … 3+ goals) a
  logistic recalibration of the stated chance on the season's graded runs, landed = σ(a + b · logit(stated)) by maximum
  likelihood with a light ridge toward the identity (`fitHeight`, `CAL_RIDGE` = 2; its Newton step is halved while it
  would raise the penalised likelihood, and a fit that does not settle, or lands at |a| > 20 or b > 10, is null: the stated chance; a height under `CAL_MIN` = 300 games
  or 25 hits keeps the stated chance); a skater's chance at a height through it, never above his chance one height lower
  (`calibratedChance`). On this season's runs the run's 3+ / 4+ SOG tails came out at b ≈ 0.5 on every split (a stated
  80% prints about 62%), the study's goal read at b ≈ 0.9; binned rates shrunk toward the stated chance were tried first
  and kept too much of the overstatement at the top on the held-out week. **The model's math is untouched**: the run's λ
  and its own odds stay the run's (the saved run's rows and the scorecard's grading are the run as computed); only the
  printed chance moves — and since 2026-10-31 it moves everywhere the site prints one (the bullet "One number per
  skater" below). `computePicks` reads it with the slate (`loadCalibration`: `data/scorecard/calibration.json`, else
  the seed `lib/nhl-data/seed/calibration.json`, fitted on the scorecard export of Oct 30 by
  `tools/predictors/calibration-seed.mjs`) and runs every candidate through `calibrateProjection` — p2 / p3 / p4 / p1g
  calibrated, the stated ones as `raw`, the floors and the notes on the calibrated figure — when the stored fit was
  learned at the board's weights (`calibrationFits`: another `NHL_PICKS_STUDY_WEIGHT` is another read, printed as stated
  until the next build); the payload's `calibration` { read, at, from, to, games, fits } goes to the panel's head and the
  shuffle, whose rows carry the fits (`row.cal`) so `chanceAt` / `readAt` print the board's read calibrated (every other
  "Read from" as its Poisson tail; `raw` on the read for the hover). Learned again by every season-range `buildScorecard`
  (`saveCalibration` beside `saveBestRead`: the History tab's first grade, the morning refresh), never rewritten
  unchanged. Hover a chance on Best bets or the shuffle for the figure as stated. **The board's fit counts only the games
  with a study read** wherever the board weighs the study (`calibrationOf`'s `usable`; Vincent, 2026-12-17, after Lehkonen
  32% and Gauthier 30% printed to score against his 47% / 53% of games, and "the green lane effect is real"). The preseason
  and a skater's first four games have no study read and fell back to the run's λ alone, 3,238 of the 18,228 games fitted
  on Dec 16: they bent the board's goal fit to a −0.65, b 0.65 while the study's own fit was a −0.02, b 1.00, so every goal
  chance on a study read printed squeezed. Graded on the printed `goalBoard` (Dec 2–15, 3,089): printed 24% landed 32%,
  printed 30% landed 42%, on both halves; top-6 forwards in a full green lane (the rebuilt L15 lane) scored 33% printed
  24%; season 0.5+ goals-a-game skaters 36% printed 26%. Refitted without them (Oct 13 – Dec 15 export): goal a −0.025,
  b 1.00; by the new print 9 / 20 / 29 / 38 / 49% against 9 / 20 / 28 / 40 / 47% scored; Dec 16 Lehkonen 32 → 45%,
  Gauthier 30 → 43%, Eichel 28 → 38%, depth forwards unchanged; 3+ SOG moves at most 1.6 points (the shots fits were
  the study's already). The weights' walk-forward (`usableFor`) already needed both λ. A board row without a study read
  now prints its run λ through the study-games fit (about 12 a night; the run read them 5.9% for a goal, 9.1% scored).
  The goal % beating the anytime price has not paid (stored prices Dec 2–15: 3+ points over, 126 bets, −6.9%; 5+, 44,
  −8.6%): the fix makes the chance honest, not a new goal edge.
- **The shots read is a plain average of three rates** (`SHOT_RATE_MIX`, `SLOT_SHOTS`, `shotRate` in `picks-pure.js`, read by
  `project`'s λ shots; `line` is passed by `picks.js` and the scorecard's `studyRead`; Vincent, 2026-12-07 / 08, a week of cards
  far under FanDuel's prices — Nelson 34% against +130, Werenski 49% against −156 — then Burakovsky posted on Ottawa's first
  line with Stützle and Cozens read 0.64 shots and 4% for 3+, a +2400 price: "3 shots for a line 1 player can never be +1300 …
  just simplify"). The formula before it took his own 0.54 shots, 0.54 attempts and his last five games' 11 minutes at face value,
  as if a first line's minutes and shots did not come with the line (`SHOTS_FIT` stays for the study doc). Now:
  **shots a game = 0.30 · this season's + 0.48 · last season's + 0.22 · what his line normally gets** (a skater without a last
  season reads this season's twice; a rate standing in from last season, `held`, drops this season's; no posted line drops the
  third), then the opponent's cell and team, home ice (±1.7%), back-to-back and the aim factor as ratios to the league's. Fitted
  on 12,537 graded skater-games of 2026-27 (Poisson loss): fitted on either half and tested on the other it matched the old
  formula with all its inputs (1.5417 / 1.5576 against 1.5402 / 1.5688) and, with the opponent and home ice, beat it (1.5399 /
  1.5559); it reads the 0–1 shots-a-game skaters 7.4% for 3+ (they hit 7.9%, the old read 5.3%), 3+ shots-a-game 56.8% (54.5%,
  old 58.8%), line-1 forwards promoted on a 0.7-shot profile 13% (they hit 11–14%, the old read 6%). `SLOT_SHOTS` (forward lines
  1–4: 2.32 / 1.96 / 1.47 / 0.99, defense pairs 1–3: 1.59 / 1.30 / 0.93) is every skater on that posted line over both seasons.
  Attempts, last-five minutes and the position cell's weight on his own rate are no longer read by the shots; the **goals read
  keeps all of them** and this season's rates alone, and so does every printed "his rate". The calibration's fits were learned
  on the old λ (3+: a −0.07, b 0.85 lifts a low chance a point or two): the next morning refresh relearns them on this one.
  **FanDuel's shots line** (one slate, 42 skaters, the 3+ price with its 6.5% two-sided margin taken out): expected shots ≈ 0.64 +
  0.37 · this season's + 0.36 · last season's, nothing else; replayed over the season that rule's fair 3+ runs 3 points over what
  happens (38.2% said, 35.1% hit, 4,826 skater-games), so every over at its price returned −15.5% and every under −1.4%. A gap
  of 5–8 points to FanDuel's printed price is the margin plus that, and stays. FanDuel's real prices are stored from 2026-12-07
  only: grade the edge on them once a few weeks are in (`edgeReport`).
- **The goalie on the rink and his card** (`RinkGoalie` in `Rink.jsx`, `GoalieCard.jsx`, `lib/nhl-data/goalie-card.js`,
  `GET /api/nhl/data/goalie`; Vincent, 2026-12-08: "I need the opponents goalkeeper on the rink and when clicking on the
  keeper, I need to see how many saves he made in the last games and also h2h"). Every rink draws the goalie its side shoots
  at (`side.oppGoalie`, the alert's read: RotoWire's named starter, else the likely one) as a "G surname" pill over the net at
  the top of the ice, ringed when the alert calls him weak. A click opens the card (`PlayerCardHost` holds both; `useGoalieCard()`
  in `player-card-context.js`): tiles for his last 5, last 10, his games against the team whose rink it is and every stored
  game, then two tables (last 10 games; head to head, this season and last) of saves, shots against, goals against, save % and
  start / relief. The route reads the stored goalie rows (`loadGoalieRows`); a goalie with no id on the book is found by name
  and team. Plain sums, no model.
  **Projected saves, in the player card's layout** (Vincent, 2026-12-09: "I need to see the projected saves on the
  goalkeeper card … the layout should be the same as another player's card"): the card is the player card's frame
  (`nhlx-pc-*`; the shared pieces, `Pct` / `TonightOdds` / `RateTile` / `Histogram`, moved to `components/nhl/card-parts.jsx`):
  top bar Proj saves / Saves line / Graph avg / Exp shots / Save %, market tabs Saves / Shots Against / Goals Against,
  the Tonight strip (20+ / 25+ / 30+ / 35+ saves and the book's line, else 40+: chance over the least price), the Over +
  line block (opens on the book's line, else 24.5; a "Model 58% · min -136" chip for the picked line), the bar graph,
  the split tiles and splits table (hit rates counted in the card, `hitOf`), and on the right how the projection is
  built over the two game tables. `proj` in the route's payload is `goalieProjection` (`goalie-card.js`): Best bets'
  Saves row of his team off the memoised board (`buildPicks(date)`) when the row is his; when the rink names another
  goalie than the board's likely starter, the row's shots read × 97% × his own shrunk save % (`savesRow` again, the
  card says so). No new math. Null without a game or a shots read that date.
- **This season only, no last season in any skater rate** (`blendRates`, `SHOT_RATE_MIX` in `picks-pure.js`; Vincent,
  2026-12-14: "Forget about last season!!!! Get rid of last season's shots and scoring rate immediately"). `blendRates` reads
  this season's games alone and returns null under five (last season's 10+ games stood in before, `held`); `held` is always
  false and `base` / `baseSog` / `baseG` empty. The shots mix gives last season's weight (1) to this season's and was refitted
  without it: this season cur0 0.30 + 1 to his fifth game rising to cur30 3.0 + 1 at his 30th, his line 1.1 (were 0.57, 1.80,
  last season 1, the line 0.55). Replayed with the site's own code (`studyRead`, scratch replay over the stored rows) on 12,538
  graded skater-games, NB loss against the read with last season: dropping it at the old weights lost 10.1 / 5.0 / 2.8 per
  1,000 (Oct 20 - Nov 21 / Nov 22 - Dec 12 / Dec 1 - 12; top fifth 3+ 48.9 -> 47.7%, 43.4 -> 42.5%, 45.0 -> 44.7%); refitted it
  loses 6.8 / 3.4 / 1.8. Goals unchanged (the goals read already took this season alone from his fifth game). 331 of the
  12,869 graded games were skaters under five games this season, who now get no read. Moves on Dec 10 - 12 (old weights,
  before the refit): Ovechkin 2.01 -> 1.54, Kartye 1.56 -> 1.85, Kaprizov 3.11 -> 2.84, Carlsson 1.96 -> 1.65 (his 2.76 last
  season held him up). The flame reads only skaters with a rate, so their last five are this season's. The
  Model tab's run (`model-core.js`) is the local app's and untouched; the board reads the study at weight 1 / 1.
- **The shots read weighs this season by games** (`SHOT_RATE_MIX`, `curWeight`, `shotRate` in `picks-pure.js`; Vincent,
  2026-12-09, after Stankoven's 7 shots on NYR and Tkachuk's hat trick: "we were too conservative. That needs to stop").
  The flat mix (this season 30%, last season 48%, the line 22%) under-read skaters shooting 25%+ above last season (read
  1.42 a game, took 1.53; 779 games Nov 15 - Dec 7) and over-read those below it (1.52, took 1.43). Now, beside last
  season's weight 1: this season's 0.57 up to his fifth game, rising straight to 1.80 at his 30th and held there; the
  line's 0.55; a skater without a last season gives its weight to this season's; then (his last five games' minutes /
  his season's, held to 0.7 .. 1.3) ^ 0.29. Fitted on 5,253 graded skater-games (Poisson loss over the shipped matchup,
  `studyS` / the read rebuilt from the stored rows); fitted on either half of the dates and read on the other, 0.75470 /
  0.77283 against the flat mix refitted the same way, 0.75551 / 0.77342. Where it raised a 4+ chance by 4 points or more:
  old 33.9%, new 39.5%, landed 39.3% (61 games); 5+: 23.1%, 28.4%, 27.0% (37). It overshoots where it raises the 3+ (33%
  landed against the old 34% and the new 39%, 181 games): the gain is in the 4+ and 5+. Stankoven (2.96 a game over 28,
  2.21 last season, line 2) reads 2.42 against 2.27, 3+ 44% against 40%. **Tested and left out**: the team's own shots for
  (already in each player's rate; worse out of sample), the opponent's last 5 or 10 games against its season, team or at
  the position (teams allowing 15%+ more over their last five gave up 0.87x the read the next night: NYR's last five
  ranked 1st to centres while its season ranked 23rd), and a heavier opponent weight. The 4+ and 5+ still land 5-7% over
  the Poisson tail (511 / 204 against 483 / 189); a wider tail (negative binomial, size ~25) is the next step if wanted.
  The goals read needs nothing: 1+ / 2+ / 3+ goals 846 / 101 / 10.4 expected, 847 / 102 / 10 landed; the season's ten
  hat tricks went to skaters read 0.2-1.2% (Tkachuk 0.6% on 2026-12-08).
- **The shots tail is a negative binomial** (`SHOTS_NB_SIZE` = 25, `shotsAtLeast`, `tailAtLeast` in `picks-pure.js`;
  Vincent, 2026-12-09, "Goal is to improve our accuracy"). A skater's shots spread a little more than a Poisson with the
  read for its mean: on 5,253 graded skater-games (Nov 15 - Dec 7, the read of 2026-12-09) the Poisson said 483 games of
  4+ and 189 of 5+, 511 and 204 landed; size 25 (variance λ + λ²/25) says 505 and 209 with the 3+ unchanged (1,129 / 1,131).
  By likelihood the early half of the dates took 15, the late half 30. Every shots chance reads it: `project`,
  `blendProjection`, `fromModel`'s fallback, `withSpecialTeams` (picks.js passes `shotsAtLeast`), the calibration's input and
  fit (`calibration-pure.js`, `board-weights-pure.js`), the shuffle's tails, the edge's heights and the board reads' 5+.
  Goals stay Poisson (1+ / 2+ / 3+ landed 847 / 102 / 10 against 846 / 101 / 10.4). The Model tab's run (`model-core.js`)
  is untouched. The calibration stored before the change was fitted on the Poisson input; the morning refresh relearns it.
- **The shots read: blocked attempts** (`SHOT_BLOCK_FIT`, `blockTerm` in `picks-pure.js`; Vincent, 2026-12-14: "for shots,
  we need to look at ICF, not just shots"). The aim term reads his unblocked attempts (iFF); his blocked ones never reached
  the read. One factor over it: (his iCF / iFF this season over his position's: forwards 1.28, defensemen 1.57), held to
  0.75 .. 1.35, at ^0.45 (x0.88 .. x1.14). On 12,534 graded skater-games of 2026-27 the top fifth by that ratio took
  1.085x / 1.097x the read (Oct 20 - Nov 21 / Nov 22 - Dec 12), the bottom fifth 0.91x / 0.94x, forwards and defensemen
  alike; fitted on either half and read on the other it saved 2.19 per 1,000 (NB loss; b 0.62 / 0.50), walked forward a week
  at a time from Nov 22 1.17. Read on 2025-26 (36,210 skater-games from Nov 15, never fitted) it held at half the strength:
  b 0.45 saved 0.75 per 1,000 there and 2.19 on 2026-27 (0.56: 0.65 / 2.30), both halves of each season ahead. Raised most
  among regulars: Brandt Clarke x1.08, Kyrou, Michkov, Carlsson x1.07, Panarin, Karlsson, Pastrnak, Jack Hughes x1.06;
  lowered: Coghlan x0.89, Toews, Josh Anderson, Barron x0.93. Checked and left out the same day: the opponent's attempts
  allowed to the position, alone (-0.01 / +0.08 walked forward) or over its shots allowed (-0.02); his attempts read as
  shots at the league's shots per attempt (+1.74 on the halves, +0.25 walked forward). The core model's gate, attack score
  (its 3+ / 4+ / 5+ / goal ladder), signal and shooter tier added nothing over the board's chance at 3+, 4+, 5+ shots or
  1+ / 2+ goals (held out by half, -1.9 .. +0.7 per 1,000; by tier the board's 4+ said 27.9 / 14.6 / 7.3 / 2.5% and
  27.8 / 15.3 / 7.3 / 2.5% landed).
- **The shots read: role** (`SHOT_ROLE_FIT`, `SLOT_TOI`, `roleTerm`, `onPowerPlayUnit` in `picks-pure.js`; Vincent,
  2026-12-14, after Carlsson's 7 and Ehlers' 6 on 12-13: "If I see them, you should see them ... think like a professional
  nhl data analyst"). Two factors over the read: (his minutes a game this season / his posted line's, `SLOT_TOI` = this
  season's stored rows: F 18.38 / 16.55 / 14.39 / 11.21, D 22.28 / 19.97 / 15.54; held to 0.6 .. 1.6; from his fifth game)
  ^ 0.22, and x1.10 for a defenseman on RotoWire's first power-play unit (`side.ppUnits.pp1`, by name, then by a surname only
  one on the unit and one on his side carry). Fitted over the read on 12,538 graded skater-games (his fifth game on) and
  8,197 with a posted unit (Nov 8 - Dec 12): on either half and read on the other the pair saved 0.94 / 1.91 per 1,000 (NB
  loss), walked forward a week at a time from Nov 22 0.80; the minutes alone, whole season, 0.60 / 1.03, fitted 0.27 / 0.20.
  PP1 defensemen read 1.87 and took 2.11 (491; 3+ said 29.0%, landed 33.6%, the new read 34.8%); skaters at 1.15x+ their
  line's minutes read 1.78, took 1.85 (new 1.88); at 0.85x or less read 1.23, took 1.14 (new 1.17). Promoted tonight on low
  minutes (0.75x or less, 293 games) the read said 1.28, the new 1.18, took 1.05: it trims the Burakovsky fix of 12-08
  (forwards on line 1 at 0.8x its minutes or less read 1.65, took 1.53, the new read 1.54). Against his last five games'
  minutes, the larger of the two, or upward only, it saved less. The scorecard's study (`studyRead`) has no PP units, so its
  grades carry the minutes alone. On 12-13 it moved 16 of 137 skaters 0.1+ (13 PP1 defensemen and heavy-minute skaters up:
  Raddysh 2.38 -> 2.67); Ehlers 2.27 -> 2.32, Carlsson 2.00 -> 2.03. **Checked and left out the same day** (12,538 games,
  fitted on each half and read on the other, then week by week): forwards on PP1 (the halves disagree), the opponent on a
  back-to-back, either team's last ten games against its season, his attempts over his last five against his season, his
  last game, days of rest, PropFinder's last-five and season shots (they are the site's own box-score numbers in 96% / 86% of
  games; sorted by them the top fifth landed 3+ 37.3% / 42.0% against the read's 43.7%, Nov 22 - Dec 12), and a wider or
  narrower tail (4+ / 5+ / 6+ land at the stated rate in every band: 2.0-2.5 said 19.2 / 8.4 / 3.3%, landed 19.2 / 8.4 / 3.2%).
  The team totals are not compressed either (724 team-games, fifths of the summed read 22.6 -> 22.3 ... 30.1 -> 29.9).
  Vincent's profile (PP1, soft at his position over the last ten, the rink head's slot) read 2.40 and took 2.40 over 134
  games, 29% of them 0-1 shots; the 3-shot floor built on the slot with a head-to-head (`SPOT_H2H_SHOTS`, 03f3a7f) came out
  the same day at his call. The read's error (residual variance 1.69 a game) sits near the floor a Poisson count with a
  perfectly known mean leaves (1.56): most of a 6-shot night from a 2-shot read is the game, not a missing input.
  **Recent form, checked the same day** (Vincent, after Carlsson's 8 shots and 2 goals on TOR: "see if a change in skater's
  last 5 or l10 game stats can predict his future performance for shots and goals"). 11,016 graded skater-games (his tenth
  game on), his last 5 and last 10 against his season in shots, attempts, unblocked attempts, chances, high-danger chances,
  goals, minutes, PP shots, precision (on net per unblocked attempt, and per attempt), finishing (goals per shot) and the
  high-danger share, each over the read for shots (NB) and goals (Poisson): none saved loss on both halves and week by week;
  the shots weights flip sign between the halves (precision L5 -0.14 / +0.14, shots L5 -0.05 / +0.07). The top fifth of
  precision L5 took what the read said in each of Oct 20 - Nov 21, Nov 22 - Dec 2 and Dec 3 - 12 (1.60 / 1.59 / 1.55 against
  1.59 / 1.52 / 1.55); hot shots L5 beat it Dec 3 - 12 (1.57 against 1.45) and not the window before (1.43 against 1.46).
  Carlsson's own going in pointed down: last 5 shots 1.20 (season 1.62), attempts 3.00 (3.62), on net 60% (66%), no goal,
  no PP shot, 18.0 minutes (19.5).
  **Rechecked 2026-12-17 on the read with the lane and the shooting D** (Vincent: "check if the average shots/ goals over the
  last 10 games have an impact on the prediction", from the Matchups tab's "Cs vs SEA" table; the scorecard's `rows=1`,
  13,351 graded games Oct 20 – Dec 16, `own10` / `own10G` / `ownSeason`): his last 10 adds nothing. Last 10 20%+ over his
  season read 1.35 and took 1.35, 20%+ under read 1.39 and took 1.35; by goals in his last 10, 0 said 8.9% scored 8.8%, 4+
  29.1% / 29.0%; a last-10 term held out saved −1.0 / −1.9 shots deviance on 7,000 games (b −0.05, pulling *down*) and lost
  +0.2 / +0.2 on goals. The opponent's last 10 at his position against its season (stored box scores): shots nothing (+0.8 /
  +1.1); goals one-sided — where it gave his position 30%+ more goals lately the read said 15.1% and 12.2% scored (1,194
  games, −15% / −17% / −23% over three windows; D 8.2% / 4.5%, line 3-4 F 14.8% / 11.5%, line 1-2 F 26.3% / 25.0%), where
  30%+ fewer, 16.2% / 16.5%. × (that ratio, held 1 .. 1.6) ^ −0.3 on the goals read saved −4.0 / −3.0 / −3.5 (Nov 30 on) and
  moved 2% of chances 2+ points (15.1% → 13.8%). Built the same day ("Build the goals fix"): see the goals spike below.
- **MoneyPuck's shot data and pace, checked and left out** (2026-12-22; Vincent: "https://moneypuck.com/stats.htm get the data
  from here", after asking about pace). The season's shot file (`shots_2026.zip`, 48,995 shots) and the 32 team game logs, each
  figure built from the games before the one graded, as a term over the board's read on 14,636 skater-games (Oct 20 - Dec 21),
  fitted on one half and scored on the other, then walk-forward from Nov 10: pace (opponent, both teams, 5v5, last 10), his xG a
  game, xG a shot, last-10 xG, expected on-net shots, rush / rebound share and distance, the opponent's xG / unblocked shots /
  rush / rebounds allowed, the starting goalie's goals against xG. None earned a place. His xG a game was the only one right
  both ways on goals (+1.3 / +0.7 nats, walk-forward +0.6, z 0.4): too small to tell from chance. Last-10 xG made both worse.
- **The graded player-games, kept by month** (2026-12-31; Vincent, on `/api/nhl/data/scorecard?from=&to=&rows=1` over the
  season: "it times out as usual"): a range opens every graded game's saved run (2.6 MB each), past the proxy's limit. The
  season build (the morning refresh, the History tab's first grade) stores what it graded, the `?rows=1` columns compact
  (`{ month, updatedAt, fields, rows }`), gzipped, at `data/scorecard/graded-<YYYY-MM>.json` (`gradedMonths`, `gradedPath` in
  `scorecard.js`). Every build rewrites the season's months, so `studyS` / `studyG` are always today's formula replayed.
  **Read these for a study**: `/api/nhl/data/store?path=data/scorecard/graded-2026-12.json`. A custom range stores nothing.
- **The accuracy check on the History tab** (`lib/nhl-data/accuracy-pure.js`, `accuracy` on the scorecard, stored with the
  season build at `data/scorecard/accuracy.json`; `AccuracyCheck` in `Scorecard.jsx`; Vincent, 2026-12-09: "These are things
  you should see earlier and suggest to me"). The board's read (`row.study`, now carrying his `cur` / `base` / `n` shots
  going in) graded over the trailing 21 days by line, forward or defenseman, venue, size of the read, this season against
  last, his last five against the read, opponent and own team, on shots a game, 3+ / 4+ / 5+, goals a game, 1+ / 2+ goals.
  A group needs 300 games (150 for a team), a 5% gap, 2.5 standard errors (3 for a team; ~400 checks a day) and, on a
  tail, 20 expected landings. Run on Nov 17 - Dec 7 with the read before 2026-12-09 it flagged four: skaters 25%+ above last
  season (3+ landed 20% over, shots 8%; fixed the same day), those 10%+ below (6% under) and first-pair defensemen's goals
  (36% over). The last was a swing, not a bias: the same pairs read 16% high from Oct 20 to Nov 14, 1.05x over both, so
  nothing changed. **Read the flags when touching the model, and bring any that holds over a second window to Vincent.**
- **The goals read: promotions** (`GOALS_PROMOTED`, `usualLine`, `promotedGoalsBump` in `picks-pure.js`; `blendRates`
  carries `usualLine`; Vincent, 2026-12-14: "Yes", after Kapanen scored from RW2 at 12%, a fourth-liner all season). The
  goals read takes his own minutes (season and last five), never tonight's posted line, so a forward posted two or more
  lines above his usual line (the median of his last ten stored games' line slots, from his fifth with one) gets x1.25
  goals; shots untouched, defensemen not. On the stored games' lines those forwards scored 83 against 58.2 read over 323
  forward-games of 2026-27 (x1.42, Oct 20 - Dec 12; mostly 3 -> 1 and 4 -> 2, about five a night) and 180 against 152.3
  over 763 of 2025-26 (x1.18, from Nov 15, never fitted); fitted on either half of this season x1.42 / x1.44, each better
  on the other half (Poisson loss +0.65 / +0.47 per 1,000), and last season's x1.18 read on this season +0.33 / +0.45 by
  half. x1.25 holds on both seasons (+0.46 per 1,000 here, +0.09 on 2025-26, where x1.42 loses 0.04), as the
  blocked-attempts b did; replayed through `project` it moves the same 323 games (read 58.2 -> 72.7, 83 scored) and no
  shot. Checked and left out the same day, on the stored pre-game lineups (`data/lineups/<date>.json`: warm-up tweets,
  else Daily Faceoff, else NHL.com's preview): up one line scored the read (x0.98 / x1.01); down a line scored under it
  (x0.88 / x0.84) but a factor for it lost on this season's halves (-0.34 / -0.63); a sliding factor by the posted
  line's minutes over his own or over his usual line's (`SLOT_TOI`) cut the one-line moves the read had right
  (x0.98 -> x0.90). Promoted forwards' shots ran x1.09 / x1.01: the shots read already takes the posted line.
  Also checked that day, from Vincent's screenshots, and left out (each over the board's read, this season and 2025-26):
  a full green lane (L10 / L15), the opponent's iSCF allowed at the position (season, L15, L10, L5), many chances with few
  shots allowed on L5, the opponent's L5 iSCF #1-3 (goals x0.94 / x0.96) or iSCF, iCF and shots all #1-11 (x1.00 /
  x0.93), and a high-volume shooter's home games (read 2.5+ at home took x0.998; a tiered home term lost held out).
- **Vincent's goals rule** (`MATCHUP_GOALS`, `matchupGoalsBump` in `picks-pure.js`; 2026-12-09, from his 12-08 plays:
  Toffoli / Wennberg / Stenberg vs SEA, Amadio vs ANA). A line 1-2 forward whose opponent ranks top 3 in chances (iSCF)
  allowed to his position over BOTH its last 10 and last 15 games gets 1.24x his goals; shots untouched, D and lines 3-4 not.
  Ranks come from `shotsAllowed().teams[abbr].iscfRanks[pos][10|15]`. Backtest on this season's scorecard: 273 such games,
  live read 30.7% scored, hit 35.5%; walk-forward from Nov 1 Poisson loss 0.44894 -> 0.44875, Brier 0.12330 -> 0.12327.
  Top 5 instead of top 3 helped less (0.44881); all skaters or a single window made it worse. His shots rule (opponent L5 #1
  and L10 top 5 at the position) was checked too: already priced (40% read, 40% hit), so no shots bump.
- **Goals read the opponent's last-15 chances allowed** (`RECENT_CHANCES`, `recentChancesTerm` in `picks-pure.js`;
  `shotsAllowed` now carries each team's `iscf15` and the league's `iscf15League`, passed on `oppTeam` by `picks.js` and the
  scorecard's `studyRead`; Vincent, 2026-12-09, after Stenberg, Toffoli and Wennberg scored on SEA, #1 at chances allowed
  over its last 15 on PropFinder's table: "the most!"). Over 11,452 graded skater-games (Oct 20 - Dec 7) skaters facing
  the top third by last-15 chances allowed scored 1.06x the goals read, the bottom third 0.94x. The read's own opponent
  term (`GOALS_FIT.opp`, this season at his position) stays; on top: (team's last-15 iSCF allowed a game / the league's)
  ^ 0.40, held to 0.6 .. 1.6, from its 8th game. Fitted on the early half 0.34, the late half 0.46, each better on the
  other half. The season's table in its place helped one half only; goals allowed (L15 or season) did not help. Shots do
  not read it. SEA on 2026-12-08 (16% over): 1.06x, Stenberg 27% -> about 30%. Said wrong in chat first ("second-most",
  from a table rebuilt off the box scores): the site's PropFinder table had SEA #1, the most.
- **The goals spike cut** (`GOALS_SPIKE`, `goalsSpikeCut` in `picks-pure.js`; Vincent, 2026-12-17: "Build the goals fix",
  after the last-10 recheck in "Recent form"). `shotsAllowed` now carries each team's `goalsRecent[pos]` (C, LW, RW, D), from
  its 10th game: (goals a skater at the position over its last 10 games + 0.02) / (the same over its season + 0.02), the
  stored box scores, this season's; `picks.js` and the scorecard's `studyRead` pass it on `oppTeam`. Where it is over 1 the
  goals read takes × (ratio, held to 1.6) ^ −0.3; at 1 or under, nothing (the "30%+ fewer" side read right: 16.2% / 16.5%).
  Shots untouched. Why one-sided and why −0.3: a team giving a position 30%+ more goals lately was read 15.1% and gave 12.2%
  (1,194 games, Oct 20 – Dec 16); the fitted exponent was −0.73 on one half and −0.34 on the other, −0.3 saved Poisson
  deviance on both (−3.0 / −4.0) and walk-forward from Nov 10 (−6.0). The cut is at most 0.87 (ratio 1.6). SEA on
  2026-12-16: C 1.108 (× 0.970), RW 1.435 (× 0.897), D 1.466 (× 0.892), LW 0.55 (none). The ratios agree with the study's on
  all 384 team-position cells. The goal calibration refits on the next season grade, so the board's % stays honest.
- **The edge over the book, graded** (`lib/nhl-data/skater-props.js`, `prop-lines.js`, `edge-pure.js`, `edge.js`; Vincent,
  2026-10-31: "run that edge audit for shots and goals" — no skater price had ever been stored, so nothing could be graded
  against the book; the goalies' saves lines were the only prices read). **The book's lines on the skaters**: the pull reads
  each skater's shots-on-goal ladder and anytime-goal price off the same odds-only players call (which asks
  `hydrate=stats,odds,lastLines` with `sportsbooks=` for the five books since 2026-11-30, `fetchSlatePlayers`, as the shared
  pull does: `hydrate=stats` alone answered with no odds at all, so no saves line, shots ladder or anytime price had been
  stored; a refused call is asked again without the books, then with `hydrate=stats`, the pull's result saying which
  answered; an answer with no player is asked again for the whole roster, and a pull with none fails rather than storing
  empty skater blocks; a sportsbook's price beats a pick'em product's; a failed injury read keeps the stored report;
  `skaterPropFor`'s surname fallback needs the first initial too; the NHL item spellings are still unseen in a real pull:
  read the stored `sample` after the first one) (`skaterPropsOf`; the ladder
  reader `propLinesOf` in `prop-lines.js` is the goalies' reader factored out: the main line nearest a coin flip among the
  lines a sportsbook prices (`pickMain`; a pick'em product's line only when no sportsbook prices any, Vincent 2026-12-15:
  PrizePicks' "over 2 at -137", the nearer toss-up, was Luke Hughes's main while FanDuel had o2.5 at +132, so Best bets
  printed his 3+ edge -11 for a +4; 10 of Dec 15's 211 priced skaters, about half of Dec 2–6's; `bookMain`, applied in
  `skaterPropFor`, re-picks a stored file's main the same way, so every page and the audit read the sportsbook line), the best
  price a side, a period's or a window's line left out; "Player Shots on Goal" / "SOG" / "Shots" without blocked shots or
  attempts, "Anytime Goal Scorer" / "To Score" / "Goals" at 0.5 without the first scorer, 2+ goals or points) and stores
  them per slate at `data/propfinder/skater-props/<date>.json` ({ at, date, skaters: [{ pfId, name, key, team, pos, sog,
  goal }], withSog, withGoal, `sample` = the first priced skater's items as sent, for the spelling check — no NHL skater
  item had been seen when it shipped; the pull meta's `skaterProps` counts show in the pull's message). The slate puts
  them on each skater as `prop` (`skaterPropFor`: the NHL name against PropFinder's through `normName`, the surname on the
  team as the fallback; only a pull made for the slate's date; `book` on the slate counts them). **The board's edge**
  (`bookRead` in `edge-pure.js`, `book` on every candidate and shuffle row): at the book's main shots line (o2.5 = 3+,
  `markOf`) the board's chance of clearing it (`chanceAtHeight`: the board's own 2+ … 4+, else his λ through the
  calibration's fits, never above the rung below) against what the price implies, and his anytime price against his 1+ G,
  `edge` = the chance minus the implied probability; Best bets' Goals table carries a **Book** column when any row has a
  price ("+200", the edge under it green on an edge, red without; `BookCell` in `PicksPanel.jsx`, ringed when the chance
  clears the market's reliable threshold; once the game is stored, hit or miss). Its Shots tables and Soft spots carry
  **Book 3+ and Book 4+** (Vincent, 2026-12-15: "Will I see the shot's edges per game on the best bet view?", then "Yes
  build both"; until then one cell at the book's main line, so a skater whose main was o3.5 showed only his 4+, Tkachuk's
  FanDuel 3+ never): `ShotsBookCell`, the o2.5 and o3.5 prices as the strip above the rinks reads them (`shotsPriceRead` /
  `priceAtShots` in `board-reads.js`: FanDuel's first, else the best sportsbook's, a pick'em figure never) against the
  table's own 3+ and 4+ ("FD +132" over "+4% edge"), graded at each height. On Dec 15 all 35 shots rows had both priced. **The
  audit** (`bookRecord` + `edgeReport`): the scorecard reads the slate's stored lines on every graded skater-game (only
  when stored before the game's puck drop, `props.at` against the positions file's start time) and grades the board's chance
  as the board prints it now — the λ at the board's weights (`readsOf`) through the calibration as it stands, the run's λ
  shots read as the model makes it now (`lambdaSNow`, as the calibration learns it, since 2026-11-30), the run's own
  stated figure beside it as `raw` — against the price: per market (shots at the book's line, anytime goal) every priced
  play, the board's plays (an edge over 0), by the edge the board saw (`EDGE_BUCKETS`), by what the book asked
  (`IMPLIED_BUCKETS`), and step by step up the board's chance with the **reliable threshold** — the lowest step from which
  `RELIABLE.min` = 25 priced plays landed at least the break-even their prices asked (a flat stake did not lose; `ret` = the
  flat-stake return per unit, `flatReturn`); `edges` on the report, drawn on the History tab ("The edge over the book",
  `EdgeTable` in `Scorecard.jsx`), the book's figures on the `?rows=1` export (`sogLine`, `sogOdds`, `sogImplied`,
  `sogBoard`, `goalOdds`, `goalImplied`, `goalBoard`), the report stored by every season-range `buildScorecard` at
  `data/scorecard/edge.json` (`saveEdge`) and read by the picks board (`loadEdge` → `reliable` on the payload: the Best bets
  head says "reliable from · shots 60% · goals not yet"). `tools/predictors/edge_audit.mjs <export.json>` prints the same
  tables offline. The first priced night is the first pull after this shipped (2026-10-31); the audit fills from there and
  nothing here was graded on real prices when it shipped. `__tests__/nhl-skater-props.test.js`, `nhl-edge.test.js`, the
  board's case in `nhl-picks-score.test.js`.
- **The books' own prices** (`withBookOdds` + `bookOddsPath` in `propfinder-api.js`, 2026-12-07): the players call answers
  **one item a market whatever `sportsbooks=` it is sent** (PropFinder's pick, mostly Underdog; asked four ways through
  the probe, the same 66 items each time), so no FanDuel price was ever stored. `GET /NHL/odds?sportsbooks=…` lists every
  named book's items in the same shape with `playerId` (2,992 items on a four-game slate: Fanatics 1,145, Caesars 726,
  FanDuel 681, DraftKings 425, BetMGM 15; "Player Goals" over 0.5 is the anytime price, FanDuel's on 91 skaters). The pull
  reads it after the players and puts each item on its player's `odds` (once by item id; only his own items' game when he
  has any), so the readers above take FanDuel's; a failed read keeps what the players came with and says so (`bookOdds`
  { added, books, error } on the stored skater file and the pull's meta). The list is today's games: a pull for another
  date gets nothing from it. `/NHL/props?sportsbooks=…` (PropFinder's own prop rows: pfRating, matchupRank, hit rates,
  `markets[]`) and `/NHL/games` also answer; `/NHL/v2` answers 404 since at least 2026-12-07; the
  injury report it carried has its own route, `/NHL/injury-report` (found and read since 2026-12-22).
- **PropFinder probe** (`GET /api/nhl/data/propfinder/probe?path=/NHL/…[&odds=1]`, admin or the sync token, 2026-12-07): one
  signed-in GET against PropFinder's API answered as sent (`/NHL/`, `/NBA/`, `/NFL/` (since 2026-12-10, to look at `/NBA/odds`), `/odds/`, `/config/` paths only; `odds=1` trims a
  players answer to names and odds items). Look at a route or a spelling here before writing a reader for it.
- **PropFinder's cheat-sheet pages, kept per slate** (Vincent, 2026-12-22, of its NHL menu: "not just zone-matchups... all of
  them"; `lib/nhl-data/propfinder-pages.js`, run by `pullPropfinder` once its own files are stored, so a page that fails costs
  the model nothing): `data/propfinder/pages/<date>/<name>.json`, gzipped, about 1.2 MB a slate; the outcome at
  `data/meta/propfinder-pages.json` and in Data sources. **Read by nothing yet**: no weight until graded on this season's
  games. Zone Matchups (`zoneMatchups`, `/NHL/zone-matchups`: his top zones with the goalie's and the defense's gap in each,
  `xgTonight` against `xgBaseline`, `goalieTbd`), First Goalscorer (`firstGoalscorer`, `/NHL/first-goal-matchups`), Goalie Summary
  (`goalieSummary`, `/NHL/goalie-season-totals?season=`: danger-zone shots and goals, gsax), Odds Discrepancies
  (`oddsDiscrepancies`, `/NHL/odds/discrepancies`), Hit Rate Matrix (`hitRateMatrix-<category>`, `/NHL/milestones?category=` goals /
  shots / points / assists / saves; last season's games dropped). Volume Trends and Period Splits have no route found: built from
  the players' game rows (`volumeTrends`, `periodSplits`; L5 / L10 / season a game, before the slate). Goalscorer Matchups,
  Skater Stats and Team Stats are the main pull's files. **Line Combinations** is two routes:
  `/NHL/depth-charts` (`lineCombinations-projected`: every team's lines, pairs, PP1 / PP2, goalies, with the NHL id) and
  `/NHL/units/leaderboard?type=&state=` (`lineCombinations-<unit>-<window>`: who skated together, with ice time, attempts, shots,
  xG and goals for and against; `F3` and `D2` at 5v5, `PP5` at 5v4, `PK4` at 4v5; `season=` from 300 seconds together, `window=10` from 60;
  `limit=2000`, the longest together first). A `type` or parameter it does not know answers the default or nothing, so the answer's own type is checked. Each
  list is cut to the slate's games not started; once a game has started a stored page stays. PropFinder leaves the late games
  off when asked at night (9 of 11 at 1:48 AM ET), so `games` { slate, listed } is on the meta. Also answering, not
  kept: `/NHL/trends`, `/NHL/power-ratings`, `/NHL/upcoming-games`. `__tests__/nhl-propfinder-pages.test.js`.
- **PropFinder's pages tested as model inputs, none added** (2026-12-22, `docs/audits/2026-12-22-nhl-propfinder-pages.md`; Vincent: use
  them "in our predictions for shots, goalie saves and goals"): zone matchups, line combinations, power-play units, skater, team and goalie
  stats, volume trends and period splits, each rebuilt per past morning over 16,409 skater-games and 966 starts. None improves the
  board's read out of sample; all together they make it worse. How PropFinder builds the zone and line pages is written there. The
  books' goal price is the one candidate (z 2.0 to 2.5, all from one week): read it again on January's prices before any change.
- **The Mispriced tab** (Vincent, 2026-12-13; the table in `docs/claude/site.md`): `#mispriced` after Best bets,
  `MispricedPanel.jsx` fetching today's `/api/nhl/data/picks`. The payload's `mispriced` (`mispricedPlays(slateCands, games,
  fits)` in `lib/nhl-data/mispriced-pure.js`, the calibration's fits when the board prints calibrated): every rung of his
  shots ladder (`book.sog.lines`: the over at its price, at `chanceAtHeight` — his 2+ … 4+, else his λ through the fits; the
  main line's under at the under's price; a pick'em product's rung left out, 2026-12-15), his anytime goal (`book.goal`, a pick'em figure left out) and each starter's
  saves line (`saves[]`, over and under at `pLine`); finished games left out, the board's chance over the price only (the
  payload stays small), the biggest edge first. The record line above the table is the picks' `reliable` (the edge
  audit's lowest chance that has paid). The model's math is untouched.
- **FanDuel's price, and Goal value** (Vincent, 2026-12-07: he took Parayko to score at +1300 on FanDuel, he scored
  twice, and the site had him at +600 from Hard Rock under a Goals table that starts at 35%). **The price read**
  (`propLinesOf` in `prop-lines.js`, so the saves lines too): FanDuel's when it prices the line (`PREFERRED_BOOK`), else
  the best sportsbook's, a pick'em product's only when nobody else prices it (the goal block then says `dfs: true`); every
  line keeps its `book` and, when more than one book priced it, `prices` ([{ book, odds }], the best first). The stored
  file carries `books` = how many over / yes items each book sent per market on the pull ({ sog, goal }): read it before
  saying a book is or is not sent (the five books asked by name were not among the stored prices of Dec 2–6: 178 of 220
  goal prices on 12-06 were Underdog's, one book an item). **Goal value** (`goalValuePlays` in `picks-pure.js`,
  `goalValue` on the picks payload, `GoalValueTable` on Best bets under Soft spots): every skater a sportsbook prices
  to score whose price returns `GOAL_VALUE.minRet` (3%) or more a unit on the board's chance (`book.goal.ret` = p × the
  decimal price − 1, `bookRead`), the best return first, no floor on the chance, a pick'em figure left out; graded with
  the units won at a unit each once the games are final. The board's goal chance holds at the low end this season
  (defensemen said 4.0 / 6.7 / 9.6 / 13.6% scored 3.5 / 5.7 / 10.1 / 14.4%, 4,957 skater-games through 12-05), which is
  what lets a 9% chance be set against a price. `__tests__/nhl-goal-value.test.js`.
- **The most accurate read, learned** (`lib/nhl-data/board-weights-pure.js`, pure; Vincent, 2026-10-31: "I need to have the
  most accurate % for both shots and goals"): whose λ the board's chances are read off — the run's, the study's or a blend —
  is **learned per stat from the site's own graded nights**, not set by hand. `learnWeights(rows)` (rows = `fitRow` with the
  night: the run's λ, the study's that morning, what he got) scores every share of the study in `SHARES` (0, ¼, ½, ¾, 1)
  **walked forward**: for each night after the first `LEARN.warmNights` = 6 the calibration is fitted at that share on the
  nights before it (`fitHeight` per height) and the night's skaters are read through it at the bars' floors and the rung
  above (`SCORED`: 3+ and 4+ SOG, 1+ and 2+ goals), the Brier pooled (`walkForward`; a calibration under `CAL_MIN` reads the
  stated chance, as the board would have); the lowest Brier is the board's share once `minNights` = 8 scored nights and
  `minRows` = 1500 chances are behind it, **and only when it beats the share the board is on by `margin` = 0.0005** (a tie
  is called for the board's own share, then the nearest; the board never moves on noise), the incumbent being the stored
  verdict's share, else `DEFAULT_WEIGHTS` { w: 0, wG: 1 } (the run's shots, the study's goals, as since 2026-10-27). Learned
  with the calibration in `saveCalibration` (every season-range `buildScorecard`: the History tab's first grade, the morning
  refresh), stored on `data/scorecard/calibration.json` as `learned` { at, from, to, rows, learn, stats: { sog | g: { share,
  from, best, moved, reason, scores } } } with the fits made at the chosen weights (`weights`); `boardWeightsOf(cal, env)`
  is what `computePicks` reads at — the server env (`NHL_PICKS_STUDY_WEIGHT`, `_GOALS`) over the verdict when set (another
  share than the fits were made at prints as stated until the next build, as before), the verdict over the defaults (the
  seed has none) — and rides on the picks and shuffle payloads as `boardWeights` { w, wG, from, learned, calibrationFits }.
  The Best bets head names it ("shots the run's λ, goals the study's λ (learned on N graded skater-games)", every share's
  score on the hover, `BoardRead` in `PicksPanel.jsx`), the shuffle's note the same (`shareText`, `verdictText`).
  **Only the newest `LEARN.recentNights` = 14 nights are scored** (Vincent, 2026-11-21: "fix nhl"; the calibration a scored
  night reads still fitted on every night before it): the run's λ shots changed on 11-07 (minutes) and 11-13 (line move), so a
  season-long score judged a run the board no longer makes. On 11-15..19, each night left out in turn and read through the
  calibration, the study's λ shots beat the run's at every height (2+ 0.2118 vs 0.2150, 3+ 0.1479 vs 0.1520, 4+ 0.0772 vs
  0.0778 Brier) and the study's goals were already calibrated (1+ G said 15 / 24 / 33%, landed 14 / 23 / 42%); the run's own
  λ goals ran 32% low (0.122 a skater against 0.179), which the board does not read (`wG` 1). `docs/audits/2026-11-20-why-picks-miss.md`.
  `tools/predictors/calibration-seed.mjs --learn` runs the verdict on a scorecard export and prints the table. No export was
  readable from the container when this shipped, so no verdict is in the seed: the board stays on the defaults until the
  site's next scorecard build judges the reads. `__tests__/nhl-board-weights.test.js` (synthetic seasons where one read is
  the truth), the end-to-end case in `nhl-picks-score.test.js`.
- **One number per skater** (`lib/nhl-data/board-reads.js`, pure; Vincent, 2026-10-31, with the Model tab's dashboard
  saying McDavid 61% for a goal and Draisaitl 56% for 4+ shots while Best bets on the same page said 30% and 36%: "how can I
  trust our website if I see these conflicts" — the dashboard printed the run's own figures as stated, Best bets the board's,
  the study's goal read calibrated): every place the site prints a skater's chance for the slate prints **the board's read**,
  the figure Best bets and the shuffle print, the run's own beside it on the hover. `GET /api/nhl/data/reads?date=` →
  `boardReadsOf(buildPicks(date, { withSkaters: true }))`: per skater, keyed by the model's own key (`modelKey` in
  `lib/nhl-data/model-key.js`, pure, team + normalised name, re-exported by `model-runs.js` and `names.js`; the shuffle
  row carries it as `key` with the board's `chances`), his λ shots / goals and 2+ … 5+ SOG and 1+ / 2+ G — 2+ … 4+ and 1+
  G the board's own, 5+ and 2+ G read off the same λ through the same calibration (what the shuffle prints at those
  heights), `raw` the run's figures where the board is calibrated — with the run, the calibration and the study weights
  behind them (`boardReadsMeta`). **The Model tab** (`NhlApp` reads the route for the run it shows — after a save every
  five seconds until the board names that run, since the runs route and the board hold their own copy of the run index;
  once for a run replayed from history — and hands it to `NhlModel` as `board`): every board and table there draws
  `withBoardRows(results, reads)` — λ, 2+ … 5+ SOG and 1+ / 2+ G the board's, the run's own under `row.run`, the gate,
  the attack score and the tags the run's — while `results` stays the run as computed (what is saved and graded); the
  slate strip's chip says "Chances as Best bets prints them" with how many rows the board read, the goals' and the
  calibration's provenance, or "The run as stated" when the board does not name this run (unsaved, another run newest for
  the date, the board unreadable) and why; the dashboard headlines, the Best by Game figures and the All Players cells
  name the run's figure on the hover. **The rinks and the first-goal board**: `slateWithBoardReads(slate, reads)` in
  `slate.js` (applied by `app/api/nhl/data/slate/route.js` and by `buildFirstGoalBoard`, since the slate is built before
  the picks that read it) puts the board's λ and chances on every skater's `model` (`withBoardModel`, the run's under
  `model.run`), picks each side's plays strip again on the printed figures (the boards' floors unchanged, so a 4+ the run
  stated at 44% that prints 30% is no shots play any more; `runProb` on the play for the hover) and the chip's hover
  reads "board: … · the run as stated: …"; the first-goal candidate's 1+ G and score read the same figure. The Run
  history cards keep the run's figures as saved, named as such on the hover. `__tests__/nhl-board-reads.test.js`, the
  slate overlay in `nhl-slate-memo.test.js`.
- **Patterns** (`#patterns`, `components/nhl/PatternsPanel.jsx` with its own slate-date picker, `GET /api/nhl/data/patterns?date=`
  → `buildPatterns` in `lib/nhl-data/patterns.js`; Vincent, 2026-10-30: "look at literally every data point that is
  available to detect patterns … rules per line … the outcome should be pills like firsthalfscore.com"): every skater in
  tonight's lineups gets a pill per line — 3+ / 4+ / 5+ / 6+ SOG, 1+ / 2+ / 3+ goals — solid with a check (a pick) when a
  rule the study kept fires and its rate clears the line's bar (`bar` per mark: 50 / 33 / 20 / 11%, 35 / 9 / 3%, about
  what a book asks), outlined with his figure otherwise (the strongest rule he meets, else his shots-a-game tier, else the
  base rate); the conditions behind the picks underneath as small pills (`describe`, his values), with notes beside them
  (a point / 3+ SOG / goal run, his venue split at ±20%, the opponent's high-danger chances allowed to his position over
  the last five in its top or bottom sixth, a top-five goals-against team); "Strongest tonight" per line, then every game
  folded to a line; picks ringed green / red once the game is stored; hover a pill for its rule, its check week and its
  record since. The features: `lib/nhl-data/patterns-pure.js` (pure, shared with the study): `makeTracker` / `patternTable`
  walk this season's stored rows date by date (`seasonStart`; nothing from last season, Vincent's call of the same day),
  each skater-game's 239 figures from the games before it — his sog / icf / iff / iscf / ihdcf / g / a / pts / toi / hits
  / blk over the season and his last 3 / 5 / 10, per 60, his hit shares and runs (`str_*`, `cold_*`, `since_*`), his split
  at tonight's venue (`ven_*`), his head to head, what the opponent gives up per skater at his position by window and at
  the venue (`opp_pos_<stat>[_l5|_l10|_ven]`, `_x` = × the league's at the position, `_rk` = rank, 1 the most), to his slot
  (`opp_slot_*`), the teams' totals for and against with ranks (`opp_{s,c,f,sc,hdc,g}a`, `team_*f`), pace, rest. The rules:
  `lib/nhl-data/patterns-rules.json`, written by `tools/predictors/patterns.py` (below, Audits); `pillsFor` picks the
  strongest rule a skater meets, `rulesCatalog` sends each rule once and the pills carry `rule` + `vals`. A rule's rate
  moves with the games after the study (`patternRecord`: from `rules.builtThrough` on, each night read with the rates as
  they stood that morning, the study's out-of-sample figure carried in at 30 skater-games), and those nights are the
  record shown under the head. The season walked once per stored rows and date (`memoByRows`), the build per store state.
  Re-mine with the study's commands (the README in `tools/predictors/`) to move `builtThrough`.
  **Re-mined 2026-11-12** (Vincent: "ship the re-mined rules"): searched on Sep 30 – Oct 21, checked on Oct 22 – Nov 11,
  `builtThrough` 2026-11-11 (`docs/audits/2026-11-12-nhl-patterns-model.md`), so the record under the head restarts on
  Nov 12. The frozen Oct 29 rules had landed 48% of 447 3+ SOG picks (said 60%) and 33% of 235 goal picks (said 40%).
  The season opened on **Sep 29** (8 games): the Oct 30 study and the first cut of this one fetched from Oct 1.
  **Refitted weekly** (Vincent, 2026-11-12: "set up the weekly refit"): `.github/workflows/nhl-patterns-refit.yml`,
  Mondays 09:37 UTC (and by hand, with `through` and `ship`), runs `tools/predictors/patterns-refit.sh`: the season's
  games from Sep 25 through yesterday (Eastern; the fetched nights cached between runs, the last three fetched again),
  the rows, the split at the first night of the second half of the skater-games (the rules searched before it and
  checked from it; the model's frozen check fitted through the night before it), then a gate (no fewer skater-games
  than the shipped rules were built on; the model's frozen 50%+ calls at least 45% on 50 or more), the patterns tests,
  and a commit of the rules, the model and the parity fixture to main by github-actions[bot]. Each refit restarts the
  record under the head; the run's summary and artifact carry both reports.
- **Points pills on the Patterns tab** (Vincent, 2026-11-14: "can we add pills for points in the patterns tab"): two more
  marks, `p1` 1+ point (bar 50%) and `p2` 2+ points (bar 25%), `stat: 'pts'` = goals + assists (`outcomesOf` adds them;
  the rows carry no points column), mined by `patterns.py` with the others and so refitted every Monday; the tab's
  tabs, pills, record and "Got" line (`· N P`, `actual.pts`) follow `MARKS`, a mark the rules file lacks draws nothing.
  First mined through 2026-11-13 (10,427 skater-games, base 35.1% / 9.6%): 18 rules over the 1+ point bar, pooled 73%
  on the search weeks and 71% on the check weeks (the best about 80%: 21.5+ minutes with 2.4+ chances a game and a
  point a game); 17 over the 2+ points bar, 39% → 34%. The same refit also moved the other marks' rules and the 3+ SOG
  model to games through 2026-11-13. A row is still not coherent across its pills (each mark its own rule and bar; the
  2+ goals pill fills on a broad volume rule while 1+ goal stays empty): Vincent was asked, not decided.
- **The 3+ SOG model on the Patterns tab** (Vincent, 2026-11-12: "add the model for 3+ SOG", after the season backtest
  had a model on every figure ahead of the rules on that line): a logistic regression and boosted trees on the same
  figures (plus his position), averaged, fitted offline by `tools/predictors/patterns_model.py` and shipped as
  `lib/nhl-data/patterns-model.json` (medians / means / spreads / coefficients, the trees as node lists); the site only
  scores it (`modelChance` in `lib/nhl-data/patterns-model-pure.js`, matched to scikit-learn by
  `__tests__/fixtures/patterns-model-parity.json`, written by the same command with `--fixture`). Each skater carries
  `model.s3`; the pill "Model 3+" sits after his 3+ pill (dashed when under the bar, filled with a check at the 3+ line's
  bar, 50%, graded green / red like a pick); "Strongest tonight" has a "3+ SOG · model" tab (ranked by the model, his
  3+ rule pill and facts beside); the fold counts its picks apart; the record line carries its calls since its fit
  (`modelRecord`: the rows after `builtThrough`, scored on the full figures in the season walk through
  `patternTable`'s `score` hook, before the `keep` trim, so the table stays small); a line under the how-to says what it
  is and the frozen check the JSON carries (`check`: a second fit through `--check-through`, graded on the games after
  it), and that a night inside the fit is not a test. Not retrained on the site: refit it with the rules
  (`patterns_model.py <csv> --through <last date> --check-through <a date two weeks back> --out
  lib/nhl-data/patterns-model.json --fixture __tests__/fixtures/patterns-model-parity.json`). Frozen fits landed 57–59% of their 50%+ calls on the weeks after them.
- Lineups: `lib/nhl-data/gamedaytweets.js` reads the beat writers' lines from
  gamedaytweets.com/lines?team=XXX (roster-aware name matching: the roster decides a row's group, a pair
  holds a defenseman and two forwards side by side are a short forward line (never the goalies' row, nor a three-token row
  whose joined name the roster does not know), three pairs at most, and a
  shared surname is the player the tweet did not place elsewhere; `applyPositions` keeps the box score's
  forward / defense group over a lineup slot that contradicts it) for every slate team; a
  game-day tweet beats the NHL.com preview, otherwise the preview, then an older tweet, then
  the roster; **the preview parser reads an 11-forward, 7-defenseman night** (`parseLineupRows(rows, rosters)` in
  `positions.js`; TBL at NSH, 2026-10-31: NHL.com listed "Stamkos -- O'Reilly" on top of Nashville's lines and "Viel --
  Geekie" under Tampa Bay's third, and read as pairs they pushed every real pair down a slot and made Hague a goalie): the
  roster decides a row's group when the snapshot has one (below); without a roster the order does — a two-name row is a
  pair only when it is one of the team's last three two-name rows, an earlier one a short forward line, and of the single
  names after the lines the last two are the goalies, any before them a seventh defenseman on the next pair (placed under
  the rink); the rink head says "11 forwards and 7 defensemen dressed: a forward slot stays empty on the ice" (`dressedText` in
  `Rink.jsx`), since the gap on the ice is the lineup's, not a missing read; and the model's lineup rows carry the short
  line with a placeholder third name (`SHORT_LINE_FILL` in `lineupRowsFromSnapshot`: the model's parser, untouched, takes a
  two-name row as a pair and drops every skater its lineup rows lack, so until then the short line's two forwards were out of
  the auto run; the placeholder takes the empty slot, since the parser reads LW / C / RW by place: a C + RW line written with
  it third read as LW + C, `BUILDERS_VERSION` 6); a tweet from the warm-up window (`GDT_FINAL_WORD_MIN`, 90 minutes before puck drop, or after
  it) beats the preview whatever its time; **a tweet from the game's date before that (the morning skate) beats
  the preview** (until 2026-12-27 not one NHL.com revised after the tweet; Vincent, 2026-11-07: every rink read
  "NHL.com projected" with morning-skate lines tweeted for CAR, CHI, DAL, EDM, PIT: the preview's "updated" stamp
  moves on every refresh while its lineup stands still, so it beat every morning tweet). `withLinesTimes` (in
  `keepPreview`, `ingest.js`) keeps per team `linesAt` (when the lines as they stand were first seen) and
  `revisedAt` (when a re-read found them changed; null until then), comparing the parsed slots, not the prose; a
  tweet from an earlier day goes by timestamp against `linesAt`. The snapshot carries `nhlRevised` and the
  preview pill's hover names the revision. A tweet
  that only confirms the lines ("Same lineup, Swayman in net", "no changes", `confirmsSameLines`)
  stands for the newest lines tweet before it, even past the date floor: the lines are that
  tweet's, the time and link the confirmation's (`meta.confirmed`, `meta.linesFrom`). A prose
  change tweet ("line changes: Gritsyuk is headed up to the Jack Hughes line with Bratt. Mercer up
  with Timo and Nico.", `parseLineChanges`: a change cue plus sentences naming two or three roster
  players, lone first names included) is applied onto the newest full lines tweet before it
  (`applyLineChanges`: each group lands on the line it shares players with, stayers keep their
  slots, newcomers fill the vacated slots in the order named, a lone move swaps; a sentence that names a replacement ("Jones in for Janmark", "replaces", "takes X's spot", `kind: 'replace'`)
  puts the first player in the second's slot and the second off the lines, a swap / flip / switch exchanges two slots, either
  naming exactly two players or skipped; a sentence labelled "Scratches:" / "Extras:" / "Injured:" / "Out:" is never a group;
  two lone moves each give the displaced player the slot his own replacement left; "with" makes linemates only when a name
  follows it: "flipped Geekie and Peterka …, and is sticking with it" drew Pastrnak at LW2, BOS 2026-12-30, `MATES`); the read
  carries the change tweet's time and link (`meta.changed`, `meta.linesFrom`).
  Vincent, 2026-12-26 ("The lineups don't match!!!", NJD at BUF): the lines stood only in a photo of a handwritten note
  (X's embed endpoint had answered 403 to the photo reads kept since Dec 23), and the prose under it put Brown, Boqvist and
  Rodrigues on line 1 over a Dec 17 lineup, because "reunited with Jack" was skipped (`FIRST_NAME_STOP`). A lone first name
  right after "with" / "alongside" / "beside" now counts, "X back in with Y out" is a replacement, a newcomer to a line with more open slots than newcomers takes his own side, and `lib/nhl-data/hand-lines.json`
  (tweet id → its lines typed in) stands ahead of that tweet's text.
  gamedaytweets.com challenges cloud addresses (Cloudflare "Just a moment": Render and the GitHub
  runner alike), so its pages are fetched elsewhere and posted: the Mac sync (`tools/mac-sync/nhl-sync.sh`,
  hourly and every 15 minutes from an hour before a game until ten minutes after, sync token, multipart `date` + one file per team code) and both workflows via
  `tools/gdt-pages.sh` (plain curl, then `tools/gdt-browser.mjs` with Chrome through playwright-core), to
  `POST /api/nhl/data/lineups/gdt` (Bearer `NHL_ACTIONS_TOKEN`, a repo secret that must equal the
  Render env var; `authorize()` accepts it beside the stored sync token), where `ingestGdtPages`
  parses them against the rosters, merges (never erasing earlier lines), snapshots and auto-runs.
  **The NHL.com preview's two-name rows ask the roster** (`parseLineupRows(rows, rosters)`, the snapshot's `rosterMap`;
  Vincent, 2026-10-31, of the NSH rink: "Stamkos is never a defender" — "Stamkos -- O'Reilly", the fourth line of an
  11-forward night, sat on pair 1): no roster defenseman among the two and a roster forward known → a short forward
  line (LW, C of the next line), as the tweet parser reads it; else a pair; a lone roster defenseman is the next pair's,
  a lone roster forward the next line's, a goalie or an unknown name a goalie (the order rule above stands in without a
  roster, `__tests__/fixtures/nhl.js` PREVIEW_MD_11_7 is the TBL at NSH preview as published); a stored last lineup lends
  a slot only to a player of the slot's own group (`fillFromLastLineup`), so a pair slot read before the rule never
  carries a forward.
  Without a tweet or preview the snapshot uses PropFinder's depth chart (`propfinder-depth.json`).
  **A lineup read keeps what it cannot re-read** (2026-11-01, Vincent: EDM @ NYI showed Joseph at the RW1 before the
  game and Draisaitl after it): `ingestLineups` always merges into the stored file — a full read (no `due`) used to start
  from nothing, so its own GameDayTweets reads (403 from Cloudflare on Render) wrote errors over the tweets the workflow
  had posted a minute before and the rink fell to PropFinder's depth chart until a later page post put the tweet back;
  a re-read preview without a lineup keeps the stored rows (`keepPreview`, `reread` beside them). `fetchPreview` takes
  the game-preview story naming the most teams' lineups (`previewLineupTeams` in `lineups.js`): the club site's own
  preview ("game-preview-islanders-vs-oilers-…", its lines under a bare "PROJECTED LINEUP") is listed first and gave
  neither team NHL.com's lines. "The same winning lineup" reads as a confirmation (`SAME_LINES`). Since 2026-11-30 a
  story naming no team (the club's, standing in before NHL.com posts) is stored as no lineup (`rows: []`), so it never
  replaces NHL.com's rows, and Daily Faceoff is asked per team the stored rows do not name. The lineup read and the
  posted pages (`ingestGdtPages`, `settleGdtPages`) re-read, merge, write and snapshot the file in one turn
  (`exclusive` in `ingest.js`, per path, in-process), after their fetches, so neither writes over the other.
  `__tests__/nhl-lineups-keep.test.js`.
  **A name keeps the column it stands in** (`onColumns` in `lineup-image.js`; Vincent, 2026-12-31, "Guenther from Utah is not lw2"): the club's
  card had Yamamoto - Cooley - Guenther, every name read right, and KELLER above YAMAMOTO was taken for his first name ("Kailer"), so he fell
  off the line and the other two moved over by order. A word nearer a team-mate's surname is no first name (`firstNameOf`); a row read short
  leaves a hole in the unread name's slot (null in `forwards` / `defense`, filled from NHL.com by `completeShortLines`), and a row with one name
  read keeps its number. Same day, Washington's card: Dubois (a hyphenated first name) and the two Protas (told apart by "A." / "I.") went
  unread, line 2 was dropped and Tuch drawn C3. Two of a surname without initials go by the names beside them (Montreal's Xhekajs). Checked on
  the 13 pictures in the store: those three changed, the rest read as before. That version broke Boston's card the next
  day (Vincent, 2027-01-01, a rink with no LW1, C2 or RW2): GEEKIE's box, read half a letter lower, became a line of his own and pushed the
  fourth line off. Rows nearer than half the picture's step are one line (`joinSplitRows`), and a picture that still leaves a slot empty once
  NHL.com has filled what it can gives way to a whole NHL.com lineup (`pictureShort` in `positions.js`, `meta.pictureShort`). Seattle's 12-30 card still reads one pair: its DEFENSE head was not
  read and EXTRAS claims the names.
  **Lineup graphics are read by OCR** (`lib/nhl-data/lineup-image.js`; SEA vs NYR, 2026-11-07: @sound_hockey's
  "Kraken lineup" card at 4:42 PM ET carried the lines in the picture alone, its text "Is the Catton line now the second
  line? My COLUMN: … Otherwise, nothing changes from last game." read as nothing, and the rink named @Benton_Mike's
  practice tweet of the day before). On every page post (`ingestGdtPages`, `settleGdtPages` → `gdtPictures`), the tweets
  newer than a slate team's newest text lines that carry a link and no lines (`imageCandidates`, three a team at most)
  have their photos found on X's own embed page (since 2026-12-27: the direct lookup, `cdn.syndication.twimg.com`, has answered
  403 to every tweet; X serves it to its embed page alone, so its codes are not copied). The site answers a page post with
  `photosWanted`, the runner opens those embeds in Chrome (`tools/x-photos.mjs`) and `tools/gdt-pages.sh` posts the pages again with
  `photos: { tweetId: [url] }` (`sentPhotos`: pbs.twimg.com only). On the first seven asked: three had no photo, one was of the rink, UTA's and DET's
  cards read whole, @amandacstein's handwritten note did not (the reader knows print only; `hand-lines.json`). Read by tesseract (`readImageWords`: the cheat sheets'
  `prepareColumn`, auto-inverted, about 2600 px across, `createReader({ psm: '11' })` for sparse tiles; about 3 s a card),
  and laid out against the roster (`parseLineupImage`, pure): surnames matched exactly or within an OCR misread
  (`similarity` ≥ 0.75, 0.7 from seven letters: "KRKKO" Kakko, "SAMOSKEVIGH"), a first name stacked over or before the
  surname settling a shared one and never counting as a player itself ("RYAN" over "WINTERTON"); the card's own heads
  decide who is out (EXTRAS, SCRATCHES, INJURED, GOALIES …: a player sits under the nearest head above him that does not
  start to his right); the roster decides forward or defense; the picture's rows (or its columns, whichever gives more
  full lines and pairs) are the lines, left to right LW, C, RW; three forward lines at least or no read. The words are
  kept per tweet id in `data/lineups/gdt-images.json` (four days) and laid out again on every post, so a picture is
  fetched and read once (six new tweets a post at most, the rest on the next; a failed read retried after 30 min). The
  read then stands in `latestTeamLines` (`images`) where the tweet's text gave nothing, ahead of a "same lineup"
  reading, `meta.image` the photo; the snapshot carries `gdtImage` and the rink pill adds "graphic" (hover: "Read off
  the tweet's lineup graphic (OCR)"). The usual timing rules stand: a 4:42 PM card still loses to a 5:34 PM preview
  update until the warm-up window. The response's `pictures` lists what each candidate gave.
  `__tests__/nhl-lineup-image.test.js` (the 11-07 and 11-04 SEA cards' words as read, `__tests__/fixtures/ocr-sea-lineup-*.json`).
  **An initial joined to the surname reads as the spaced form** (`cleanToken` in `gamedaytweets.js`, 2026-12-12: Vincent,
  "Lineups are not correct": @darraghfla's FLA morning skate wrote "B.Tkachuk - Bennett - M.Tkachuk", the line matched
  Bennett alone and was dropped, so the third and fourth lines sat a slot high on the rink; "B.Tkachuk" is now "B. Tkachuk").
  **A hyphenated first name's surname as written matches too** (`rosterMatcher`: "Charle-Edouard D'Astous" was filed
  under "edouard dastous" only, so TBL's "D’Astous-Carlson" left him unread; his written surname is a second key).
  Still unread: a four-name forward row ("Jedlicka – Kelly – O'Connor – MacKinnon", COL by sweater colour) joins two names.
  **Lines written with full stops and jersey nicknames read too** (`splitNames`, `JERSEY` in `gamedaytweets.js`; VAN vs TOR,
  2026-10-31: @BatchHockey's warm-up tweet "DeBrusk. EP40. Boeser." read as nothing and the rink stood on the preview): a
  dash-less line ending in a full stop splits on them (a lone initial joins the next name), and "EP40" is the roster
  player with those initials wearing 40. A team's two players of one name (VAN's Elias Pettersson, #40 C and #25 D) still
  share one key in the roster map, the snapshot and the model's `modelKey`, so the later slot overwrites the other before
  the game; the stored games settle it by id against the box score (the one left out takes the seat left empty, slot-fit.js).
  **More ways a writer spells a line** (2026-12-14, found re-storing the season; `parseLineTweet` / `rosterMatcher`): a team
  code before the first line ("VGK: Barbashev-Eichel-Stone", "WSH: Protas-Dubois-Tuch": the colon skipped the line) and the
  tweet's link after the last ("Fowler - Carlo https://t.co/…") are dropped; a note in brackets is no part of a name
  ("Holmstrom (300th NHL game)"); a first name with the surname's initial ("Brady T-Bennett-Matthew T"); an initial joined
  with or without a stop ("M.Foligno" as older reads stored it, "AXhekaj", "ELindholm"); a stray word after the name
  ("McLeod hmmm", "Palmieri same"); a middle name ("Elias Nils Pettersson"); letters NFD does not take apart ("Mølgaard",
  "Røndbjerg": `foldName`, the matcher only; normName stays the model's).
  **A pair or a line the read left out whole comes from a whole lineup before the game** (`completeMissingUnits` in
  `positions.js`, after `completeShortLines`; COL 2026-12-12: the graphic's OCR read two pairs, Makar and Toews were out of the
  8:48 PM run, the last before the 9:00 puck drop, and the slot carry had nothing to lend since the last lineup's third pair
  was placed): the first reference (NHL.com's, Daily Faceoff's, the last known) with a whole unit of rostered skaters not
  placed and not out lends it, carried; when every unit read sits whole on one of the reference's in the same order, all take
  the reference's order (Daily Faceoff's Toews - Makar, Kulak - Malinski, Juulsen - Burns), else the lent unit takes the empty
  number. `unitsAdded` in the snapshot's meta.
  Slots a capture leaves empty (no lineup yet, or a partial one) are filled from the team's last
  known lineup (`data/lineups/last/<ABBR>.json`, written from each team's own capture) with
  players still on the roster, marked `carried`; the slate does the same for a game with no snapshot. The memory keeps the
  carried slots, flagged, and counts only the capture's own placements toward its six (a forwards-only tweet remembered
  without them left the next capture no pairs to carry); neither carry puts back a player who does not dress (the preview's
  Scratched / Injured / Suspended rows, `outOfRows`; PropFinder's out list when it is the source; on a night read as 11
  forwards and 7 defensemen, every other forward). The automatic run skips only when the date's newest automatic run has the
  same key (`lastAutoRun`: lines that go A, B, A re-run). A team with no game this season is never a "cold" goalie alert.
  **Each rink says where its lines came from** (`LineupSource` in `Rink.jsx`, a pill under the team; Vincent,
  2026-10-31: "per rink whether the lineup was updated through GameDayTweets; now it's guessing"): `lineupRead` in
  `lib/nhl-data/lineup-read.js` (pure, client-safe; `lineup` on every slate side from `buildSlate`, the rink reading it
  itself from `startTimeUTC` when the payload lacks it) turns the snapshot's source and meta into a verdict — the
  lineup audit's rule, `lineupVerdict`, which `lineup-audit.js` now imports —: green "GameDayTweets @handle · 6:42 PM
  ET · 18 min before puck drop" for a tweet from the warm-up window (`GDT_FINAL_WORD_MIN` = 90 before puck drop) or the
  game (`TWEET_AFTER_MAX_MIN` = 4 h after it); amber "GameDayTweets @handle · 2:10 PM ET · 4 h 50 before puck drop ·
  projected" for an earlier tweet and "NHL.com projected · updated 5:30 PM ET" for the preview (an older tweet named
  beside it); red "A guess · PropFinder's depth chart / the roster, by projected shots / the last known lineup (date)"
  until a tweet or preview arrives; carried slots appended; the pill links the tweet, the hover spells the read out
  (a "same lineup" confirmation or a line-change tweet named: the snapshot meta carries `gdtConfirmed` / `gdtChanged`).
  `__tests__/nhl-lineup-read.test.js`.
  **The order of the lineup sources** (Vincent, 2026-12-27: "Twitter main priority, then NHL.com, then rotowire, then daily faceoff"):
  a tweet from the game day or the warm-up always stands, over a preview NHL.com revised after it too (until then the revision won) for the lines. **Who dresses goes by
  the newer preview** when the tweet is from before the warm-up window (`dressedSince` in `positions.js`; Vincent, 2026-12-31, "bouchard played
  for edmonton last night": the 11:45 AM skate had Ekholm-Emberson "(Bouchard not skating)", NHL.com at 1:01 PM Bouchard in and Emberson
  scratched; he played 26 minutes, 5 shots and a goal, and the boards had him out): a skater the preview places takes the slot of one it does
  not dress, the rest keep the tweet's. Replayed on this season's stored lineups: 98 team-games with such a tweet, 12 swaps, all 12 right both ways;
  every wrong one came from a warm-up tweet, which keeps the last word. `meta.dressedSince` names them (`__tests__/nhl-dressed-since.test.js`).
  **The wings' sides go by the writer** when NHL.com's preview wins over the day before's tweet (`writerSides`; Vincent, 2026-12-31, "Guenther
  from Utah is not lw2": the practice had Yamamoto - Cooley - Guenther, NHL.com later that night the same three the other way round, and he had
  been RW all 34 games): two wings the tweet has together on one line, reversed, take the tweet's sides. Where a tweet and NHL.com reversed the
  same pair (Dec 26-30, the days with Daily Faceoff's lines as played), the tweet was right 11 of 14. A skater's season side was tried and is
  not used: 29 of 66 at 90%+. NHL.com and the tweets reverse 146 of 3,175 pairs this season. `meta.writerSides` names the pair.
  **The calendar day before a game Daily Faceoff's lines are the lineup** (Vincent, 2027-01-01: "The calendar day before each game, the lineup from
  daily faceoff should be used. Fix this"): while today (ET) is before the slate's date, `snapshotPositions` puts Daily Faceoff first, over a tweet or
  NHL.com's preview and whatever the chart's age (`meta.dfEve`). Until then nothing was stored for tomorrow: its rinks drew each team's last known
  lineup, changes made during that game included. The `nhl-tomorrow` watch reads every team of tomorrow's slate each hour from 9:40 AM ET
  (`only=eve`: the lines alone, no pull, no model run). Not remembered as a team's last lineup (its later date would shut out tonight's game).
  On the game day the order above is back. `__tests__/nhl-df-eve.test.js`.
  **A game can be held on its pregame lines** (`pregameLines` in `positions.js`, the tweets in `pregame-lines.json` by game id and team; Vincent,
  2027-01-01, "for just this game, revert the lineup back to the one that was known pre game", MIN at PIT and PHI at SJS): the held tweet stands
  over in-game tweets and Daily Faceoff's lines as played. The box score's `line` still comes off the shifts, `listed` off the held lines;
  the team's last known lineup is left alone. `meta.pregame` (`__tests__/nhl-pregame-lines.test.js`).
  **A side a winger never plays is NHL.com's slip** (`usualSides`, fed by `sidesFromRows`; Vincent, 2027-01-01, "Forsberg is never an rw1":
  NHL.com alone had Nashville's lines, Stamkos -- O'Reilly -- Forsberg, 39 games LW and none RW): a winger with SIDE_GAMES (15) games and none on
  the listed side changes with the line's other winger, when that one has played there this season, NHL.com's lines only. Against the
  same-day tweets: 22 such listings, the tweet had him on his usual side 16, NHL.com right 5, out 1 (a few names repeat: Anderson 4,
  Hathaway 4, Mikheyev 2). When neither has played the other side NHL.com was right 4 of 7, so those stay. `meta.usualSides`
  (`__tests__/nhl-writer-sides.test.js`);
  a tweet from the day before stands while newer than the preview's lines; then NHL.com, Daily Faceoff, PropFinder's depth chart, the
  roster. RotoWire has lines on its team depth charts (`/hockey/nhl-depth-charts/<team>-depth-chart-<abbr>`) for subscribers only (the
  left wings are open, checked that day), so it is skipped and still gives the power-play units.
  **After the game the lines as played correct them** (`dfPlayed`): Daily Faceoff posts "Last Game (date)" the next morning about 10:30
  AM ET; the `nhl-played` watch (10:50 AM to 3 PM ET, every two hours, `lib/schedule-jobs.js`) settles yesterday again and the stored
  positions follow. `mergeDf` with the date: a chart set for a later day never replaces the game's. WSH vs CBJ, 2026-12-26: the tweet
  read Tuch LW3 and Ovechkin's line first; as played, Tuch RW2. That night Daily Faceoff's line order fit the ice time as well as the
  tweet's or better on all 17 teams it could be read for (pairs of forwards in order 85.7% against 82.6%; one night). For a few hours that
  day its chart stood first before games too.
  **Daily Faceoff's line combinations are the fallback for lines since 2026-11-14** (`lib/nhl-data/dailyfaceoff.js`; Vincent:
  "use rotowire as a fallback for the lines" — RotoWire's lineups page carries the goalie, the power-play units and the
  injuries but no lines, its "Confirmed" is the goalie's; Daily Faceoff's team pages carry the lines, when they were set
  and whose report they follow in their `__NEXT_DATA__`, so "sure go ahead" on that instead): `ingestLineups` reads one
  page a team for the teams with neither a game-day tweet nor an NHL.com lineup (`fetchDfLines`, stored as `df` on
  `data/lineups/<date>.json`, a failed read keeping what was stored, `dailyfaceoff: { asked, withLines, none, errors }` on
  the refresh response — that is where a refusal of the site's server shows; the posted-pages routes carry `df` along),
  and `snapshotPositions` takes it as source `dailyfaceoff` when there is no NHL.com lineup and no tweet from game day or
  the warm-up (an older tweet stands only while it is newer than the page), the lines set within `DF_MAX_AGE_DAYS` = 5
  of the game and never after it (`dfUsable`); ahead of PropFinder's depth chart and the roster. The pill is amber
  "Daily Faceoff · updated Nov 13, 9:38 PM ET · via Jesse Granger · projected" linking the report (`VERDICT.dailyfaceoff`,
  owed a better read in the lineup audit); remembered as a last known lineup; `__tests__/nhl-dailyfaceoff.test.js`
  (`fixtures/dailyfaceoff-vgk.html`, the page of 2026-11-14 trimmed to its line combinations).
  **A skater reported out after the lineup naming him is off it** (`lib/nhl-data/reported-out.js`, Vincent, 2026-12-22: "Build
  the out-player fix"; PIT that day stood on Daily Faceoff's lines of the afternoon before, Malkin and Girard on them, both
  reported out that morning). The newest word wins: a row of PropFinder's report that reads out (`isOut`; day-to-day stays)
  and is newer than every lineup naming him takes him off, and a newer lineup with him puts him back. A report dated after
  puck drop never counts, and once the game has started the capture before stands in for re-dated rows (`reported` on the
  snapshot's team). Nobody is moved into the open spot (the carries never lend a player who is out); goalies are left to the
  goalie read. `meta.reportedOut` names who was taken off, the rink says it, and the workbook writes a `—` in the spot so
  the model's parser keeps his line or pair mates. The report is read again with every lineup read (`refreshInjuries`, at
  most every 20 minutes), the 9:17 AM pull being older than the day's scratches. `__tests__/nhl-reported-out.test.js`.
  **No rule settles the wingers' sides since 2026-12-27.** `keepWingSides` (2026-11-14, "the same trio keeps its last sides", for
  Svechnikov at LW1) is gone: it made one flipped listing stick. From 2026-11-15 to 12-26 it moved 37 tweeted lines; where the pair's later
  listings settle it, right 3 times, wrong 12 (it ended up holding Svechnikov at LW1). A rule on both wingers' usual sides did better
  (15 right, 6 wrong on 36 of 3,599 lines) and was not shipped; a tweet's flipped side stands until the lines as played (next).
  **A name the roster does not hold as written, and a line read short** (Vincent, 2026-11-14, of Edmonton's rink before
  EDM @ TOR: Kapanen LW2, Hyman C2, nobody at RW2, no Nugent-Hopkins, the line on the ice Kapanen - Nugent-Hopkins -
  Hyman): `rosterMatcher` in `gamedaytweets.js` now reads a nickname of initials ("RNH": three or four capitals that are
  one roster player's initials, a double-barrelled surname's parts counted) and a misspelt surname ("Muhkamudillin": one
  word of 7+ letters within a quarter of its length in edits of exactly one roster surname with the same first letter,
  no other as close; `editDistance`); and `keepKnownSlots` in `positions.js` (after `keepWingSides`, `meta.slotsKept`, a
  sentence on the pill's hover): a forward line read with fewer than three names, all of them linemates in the team's
  last known lineup, keeps the slots they had there instead of being placed by order (a winger at centre), the hole
  then carried by `fillFromLastLineup`. The read that put Hyman at centre was not reproduced here (the store is
  private): the practice tweet of Nov 13 gives Kapanen LW2, an unread "RNH" C2 and Hyman RW2.
  **The cause, found in the lineup job's log the next day** (2026-11-15, the rink for EDM @ PHI still Kapanen LW2 · Hyman C2;
  `linesSummary` in `positions.js`, printed a line a team by `nhl-lineups.yml` from `result.positions.lines`: "EDM:
  gamedaytweets · … L2 Kapanen-Hyman-?", the gdt summary "17 matched · @EdmontonOilers · from the lineup graphic"): the
  club's "Levi starts" tweet carried a lineup graphic, the OCR read 17 of 18 and missed Nugent-Hopkins, the two names
  left on the line were placed by order, and the read stood as the writers' final word over NHL.com's whole lineup; it
  was then remembered as the last known lineup, so `keepKnownSlots` had nothing right to lean on; and the tweet, posted
  7:00 PM ET on the 14th, carried the page's UTC day (the 15th) and so stood as a game-day tweet for the next game too.
  Three changes: **a tweet's `date` is the Eastern day of its own timestamp** (`parseLinesPage`); **a forward line read
  short is completed from a whole lineup** (`completeShortLines`, in place of `keepKnownSlots` in the snapshot: NHL.com's
  projected lineup, then Daily Faceoff's, then the last known, the first that has the line's skaters together on that
  same line whole gives each his slot and lends the missing one, `carried` / `carriedFrom` the reference, unless he is
  placed elsewhere today; `meta.completed`, the pill's hover names the reference and the skater added); and the matcher
  reads a surname cut short ("Lekk": 4+ letters beginning exactly one roster surname) and initials across an
  apostrophe ("DOC", Drew O'Connor). The same log now prints the Daily Faceoff and RotoWire reads the 3,000-character
  print cut off, and a server restart no longer fails the job on the print.
  **A surname the capture could not tie to the roster** (Vincent, 2026-12-06, of Dallas's rink at VAN on 2026-12-05,
  Hryckowian LW2 "did not play" over his 16:22 and two shots: "Also he played"): the tweet read "Hryckowian-Johnston-
  Rantanen" and the matcher, given the stored roster (`p.team === abbr && !p.excluded`), kept the token as written with
  no id; the live NHL roster resolves it, so the stored record was the miss (left out of the model, or a team override,
  in the Database panel: not checked, the store is private). The rink matched the box score by id or by full name only.
  Now `surnameMatcher` (`model-key.js`, client-safe: a bare surname, an initial and a surname, or a double surname →
  the one player of the team whose name it ends; two who share it, a wrong initial or a full name → null) gives such a
  chip its id in `buildSlate` (the team's on-roster skaters, left out of the model or not, and its stored skaters by
  `playerBaselines`; the book, the injury report and the PP units read on his full name, the model row on the name as
  written first), and the rink's `actualFor` takes the one box-score row of the team it names when a chip still has no
  id (a chip with an id is read by its id alone). The capture, the model's lineup input and the scorecard's join
  (`modelKey`: such a row is counted in `missing`, not graded) are unchanged.
  `nhl-lineups.yml` re-reads lineups (`only=lineups&due=150` on a cron tick) on the rule: from 60 minutes
  before puck drop, every 5 minutes (`HOP_MIN`; 15 until 2026-11-14, when Carolina's line rushes, tweeted 12:38 PM ET for
  a 1 PM game with Svechnikov moved to LW1, reached the rink at 12:50, the last game's lines standing until then; the
  chain's hop budget 60 → 180 with it) until the game's lineups are found (`linesFound` in
  `lib/nhl-data/lines-chain.js`: both teams have a tweet from the 45 minutes before the start, the warm-up window, so an afternoon
  projected-lines tweet does not stop the reads; the site reports
  `gdtAt` per team in the refresh response via `gdtTimes`) or the game is 10 minutes old; **then one post-game read per
  game** (`SETTLE_AFTER_START_MIN`: 3 h 30 after puck drop once the NHL schedule says the game is final, about an hour
  after a regulation final; again every 20 minutes while it is still on, until the 4-hour tweet cutoff): the hop is
  dispatched with `settle=1`, posts the pages (the lines the writers put up at or during the game: a late scratch, a
  swap at warm-up, the pairs as they skated) and calls `only=settle` (the previews' final update, the snapshot
  re-captured, the stored box scores re-stamped), and `settled` carries the done game ids from hop to hop, so a
  skater's position and line slot for a game are the ones he actually played. GitHub's cron only
  seeds it (2 of 24 slots fired on 2026-10-07): every run hands itself on with its own token (`tools/lines-chain.mjs`, which tries the schedule three times and, when it
  cannot read it, answers a retry hop rather than "no games", which ended the day's chain;
  a wait for the first window, then 15-minute hops, then the post-game reads; skipped while another run is queued or running; 60 hops a
  chain), and the Matchups tab's "Refresh lines" button dispatches a run on demand
  (`/api/nhl/data/refresh?only=lineups&dispatch=1` → `lib/nhl-data/github-dispatch.js` → `workflow_dispatch`,
  needs `GITHUB_DISPATCH_TOKEN` on Render; the panel then polls the slate until a new page delivery shows).
  The morning and late runs (`nhl-data.yml`, 9:17 and 00:41 ET) post yesterday's teams' pages before today's, so
  every team that played is settled from the lines posted during its game, not only the ones playing again today
  (the backstop for a chain that broke), and the Mac sync reads once more 3 h 30 to 4 h after puck drop.
  `autoRunModel` never runs for a past date (a run saved after the games would only replace the pre-game run the
  rink shows; the scorecard grades the newest run saved before puck drop). **A started game reads the run it went in with**
  (`pregamePlayers` in `model-runs.js`, 2026-12-22): the model runs again all evening and since 2026-12-20 PropFinder drops a
  game's players once it is under way, so the day's newest run lost whole teams and their best plays above the rink had
  nothing to grade (Vincent: "why am I not seeing how the best bet scored above the rink"). 7 of 28 sides on Dec 20–21. `GET /api/nhl/data/lineups/audit?from&to`
  (`lib/nhl-data/lineup-audit.js`) says which stored games still owe a post-game read: per team where its positions came
  from (a tweet from the warm-up window or the game = settled; an earlier tweet; the preview; the depth chart or roster;
  no snapshot), the tweet's minutes from puck drop, and what a re-stamp would change; the `backfill_from` input of
  `nhl-lineups.yml` settles every date from there to the date input (pages posted per date, then `only=settle`). Each rink shows when its source last changed
  and the Matchups header when the beat writers' pages last arrived (`sourceMeta.gdtFetchedAt`). After every lineup capture (and every matchup-file import for a
  coming slate) `lib/nhl-data/autorun.js` runs the model on the server with the stored
  PropFinder workbooks + snapshot lineups + built history / home-away inputs (this season's games alone, Vincent's call 2026-10-27: the history
  workbook's skater-games vs each opponent by position, and the home / away split, written for a skater once he has
  five games at each venue this season, else left out so the model reads his season row; `BUILDERS_VERSION` 4) + the
  pace workbook built from
  MoneyPuck's team pace (`buildPace` in `lib/nhl-data/build.js`: CF+CA per 60 written per rostered skater in the
  pace export's layout, so the model's pace parser reads it unchanged; also the Model tab's auto Pace slot) and saves the run
  (source "auto", deduped by autoKey); the rink shows that run. In the browser: the status route's `lineups` slot is the
  coverage of the workbook the file route serves (`lineupCoverage`: the position snapshot when it has lines, a game counting
  when both teams have rows, else NHL.com's previews; until 2026-11-30 it counted previews alone, so the browser ran and saved
  a run without lineups over the server's); a past date is run for viewing and never saved (`meta.noSave`); "Open slate" as
  the first visit to Best bets is not replaced by today's slate (`holdAuto`); the Model tab's `run()` is latest-wins
  (`runSeq`); the Top 5, Conclusion and Best by Game boards rank the rows the board read (`boardRanked`), unread rows stay
  in All Players; PicksPanel, FirstGoalPanel, ShufflePanel and the data panel's Refresh / Pull draw the newest answer only. The model's pure pipeline
  (parsers + `buildProjections`) lives in `components/nhl/model-core.js` so the server can import
  it; `NhlModel.jsx` keeps the UI and imports from it. Port logic changes into model-core.js.
- PropFinder API (`lib/nhl-data/propfinder-api.js`): with `PROPFINDER_EMAIL` / `PROPFINDER_PASSWORD`
  in the server env, `dailyRefresh` pulls the slate from api.propfinder.app each morning (and the
  hourly lineup reads pull when the slate's files are still missing): skater and team tables into
  `data/propfinder/*` and the season + L5 matchup workbooks through `ingestMatchupFile`, in the
  exports' exact layouts, then the auto run. Admin button and `POST /api/nhl/data/propfinder/pull`.
  The pull also reads the injury report live (`fetchInjuryReport`, `/NHL/injury-report` since 2026-12-22, parsed by
  `lib/picks/injuries.js`, stored at `data/propfinder/injuries.json`, `injuries` in the pull meta): the
  slate's skaters carry `injury` / `injuryDetail` (the rink chip's title) and `depthChartLines` leaves
  the players out off the fallback lineup; the beat writers' and NHL.com lineups are untouched, and
  nothing in the model's math reads it.
  Keep producing the CSV/workbook shapes the parsers already read; never adapt the parsers to the API.
  The season workbook's numbers are this season's, not a blend (Vincent's call, 2026-10-27; the predictor study's
  shrinkage, `docs/shots-goals-predictors.md` sections 3 and 9, stays there and in no number): each skater's "Season"
  row is this season's regular-season games alone from his fifth (`blendedSeasonRates`, the name kept; last season's
  regular season stands in until then when it has 10+ games, GP this season's count), and
  each "Defense (Season)" block is the team's season to date as PropFinder publishes it (`defenseBlocks`; Vincent's
  call, 2026-10-27: the blend into last season's figure at n / (n + 15) and n / (n + 40) is gone, last season's row
  stands in only for a team with no game yet; no L10 window any more). GP is this season's count. The L5 workbook and the stored CSV-shaped tables stay PropFinder's own numbers; a
  manually uploaded PropFinder export is stored as exported.
- PropFinder CSV exports (skater per-game rates for the season or last N games, team stats for and
  against with ranks, opponent stats per position tagged by a `-lw/-c/-rw/-d` file-name suffix) are imported by
  `lib/nhl-data/propfinder.js` into `data/propfinder/*` (one snapshot per season; the
  bundled `lib/nhl-data/seed/propfinder-<year>.js` is the fallback, regenerated with
  `node tools/propfinder-seed.mjs <season> <csv…>`). They are descriptive views, not model
  inputs; the slate's defense edges fall back to the per-position opponent tables while a
  team has fewer than 10 stored games at a venue this season.
- **Aim in the shots read** (`SHOTS_AIM` / `aimTerm` in `picks-pure.js`; Vincent, 2026-12-06: "a player that had a great
  matchup but was not able to aim right is still a good read", then "just incorporate it in the current site"): the study's
  λ is multiplied by (his shots on goal / his unblocked attempts, over the league's 0.655) ^ −0.40, the ratio held to
  0.70 .. 1.35 (×1.15 .. ×0.89); `blendRates` carries `iff` for it; a rate without attempts reads as before. A skater's
  on-net share goes back to the league's: regulars under 60% ran 1.08× the read this season and 1.08× their average over
  2025-26, 74%+ 0.97× / 0.86×. Every board that calls `project` moves with it (Best bets, Soft spots, the rink's SOG, the
  scorecard's `studyRead`); the goals read does not. `docs/audits/2026-12-06-nhl-shots-outperformers.md`,
  `__tests__/nhl-shots-aim.test.js`. Not built: a "beats the board" list — the five a night it picked ran 1.30× on three
  weeks of 2026-27 and 1.01× on 2025-26.
- Dated PropFinder opponent tables (`PF_OPPONENTS_DAY` in `propfinder.js`, written by `pullPropfinder` and a CSV ingest beside
  the live file: `data/propfinder/history/<date>/opponents-<pos>-l10-<year>.json`, every position and window; since
  2026-12-06): the rolling tables are overwritten each pull, so the table a slate was read off was gone the next day.
  Nothing on the site reads the copies; a study of the last-10 flag does. Before that date there is none: say so, do not
  rebuild one (`docs/audits/2026-12-06-nhl-shots-outperformers.md`: no skater beats the board beyond chance, a top-three
  spot is worth ~5% over the board, the board is too spread at 3.0+).
- Store read route (`/api/nhl/data/store`, admin session or the sync token, read-only; Vincent, 2026-12-06, after three
  matchup answers given off box-score reconstructions instead of the site's PropFinder tables: "do whatever it takes to get
  you access to all data we stored on our website"): `?list=<folder>` names what is under a folder, `?path=<file>` returns
  one stored file (a `.json` parsed, anything else as bytes); `data/config/` (the sync token's hash) is never served, a
  climbing path is refused (`checkKey`). The same day `authorize` began taking the sync token on **every GET** (the pages'
  reads: picks, defense, slate, reads, shuffle, player …); a write still needs `allowToken`. **A study starts from these,
  never from a rebuilt table.** Test: `__tests__/nhl-store-route.test.js`.
- Study export (`/api/nhl/data/study-export`, admin session or the sync token since 2026-12-06, read-only, `?from=&to=`; Vincent, 2026-11-24: "do the
  study for this season since you have pre game PropFinder data"): one JSON download of every stored slate's pre-game
  PropFinder reads, `lib/nhl-data/study-export.js` — the defense table by position (All / C / LW / RW / D, per-game
  G / A / SOG / iCF / iFF / iSCF and ranks, the block's window label) and every skater with PropFinder's position label
  and his season / L5 rates, read back from `data/slates/<date>/season.xlsx` and `l5.xlsx` (`parseMatchupWorkbook`, by
  header name), plus the book's prices (`data/propfinder/skater-props/<date>.json`). The L10 table is one file per season
  (overwritten each pull), so it is not in the export; the study rebuilds it from the box scores with PropFinder's labels
  (it matched the Defense tab within 0.1 on NJD vs D, 2026-11-23). Test: `__tests__/nhl-study-export.test.js`.
- Player card (`components/nhl/PlayerCard.jsx`, data from `/api/nhl/data/player`): laid out as
  PropFinder's player view — top bar (headshot, position badge, shot form, graph average, average
  TOI; the badge is the night's lineup slot, "LW1 tonight", read from the position snapshot for the
  panel's slate date (`slotOnSnapshot` → `tonight` in the payload; the panel's date rides on every open()
  through `SlateDateContext`), the roster position noted when it differs; **the slot the opener passed wins when it carries a
  line** — the rink chip's, the slate's skater — and the snapshot read stands in for an opener that knows no slot: Vincent,
  2026-10-31, the rink had Chinakhov at LW2 and the card said "RW tonight" (the snapshot held him twice, the preview's
  "Egor" without an id and the roster's "Yegor" without a line, and the id lookup landed on the roster's); `mergeLineup`
  in `positions.js` now keys every lineup entry by the roster's spelling (`rosterKeyOf`: the exact key, else the one
  rostered player with the last name and a first name that starts alike, Yegor / Egor read as one, `sameName`), so the
  box score, the last-lineup fill and the card find him, and `slotOnSnapshot` prefers the entry placed in the lineup; a
  player a real lineup leaves out reads "RW · not in the lineup"), market tabs carrying the hit rate for the pressed split, the Over + line block, the
  per-game bar graph (green over / red under, iCF outline with "Total shots", the average pill),
  the split tiles ('25-'26, H2H, Home/Away, L5, L10, L20; press one to draw its games; every split's graph prints under
  each bar the position and line he played that night, "C2", on every bar however narrow, `showSlot` / `slotOf` in
  `card-parts.jsx`, Vincent 2026-12-16: "When we see the h2h per player can we also display the position he played during
  those games?", then "show the positions under the graph for the others L10, L10 etc as well"), the splits
  table, and on the right the opponent's "Defense Allowed" panel (`DefenseAllowed` in
  `components/nhl/pf-ui.jsx`: Year / Range / Position dropdowns, per game ↔ total, rank-tinted
  cells, the by-position rows) fed by `defense` in the player payload (`propfinderDefenseTabs`), and under it the
  team page's game log for that opponent (`TeamGameLog` with `compact`, the same `/api/nhl/data/defense/log`):
  every stored skater-game at the player's position against the team, opened at tonight's venue, the shots / goals
  column and line following the card's market tab, the player's own games against them tinted, and the skaters who
  shoot and score like him washed violet (`--like-*` tokens; `?like=<id>` on the log route → `shootingProfiles` /
  `similarProfile` in `lib/nhl-data/profile.js`: this season blended with last at the study's weights, within 15% of
  his shots and 30% of his goals per game, 10+ games behind the read). Its last columns are his shots in each regulation
  period, P1 · P2 · P3 (`sp1` … `sp3` of the stored rows; Vincent, 2026-12-21: "instead of showing the iscf and icf, show
  shots per period"); an overtime shot is in Shots alone, a game stored without them shows —. The team page's log keeps iCF / iSCF.
  The PropFinder-style table pieces (`PfTable`, `SortTh`, `PosBadge`, `Tag`, `UnderlineTabs`,
  `Sel`) live in `pf-ui.jsx` and dress the slate's skater table and League's PropFinder skaters.
- **The card's Home / Away are this season's; PropFinder's rows say where they stop** (Vincent, 2026-12-25, of Holmstrom's card: "Why
  is there a difference between our data and propfinder's data??"): the Home and Away rows, the Home / Away tile and its graph
  crossed into last season (60 and 56 games in a 37-game season) and now read the season of his last game (`playerProfile`); the
  last 5 / 10 / 20 and the opponent split still cross it. PropFinder is pulled the morning of a slate and not on a day without
  games, so its rows ran one game behind over the break (36 games to our 37; without 12-22 games, minutes, goals, assists, shots, iCF and iFF matched; iSCF 1.92 to its 1.75 and iHDCF 0.78 to 0.72 are its own chance counts): while one is
  uncounted they read "before the 12/22 game vs BOS" in place of "as of" (`propfinderBehind` in `profile.js`). No model number reads either.
- **A recent iCF spike, checked and left out** (Vincent, 2026-12-25: "whether a recent spike (l5) in icf for a player has an impact on
  future games"; 14,017 skater-games of 2026-27, Oct 20 – Dec 22, ten games in, `studyRead` replayed each morning without the
  shots lane or PP1). Last five at 1.5+ iCF over his games before (1,130): iCF 3.24 -> 5.31 -> 3.93 the next game, shots 1.55 -> 2.54 ->
  1.92, a third of the spike kept, about as much over the next five and a quarter over games six to ten. The shots read already
  says 1.83 and 3+ 28.0% against 29.7% landed; a last-five factor on it gained 0.04 per 1,000 at best at 3+ (worse on the first half,
  better on the second), nothing on goals. Defensemen with one ran over the read (361: 1.85 against 1.59) mostly in the second
  half (2.07 / 1.65; first half 1.59 / 1.51): watch, not fitted.
- **Every dressed skater has a read** (Vincent, 2026-12-27: "I'm asking you to increase the accuracy"): 641 of 13,860 skater-games
  since Nov 1 had none though the skater had five games. `computePicks` kept only the run's skaters, and the run lost those PropFinder
  spells otherwise (Joshua Norris, Thomas Novak, Max Shabanov) or lacks. With both board weights at 1 the run is in no shots or goals
  number, so a lineup skater without a run row takes the study's read, unless the injury report has him Out / IR. Replayed on 614 of them:
  3+ 92 landed, 89 expected; goals 72 / 73. The Model tab and the scorecard still hold the run's skaters only. A one-sided dash
  beside a spaced one splits ("B. Tkachuk- Barkov - Reinhart" read as one man, `splitNames`).
- **Tested the same day and left out** (Nov 1 - Dec 26, walked forward): the book's price blended into the board (goals -0.10 per 1,000,
  shots -0.22; the last blend put 0.03 and 0.11 on the price); 32 stored stats together over the read (3+ 467.2 -> 469.8, goals 407.5 ->
  408.9, both worse); forwards' shots over attempts on top of the aim term (3+ gain 0.55, 95% -0.23 to 1.36); a wider 4+ / 5+ tail for
  first-pair defensemen (4+ gain 0.36, -0.43 to 1.29; the morning flag on them is real in December, not in November): recheck.
- **A skater on the rink but off the run prints the board's read** (Vincent, 2026-12-27: "Brady was listed correctly on the rink, our
  model didn't flag him"): `slateWithBoardReads` threw the read away when he had no run row, so his chip fell back to the matchup read
  and he could not be a play (Brady Tkachuk, 2026-12-26, off the runs from 5:51 PM ET; five skaters on 2026-12-27). `withBoardModel` now
  builds his figures from the read (`run` null; `sidePlays` reads his missing gate as open).
- **Matchup reads tested again and left out** (2026-12-27, on top of the shipped read, 17,884 skater-games Oct 10 - Dec 26, each half
  fitted on the other and walked forward by week): head to head (this season, both seasons, 3+ in every meeting), the opponent's shots and
  goals over the read by team, position, slot, line and shooter volume (L5 / L10 / season), at the venue, its top-four D missing, its
  back-to-back. Best z 0.65. The read without its opponent terms was 0.93x / 1.07x at the toughest / softest fifth, 1.02x / 1.00x with them.
- **PropFinder's stored tables tested and left out** (Vincent, 2026-12-27: "Look closer at the propfinder's data"; this season, on the
  shipped read). His rule (opponent 2+ goals a game to the position over its last 5, the skater 3+ goals in his last 5): 13 of 37
  forwards scored, 35% against 33% said; without the streak 57 of 218, 26% against 23% (30% to Nov 14, 23% after). PropFinder's own L5
  table is kept from 2026-12-07; before it, rebuilt from the box scores (r .94). 4,141 pairs of its columns mined on Oct 10 - Nov 14: the
  best 200 landed x0.995 of the read on 3+ shots and x1.03 on goals after it. Attempts over shots (b 0.22) with a defenseman's recent share of
  team attempts gained 9.2 walked forward (z 2.5) but cost the top 20 a night (3+ 54.8% -> 53.6%): not shipped.
- **Four weeks of shots calls** (Nov 29 - Dec 26, 6,160 graded): 315 at 50%+ for 3+, 57.7% said, 58.1% landed; 21 took none (17.9
  expected), 15 of them on 2 to 5 attempts. A skater's miss over the first two weeks says nothing about the next two (r 0.02).
- **The last-15 matchup for defensemen** (Vincent, 2026-12-28: "Look at the l5, l10 and l15 matchup for each of them and you will see why they scored/ had shots ... our
  model is way too conservative"): `D_RECENT`, `dRecentMatchup`; `dSog15` from `shotsAllowed`. The shots an opponent gave up to defensemen over its last 15, over the league's, at ^0.2 on the
  finished read. Replayed with the site's code, Nov 6 - Dec 26: +2.40 / +2.15 (NB loss, the halves; z 2.1); D raised 3%+ read 1.36 -> 1.43, took 1.54 (493); cut 3%+ 1.23 -> 1.17,
  took 1.15 (504); top 3 D a night for 3+ 52.2% -> 55.8%, top 5 overall 64.3% -> 63.0%, top 10 60.4% both. St. Louis (D took 1.34x the read) is most of it; without it the slope is +0.18 (z 1.7).
  A flat raise for D against a team top 8 in L5, L10 and L15 (1.11x, 1.04x without St. Louis) was left for that. **What did not show**: forwards' shots on any window (slopes -0.03 to +0.01);
  goals on any window (L5 0.00, L10 -0.08, L15 -0.08 over the read, which has the matchup). Soft on goals in all three and a line 1-2 forward 1.08x (613, se 0.07), or 4+ goals in his
  last ten 1.09x (286, se 0.10): the right way in both halves, inside the noise, a raise gained z 0.6-0.8; check again with more games.
  The read is not too narrow overall: spread slope shots +0.016 (z 0.9), goals +0.003 (z 0.1); 2+ goals said 1.9%, 1.8% did.
- **The panel's goalie is the rink's** (2026-12-28: the Sharks panel read Askarov .888 while the rink had Nedeljkovic expected): `side.goalie`, behind the
  profile's Goaltending line and the saves rows, is `starterTonight` (`goalie-alert.js`), RotoWire's named goalie first and `likelyStarter` without one.
- **Penalties go both ways** (Vincent, 2026-12-28: "it goes both ways.. so home penalties also"): 766 team-games from Nov 1. The opponent's rate of giving at tonight's venue
  plus the team's rate of drawing at its own correlates 0.15 with the power plays it gets (giving alone 0.08, drawing alone 0.14, our forecast 0.14); both at 3.2+ got 3.37 with
  the opponent at home and 3.07 on the road, both under 2.8 got 2.42 and 2.45. The forecast already reads both teams; the venue adds nothing sure, so it is unchanged.
- **On the power play** (Vincent, 2026-12-27: "No just increased the expected time of a player and if he is on a pp, then his % of getting shots is
  higher. It's a simple as that"): two changes, both on RotoWire's posted units, nothing until both of a team's are up (`ppUnitOf`). (1) `PP_UNIT_SHOTS`, last in
  `project` (after `D_SHOOTER`'s floor): on either unit x1.01, off both x0.96, shots only (11,652 graded skater-games, Nov 8 - Dec 26: forwards on PP1 took 1.016x the read, off both 0.957x,
  D off both 0.959x, the off-unit cut in both halves). (2) `splitSpecialTeams` hands the forecast's extra power-play shots and goals out by the unit (`PP_UNIT_WEIGHTS`), not the line.
  Together +3.75 / +1.93 (NB loss, the halves; z 1.8); top 5 a night for 3+ 63.2% -> 63.6%, top 10 60.2% -> 59.8%. **Bigger does not hold**: his own power-play shots x the
  forecast (z -1.0, doubled -1.7), a refit unit factor walked forward (z -2.0), expected minutes on top of the read's own minutes terms (^0.25 z 0.0, ^0.5 z -0.7). Minutes were already in: his season's against his line's
  and his last five's against his season's. The run stamps `pregamePPUnit` so the scorecard replays it.
- **Power plays tonight, checked on this season** (Vincent, 2026-12-27: "We should be able to tell how many power plays a certain team can get based
  on the avg ... given / instigated"): 902 team-games from each team's 11th, Oct 19 - Dec 26, power plays off the NHL's right-rail page (not stored by the site).
  `specialTeamsRead`'s forecast sorts games the right way (lowest fifth said 2.82, got 2.48; highest 3.34, 3.07) but weakly: r 0.16, off by 1.2 a game,
  as is the league average (1.15); it runs a little high (the league is at 2.96). **The two referees' own games add as much again** (their games' total power plays over the league's, shrunk by 20):
  r 0.16 -> 0.22, z 3.1, both halves. A power-play shooter (0.45+ PP shots a game) took 1.30x his read in games with 6+ power plays and 0.89x with 0-1, but
  neither forecast picks his nights (z 0.0). Dec 26: FLA had 12 at TBL (said 3.0), and 6 of Brady Tkachuk's 7 shots came on them.
  The refs are on the right-rail page on the day; empty the evening before. Not built.
- **Who to pick tonight** (Vincent, 2026-12-27: "How do I know who to pick now? Our website is not telling me shit"; "you are looking at price
  where I ask you look at matchup and form"): the first thing on Best bets (`TonightPicks` in `PicksPanel.jsx`, `tonight` on the picks payload from
  `lib/nhl-data/tonight-picks-pure.js`): the slate's five likeliest to score and five likeliest for 3+ shots, each with his last ten, the opponent's
  last-ten rank at his position (chances allowed for goals, shots for shots, from the stored box scores) and his own games against opponents within
  four places of it. No price, no odds, no flags. **The order is the board's chance alone, on purpose**: over 64 nights (Oct 19 - Dec 26) keeping only
  names in form (5+ of 10) landed 62.0% for 3+ against 64.4% for as many off the top of the board, and form + matchup on goals 41.9% against 45.1%;
  both are already in the number. Tests: `nhl-tonight-picks.test.jsx`.
- **Strong, Lean, Ceiling** (Vincent, 2026-12-28: "should we use strong/lean/ceiling instead", after a day of scores out of ten that never went live):
  `callOf` in `lib/nhl-data/tonight-call.js`, a word off the board's chance with the % under it, in "Who to pick tonight" (3+ / 4+ / 5+ and a goal; 4+ and
  "Similar" hidden on phones, "Last 10" too once final; after the games only the 3+ / goal cell and a Ceiling are graded) and on the player card's Tonight strip. Strong / Lean: 3+ shots at 64% / 57%, a goal at 48% / 38%; Ceiling: 5+ shots at 29%, a tag of its
  own beside either; nobody else gets a word. Display only: the order and the picks do not move. Backtest Nov 6 - Dec 26, 12,157 skater-games: Strong 3+ 82 of 117 (both halves
  70%), Lean 3+ 118 of 202, Strong goal 22 of 35, Lean goal 127 of 295, Ceiling 21 of 61. Partly the games the read was tuned on, so expect a little less. Against the stored prices
  (Dec 2 - 26, the only nights with the ladders): Strong 3+ hit 74% where the price needed 73%; Strong or Lean goal 47% against 45% (131 picks); 4+ at 41%+ hit 31% against 53%, so 4+ has no word.
  The card's green shots tile is a Strong 3+ only, never a Lean (`shotPickKey`; Vincent, 2026-12-28: "Lean should not be marked green"). Tests: `nhl-tonight-picks.test.jsx`, `nhl-card-shot-pick.test.jsx`.
- **Similar defense on the player card** (Vincent, 2026-12-28: "add a checkbox with 'similar defense' on the player's cards so that I know how
  players performed against similar defenses this season"): `similarDefense` (`lib/nhl-data/similar-defense.js`, `similar` on the player payload). Ticked, the graph, the
  average, the split tiles, the tab percentages and the splits table read those games alone (`overSimilar`), opened on the season tile. Similar = this season's games before the date against a team
  that ranked, on that night over its last ten, among the nine ranks nearest to tonight's opponent (`similarBand`: four either side, moved inward at the ends) in what it allowed the
  position he played: shots allowed on the Shots tab, scoring chances on Goals, Points and Assists; no box on blocks and hits. The same games as "Similar" in Who to pick tonight
  (`similarGames`), whose band was cut short at the ends until then (31st read 27 to 32 only). A team's first seven games have no rank, so October is thin. Tests: `nhl-similar-defense.test.jsx`.
- **Back-to-back on the player card** (Vincent, 2027-01-01: "Add the b2b check box on the player's card to show how the player performed on b2bs"; "Abbreviate it to b2b", so the box reads B2B): `backToBack`
  (`lib/nhl-data/back-to-back.js`, `b2b` on the player payload): this season's games before the date that his team played the night after another game (the team's nights off the
  stored rows, so one he sat out counts). On every tab, same behaviour as "Similar defense"; a line under the boxes gives his average on those nights beside his other games. Both boxes
  ticked: the games that were both (`similar.shots.b2b` / `similar.goals.b2b`). Display only. Tests: `nhl-back-to-back.test.jsx`.
  **Only on a back-to-back** (Vincent, 2027-01-02: "B2b boxes should only be visible on the player's card if they are indeed on a b2b"): the
  payload's `b2b` is null, and the box gone, unless his team plays on the card's date and played the night before (`playedNightBefore`).
- **Every data point of his method on top of the read** (Vincent, 2026-12-28: "based on my methodology, can we find ways to increase the accuracy"):
  64 points, 11,652 skater-games, Nov 8 - Dec 26: the opponent's shots, attempts, unblocked, chances, high-danger and goals to the position (L5 / L10 / L15) and to the exact
  slot (L10 / L15 / season), at that rink, similar players, head to head, his form and ice time, his 3+ rate, linemates, the starter's save %, team form, power plays both ways, first unit.
  One by one none clears what 64 tries give by luck (best other-half gain +2.6 on shots, z 1.1; +3.3 on goals, z 1.3). Fitted together week by week they make the read worse:
  all 64 -66.7 on shots and -14.9 on goals; his steps alone -9.7 and -6.8. **Nothing shipped.** The top 3-5 a night moved a few points either way (his steps: shots top 5 60.0 -> 63.9%,
  top 20 52.4 -> 51.5%), the size of noise at 5 a night. Nearest to a lead: a goal-scorer whose linemates set up more, facing a weaker starter, with more high-danger tries (top 3 46.3 -> 52.8%, top 10 40.8 -> 38.6%).
- **What "this team allows a lot of shots" is worth** (Vincent, 2026-12-28). Box scores, 13,676 skater-games from Oct 26, teams ranked on the season to date: the 8 that allow the most
  (30.0 a game), the middle 16 (27.4), the 8 that allow the fewest (24.7). Shots against his own average: x1.08 / x1.00 / x0.94. A skater averaging 2.5+: 3+ shots 54.9 / 50.8 / 49.4%,
  a goal 37.5 / 31.5 / 30.2%. A forward at 2+: 47.2 / 43.9 / 39.4%. By position or over the last 15 the gap is no wider. Already in the read: no team window (L5 / L10 / L15 / season) adds to it (z under 0.5 on shots).
- **Which window: L5 or L10** (Vincent, 2026-12-27: "Is last 5 really what we should be looking at or maybe l10?"). 7,786 skater-games, Nov 12 -
  Dec 26, skater and opponent cell 20+ games in. Longer is better for both. A skater's own average alone, sorting who gets 3+ shots (AUC, late half): L5 0.694,
  L10 0.713, L15 0.723, L20 0.729, season 0.733, our read 0.742; who scores, on goals: 0.598 / 0.630 / 0.640 / 0.651 / 0.665, our read 0.690
  (same order in the early half). Attempts beat shots up to L15. What the opponent allows the position, on the shots read without matchup (attempts, walk-forward gain): L5 +4.3,
  L10 +8.3, L15 +12.0, L20 +12.7, season +13.5; no window of goals allowed helps the goals read. No window added to the shipped read holds.
- **Why Dec 26 was missed, and ice time** (Vincent, 2026-12-27: "Analyze WHY we missed players by looking at pregame data"; "if it is ice time,
  we should be able to predict it"). Leak-free replay, 14,253 skater-games, walked forward by week. Knowing each skater's *actual* minutes takes the
  top 8 a night for 3+ shots only from 61.6% to 63%; a minutes forecast (last game, L3, L5, season, line) misses a forward by 1.7 minutes
  and adds nothing to the shots read. What moved on the night was attempts a minute (Meier 0.36 -> 0.06, Verhaeghe 0.28 -> 0.53). L5 attempts,
  L3 attempts, L5 shots, L5 chances, attempts a shot: none improves the read (best z 1.0). Goals: L5 goals, chances, high danger, form x matchup,
  more matchup weight: none (best z 0.7); taking the matchup out worsens both (goals z -3.0, shots z -3.5).
  **Watch**: defensemen with L5 attempts 1.25x+ their season and 4+ a game shot 1.17x the read from Nov 23 to 29, 0.98x the next week, then 1.32x / 1.35x / 1.25x
  in the three weeks from Dec 7, but under it before Nov 23; walk-forward +0.7 only, so not shipped. PropFinder's Zone Matchups and Volume Trends
  are stored and not read by the board; the zone page had Tkachuk 1.5, Perfetti 0, Stamkos 14 of 100 and Eriksson Ek 79, Meier 64 that night.
- **The card's shots pick** (Vincent, 2026-12-12: "mark the one in green that is the most likely for shots … as a pick
  to take? Above 60%? What do we see, lands the most?"; `shotPickKey` in `player-odds.js`, at 60% until 2026-12-28, a Strong 3+ (64%) since,
  `.nhlx-pc-odd.is-pick`): the highest shots height whose chance is 60%+ is washed green, none below. Graded on the
  board's reads Oct 10 – Dec 11 (`/api/nhl/data/reads?date=` per date against the stored rows, 14,278 skater-nights; a
  past date is read with today's calibration, so slightly kind): the printed chance lands as stated (3+ at 40-50% hit
  44%, 50-60% 54%, 60-70% 61%, 70%+ 74%; 4+ at 50-60% 55%); the highest-height rule landed 57% at a 50% floor (848),
  61% at 55% (548), 63% at 60% (356, 68% to 11-14 then 55%), 74% at 70% (53); 4+ almost never reaches 60%;
  `__tests__/nhl-card-shot-pick.test.jsx`.
- **The card's Tonight strip** (Vincent, 2026-12-07: "I need to see the % and the odds for 1 goal, 2 goals, 3 shots, 4
  shots, 5 shots"; `TonightOdds` in `PlayerCard.jsx`, `playerOdds` / `readFor` in `lib/nhl-data/player-odds.js`, `odds` in
  the player payload): five cells under the market tabs, 1+ G / 2+ G / 3+ / 4+ / 5+ SOG, each the chance Best bets prints
  for him on the card's date (the board's read, `boardReadsOf(buildPicks(date, { withSkaters: true }))`, found by his NHL
  id, else the model's key: the slate has paid for the board) over the book's price on the same line from the stored
  pull (`skaterPropFor` on `data/propfinder/skater-props/<date>.json`: the goal ladder at 0.5 / 1.5, the shots ladder at
  2.5 / 3.5 / 4.5; FanDuel's price when FanDuel prices the line, else the best book's, the book on the hover). Between
  them "min", the least price the chance is worth taking at (`fair`, `fairOdds`: 39% → +156; Vincent, same day: "I need to
  know the minimum odds that 39% represents"); the book's price is no longer printed (Vincent, same day: "Remove the book price bc I will see the book
  price myself"; `odds` / `book` / `edge` still ride in the payload); a cell opens its market tab at its line; "—"
  for a side that is missing, no strip when he has neither (no game that date). `__tests__/nhl-player-card.test.jsx`.
- **No chips over the card's graph** (Vincent, 2026-12-21: "Remove this"): the Home / Away @ opponent, GP and Hit chips are
  off the skater card; the Total shots box stays, on the Shots tab. The split tiles under the graph carry the hit rates.
- **The card's P1 · P2 · P3 boxes** (Vincent, 2026-12-22: "I want checkboxes to show the shots in period 1,2,3"; Shots tab,
  beside Total shots): with one ticked the graph, its line (its own menu, 0.5 to 3.5, opening at 0.5), the average and the
  split tiles read his shots in that period, several ticked added up (`lib/nhl-data/period-shots-pure.js`; `sp1` … `sp3` on the
  payload's games, `periodHits` its tiles). Overtime is in none; a game stored without periods is left out. Total shots
  (the whole game's attempts) and a Tonight cell untick them. The hover of a bar names the three periods.
- **The card's Exp TOI** (Vincent, 2026-12-07: "next to the avg toi, we should have an expected toi for that game … based
  on expected powerplays and his line"; `lib/nhl-data/expected-toi.js`, `expToi` in the player payload, the fifth stat of
  the top bar, `.nhlx-pc-top.is-five`). Refitted 2026-12-21 ("It's barely different from avg toi";
  `docs/audits/2026-12-21-nhl-exp-toi.md`): his games this season with the recent ones weighing more, his minutes on
  tonight's line, the line against his last 5 (`move`), his power-play unit against his last 5 games' (`pastUnits` off the
  stored RotoWire reads; about a minute from no unit to the first), the minutes tonight's lineup leaves open in his group
  (`openMinutes`: 180 for the forwards, 120 for the defense, less what the dressed eighteen average; the snapshot lists the
  goalies too, left out), and for a first-unit skater 0.39 net minutes (`PP1_NET_MIN_PER_PP`) × the power plays his team
  should get over its usual. Every line's figure is in the payload, the card picking tonight's slot (`expectedToiAt` in
  `expected-toi-pure.js`; "—" without a line or when the lineup leaves him out); under five games the line's mean fills in.
  The hover spells the parts (`expectedToiText`). Display only: no gate or λ reads it, the model keeps
  `projectedToiFromLineup`. `__tests__/nhl-player-card.test.jsx`.
- **The B2B badge** (Vincent, 2026-11-23: "Can we add a b2b badge next to the team name for nhl?"): each slate side carries
  `b2b` (`playedLastNight` in `goalies-pure.js`: the goalie book's last game is the day before the date, the same read
  `likelyStarter` makes); `B2bBadge` in `flags.jsx` draws an amber "B2B" beside the team in the Matchups game head and the
  rink head, the hover saying what it is worth (its skaters about −2.6%, `SHOTS_FIT.b2b`; on the road the skaters facing it
  about +3.7%, at home nothing steady: `docs/audits/2026-11-23-nhl-tired-defense.md`; the backup often starts). Colour
  only: the model's numbers are as before. `__tests__/nhl-b2b-badge.test.js`.
- **Back-to-backs and road trips, checked; no colour on a team's name** (2027-01-02; red / green / amber names were live for a few hours,
  then Vincent: "remove all the coloring. It barely has an impact. Unless certain teams or specific players perform significantly
  worst"; none do). 641 games of 2026-27 to Dec 30 and, as a check, 1,312 of 2025-26, both teams' strength and venue fitted out.
  The 2nd night of a back-to-back: goals -14% / -7%, shots allowed +5% / +3% (about one a game), goals allowed +9% / +3%. **By team**: the
  spread over the 32 is what luck gives (chi-square p .14 to .99 on shots and goals, for and against, either season), and a team's one
  season says little of its next (r -0.08 .. 0.31); lowest on goals UTA (0.61 of expected over 16), NYR (0.66 over 17). **By skater**
  (1.5+ shots a game, his own rested games): past 2 SD below on shots 1 of 183 (4 expected) and 3 of 267 (6 expected); of the 134 in both
  seasons none past 2.5 SD, r 0.13. Road trips: nothing through the 4th game; the 5th on gave up +6% shots in 2025-26 (89 games, z 2.5),
  +3% this season (28, z 0.7). A long flight in: +2.7% shots allowed per 1,000 km this season, +0.6% (z 0.8) in 2025-26: dropped.
- Team pages deep-link as `#teams/BUF` (`components/nhl/links.jsx`: `teamHref`, `teamFromHash`, `TeamLink`);
  every team logo / name on Matchups (game head, verdict heads, rink heads, PropFinder defense heads,
  skater-table heads) is a `TeamLink`, and picking a team on the Teams tab writes the hash.
- Team page game log (`components/nhl/TeamGameLog.jsx`, `/api/nhl/data/defense/log?team=XXX`,
  `gameLogAgainst` in `lib/nhl-data/defense.js`): PropFinder's "RW vs TOR" view — every stored
  skater-game against the team, newest first, with the skater's line slot (LW1 … RW4, D1 … D3),
  filtered by slot, venue (@ / vs), the team's result and season; a Shots / Goals toggle with a
  line colours that column green over, red under, and L5 / L10 badges give the over / under share.
- Scorecard (`lib/nhl-data/scorecard.js`, `/api/nhl/data/scorecard?from=&to=&rows=1`,
  `components/nhl/Scorecard.jsx` at the top of the History tab): every stored game is graded
  against the newest saved run created before its puck drop (`runForGame`; a run saved after the
  game never counts; the runs picked by their id's UTC day over the range, not the newest 400, which had lost the
  season's first weeks, 2026-11-30), players matched by `modelKey`. Per market (3+/4+/5+ SOG, 1+/2+ G, 1+/2+ PT):
  calls, the model's average probability, hit rate, Brier, calibration buckets, by gate / position /
  line slot, and the best-bet calls (`bestBetLabel`, now in `model-core.js`); the Model tab's Top 5
  boards replayed per slate; and the window predictors — own L5 / L10 / L15 / season from the stored
  rows (full window required) and PropFinder L5 / season as the run saw them (`shotsL5`, `shotsSeason`
  on the result rows) and the study's λ as it stood that morning (`studyRead`: the Best bets plain-rate
  read rebuilt leak-free from the stored rows before each date) with a half-and-half model + study blend, and the
  run's matchup goal λ (`modelOpp`, `goalOpportunityLambda` on the result rows, goals only; `lambdaGOpp` on the
  `?rows=1` export) —
  scored beside λ on the rows every covered predictor shares (MAE, bias, Poisson 3+ SOG / 1+ G Brier).
  Descriptive only; nothing feeds the model. The board's shots blend through the share the graded nights say predicts best (the bullet "The most
  accurate read, learned" under Automation; `NHL_PICKS_STUDY_WEIGHT` on Render overrides it, `blendProjection` in
  `picks-pure.js`). **The board's goals read the
  study's λ** since 2026-10-27 (`studyWeightGoals`: `NHL_PICKS_STUDY_WEIGHT_GOALS`, 1 unless set, 0 = the run's goal λ
  back; `blendProjection`'s fourth argument; the shuffle's head and note say so; since 2026-10-31 the share is the learned
  verdict's unless the env sets it): Vincent's call on the FLA @ WPG board
  after the day's input changes — the run's published goal λ is built from his points rate, so Connor on nine goals in
  eleven games read 28% and Reinhart fell from 28% to 21% on an unchanged goal rate as his assists dropped, while the
  study's λ reads his goal rate, chances and shots this season, home ice and the opponent's row at his position (the
  data study's section 16: his goal rate is the forecast). The scorecard's "board" replay still grades the run's rows. The same comparison runs
  offline on the `?rows=1` export with `tools/predictors/grade_blend.py`.
- MoneyPuck team metrics (`lib/nhl-data/moneypuck.js`, `data/moneypuck/*`) feed the team
  page, Matchups defense cards and League; credit MoneyPuck.com wherever shown.
- Theme: dark by default (`<html data-theme>`, toggle in the header, tokens in
  `globals.css`). `NhlModel.jsx` carries inline light colours, so it renders inside a
  `.nhlx-light` island; keep new UI on the tokens, never hard-coded tints.


- **The 1+ point calibration, an experiment behind a flag** (Vincent, 2026-12-05: "implement these three changes behind
  independent feature flags so we can compare them against the current model"; the audit's
  `deliverables/model-audit-2026-12-04/nhl/experiments/REPORT.md`, seven test slates — not in the repo):
  `lib/nhl-data/points-calibration.js` `calibrateP1p` = sigmoid(−0.117 + 0.53 × logit p), p held to [0.001, 0.999]
  before the logit (a 0, model-core's no-figure, stays 0). `applyP1pCalibration(rows, mode)` runs after
  `buildProjections` and before the run is saved, in `autorun.js` and the Model tab's `run()` in `NhlModel.jsx`, so
  `model-core.js`, λ points and every other market are untouched. The flag `NEXT_PUBLIC_NHL_P1P_CALIBRATION`
  (`lib/model-flags.js`, off | shadow | on, **shadow by default**): shadow keeps `p1p` the model's and adds `p1pBase`
  / `p1pCal` to each row; on publishes the calibrated `p1p` (`p1pBase` keeps the model's). 2+ points: the model caps
  it at 48% of its 1+, and the curve sits over 0.48 × p everywhere, so 2+ ≤ 1+ holds; a row that broke it would have
  its 2+ cut to the 1+ (`p2pBase`, counted). On moves every UI threshold read on `p1p` (the flame's 50% needs a 55.5%
  model figure; the Model tab's 0.42 / 0.46 / 0.52 / 0.6 / 0.62 bars), hence shadow first. **Graded** on the History
  tab's scorecard, "Experiment: 1+ point calibrated" (`p1pExperiment` in `lib/nhl-data/scorecard.js`, `P1pExperiment`
  in `components/nhl/Scorecard.jsx`): both figures on the same player-games (Brier, log loss, buckets, the flame graded
  on 1+ point), how often 2+ sits over the calibrated 1+, and the best-bet market each figure gives (`bestBetLabel`)
  where they differ. A run saved before the flag is graded through the same curve (it is fixed, so identical); the
  audit fitted it on last month's slates, so judge it from 2026-12-05 on. The CSV export carries `p1pModel` / `p1pCal`.
  `__tests__/model-experiments.test.js`.

## Porting model changes to and from the local app (moved from the Rules)

- Keep the model's math untouched when restyling; port logic changes from the local app into
  `components/nhl/model-core.js` (pipeline) and `NhlModel.jsx` (UI). The 1+ point calibration (2026-12-05) is a post-step
  outside `model-core.js` (`lib/nhl-data/points-calibration.js`, called by `autorun.js` and `NhlModel.jsx`'s `run()`):
  `App.jsx` does not have it; port it only if the flag goes to `on` for good. One change went the other
  way (2026-10-13, port it into `App.jsx`): the published shots odds `p3s` / `p4s` / `p5s` (and `p2s`)
  are the Poisson tails of the row's `lambdaS`; the shot ladder's figures ride along as
  `ladderP3s` / `ladderP4s` / `ladderP5s` and still set the attack score and shot tiers. The same
  on 2026-10-20 for the goals (port it too): `p1g` / `p2g` / `p3g` are the Poisson tails of `lambdaG`,
  the goal ladder rides along as `ladderP1g` / `ladderP2g` / `ladderP3g` and still sets the attack
  score and the goal tier (`__tests__/nhl-model-odds.test.js` holds both)
  (`docs/shots-goals-predictors.md` section 12). And on 2026-10-27 (port it too): the home / away split's share of a
  skater's goal base (it used to replace his season goal rate outright, and so reached the published λ goals through
  the points step) and the historical-profile (position vs opponent) multipliers on the goal ladder are cut to a
  quarter — `VENUE_SPLIT_WEIGHT` and `H2H_WEIGHT` at the top of `model-core.js`, `venueMix`; 1 restores the model as
  it was, 0 turns the factor off; Vincent's call after the study's section 16 (`__tests__/nhl-model-weights.test.js`).
  And on 2026-11-07 (port it too): `projectedToiFromLineup` (the `effectiveToi` every minute gate reads) is the line's
  constant + 0.345 · his last 5 + 0.442 · his season (`TOI_FIT`), refitted on the posted lines, in place of max(last 5,
  the line's floor); its call passes `skater.toiL5` and `skater.toiSeason`; a skater with no minutes gets the line's mean
  (Vincent: "yes, refit on the stored lineups and swap it in"; `docs/audits/2026-11-07-nhl-toi.md`,
  `__tests__/nhl-model-toi.test.js`).
  And on 2026-11-12 (port it too): `cheatSheetMajorMultiplier`'s goals branch is a smooth ISCF/G term
  (`iscfGoalMultiplier`, ×exp(0.04 per SD of rank): about +7% at rank 1, -6.5% at rank 32, `ISCF_GOAL_PER_SD`) in place
  of the Goals/G steps (+18% / +9% / -12% and the soft / hard counts), the D ×0.88 kept; the Goals/G rank predicted
  nothing over a skater's rate and the old steps made 1+ goal less accurate (`docs/audits/2026-11-12-nhl-shots-environment.md`,
  Vincent: "replace it with the smooth ISCF term and port it"; `__tests__/nhl-model-goals-env.test.js`). It reaches the
  goal ladder (`ladderP1g` / `P2g`: the attack score and the goal tier), not the published goal odds, which are the
  Poisson tails of λ goals. And the same day (port it too, Vincent: "yes, do defenseGoalMultiplier too and port it"):
  λ's own opponent read, `defenseGoalMultiplier`, is the ISCF ratio alone (the opponent's ISCF/G to the position over the
  league's mean, clamped 0.82–1.22; no ISCF on the table → 1) in place of Goals 50% / ISCF 30% / Shots 20% (D 35 / 35 /
  30). It reaches λ goals through the points step (`pointDefenseMult`'s 0.45 × the tier's `defDamp`, so 0.2–0.45 of the
  ratio, where the study fitted 0.21–0.33) and so moves the points odds too; λ points keeps its assists (0.35) and
  shots (0.20) ratios. Replayed through that pass-through at every tier, the ISCF ratio beat a skater's rate alone and
  the old composite did not (same audit).
  And on 2026-11-13 (port it too, Vincent: "no just 2 and 3"): the line boost on λ shots (and 0.12 / 0.08 of it on λ
  goals / points) is `lineMoveMultiplier` − 1: the projected minutes at tonight's posted line over the same projection at
  his usual line (`usualLineFromToi`: the line whose `TOI_FIT.mean` is nearest his minutes, defensemen on their own),
  to the power `TOI_MOVE_EXP` 0.8, held to 0.88–1.14, 1 without a posted line — in place of +6% a line upward only on
  the forwards' minute cuts, which never lowered a demoted skater and left promoted defensemen unread (7,044 posted-line
  skater-games: up one line shot ×1.04, down one ×0.98, defensemen ×1.05 / ×0.95; worth little overall, −0.9 per 1,000
  with an interval across 0; `docs/audits/2026-11-13-nhl-formula-refit.md`, `__tests__/nhl-model-line-move.test.js`).
  And on 2026-11-27 (port it too, Vincent: "Add the ±0.5 iCF environment adjustment to the model"): the gates that compare
  a forward's season iCF with a threshold (the shot volume gate, the shot explosion engine, the 4+ / 5+ gate, the RW shot
  filter and the RW elite-volume cap) read `matchupIcf`: his iCF × the opponent's iCF allowed at his position over the
  league's mean, to the power `ICF_ENV_EXP` 0.73, the shift held to ±0.5 (`ICF_ENV_MAX_SHIFT`); defensemen at first kept their own
  iCF (later the same day they move too, below) and λ's `defMult` is unchanged (45,455 skater-games of 2025-26 and 2026-27:
  an even-money 3+ for a forward took 6.1 attempts a game against the toughest defenses and 5.1 against the softest;
  `docs/audits/2026-11-27-nhl-icf-thresholds.md`, `tools/predictors/icf_thresholds.py`, `__tests__/nhl-model-icf-env.test.js`).
  And the same day for goals (port it too, Vincent: "now do the same for goals with iSCF thresholds"): the goal gates
  that test a forward's own iSCF (`playerGoalFloorProfile`: level, caps, `premium1Open`, `defDamp`; `scorerTierInfo`;
  the finisher / shooter gate; the finisher goal model) read `matchupIscf`: his iSCF × the opponent's ISCF/G allowed at
  his position over the league's mean, to the power `ISCF_ENV_EXP` 0.74, the shift held to ±0.25 (`ISCF_ENV_MAX_SHIFT`),
  his last-5 iSCF by the same ratio (`goalGateSkaterOf`); defensemen, the goal-leak overrides (`positionGoalLeakOverride`,
  `buildDefenseRoleMarketBoost`, which already fire on the opponent's table) and `defenseGoalMultiplier` unchanged (forwards'
  goals follow the chances allowed at 0.78 and the goals allowed at 0.32; same audit, `tools/predictors/iscf_thresholds.py`).
  And the same day for points (port it too, Vincent: "now do the same for points with assists thresholds", then "go with
  option 1"): the points environment reads chances allowed, not assists allowed. `cheatSheetMajorMultiplier`'s points
  branch is `iscfPointMultiplier` (×exp(`ISCF_POINT_PER_SD` 0.069 per SD of the ISCF/G rank), about +12% at rank 1, −11% at
  32; defensemen 1) in place of the Assists/G steps (+16% / +8% / −12% and the soft / hard counts), and `pointDefenseMult`'s
  0.35 reads the iSCF ratio (`pointIscfRatio`) in place of the assists ratio. Held out on half the dates, the assists steps
  made points worse than no read (forwards −38.7 deviance, defensemen −23.7), the iSCF rank term saved 42.3 for forwards and
  nothing for defensemen; as a ratio on λ points iSCF allowed saved 68.5 against 30.3 for assists (same audit, "Points";
  `tools/predictors/points_thresholds.py`, `points_env_fit.py`; `__tests__/nhl-model-points-env.test.js`). There is no
  player-side assists gate to move: the model's only own-assists cuts are the style classifier (which also sets shots and
  goals) and the defensemen's capability score.
  And the same day for shots (port it too, Vincent: "yes soften the cut and port it to the local app"): λ shots'
  opponent read cuts for a tough defense at (1 − raw) × the skater's `defDamp` × `DEF_CUT_SHARE` 0.25 (`opponentShotMult`),
  the lift unchanged at (raw − 1) × `defDamp`; the cut went in at 0.94 to 1.03 of its size before, so a depth skater lost
  the whole cut and gained half the lift. Replayed on 5,843 graded skater-games with each shot tier's level fitted, the cut
  scored best near nothing, 0.25 about twice the gain of matching the lift's damping (`docs/audits/2026-11-27-nhl-team-shots.md`,
  `__tests__/nhl-model-def-cut.test.js`).
  And the same day (port it too, Vincent: "fix the tier bias first"): the published λ shots is `shotSpreadLambda`, 1.30 ·
  λ^0.611 (`SHOT_SPREAD_A` / `_B`), and p2s … p5s its Poisson tails; the shot ladder, the attack score and the tiers read
  the λ before it (`lambdaSRaw` on the row). The tier bias (elite landing 0.85 of λ, weak 1.41) was the spread: inside every
  tier low reads ran low and high reads high; held out the curve beat one factor per tier (+52 against +32 per 1,000
  skater-games). The board's calibration reads stored runs as the model makes them now (`lambdaSNow` in
  `lib/nhl-data/calibration.js`: the cut replayed before 11-27, the spread on every run without `lambdaSRaw`), so it is
  not applied twice (`docs/audits/2026-11-27-nhl-shot-spread.md`, `__tests__/nhl-model-shot-spread.test.js`). The lift against a soft defense was checked after it (Vincent: "yes fix the boost and port it") and **left as it is**: with the spread in, the full lift scored best held out and the lifted rows land at their λ in every tier; its "too strong" reading was the spread (same audit, last section).
  And the same day for defensemen (port it too, Vincent: "now do the same for defensemen"): `matchupIcf` moves them too, at
  their own exponent `ICF_ENV_EXP_D` 0.65 (their shots follow their attempts at 0.96 and the attempts allowed to defensemen
  at 0.63; held out by date the read saved 59.6 deviance, forwards 102.5), through the same gates as forwards plus their
  baseline's capability profile (`defensemanBaselineProbabilities` reads the gates' skater; its `icf ≥ 5.0` point bonus moves
  with it). Their goals and points get no shift: iSCF allowed saved −1.2 and +5.7 for them. The earlier note that their 3+
  barely moved was wrong: few defensemen reach 3+, so that grid was thin; by rank they shot ×1.066 to ×0.905 of their rate.
  Port group 13 revises group 8's `matchupIcf`; `applyGroup` counts an edit a later group revised as ported (`revisedText`).
  `node tools/port-model-core.mjs [App.jsx]` applies all thirteen ports on the Mac (the 2026-10-13 shots odds, the
  2026-10-20 goal odds, the 2026-10-27 weights, the 2026-11-07 minutes, the 2026-11-12 goals environment and
  `defenseGoalMultiplier`, the 2026-11-13 line move, the 2026-11-27 matchup iCF and iSCF, the points environment, the softer cut, the shot spread and the defensemen's iCF), each group all-or-nothing by exact-text anchors: a backup per writing run beside the
  file (`.bak-YYYY-MM-DD`, then `-2`, `-3`; never overwritten), a group already there reported as ported, a group with a
  differing anchor skipped and named (a group partly in names the edits not there), `--check` to look first (it exits 1
  when a group is missing an anchor, as the real run does); any other option stops with the usage and writes nothing. On 2026-10-27 App.jsx had neither odds port: the local app had published the ladder's odds since Oct 13.
  UI-only drift from App.jsx (2026-11-30, not ported, NhlModel.jsx / components/nhl/model-ui.js): the "Gate open only"
  label, the goalie save lines sorted on `edge` with a signed edge, `runSeq`, the All Ideas count, the defense card's dead
  Per Game / Total switch removed, the role chip red on `lineBoost < 0`, export names on the ET day, the 3G cell the board's.

## The run's power-play unit (`pregamePP1`)

- Every saved run carries who is on the first unit as known then (`lib/nhl-data/pregame-pp1.js`): the server's runs since
  2026-12-17, and since 2026-12-22 the ones a browser saves (`POST /api/nhl/runs` stamps them; before, one saved minutes
  before puck drop was the graded run and had none: 238 rows of 12-19 and 12-21, left as they are). It is the replay the
  scorecard and calibration read; the live board reads RotoWire's stored page itself and never missed it.

## PP boost, the watch tags (Vincent, 2026-12-22: "yes, build both tags")

- Sixty figures PropFinder's per-game logs carry and the model does not read (power-play minutes, expected goals, his
  line's on-ice xG, danger of the chances, linemates, the opponent's allowed chances and missing regulars, rest …) were
  tried over the board's read on 14,417 skater-games, no book price in any. No figure earned a change of λ; all sixty
  together scored worse held out. Two situations held on both halves and are **tagged, moving no number**, to be graded first.
- **Low xG was removed the day it went up** (Vincent, 2026-12-22: "Remove the tag", after O'Reilly wore it beside the goals flame):
  expected goals a game under 66% of the goals read; 1,387 games replayed, 338 goals expected, 296 scored. No badge, no stamp,
  no row in the History tab; the night's stored files may still carry `lowXg`, read by nothing. Do not bring it back unasked.
- **PP boost** (shots): 1.5+ power-play minutes a game, teammates with 20%+ of the unit's time over the last ten games out of
  tonight's lineup. Replayed: 225 games, 460 shots expected, 488 taken. A small sample, and the cutoffs were picked on it.
- `lib/nhl-data/tags-pure.js` (rules, words, report), `tags-store.js` (files). The logs are their own read
  (`ensureTagLogs`, in every lineup read of today's slate, again after five hours): the slate's pull asks `withOddsOnly`,
  which leaves out the injured, the very players PP boost needs. `data/propfinder/tag-logs/<date>.json`.
- `stampTags` stores every skater of a game with his tags and the board's read before puck drop
  (`data/tags/<date>.json`); a played game wears those, never a rebuilt one. The History tab's Watch tags table grades each
  tag beside the untagged (also in `data/scorecard/accuracy.json`, `tags`). Look again around 2027-01-12: move λ only if they held.
- **Line up / Line down and PP up / PP down** (Vincent, 2026-12-22: "tagging players that are upgraded/ downgraded from lines ... or whether
  [a] player has been added to the pp or removed from the pp"): `moveTags` in `tags-pure.js`, badges on both stats (`tagBadges`), stored and
  graded with the others, no λ moved. Line: tonight's posted line 0.75 or more off the average line of his last five games (last ten on the
  hover). Power play: tonight's RotoWire unit against the share of the team's power-play time he
  was on the ice for in his last five games (`ppOn` in the tag logs): PP up on the first unit from under 45%, PP down on the second from over
  50% or on neither from over 20%. His old posted units were the first rule and were no guide (PP up right 50 to 58%, a guess is 50%).
- **New linemates moves the goals number** (Vincent, 2026-12-22: "Implement the new linemates logic"): a forward whose two linemates tonight
  were on his line in a quarter or less of his last five games (posted lines of the stored games; `matesShare`, `linematesOf`, `lineBook`)
  reads x1.10 goals (`NEW_MATES`, `newMatesBump` in `picks-pure.js`, through `project({ mates })`), on top of `GOALS_PROMOTED`. No bump on a line
  that is not three known forwards. Shots and defensemen untouched. The scorecard's replay (`studyRead`) takes it too, off the run's lineup.
  Tag `newMates`, goals only (the rinks open on shots: switch to goals). 331 on 298.5 before the bump; learned week by week it gained nothing, so
  read its row in the History tab around 2027-01-12, and take the bump out if the tagged forwards score clearly under the number.
- What the numbers already carry: the shots read takes tonight's line in full; goals take a jump of two lines (`GOALS_PROMOTED`); a unit
  counts only for a first-unit defenseman's shots. **Tested as changes, none held** (`docs/audits/2026-12-22-nhl-line-moves.md`).

## The price-gap tracker (Vincent's brief, 2026-12-22)

`/nhl/price-gaps`: which book is out of line with the others on shots, anytime goal and saves, logged at the first price,
graded against the closing price and the result, and whether the patterns know anything the price does not. **It measures: no
model, pick, pill, calibration or page reads its flags or its fair prices**, and a "no" is an answer. The pages do read the book
prices of the same pull ("The pages' prices" below). Probe: `docs/audits/2026-12-22-nhl-price-gap-probe.md`.

- Files: `lib/nhl-data/price-gap-pure.js` (quotes, fair price, flags, the log, when to pull), `price-gap-grade.js` (close,
  results, verdicts, the patterns' test), `price-gap.js` (pull, store, page), `GET /api/nhl/data/price-gap?from=&to=`,
  `components/nhl/PriceGaps.jsx`. One gzipped log a night, `clv/nhl/<date>.json`; no raw payload is kept.
- **The pull** is `only=odds` on the refresh route (admin or token, never anonymous): `/NHL/odds` alone, three books a call,
  two writes a pull, the log and the pages' prices, back to back (a write drops every page's memo). `pullPropfinder` is never run from it and `PF_BOOKS` is untouched:
  `GAP_BOOKS` is its own list of 17, one name an operator (`isCopyBook` drops the repeats: Borgata and bwin are BetMGM,
  William Hill is Caesars …, or one operator would vote several times).
- **The pages' prices, all day** (Vincent, 2026-12-22, Broberg's 3+ at +308 on the site, +320 at FanDuel: "Refresh prices all day";
  `lib/nhl-data/live-prices.js`). The pages printed the prices of the last full pull (09:17, or one pressed by hand). The tracker's
  answer now also builds the skaters' and goalies' lines from the board's five books, with the full pull's own readers, at
  `data/propfinder/live-prices/<date>.json`; `withLivePrices` lays them over the pull's file in `computeSlate` and the player
  card, so the rinks' plays, Best bets, Goal value, Mispriced, Saves and the matchup profile follow. A full pull newer than the look
  wins; a line no book lists any more has no price; a game keeps its last look before the start. **The stored pull is untouched and
  the scorecard, the edge audit and `reliable` still grade on it**; no chance moves. The strips and the heads say when the prices were
  read; an open page shows them on its next load. "FAN" now reads "Fanatics" (it was taken for FanDuel). What stays: PropFinder
  runs up to about half an hour behind a book, and FanDuel's page shows its longer prices in steps of 5 (feed +233, +287, +357;
  page +235, +290, +360). FanDuel now sends 4+ prices on a few skaters (12 that day). `__tests__/nhl-live-prices.test.js`.
- **Fair price** (`fairOf`): the median no-vig chance of the *other* two-sided books on the same line, three at least; pick'em
  and stale books out; an exchange counts but is never flagged when no US bet can be placed there (`isNoBetBook`).
  `value = fair × decimal − 1`: 2–3% watch, 3–10% gap, over 10% check (kept apart, most often a mistake). `GAP_RULES` is frozen
  and versioned; a changed threshold is a new version with its own start date, never a refit. Exchange prices are before commission.
- Tonight's list has a market toggle (All, Shots, Goals, Saves, with counts) and a sort (Vincent, 2026-12-22): `gapsView` in
  `PriceGaps.jsx`, over the groups behind "Show more" too. The view alone: the log, the record and the verdict do not read it.
- One-sided goal prices: "price outlier, fair chance unknown", no value shown, never in the record.
- A flag keeps the price first seen in its band; one leads a player, market and band. Nothing is changed once the game has
  started, on the schedule's current start (`fetchSchedule` hands on `scheduleState` when it is not OK: postponed is closed).
- **Close**: the last pull before the start, within 45 minutes of it and later than the flag's own; the flagged book left out again.
- **Verdicts, set in advance**: gaps at 100 with a close over 14 nights, patterns at 600 main lines over 21 nights (they add
  something only if the weight's 95% range, nights resampled whole, is over 0 *and* later nights score better). Record from 2026-12-26.
- **Goals are the weak market**: two-sided at a handful of exchanges only, and the proportional no-vig reads long shots high,
  at the flag and at the close alike. On the first real read (Dec 22, noon) they were 164 of 245 gaps. The headline pools the
  markets as the brief says; Details runs the same rule per market. Read shots alone before believing a "promising".
- The patterns' chance, rule id, `builtThrough` and the board's chance are saved at a line's first read and never recomputed.
  First look at past nights (Dec 7–20, 507 lines, git-history rules): nothing added (weight −0.14, −0.53 to 0.42);
  `docs/audits/2026-12-22-nhl-patterns-vs-price-first-look.md`, `tools/predictors/price-gap-firstlook.mjs`.

## Last season means the regular season (the full rule, summarised in CLAUDE.md)

- Last season means the regular season: `loadRows` (`rowsBefore` in `lib/nhl-data/build.js`) drops the previous
  season's playoff rows (`isPlayoffGame` in `util.js`, the game id's type digits) from every base — a skater's rates
  before his fifth game, his last 5 / 10 / 20 across the boundary, the flame, the Defense tab's spans and track record, the
  profiles, the first-goal record, the history and home / away workbooks the model is given; this season's rows come
  whole, so the playoffs under way in April–June are the data. The opponent's table in any number is this season's
  (`positionAllowed`, `defenseBlocks`, and the Defense tab's `seasonDefense`). (Vincent's call, 2026-10-27: the final games of a season on record are playoff games and read
  over to nothing; the teams on the ice are this season's.)
