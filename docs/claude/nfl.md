# NFL board (`/nfl`)

- Data: `lib/nfl/*`. `week.js` (ESPN's calendar stored at `nfl/calendar/<season>.json`, else the
  kickoff rule: the Wednesday before the Thursday after Labor Day starts week 1; weeks run
  Wednesday to Tuesday; `p1`–`p4` the postseason; ESPN's windows share the Wednesday, which `weekForDate` gives to the
  week starting on it, as the rule does: until 2026-11-30 every Wednesday resolved to the finished week), `espn.js` (the week's schedule and scores,
  `parseSummary` for a finished game's box score: passing / rushing / receiving lines, return
  TDs, the first scorer from the scoring plays; a touchdown is a play whose `scoringType` or `type` is TD (a fumble
  recovered in the end zone comes as type SFOP); `retTd` = the larger of the defensive block's and the return blocks'
  touchdowns, never their sum; `fetchWeek` asks with `dates=<season>`, which ESPN honours, unlike `year=`; a game that
  comes back without odds once played keeps the stored line, `lib/nfl/store.js`), `teams.js` (ESPN abbreviations; every other
  spelling maps through `teamAbbrFromText`), `markets.js` (the markets in four groups:
  touchdowns, passing, rushing, receiving; `marketFromText` reads any spelling), `odds.js`.
- The two cheat sheets Vincent uploads by hand: `cheatsheet.js` (`parseCheatSheet`: CSV / TSV /
  Excel, any column order; long layout = one row per prop with a market column, wide layout =
  one row per player with a column per market, "<market> odds" / "<market> L10 %" beside it; a
  sheet or file named after a market supplies it; hit rates as 7/10, 70% or 0.7). They arrive
  through the drop zone under Data sources on `/nfl`, or the Mac folder sync watching
  `~/Desktop/NFL` (`tools/mac-sync/nhl-sync.sh`, same sync token, `POST /api/nfl/sheets`); the
  week is read from the file name (`wk7`, `week-7`, `NFL_2026_W12_detailed`, `props_wk7`, a date; an underscore separates
  like a dash) or is this week. Stored at
  `nfl/<season>/<wk>/sheets/<id>.json` with `sheets-index.json`; a file with a stored name replaces it.
  The "detailed" sheet (`NFL_<season>_W<week>_detailed.pdf`: one page a game, one team a column, a
  defense snapshot on top and the player tables under it, all pictures) goes through OCR and
  `cheatsheet-detailed.js` (`parseDetailedPages`): the team from the column's head ("SEA 63 players"),
  checked against the snapshot line ("DEN Defense Snapshot (use for evaluating SEA's …)") and the
  week's schedule (`pairTeams`); in the Quarterbacks, Running Backs — Standard and WR / TE — Standard
  tables the header's Line / Lines / Rec line and ATD words fix the columns, every row with two
  numbers is a player, his name the fragments the layout wraps around his numbers (each text-only
  row goes to the nearest numeric row), resolved against the slate's PropFinder players
  (`resolveName`, edit distance: "Bammer" → Barner; the nearest week's pull stands in when the
  week has none, `nearSlates`), book lines get their dropped decimal back (`fixLine`: "665/95" →
  66.5 / 9.5, lines end in .5) and the ATD column is the American price (`fixPrice`). Rows: pass /
  rush / rec yards with the line and no odds, anytime TD at the price; no hit rates, so on the board
  they take PropFinder's logs (a row whose player has no pull is dropped by `chanceOf`). Fixture:
  `__tests__/fixtures/ocr-nfl-detailed-page1.json` (page 1's real words, SEA · DEN).
- The rest from PropFinder: `propfinder-nfl.js` through `pfGetJson` in
  `lib/nhl-data/propfinder-api.js` (`/NFL/teams`, `/NFL/players?teamIds=…&hydrate=stats&withOddsOnly=true`).
  The NFL routes follow the NHL's, but a football game row's field names have not been seen
  yet: every stat is read through the spellings in `FIELDS`, prop lines through `playerProps`,
  and the pull records `fieldsSeen.unread` (game-row keys this file does not read), shown under
  Data sources after the first pull. Fix the spellings there once a real pull shows them; never
  guess silently. Stored at `nfl/<season>/<wk>/propfinder.json` (players with logs and lines,
  `defenseAllowed` per position with ranks 1 = most allowed). **Injuries come from ESPN's league feed, not PropFinder**
  (`injuryReport: 'espn'` on `makePropfinder` in `propfinder-nfl.js`; Vincent, 2026-10-31: "fix the NFL injury report so
  it reads injuries"): PropFinder's NFL report sits behind a route only its signed-in pages reach — its bundle, read that
  day, builds the NFL games from an `injuryReports` JSON string, while `/NFL/v2` and `/injuries/nfl/<teamId>` answered 404
  to the API on every pull from 2026-10-28 — so the pull asks it nothing (`fetchInjuries` returns `source: 'espn'`, Data
  sources says so) and ESPN's feed (`fetchInjuries` in `lib/nfl/espn.js`, `ensureInjuries`, `applyEspnInjuries`) sets
  every pulled player's status. **"Pull injuries"** in the week head (`NflApp.jsx`; Vincent, 2026-11-01: "a button for NFL to pull the latest injury news and adjust the predictions") forces that read now — `POST /api/nfl/refresh?only=injuries` (admin or token) builds the board before and after `ensureInjuries(…, { force: true })` and returns `changes` (`injuryChanges` in `lib/picks/injury-diff.js`: who moved between In / DTD / Out, the projections that moved 0.5 or a TD point), shown under the head with "What changed"; the head names when the feed was last read. The pull lists every rostered player (3,776 for 28 teams), so a player out is in it with
  his logs and reaches the out lists, the without splits and the vacated lifts with no one-by-one read.
  **The slots come from the players** (`depthFromPlayers` on `makePropfinder`, `depthFromRoster`; 2026-11-01): the NFL team
  objects carry no depth chart (`depthCharts: 0` on the pull of 2026-10-31), every player object carries `fullPosition`
  ("WR1", "RB2", "TE1"), so the pull builds `data.depth` from it (`depthFrom: 'players'` on the meta) and `envPosFor` reads
  slot + depth ("WR1") on the opponent's slot rows, the position where the table has none; until then every receiver read
  the WR table. `firstTouchdownScorer` on the game rows is `firstTd` (the First TD hit rates read 0 off the logs before).
  **Everything PropFinder sends is loaded** (2026-11-01, Vincent: "We need to load all Propfinder data"; the pull's markets
  printed in full by `nfl-data.yml` that night): every market on the pull is filed where it settles — PropFinder's own
  category first (`CATEGORY_MARKETS` in `propfinder-nfl.js`, `categoryMarkets` on `makePropfinder`; until then "Kicking Points",
  "Extra Points Made" and "Defensive Interceptions" read as a quarterback's interceptions, "points" holding the alias "ints",
  and "Longest Passing Completion" as completions), the NBA's skip rule per sport (`notAMarket`: the NFL's skips the fantasy
  score alone, which no game row carries, so rushing and passing attempts and field goals are read), the "Player Touchdowns"
  ladder by its line (`lineMarket`: 0.5 the anytime TD, 1.5 2+ TD); **new markets** (`lib/nfl/markets.js`, three groups):
  Defense (tackles = solo, tackle assists, tackles + assists, sacks, defensive INTs), Kicking (kicking points, field goals,
  extra points) and Halves & quarters (`PERIODS`: the 1st half's and the 1st quarter's passing / rushing / receiving yards,
  receptions, rush attempts, pass TDs and touchdowns, the 2nd half's touchdowns; `<period>_<market>`, the full game's
  matchup table; `periodOf` reads "1st Half …" / "H1…"). The game rows' new fields are sparse (`sparse: true`: kept when not
  0, null when the row lacks the key; `statOf` reads a null field as no figure, so a game without it is no game in a hit
  rate and a box score without it grades nothing): the defense, the kicker (`kickPts` = 3 × FG + XP), the periods, his
  opportunity (`tgtShare`, `rushShare`, `rzTgt`, `rzAtt`, `passRzAtt`, `airYds`, `passAirYds`, `yac`, `sacked`, `fumLost`:
  loaded, not yet in any projection). ESPN's box score grades them (`parseSummary`: the defensive, interceptions and kicking
  blocks; each period's rushing, receiving and passing touchdowns from the scoring plays, the passer after "pass from";
  the period yards and the longest completion null, ungraded). The defense tables read the last 3 too (`windows`). **The
  rest is kept as sent** (`keepExtra`, `extraOf`): per player his own fields, every game row's figures the board does not
  read (the other quarters, the shares, the defense's details …; 0s left out) and the lines of the markets the board does
  not settle (`otherProps`: the fantasy score, the other quarters, 3+ TD), per team every stats row as published (each
  window, position and slot, PropFinder's ranks in), stored a team a file beside the pull
  (`nfl/<season>/<wk>/propfinder-extra/<ABBR>.json` + `index.json`, gzipped; whole it was 16 MB gzipped and 400 MB of heap
  on a synthetic pull of the size) and read by `GET /api/nfl/propfinder?…&player=<id | name>|team=ABBR` (`extraFor`), never
  by the board; Data sources counts it, `fieldsSeen.stored` lists the keys kept that way. `__tests__/nfl-propfinder-all.test.js`
  (every market name of that pull, `fixtures/espn-nfl-summary-dal-phi.json` the box score of DAL at PHI, 2026-10-26),
  `nfl-propfinder-extra-store.test.js`.
- The board: `picks.js` (`buildBoard`, pure): the sheets' rows and PropFinder's lines merged per
  player + market + line + side; the chance = hit rates over the line (L5 0.3, L10 0.3, season
  0.4; PropFinder's logs when pulled, else the sheet's columns), shrunk toward the book's implied
  probability at n / (n + 6); per game and group the rows over the floor (0.55 yards markets,
  0.35 anytime TD, in `MARKETS`), three to four a table, fill-ins marked `under`, a "next" line;
  flame / snowflake (`formOf`) and the soft spot (`softSpot`, the opponent in the soft third at
  the position for the stat) are colour only; a stored box score grades every row (`actual`, `hit`)
  and the game head tallies the plays over the floor. Notes written from the plays.
- Ladders by configuration: `LADDER_MARKETS` in `picks.js` (pass / rush / receiving yards, receptions, rush + rec
  yards, pass TDs, targets, rush attempts, completions) with a `step` per market in `markets.js` (pass yards 25, rush and
  receiving yards 10, receptions 1 …), so each side's players carry `ladders` and `ranges`; the environment is the
  opponent's row at the depth-chart slot when PropFinder lists one (WR1 … RB2, `envPosFor`), else the position.
- **The matchup profile** under each game head (`lib/nfl/profile.js`, `gameProfile(g, defense, sides)` through
  `makeBoard({ profile })`, drawn by the shared `components/nhl/MatchupProfile.jsx` from `components/picks/Board.jsx`;
  Vincent, 2026-10-31: "now do the same profile for the NFL board"): the two teams side by side, five rows — Passing
  (yards a game with the passing touchdowns), Rushing (yards with the rushing touchdowns), End zone (touchdowns a game
  with the interceptions thrown, 1st = the fewest), Allows (yards allowed, passing and rushing, 1 = the most, with the
  touchdowns allowed and the last ten when the pull carries them), Soft spots (passing to the quarterbacks, rushing to
  the backs, receiving to the receivers and tight ends in the soft third, from the opponent side's `allowed` table,
  PropFinder's rank with the cheat sheet's tile blended) — each cell a word over one line with the rank phrases toned
  (`lib/picks/profile-words.js`, the NHL's and the NBA's words), the defense pill in each head (yards allowed in
  thirds), the expected touchdowns as the card's pill when the sides carry `teamProj.td`; the characteristics card stays
  as the fallback for a game without a profile. `__tests__/nfl-profile.test.js` (the builder, the render; `MOCK_OUT`
  writes `profile-nfl-<theme>.html` for `tools/mock/screenshot-profile.mjs`).
- **The lists' prices are read again through the day, at five books** (Vincent, 2026-12-24: "Fix the odds"; `lib/nfl/live-prices.js`):
  the 9:33 AM pull's prices stood all day and were the best of some forty books, exchanges among them (Collins anytime +173
  from Novig at 5:18 PM, +195 at FanDuel and BetMGM). The `nfl-odds` watch (`/api/nfl/refresh?only=odds`, every 10 minutes) reads
  `/NFL/odds?playerIds=…&sportsbooks=…` for the quarterbacks, backs, receivers and tight ends of the games still to start: every
  look in a game's last two hours, hourly in its last day, else every four hours; `live-prices.json` in the week's folder.
  The picks route lays them over the touchdown prices, the tiers' prices, the main line and the outliers' (`withPrices`),
  DraftKings, FanDuel, BetMGM, Caesars and Fanatics alone; "—" where none of them prices it. No chance, projection, play,
  Mispriced row, grade or log reads them: those stand on the pull. **Never ask `/NFL/odds` without `playerIds`**: the whole
  league's answer took the server down (2026-12-24). `__tests__/nfl-live-prices.test.js`.
- **The odds on the lists** (Vincent, 2026-12-06: "add the odds for nfl"): each yards / receptions tier carries the book's
  price at its mark (`tiers[k].book` = `priceAt(sp.ladders[market], mark − 0.5)`: PropFinder's lines across the books, the
  best over price at that line, the count of books, the implied chance, `noVig` where a book prices both sides; null where
  no sportsbook lists the line, a DFS multiplier is no price), the projection its main line's price (`yards[m].odds` beside
  `line`), and the touchdowns the best price on each market (`td.prices` { p, p1h, pFirst, p2 } from his plays:
  `anytime_td`, `h1_anytime_td`, `first_td`, `two_td`, the yes side, `tdPriceOf`). `NflBoards.jsx` prints them: a Line
  column (the main line and its price, receptions under the yards; hidden on phones), the price after each tier's chance,
  under each touchdown chance (`Price`: a plus price in the heading colour, the hover naming the book or the count, the
  implied chance, the no-vig one and ours; "—" where no book prices it); the player card (`NflPlayer.jsx`) the same. Still
  no edge or EV on a row (`__tests__/nfl-boards.test.jsx`).
- **The expected score on the game row** (Vincent, 2026-12-06: "I don't see the game predictions anymore in terms of total
  points"; the game head of Nov 1 and before carried "KC 2.6 TDs expected · 24.5 pts implied", the sportsbook list dropped
  it): `expectedScore(g)` in `NflBoards.jsx` reads each side's `teamTd` (`points` = `impliedPoints` off the book's total and
  spread, `tonight` = the touchdown engine) and `GameRow` prints "Expected: LAR 22.3 – SEA 25.3 · total 47.5 · TDs 2.3 – 2.7"
  under the two teams (`.ir-gm-model`, the NBA's model line), before the game only, nothing without a total. The points are
  the line's on purpose: PropFinder's team rows carry no `for` (weeks 7–13, so the profile's pill and `teamTd.fromTable` are
  empty), and a season-form model from ESPN's scores (for and against a game, shrunk to the league, the opponent's against)
  lost to the line on 2026's 148 games from week 3: each team's points missed by 7.6 against 7.0, the total 11.1 against
  10.3, the spread called 68 of 144 (47%); a quarter of it blended into the line was worse too
  (`docs/audits/2026-12-06-nfl-game-points.md`, `tools/audit/nfl_game_points.py`). The touchdowns are the line's × 0.105
  until the team row comes back.
- **The week's projections** (`lib/nfl/projections.js` `nflProjections`, attached by `buildBoard` in `lib/nfl/picks.js` as
  `board.projections`; drawn by `components/nfl/NflBoards.jsx`, printed by `tools/nfl-projections.mjs`; Vincent, 2026-11-01:
  first "the following structure based on the cheat sheet and propfinder data", then "I don't care about edge … the
  projected yards / TD candidates per game", then "Why am I not seeing a simple list of players and their projected yards
  / receptions per game … Player - yards (strong) yards (lean) yards (thin) … In case of touch down: Player - chance% of
  td"; the EV-ranked boards and the six-board tab of that day are gone): no edge anywhere; **the books' prices beside the
  chances since 2026-12-06** (Vincent: "add the odds for nfl"; see "The odds on the lists" below). **The tabs**:
  `#matchups` (`NflMatchups`: the games, each opening on the cheat sheet's defense weak spots in a line and four pill tabs
  TDs · Pass Yards · Receiving Yards · Rushing Yards, both teams in one list) and `#tds`, `#passing`, `#receiving`,
  `#rushing` (`NflList`: the same list across every game, 40 rows then "Show all"; passing = quarterbacks projected
  `LIST_PASS_MIN` = 100 yards and up). **Yards are ladders** (Vincent, the
  next day: "per game, players listed with their ladders: strong - 50+ yards (60%), lean - 60+ yards, thin 70+ yards …
  I asked you this already"): per player the highest round mark he reaches tonight at 60% (strong), 45% (lean) and 30%
  (thin) with its chance (`ladderTiers`, `LADDER_TIERS`; marks by 10 yards, 5 under `SMALL_YDS` = 40 projected, 25 passing,
  1 reception; a mark two tiers share listed once, at the stronger), receptions under the receiving yards, **his projection
  first** (a Proj column on every yards table — the yards, the receptions under them — and on the touchdown tables his
  expected touchdowns, λ; Vincent, 2026-11-01: "add the projected on TD, rushing, passing and receiving tabs"); once stored
  each rung green / red on what he got (`hits`). The chance at a mark (`chanceAtMark`) is read around tonight's
  projection — his skill and the matchup (the board's `ranges[market].exp`: his rate from PropFinder's logs × the defense
  at his slot, PropFinder's table with the cheat sheet's snapshot, the table counted at gp / (gp + 8) of itself,
  `COCKTAIL.matchupK` in `lib/nfl/picks.js`) — on his spread with **the market's real residuals** (`RESID`: (got −
  projection) / spread at 5% steps, fitted on 2025's games with PropFinder's logs, zeros in): a game's yards run skewed,
  the middle game a third of a spread under the projection, so a symmetric curve said 67% where the strong rungs landed
  59%; with `RESID` on 2026's weeks 1–7 strong said 69% / landed 63%, lean 51 / 50%, thin 35 / 35%
  (`docs/audits/2026-11-01-nfl-propfinder-backtest.md`). The floor and the ceiling (his 20th and 80th percentile, `RANGE`)
  stay on the row for the script and the audit, off the page. **The game script** (`scriptOf`, `scriptFactor`) is in the
  code at zero weight (`SCRIPT` volume / rush / pass 0): backtested, the book's total and spread moved no yards figure for
  the better; nothing of the line is on the page. The book's main line and the cheat sheet's line ride on the row, off the
  page. **Touchdowns: anytime, 1st half, first TD, 2+ TDs** (Vincent: "For touchdowns, I need first touch down, first half
  touch and 2 touch downs"): 2+ = 1 − e^(−λ)(1 + λ) on his calibrated λ (`p2`); the first touchdown = his λ over the game's
  expected touchdowns (the book's total × `TD_PER_POINT`, ÷ (1 − `FIRST_OTHER` = 0.06) for the defenses' and the returns';
  the listed players' sum without a total — it runs high, counting every backup with a log) × the chance the game has one
  (`pFirst`); graded on `first_td` / `h1_anytime_td` / the count. On 2026's weeks 1–7: first TD said 4.1% landed 3.8%, 2+
  said 2.8% landed 3.3%. **Big games** (`#big`, `NflBigGames`; Vincent, 2026-11-01: "how can I find the super matchups that
  result in the big wins … 150 rushing yards", then "find out what the best cocktail is … by looking for patterns in the box
  scores of players that reached these"; `docs/audits/2026-11-01-nfl-big-games.md`, `tools/audit/nfl_big.py`): per stat the
  week's likeliest 100+ / 150+ rushing and receiving and 300+ / 350+ passing games (`BIG`, `bigChance`: σ(a + b · logit of
  the board's chance at the mark + one context) — rushing his team's implied points, receiving his share of the targets
  over his last five (`tgtShareOf`: each game's targets by side, keyed by the game and the opponent faced, summed over the pull before the
  roster filter (`sidePlayers`: a teammate since put on IR kept his targets in those games, as in the fit), a side under
  `SIDE_TGT_MIN` = 20 targets in the pull left out), passing the game total; the only contexts that beat the board on both
  checks, 2024 → 2025 and 2024–25 → 2026; the opponent's defense table and his own past big games added nothing, the
  mined rules did not survive), `big` on every row, `lists.big` by market from `BIG_LIST_MIN` = 5%, the reason beside each
  name; the week's top five at 100+ landed about one in three. **Outliers** beside it (a Big games / Outliers switch; Vincent, 2026-11-08: "Build
  the same outlier functionality for NFL"; `docs/audits/2026-11-08-nfl-outliers.md`, `tools/audit/nfl_outliers.py` on
  `nfl-audit.mjs --yards`): per stat (receiving, rushing, receptions: `NFL_OUTLIERS`) the week's likeliest to reach double his
  projection and + 40 yards / + 3 receptions (`nflOutlierMark`), from 15 yards / 1.5 receptions projected, at his position;
  the chance half on his own spread and half on the spread usual for his projection (`typical`: c · projection^e, fitted on
  2025; his own spread alone said 21% for the week's top ten where 13% landed), `NFL_OUTLIER_LIST_MIN` = 5%; `outliers` on
  every row { mark, p, raw, typical, proj, floor, ceiling, line, book, record { season, last } (his games at the mark this
  season, then last season's to make 17), actual, hit }, `lists.outliers` by market; Projected · Floor · Ceiling (the RANGE
  percentiles, on the page here) · Outlier · Chance · Book · Why · Got, every column sorting (`components/picks/OutlierSort.jsx`,
  shared with the NBA's). No passing (double a quarterback's projection never lands). A list carries receivers, tight ends and backs (receiving) or backs and quarterbacks (rushing)
  projected `LIST_YDS_MIN` = 10 yards and up, the highest
  projection first. **Touchdowns from the team down**: the team's touchdowns tonight (`teamTd`) = its own touchdowns a game
  through the opponent's touchdowns allowed (`envFactor` on PropFinder's `totals.for/against.td`, `leagueFor.td`) at 0.75
  and the book's implied points (ESPN's total and spread, `impliedPoints`) × `TD_PER_POINT` = 0.105 at 0.25
  (`LINE_WEIGHT`), its factor on his read clamped 0.6–1.6 — **inert on the live board**: PropFinder's NFL team objects
  carry no Team row, so `totals[ABBR].for` is null on every pull and the factor is 1 (measured on PropFinder's own logs,
  `docs/audits/2026-11-01-nfl-propfinder-backtest.md`: Brier 0.1237 with the team read, 0.1236 without); his own rate = touchdowns a game (season 0.6 · last five 0.4)
  pulled toward his projected carries + targets × his position's touchdowns per touch across the pull (`perTouch`) at
  n / (n + `RATE_K` = 16); `posShift` (the opponent's touchdowns allowed at his spot over what it allows in all) off,
  `POS_CLAMP` [1, 1]; P = 1 − e^(−λ) through the calibration `TD_CAL` (σ(−0.167 + 0.857 · logit p), `raw` the stated
  chance), first half 1 − e^(−0.48 λ) (`H1_SHARE`); every constant in `PARAMS`, overridable per call (`params`, the
  audit's grid; `reproject` in `lib/nfl/picks.js`, `nflBoard(cocktail)` / `makeBuild` for the board); its word strong from 45%, lean from 30%, thin under (`tdTier`, `TD_TIERS`); listed from
  `LIST_TD_MIN` = 5%, the likeliest first. Skill positions only, the out left off, "if active" (DTD) and "if role
  confirmed" (a without split or a vacated lift **from a teammate at his own position group** — QB, RB, WR / TE,
  `ROLE_GROUP`, the side's players and out list naming the positions; until 2026-11-01 one inactive rookie receiver put
  the word on every Raven; `roleOf`, the hover names who) beside a name; **one quarterback a team** (Vincent, 2026-11-01:
  "Lamar Jackson is the QB, why am I seeing Tyler Huntley?" — the backup's three starts projected him 197 yards):
  ESPN's depth chart is read with the injury feed (`fetchDepthCharts` / `parseDepthChart` in `lib/nfl/espn.js`: every
  team's `/teams/<id>/depthcharts`, the offense formation's `qb` slot starter first, stored on the feed as `depth`, put
  on the pull as `espnDepth` by `pfFor`; PropFinder's `fullPosition` numbers no quarterback), `markQuarterbacks` puts
  `slot: 'QB'` / `depth` on each QB row (the lists read "QB1" / "QB2") and makes the highest on the chart among the
  quarterbacks not out the starter, every other `backup: true` — off every list (`listsOf`), the first-TD sum and the
  snapshot's attack, still found by the search; no chart, the rows as before; every height and chance
  graded once the game is stored. `games[].lists` and `lists` = { td, receiving, rushing } of row ids (`listsOf`).
  **The script**: `node tools/nfl-projections.mjs [--season --week | --file picks.json] [--games | --week-lists] [--top N]`
  prints the same lists as text, one line a player ("Puka Nacua (LAR @ SEA) — floor 98 · proj 125 · ceiling 151 yds ·
  rec 6 / 7.5 / 9"; "Kyren Williams (LAR) — 58% (strong) · 1st half 35%"; each side's script above its game), fetching `/api/nfl/picks` with
  `NHL_ACTIONS_TOKEN`. **Backtested** (`docs/audits/2026-11-01-nfl-backtest.md`, `tools/audit/nfl-audit.mjs`): every
  constant above searched on 2025's weeks 4–18 and checked on 2026's weeks 1–7. The first-half chance is
  his own (1 − e^(−0.48 λ)), graded on `h1_anytime_td` (the period fields `h1RushTd` + `h1RecTd` off ESPN's scoring plays);
  the book's first-half line is that market's play like any other. The side players' plays carry `ev`, `implied` and the
  without names. `__tests__/nfl-boards.test.jsx` (the read, the panel, the script; `MOCK_OUT`
  writes `boards-nfl-<theme>.html`).
- **The First TD record** (Vincent, 2026-11-14: "the season track record for all three" — the NBA's first basket, the NHL's
  first goal, the NFL's first touchdown): `lib/nfl/first-td-results.js`, `GET /api/nfl/first-td/results[?backfill=N]`, the
  TDs tab's "First TD record" pill (`NflList` in `NflBoards.jsx`, drawn by `components/picks/FirstResults.jsx`). Per finished
  week each game's touchdown list (`lists.td`, `p` = `pFirst`) against the stored game's `firstTd`, graded by
  `lib/picks/first-results.js` and kept at `nfl/<season>/<wk>/first-td-results.json` (`{ version, replay, date, week, label,
  builtAt, inputs, games, skipped }`; a game without a touchdown is skipped); the season = the weeks before this one, at most
  `FIRST_TD_BACKFILL` (2) missing weeks built a call, a failed build left `missing` with its reason in `errors`. **Leak-free
  rule**: the week's stored pull is rewritten every morning, the Monday and Tuesday after its games too, so a game the pull
  ran after is replayed (`asOf: 'replay'`, `replayInputs`): logs cut before the game (`asOf`), no status / injury, no book
  line on the players, no matchup pages, the defense table and depth chart of the week before's stored pull (none when that
  pull is missing or not before the first kickoff), no box score, no ESPN feed, no override; a game the pull ran before
  reads the pull whole (`asOf: 'pull'`). Not reproducible, and not claimed: the list is today's model and constants on that
  week's data (not that morning's build), it knows less than the morning's board did (who was ruled out, the pages), the
  roster and a bye team's depth slots are the stored pull's, and the book's total is what the stored schedule still
  carries. `FIRST_TD_REPLAY` bumps when the replay changes (the stored weeks are built again).
- **The passing read** (`PASS`, `passRead` in `lib/nfl/projections.js`; Vincent, 2026-11-02: "we need to work on the passing
  yards … our predictions are not even close to the actual"; `docs/audits/2026-11-02-nfl-passing.md`, `tools/audit/nfl_passing.py`):
  a starting quarterback's passing yards are his last 17 starts (10+ attempts) pulled toward 225 at n / (n + 6), plus the
  book's total and his team's half spread, plus PropFinder's QB passing yards allowed over the league at gp / (gp + 8), fitted
  on 2025's starts (the board had averaged every logged game, the weeks he sat as a backup in, and read starters 15 yards
  low: 64.6 → 55.8 a start on 2026's weeks 1–8); a flat 70-yard spread, `RESID.pass_yds` / `RANGE.pass_yds` refitted, 300+ /
  350+ read the ladder's chance (`BIG.pass_yds` a 0, b 1); a backup on ESPN's chart (no chart: all but the latest starter)
  keeps the board's read; `y.pass` on the row, `passText` on the hovers.
- **PropFinder's roster status and the quarterback's rushing** (Vincent, 2026-11-02: "Same for rushing yards. They are also
  far off"; `docs/audits/2026-11-02-nfl-rushing.md`, `tools/audit/nfl_rushing.py`): every NFL player's `status` (ACT, PRA,
  OFF_ROSTER, IR, IRD, PRA_IR, PUP, NON, SUS, EXE) is read by `applyRosterStatus` (`lib/nfl/roster-status.js`, first in
  `makeBuild`): anyone but ACT (or no status) leaves the board — no row, no list — unless the injury feed already has him out
  (week 8: 25 of the 28 listed rushers who never played, 69 of 79 receivers, 149 of 176 touchdown names were off the
  roster or on IR); left off, not marked out, so the vacated lifts read what they read before. A starting quarterback's
  rushing yards are his last 17 starts' pulled toward 8 at n / (n + 3) (`QB_RUSH`, `qbRushRead`, `y.qbRush`). The backs'
  rushing read is unchanged: nothing tried beat it out of sample.
- **No injury hand-over on the NFL** (Vincent, 2026-11-03: "yes run the volume study"; `docs/audits/2026-11-03-nfl-volume.md`,
  `tools/audit/nfl_volume.py`; the predictors study the day before, `docs/audits/2026-11-03-nfl-predictors.md`,
  `tools/audit/nfl_predictors.py`: recent form leads every market, head to head and the matchup add nothing case by case):
  the NFL's `COCKTAIL` is `{ matchupK: 8, vacatedShare: 0, withoutSplit: false }` — a teammate out moves no read (the vacated lift
  at 0.6 put targets within one 29.0% of the games with a teammate missing against 35.7% without it, carries 16.9% / 33.8%;
  the without split cost 5.5 points of targets' close calls); the split is `board.js`'s `withoutSplit` cocktail key; `roleOf`'s `regularsOut` keeps "if role confirmed" beside a name when a regular at his group is out.
- **The two-engine spec, tested** (Vincent, 2026-11-03, a spec: yards = volume × matchup × efficiency × script with a
  max-ladder gate and a card of 2 + 2 ladders; touchdowns = red-zone opportunity × implied total, six a card, an outlier
  rule; `docs/audits/2026-11-03-nfl-engines.md`, `tools/audit/nfl_engines.py`): the yards formula, the receivers' gate and the
  card did not beat the board case by case and are not built; two pieces shipped in `lib/nfl/projections.js` — **the shrink**
  (`YARDS_SHRINK`: receiving 2.07 + 0.772 × the board's, a back's rushing 1.29 + 0.887 ×, LAD on 2025; `RESID` / `RANGE`
  refitted on it, `y.unshrunk`, the big games on `RESID_UNSHRUNK`): the board's top 5% over-read by 11–18 yards; 2026
  receiving within ±10 27.5% → 32.2%, rushing 23.0% → 27.2% — and **the touchdown engine** (`TD_ENGINE`, `tdEngine`,
  `rzLooksOf`: the board's chance after `TD_CAL` with his red-zone looks a game over his last five, PropFinder's `rzAtt` +
  `rzTgt`, and the team's implied points; `td.board`, `td.rz`, `td.points`; quarterbacks as before): Brier 0.1237 → 0.1222,
  the week's six likeliest scored 66.7% (54.8% before), the outlier rule met by the engine itself.
- **PropFinder's matchup pages feed the numbers, hand-set** (Vincent, 2026-11-08: "we need them to feed our numbers"; asked,
  he chose "into the projection, hand-set" over a separate column or the fitted near-zero weights; `lib/nfl/matchups.js`,
  `docs/audits/2026-11-08-nfl-matchup-pages.md`): the pull digests the pages (`digestPages` → `propfinder-pages-digest.json`
  beside it; `withPages` in `lib/picks/store.js` attaches it to the pull as `matchups`, digesting a pull stored before it once)
  and `matchupFactor` moves each projection: receiving by his coverage fit (receiver coverage splits × the opponent's Coverage
  Matrix mix) and WR vs CB's advantage, receptions at half, a back's rushing by his run fit through the opponent's gaps and its
  EPA a rush (a quarterback's by the EPA at half), passing by the EPA a pass allowed, touchdowns (λ) by TD Matchups' touchdowns
  allowed at his position and the red-zone touchdown rate; weights in `WEIGHTS`, the product capped ±12% (`CAP`); Role
  Matchups is the slot table the projection reads already. `beforePages` (the tested read) and `pages` (the factor, each part's
  reason) on every row, said in the hovers; `MATCHUP_PAGES` in `projections.js` turns it off. Measured with last season's pages
  on 2026 (`nfl-pf-audit.mjs --pages-prior`): receiving and rushing +0.04–0.05 yards of miss, touchdowns flat, passing +1.4
  (−0.1 to +2.9) — the cost to watch. The replays without `--pages-prior` read no pages.
- **The learned read** (Vincent, 2026-11-15: "build us the best nfl prediction model for tds, rushing yards, receiving yards and
  passing yards"; `docs/audits/2026-11-15-nfl-model.md`, `tools/audit/nfl_model.py`): gradient-boosted trees for receiving yards,
  rushing yards, receptions and the anytime touchdown, blended half and half into the board's read (the NBA's design of
  2026-11-13). `lib/nfl/model.js` (pure): `modelFeatures({ games, season, pos, date, ctx })` — 170 figures the trees read: his
  box-score lines, target / carry shares, red-zone looks, air yards and yards after the catch at four memories (half-lives 2, 5,
  12, 30 of his **active** games: a rostered week of zeros is a game he was not in, `activeRow`), yards a target / carry /
  attempt, his team's targets and carries (his count ÷ his share), his windows, how often he has been in the game and the days
  since, tonight (home, implied points, total, his slot) and his side (`teamFigures`: its players' five-game memories summed, a
  man without a game in 24 days left off, the starting quarterback's passing); the board's own reads ride in the training file
  (`b_*`) and no tree reads them. `modelRead(model, feats, pos)` (a market only at the positions it was fitted for: receiving
  and receptions WR / TE / RB, rushing RB / QB, touchdowns all four; yards = the trees' Poisson mean through the file's LAD line
  `cal`, the touchdown the log-odds), `modelBlend` (yards `blend[market]` of the model's, a chance blended on its log-odds),
  `modelText` (the hover: "the board's 68 blended with the learned read's 61"). **In `nflProjections`**: every market's tested
  read first (`pre`), then the features, then the blend, then PropFinder's pages, the floor / ceiling and the rungs on the blended
  figure; the touchdown chance blended after the engine and before the pages, so 1st half, 2+ and first TD follow; `model:
  { pred, before }` on each blended read (`y.model`, `td.model`). `PARAMS.MODEL` is the trees (null = the board alone: `picks.js`'s
  own `buildBoard`, the replays, the tests); **the site's build is `lib/nfl/build.js`** (imports `lib/nfl/model-trees.json`, 0.35 MB,
  server side only — `lib/nfl/store.js` and `first-td-results.js` build with it, `FIRST_TD_REPLAY` 2); the payload's
  `constants.MODEL` names the trees (trained, rows, blend) and does not carry them. **The training file is the replay's**
  (`nfl-pf-audit.mjs --features <csv>`: `MODEL_FEATURES` puts `feats` on every row; `tools/audit/nfl_model_fit.py` fits and
  writes the trees and the parity fixture; `--model 2025:<file> 2026:<file>` replays with trees trained on the seasons before).
  Measured on four forward blocks: receiving −0.24 yards of miss a game, rushing −0.48, receptions −0.02, the touchdown Brier
  better in all four; through the site's code on 2026 receiving 22.07 → 21.62 (within ±10 30.7 → 33.6%), rushing 20.94 → 20.33
  (29.7 → 33.2%), Brier 0.1221 → 0.1208, the rungs 68 → 63 / 51 → 48 / 35 → 33 before and 68 → 66 / 51 → 50 / 35 → 35 with it
  (`RESID` not refitted). **Passing is not in the file**: the blend cost 0.5 yards a start over the blocks (lost on 2025, won on
  2026; 400–1,200 starts to learn from) — ask again when 2026 is whole. The regulars missing tonight and no single feature
  group moved it. Against the books' early lines of weeks 7–10 (a stored week's lines are the next week's: the pull is taken
  after its games) the blend is level on yards and ahead on receptions. A file, not a job: refit after the season's weeks
  are exported (README). `__tests__/nfl-model.test.js`.
- **Where the passing goes** (Vincent, 2026-11-15: "look at the predictions across each type also … if Trevor Lawrence is
  projected to throw 300 yards, we need to see who within his team gets the lion share of the receiving yards"): after a side's
  rows are built `nflProjections` writes each receiving projection as a part of the side's summed receiving projections
  (`yards.rec_yds.teamShare`) and, on the starting quarterback's passing read, `yards.pass_yds.to = { sum, players: [{ id,
  player, pos, proj, share }] (the largest `PASS_TO` = 5), rest }`. Drawn by `PassTo` (`components/nfl/NflBoards.jsx`): a "Goes
  to" line under every quarterback on the passing tables (`#passing`, each game's Pass Yards pill; `tr.ir-ml-to`) and on his
  card, the receiver's share in the receiving Proj hover and on his card. **The parts are of the receivers' own sum, not of the
  quarterback's figure**: each projection is the game that man is likeliest to have, so a side's receivers add up to 0.87 of
  its quarterback's read on average (194 against 225 yards, 1,058 team-games). **The numbers are not reconciled**: pulling each
  receiver toward his quarterback's read (× 1 + a · (Q / (ratio · S) − 1), the ratio from the seasons before) took 0.16–0.20
  yards off 2025's receiving miss and 0.08–0.12 off 2026's with the interval across zero, cost receptions' close calls on 2026,
  and the ratio moves by season (1.19 / 1.14 / 1.26) and with who is counted on the side (the live roster's 1.11); the
  quarterback read off his receivers' sum did no better than his own (`docs/audits/2026-11-15-nfl-model.md`).
  `__tests__/nfl-model.test.js`.
- **A teammate back** (Vincent, 2026-11-15, on the Jets' second back projected over the first after the first's six games
  out: "Why would the second rb get more rushing yards projected?", then "We should have it incorporated in the projection";
  `lib/nfl/returns.js`, `docs/audits/2026-11-15-nfl-model.md`): `backFactor({ logs, mates, market, pos, depth, season, date })`
  on rushing yards (backs), receiving yards and receptions (WR / TE / RB), after the learned read's blend and before the
  pages. His recent = his last six active games this season (three at least); a mate at his position on the side tonight
  counts when he carries a real load (three carries / targets a game at a twelve-game memory **and half the player's own**),
  missed two or more of those six and shared two or more of the player's games (this season and the last; a game = date +
  opponent); the with-him read = his average in their last eight shared games counted with two games of his recent average;
  the factor = 1 + 0.5 × (that ÷ his recent − 1), the lowest over the mates, **down only**, floor ×0.6, a move under 5%
  dropped (`BACK`). A mate not in the player's latest game (his first game back) counts only when the depth chart has him at
  or ahead of the player's slot, he is not day to day and has been gone 60 days at most (the roster carries men active on
  paper). `back: { factor, mate, shared, missed, of, withHim, usual, before }` on the read, `backText` in the Proj hover and
  on the card. `PARAMS.ROLE_BACK` (null in `picks.js`'s own build and every replay — a replayed side holds every rostered
  man; `BACK` in `lib/nfl/build.js`). Measured on the replay's blended figures with who played read off the game: full
  strength or up as well cost yards; half strength, down only, a real load: rushing −1.3 / −2.2 yards on the moved games of
  2025 / 2026 (52 / 14 games, the intervals across zero), receiving −0.47 / −0.35, the 15%+ cuts better on both, receptions
  level. The trees given the same thing as features (`back_*`) did nothing. **The trees' `depth` feature is null for every
  player** (the slot is 'RB', the number is `depth`; the replay has no chart either): harmless, to be fed when a replay
  carries the chart. `__tests__/nfl-returns.test.js`.
- **The pick rules** (Vincent, 2026-11-08: "work on the pick rules"; `docs/audits/2026-11-08-nfl-picks.md`, `tools/audit/nfl_picks.py`):
  a play is a rung at its stated chance. The top of each list (by projection) now lands as said for receiving, receptions and
  passing; no other ordering (the rung's chance, volume, share, the steadiest) picked better over 2024–26, and sorting by the
  rung's own chance over-says by 10 points. Three groups' rungs said too much every season and read **a curve of their own**
  (`RESID_POS`, `RANGE_POS`, `residFor` in `lib/nfl/projections.js`; fitted 2024–25): a back's receiving (strong said 67, landed
  55 → 61 on 2026), a back's rushing (68 → 58 → 62) and a quarterback's rushing (69 → 54 → 59, still over on 2026); the ladder and
  the floor / ceiling read it, the outliers keep the pool's. The touchdown list lands (top six 63 → 65% on 2026). The replay's dump
  carries each row's rungs (`tiers`, `floor`, `ceiling`).
- **The Mispriced tab** (Vincent, 2026-12-13; the table in `docs/claude/site.md`): `mispricedRows(board, { labelOf })` in
  `lib/picks/mispriced.js`, on the client off the week's board: for every game still to start and every player not out, each
  priced ladder rung (the over at `odds`; the main rung's under at `underOdds`, the board's 1 − p) and every play the
  ladders lack (the touchdowns, the quarters and halves, the longest), a play's price and book first, the ladder adding
  the books' count and no-vig. The chance is the board's as stated (the NFL has no calibration). Left out: prices past
  -400 or +2400 (`MISPRICED`), steep plays, and a line where the board's chance of the over is under 3% or over 97%
  (`MISPRICED.sure`: on week 14, 19 of 1,490 main lines, every one a back-up the book prices as the starter — the book's
  26.5 rushing yards for Kaytron Allen, the board's 5). Week 14 at the 3+ default: 1,548 main rows (5,314 with the
  alternates), 124 of them 20+ points; read them against the graded record above the table (edges over the price lost
  16.9% a unit over weeks 6–14, `docs/audits/2026-12-13-nfl-board-selection.md`).
- **The Lean tab: Team Tendencies on the board** (Vincent, 2026-12-13: "The season is almost done and you are telling me to
  wait"; the audit below). `lib/nfl/tendencies.js` (pure): `tendTeams` reads the `tendencies` page into the digest's `tend`
  (`digestPages`, `DIGEST_V` 2: a stored digest of another version is rebuilt once, `cfg.digestVersion` in `withPages`);
  `leanOf` = passing (rec yds, receptions, pass yds / att / cmp / TDs): (16.5 − his offense's PROE rank) / 16 + (the defense's
  EPA-a-pass rank − 16.5) / 16; rushing (yds, att): the PROE term reversed + the EPA-a-rush rank. `leanRows` (on `board.leans`,
  `makeBuild`): every main line of the pull's props (`pf.data.players[].props`, both sides, best book each side, the no-vig
  `fair`) with |lean| ≥ `LEAN.strong` 0.75 on the side it leans, 2+ books, no-vig 20–80%, out players and finals left out;
  `read` = σ(logit(no-vig) + `LEAN.c` 0.285 × lean) (fitted on weeks 11–14 pooled), `edge` = read − the best price's implied.
  **Graded off a pre-game log** (a week's stored pull is overwritten by Tuesday's with next week's lines): `logLeans` writes
  `nfl/<season>/<wk>/leans.json` after every pull (the refresh route's `leans`) and from the board's route at most every 10
  minutes (`queueLeanLog`), a game taking the newest rows until kickoff and never after (`mergeLeanLog`); `GET /api/nfl/leans`
  (`leansReport`: every logged row against the stored box score at its line, `leanSummary` overall / overs / unders / pass /
  rush, by week; `?rows=0`; POST logs now). The page's **Lean** tab (`components/nfl/NflLeans.jsx`, second pill): the games
  still to start, All / Unders / Overs, price and book, no-vig, read, edge, lean, the logged record and the audit's.
  `__tests__/nfl-leans.test.js`. WR vs CB: `wrCbMatchupsNext` asks `{nextWeek}` (lib/picks/propfinder.js fills it) so
  Tuesday's pull keeps the coming week's pairings before its games.
- **PropFinder's kept pages graded** (Vincent, 2026-12-13: "Then we are not using all propfinder data";
  `docs/audits/2026-12-13-nfl-propfinder-pages.md`, `tools/audit/nfl_pf_ratings.py`, `nfl_pf_ratings_fit.py`, `nfl_pf_pages.py`
  on the week exports and the scorecard rows). A week's stored pages are the next week's games, pulled the Tuesday before:
  weeks 10–13's pages graded on weeks 11–14, 2,693 props of the props lists at their own lines. `pfRating`, its hit rates and
  matchup rank add nothing to the price (the yards overs land *less* as the rating rises). Alignment, Funnels, pace and Line
  Matchups flip between halves. **Team Tendencies** (PROE rank + the defense's EPA-allowed rank) improves on the price for
  receiving, rushing and passing on both halves; at ≥ +0.75 for the side 326 props landed 61% against 56% (+10%), mostly unders
  (74%, 132). **WR vs CB is pulled for the week already played** (`wrCbMatchups` asks `{week}` = the slate's), so it was never
  usable. Nothing changed: proposed a shadow log of the Tendencies lean and the WR vs CB week fixed.
- **The shown plays over-say, and the price beats our chance** (Vincent, 2026-12-13: "run the board selection audit";
  `docs/audits/2026-12-13-nfl-board-selection.md`, `tools/audit/nfl-board-selection.mjs` on the scorecard's weeks 6–14 with
  `rows=1`): every play lands as said (25.0 / 24.7%), the 4,133 plays in the tables said 38.8% and landed 26.7% (stated 60–70%:
  48.8%), every week. The NFL board prints as stated: `calibrate` is the NBA store's alone, so no calibration and no book anchor
  (picks-core.md, "The book anchor"). The anchor's weight on our chance beside the price is 0 on every yards / volume market,
  0.02–0.18 on touchdowns; walk-forward on weeks 9–13 the shown plays' Brier 0.1732 stated, 0.1585 the price, 0.1547 the
  anchor pooled by group (said 27.9%, landed 25.8%); the per-market fit as built is too thin for nine weeks (0.1712). No edge
  rule pays (−15 to −20%). **Nothing changed, his call**: the anchor on the NFL (pooled by group).
- **The cheat sheet's defense snapshot** (`lib/nfl/snapshot.js`; Vincent, 2026-11-01: "the cheat sheet should be used to
  identify weaknesses in defenses"): each column of the detailed sheet opens with the opponent's defense — coverage shells
  (Man% / Zone%, Cover 0 / 1 / 2 / 3 / 4 / 6, 2-Man) and ranked tiles (Pass Yds/G, Rush Yds/G, Rush Y/Play, the passing
  field's Short L / M / R and Long L / M / R, "#N" of 32). `parseSnapshot` reads them off the column's OCR words (labels
  as OCR spells them, `shellOf` / `tileOf`; the field's zones by place when a label misreads; a coverage share whose
  decimal OCR dropped put back, and one read a digit long repaired by the shells' 100% sum, `repaired`);
  `parseDetailedPages` stores them as `meta.defense[offense] = { of: defense, coverage, ranks, tiles }` (a column whose
  tiles did not read is warned about: page 1's left column, DEN's, read its coverage and no tile). **Which way the sheet
  ranks is not printed**: #1 = the defense allowing the fewest by default (`SHEET_RANK_DEFAULT`, the usual NFL reading),
  checked against PropFinder's QB pass-yards and RB rush-yards ranks across the slate (`rankDirection`, Spearman, 6
  ranks and |ρ| ≥ 0.2 to decide, else the default). `sheetDefense` (run by `buildBoard` in `lib/nfl/picks.js` before the
  shared builder) converts the tiles to the site's convention (1 = gives up the most, `convertRanks`) and places them on
  the offense's positions and slots as `meta.oppRanks` (`oppRanksOf`: QB pass and run, backs the run with their catches
  on the short zones, WR the pass, WR1 / WR2 the outside zones, WR3 and the TE the middle, a zone blended half and half
  with the pass rank; `meta.oppCount` = 32, `defenseFromSheets` reads it): the existing path puts them beside
  PropFinder's cells (`sheet`, `sheetValue`, `rankBlend`) and `matchupOf` blends them into every yards projection and the
  profile's Soft spots. The defenses in words ride as `board.sheetDefense` ({ direction, teams: { DEF: { weak, strong,
  style } } }, `spotsOf`: the weakest and strongest thirds, man- / zone-heavy, the main shell) and on each projected side
  as `defense` with `attack` (the top `ATTACK_MAX` = 4 weak spots and the players each opens up: the pass → the QB, the
  run → the lead back, the outside → WR1 / WR2, the middle → the TE and the slot). The Matchups tab's game card names each defense's three weakest spots, and the script prints the same. A sheet stored before
  2026-11-01 gains its snapshot with "Read again" (the stored OCR words, no new read). Touchdowns do not read the
  snapshot (it prints no touchdown tile). `__tests__/nfl-snapshot.test.js` (page 1's real words).
- **PropFinder's cheat-sheet pages, kept** (Vincent, 2026-11-08: "we need to use all these cheat sheets to determine
  matchups" — TD, First TD, Role, Market Grades, Coverage, Alignment, WR vs CB, Rushing, Redzone, Line Matchups, Hit Rate
  Matrix, Player Stats Summary, Team Share %, Team Defensive Stats, Coverage Matrix, Team Tendencies, Coverage Players): each
  page's route is read off the site (DevTools → Network, never guessed) and named in `pages` (`lib/nfl/propfinder-nfl.js`;
  `{season}`, `{date}`, `{teamIds}` filled in); the pull reads each once (`fetchSamples`, `keep`), keeps it whole in
  `nfl/<season>/<wk>/propfinder-pages/<name>.json` (`P.propfinderPage`, beside the pull: the pull's file has a 15 MB limit),
  its keys and a 2000-character sample on the pull's `samples` (Data sources, the workflow's log), `pages` { name: { at, rows } }
  on the pull's meta, the export (`exportWeek`) carrying them for the backtests. So far: Role Matchups
  (`/NFL/role-matchups?season=2026`: { season, week, seasonType, window, statsSeason, generatedAtUtc, roles (QB, WR, WR1–3, Other WR,
  TE, TE1–2, Other TE, RB, RB1–2), markets (passYds … longRush), games }), Receiver coverage splits
  (`/NFL/coverage/receiver-splits?season=`), TD Matchups (`/NFL/td-matchups?teamWindow=Season<season>&playerYear=<season>`, and
  with `&allSplitTypes=true&skipSplits=true`), WR vs CB (`/NFL/wr-cb-matchups?season=&week=`: `{week}` the slate's,
  no read without one), Team Share (`/NFL/team-share?position=All&period=Full&season=&count=season`), Milestones receiving
  yards (`/NFL/milestones?category=receivingYards`; other categories not seen yet), Rushing Matchups
  (`/NFL/rushing/slate-board?season=`), Coverage Matrix (`/NFL/coverage/teams?season=`: the defenses' coverage mix).
  Added 2026-11-15 off Vincent's DevTools list (kept whole, **read by nothing yet**: no reader, no weight until their shapes are
  seen on a stored pull and graded): Coverage Matchups' quarterback side (`coverageQbSplits`, `/NFL/coverage/qb-splits?season=`),
  Market Grades (`edgesBoard`, `/NFL/edges/board?market=all`) and the props list that page loads (`propsOver` / `propsUnder`,
  `/nfl/props?sportsbooks=…&category=…&overUnder=…&sortBy=l10&limit=500`, lower-case on the site; the first 500 a side — the page
  reads on with a `cursor` from each answer, not asked), Player Stats Summary (`playerSeasonTotals`,
  `/NFL/player-season-totals?{teamIds}&season=&seasonType=REG&positions=FB%2CQB%2CRB%2CTE%2CWR`, the slate's teams; `statWeeks`,
  `/NFL/stat-weeks?season=`; that page's `/NFL/upcoming-games` and `/NFL/players?…&hydrate=none` are the pull's own), Team Defensive Stats
  (`teamDefenseOpponent` / `teamDefenseTeam` / `teamDefenseOpponentL3`, `/NFL/team-defense?year=&type=Opponent|Team&position=All&lastNGames=0|3`;
  `type=Team` is the teams' own row the team objects lack — the row `teamTd`'s factor waits on, not wired: the replay gave that
  factor nothing). Redzone Matchups has no route of its own: the page asks `/NFL/td-matchups?teamWindow=Season<season>&playerYear=<season>`
  (`tdMatchups`, kept already), `/NFL/coverage/teams`, `/NFL/teams` and the schedule (`/NFL/upcoming-slate`, `/nfl/upcoming-games`:
  not kept, the week is ESPN's). Alignment Matchups is `alignmentBoard` (`/NFL/alignment/board?season=`, with the all-splits TD Matchups; kept,
  read by nothing yet). First TD is `firstTdMatchups` (`/NFL/first-td-matchups?season=`) with the books' first-scorer props
  (`propsFirstTd`, `/nfl/props?…&category=firstTouchdownScorer&overUnder=over&…&limit=500`; kept, read by nothing yet — `pFirst`
  is the board's own). Line Matchups is `/NFL/trench/teams?season=` and `/NFL/defense/funnels?season=`: the page asked
  season=2025 on 2026-11-15 (`trenchTeamsPrior`, `defenseFunnelsPrior`); this season's (`trenchTeams`, `defenseFunnels`) is the same
  route with the year, **not seen answered** — check the first pull's `pages` for an error note. Its `/NFL/players/list` is the roster,
  not kept. Hit Rate Matrix is the Milestones route kept already (`milestonesReceivingYards`,
  `/NFL/milestones?category=receivingYards`, the page's default; its other categories' spellings not seen). Team Tendencies is
  `/NFL/tendencies?` asked bare (`tendencies`, the page's default season) then `?season=2025` (`tendenciesPrior`); kept, read by
  nothing yet. Coverage Players is `coveragePlayers` (`/NFL/coverage/players?season=&position=DB&minSnaps=300`, the page's default
  filter; other positions and snap floors not seen). **Every page of the cheat-sheet menu has its route now** (2026-11-15).
  Not pages: `config/leagues`, `savedprops/me`, `me`, `user`, `teams`, `version`, `flags`, `popups` (the app's own).
  Last season's coverage and rushing pages too (`coverageTeamsPrior`, `coverageReceiverSplitsPrior`, `rushingSlateBoardPrior`,
  `{priorSeason}`): graded on 2026's games, the coverage fit and the run-direction fit added nothing
  (`docs/audits/2026-11-08-nfl-coverage.md`). The site's `propfinder.app/nfl/cheatsheets/…?_rsc=` requests are the page's own
  layout, no data. `__tests__/nfl-pf-pages.test.js`. **Measured** (2026-11-08, Vincent: "analyze and redo our logic to determine
  rushing, passing, receiving props as well as TDs"; `docs/audits/2026-11-08-nfl-sources.md`, `tools/audit/nfl_sources.py`): each
  page rebuilt week by week from the game rows behind it (Team Share's shares, TD / Rushing / Role Matchups' tables by position)
  and fitted on top of the board (2024–25), scored on 2026's weeks 1–8. Only **Team Share's target share** moved a number: the
  receiving yards and the receptions (below). The carry share (rushing −0.28 a game, interval across 0), the passing pieces
  (attempts, completed air yards, sacks, the defense's yards a pass), the touchdown pieces (touchdowns allowed by position,
  red-zone trips allowed, red-zone share) and the matchup pages (the board reads the slot table already) read nothing the board
  did not. WR vs CB, the coverage splits, the Coverage Matrix and routes are in no game row: graded once weeks of snapshots are stored.
- **The target share on the receiving read** (`TGT_SHARE`, `tgtShareRead`, `shareRead`, `shareText` in `lib/nfl/projections.js`;
  2026-11-08): a receiver's, tight end's or back's receiving yards = −5.479 + 0.7828 × the board's read (after the shrink) +
  81.477 × his target share over his last five games with a touch (PropFinder's per-row `tgtShare`, rows without it left out;
  none → the board's read), receptions 0.05 + 0.61 × + 6.059 ×, from the lists' floor (10 yards, 1 reception); `y.board` and
  `y.tgtShare` on the row, the Receiving list's Proj hover and the player card say the share. `RESID` / `RANGE` for both refitted
  on the new figure. On 2026's weeks 1–8 through the replay: receiving miss 22.01 → 21.55, within ±10 29.5% → 33.7%; receptions
  1.60 → 1.56; the receptions' rungs now land as said (the board's ran 3–5 points over). The big games keep the unshrunk read.
  The outliers' usual spreads (`NFL_OUTLIERS[…].typical`) stay as fitted: the receptions' refitted on the new figure read no
  better on 2024 or 2026 (the audit's last section; `nfl_outliers.py --fit --pos --active --only` on the PropFinder dump).
  `nfl-pf-audit.mjs --check-to <week>` grades 2026 to that week. `__tests__/nfl-boards.test.jsx` ("Team Share").
- **Without the cheat sheet, PropFinder's weak spots** (`pfSpots` / `PF_SPOTS` in `lib/nfl/projections.js`; Vincent, 2026-11-04:
  "I will not get the cheat sheet anymore"): a game whose defense has no snapshot reads its weak and strong spots off the side's
  `allowed` (the opponent's PropFinder season table, rank 1 = the most of `count`): the pass (QB passing yards), the run (RB
  rushing), receiving yards to the WR1, the WR2, the slot receiver (WR3), the tight end (TE1, else TE) and the backs — "the
  receivers" as one when the table has no slot rows; weak = the third that gives up the most, strong = the third that gives up
  the least, in the snapshot's `{ key, word, rank }` shape, so the Matchups card ("SEA defense gives up the most to the WR1 (#2),
  …", its hover naming PropFinder's table), the attack lists (a slot's spot → the player in that slot, the TE's → the tight
  end, the backs' → the receiving backs) and `tools/nfl-projections.mjs` read it unchanged; `defense.from` = 'sheet' |
  'propfinder', no coverage words without the sheet. The snapshot still leads on a week that stored one.
  `__tests__/nfl-boards.test.jsx` ("the weak spots without a cheat sheet").
- Routes (`authorize()`, admin session or sync token): `GET /api/nfl/picks?season&week&type|date`,
  `GET /api/nfl/shuffle?season&week&type&market`, `GET /api/nfl/scorecard?season&from&to` (or `?date=`: that ET day's games only, `cutToDay`; `rows=1`; session or the sync token),
  `GET|POST|DELETE /api/nfl/sheets`, `POST /api/nfl/refresh?only=schedule|propfinder`
  (anonymous calls refresh ESPN only, throttled, and only what the scheduled jobs send: `date` within today-7 to today+1 ET
  and `only=schedule`; a signed-out `season` / `week` / `type` is a 400, every caller's `date`, `only` and named week are
  checked before the job check and the throttle marker), `GET /api/nfl/status`, `GET /api/site/status`. `resolveWeek`
  validates a named week (type 2 weeks 1-18, type 3 weeks 1-5, season 2000-2100, digits only) and throws with status 400
  otherwise, which every NFL route answers as a JSON 400 (`weekOrReply`); until 2026-11-30 a signed-out call could
  overwrite a real week's stored schedule (type 1 filed over the regular week's folder). "Pull injuries" on a played week
  reads nothing: `injuriesLive` is false once the week's dates are past (`weekPast`) as well as when every game is final.
  `.github/workflows/nfl-data.yml` calls the refresh daily and after the Sunday / Monday /
  Thursday games. UI: `components/nfl/NflApp.jsx` (week picker), `NflBoard.jsx`, `NflSources.jsx`.
- Tests: `__tests__/nfl-*.test.js` (`fixtures/espn-nfl-summary.json` is a trimmed real summary).

