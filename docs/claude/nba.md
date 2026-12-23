# NBA board (`/nba`)

- The same pipeline keyed by the slate date (ET): `lib/nba/store.js` (`nba/<date>/…`,
  `resolveSlate({ date })`, a date in a sheet's file name picks the night, else today),
  `espn.js` (`scoreboard?dates=YYYYMMDD`, `parseSummary`: one stats block per team with points,
  rebounds, assists, 3PT made-attempted, FT, steals, blocks, turnovers; `didNotPlay` → `played:
  false`; `derived` adds PRA / PR / PA / RA / stocks / double-double / triple-double; ESPN labels
  the 2026-27 season 2027, `seasonOfDate` keeps the start year), `teams.js` (ESPN's codes: GS,
  NY, SA, NO, UTAH, WSH, PHX, BKN; `teamAbbrFromText` maps GSW / NYK / SAS / NOP / UTA / WAS /
  PHO / BRK), `markets.js` (five groups: points, rebounds, assists, threes, combos & defense:
  PRA, PR, PA, RA, steals, blocks, stocks, turnovers, FTM, double-double, triple-double),
  `propfinder-nba.js` (`/NBA/…`, positions PG / SG / SF / PF / C / G / F).
- The NBA cheat sheet (`nba_<date>.pdf`, pictures: one page a game, one team a column, the logo on
  top, twenty rank tiles and a Name · POS · MIN · PTS · REB · AST · 3PM table of season averages;
  no lines, prices or hit rates) goes through OCR and `cheatsheet-ocr.js` (`parseNbaPages`): the
  team is named through the roster (the logo is not text: the column's players matched against the
  slate's PropFinder pull, or the nearest night's, `nearSlates` ±3 days; the schedule fills the
  other side), the tiles are read by grid position (five rows PG · SG · SF · PF · C, four columns
  pts · reb · ast · tpm, `parseTiles`; "d0th" / "qth" = 10th) as the column's OWN team's defense
  (the 2026-10-26 sheet captions the grid "Phoenix Suns's defense allows:"), filed under the other team of the page as what
  it faces (`meta.oppRanks`: until 2026-11-30 each side read its own defense, and stored sheets need `?reread=`; two columns named for teams that do not play each other are paired by the schedule), the table's header fixes the columns and each player's name joins the
  fragments around his numbers; averages and minutes get their dropped point and colon back
  (`fixAvg`: "38" → 3.8, "1156" → 11.5; `fixMinutes`: "2744" → 27.7). Rows are mentions (market
  null, group `players`, `avg: { min, pts, reb, ast, tpm }`), so the board marks the sheet's
  players' PropFinder plays confirmed. Fixture: `__tests__/fixtures/ocr-nba-page1.json` (BOS · DET).
- **The board's layout** (Vincent, 2026-10-30, of the courts and the per-game tables: "you have built a website which
  makes it so incredibly difficult to find good match ups easily"; and 2026-10-31, "I need to be able to select the
  games from a dropdown on top of the screen": the slate head's first control on the Best plays tab is a game dropdown
  (`gameId` in `NbaApp`, the Matchups tab's `nhlx-mu-gamepick` styles, "All games (n)" then "IND @ DET · 7:00 PM" /
  "· final 110–104"), a pick showing that game alone, open, with the ranked list cut to its plays and an "All games"
  button in the games head; the pick is kept across reloads of the same slate and cleared when the date changes):
  `NbaBoard` draws `SlateList` (every play on the
  night ranked, a row opening the card with the side's entry for the player), then the games folded to a line each
  (`components/nba/NbaGame.jsx`, `GameFold`: the teams, the tip or the score, how many are out, the plays over the
  floor and the best one). Opened: the characteristics card, then a column per team — who is out, **PropFinder's table
  of what the opponent gives up per game to each position** (the court's `AllowedTable`, exported: every stat the table
  carries with its figure and rank chip tinted by third, the window tabs '26-'27 · '25-'26 · L5 / L10 / L15 / L20 over
  it (`onWin`; the season table the projections read is the default), the league's average in a last row, Lg; a
  ranks-only grid for five stats stood there on 2026-10-30 for a day — Vincent: "I need the propfinder data above each
  court again like how we had it") and every active player's projection per stat (`ranges[stat].exp`) tinted soft / tough by the
  matchup at his envPos, a play over the floor ringed with its line and chance under the figure, a row opening the card
  — and "Show the courts and the tables" for the courts below and the five group tables. **Since that evening the games
  come first, open** (Vincent, after the courts gained the bar: "I don't see the courts nor the shuffle bars in the best
  plays tab", then "too many clicks. I need the games listed first along with the best bets"): `NbaBoard` draws the games
  before the ranked list, every game open (`closed` set in `NbaSlate`, Collapse all / Expand all in the head, `GameFold`
  takes `open` / `onToggle`), and an opened game shows **the matchup profile** (`components/nba/NbaProfile.jsx` = the NHL card,
  `components/nhl/MatchupProfile.jsx`, on `profile` from the board game; `lib/nba/profile.js` `gameProfile(g, defense,
  sides)` through `makeBoard({ profile })`; Vincent, 2026-10-31: "now do the same profile for the NBA board" — the
  firsthalfscore layout of 2026-10-30 and its offense / defense toggle are gone): the two teams side by side, **five rows**
  — Scoring (points a game with the threes and their share of its points), Rebounding, Playmaking (assists with the
  turnovers, 1st = the fewest), Allows (points allowed, 1 = the most, with the last ten and tightening / loosening at
  `TREND_DRIFT` = 5 ranks), Soft spots (the positions in the soft third it gives points, rebounds, assists and threes to,
  from the opponent side's `allowed` table, PropFinder's rank with the cheat sheet's tile blended, `rankBlend`) — each
  cell a word over one line with the rank phrases toned (`lib/picks/profile-words.js`, shared with the NHL's builder:
  `levelOf`, `badgeOf`, `cellOf`, `rankPart`; Elite · Strong · Average · Weak · Poor for an attack, Elite · Tight ·
  Average · Leaky · Very leaky for a defense; green = more points likely from that side's angle, red = fewer), the
  defense pill in each head, the game script and the expected points as the card's pill, both reads on the hover;
  **the game script** (`gameScript`; Vincent, 2026-10-31: "I need to know the game script. Will it be a fast paced game or
  not"): the two teams' pace this season from PropFinder (`paceStats` on its team objects → `pace` on the pull, `paceTable`
  in `lib/picks/propfinder.js`: possessions a game with rank and offensive / defensive efficiency, last season's for a team
  without a row, `held`), their mean against the league's — Fast / Average / Slow at `PACE_EDGE` = 1.5 — and the book's total
  and spread as the schedule carries them (ESPN's line, `odds` on the game), High / Average / Low against twice the league's
  points a game at `TOTAL_EDGE` = 5: the pill reads "Fast pace · high total 236.5 · DET -2.5 · 212 points expected
  · …", green (`tier: 'high'`) when both point up, red when both point down, the possessions on the hover; the game line
  carries the words too (`script` on the profile); a pull made before 2026-10-31 has no pace (the next pull adds it); the profile passes its own
  `title`, `legend` and head `sub` to the shared card. `__tests__/nba-profile.test.js`, `nba-profile-render.test.js`
  (`MOCK_OUT` pages `profile-nba-<theme>.html` for `tools/mock/screenshot-profile.mjs`); the Offense / Defense toggle that
  opened on Defense that morning (`profileView` held in `NbaSlate`, still threaded to the card and ignored there) is gone with the
  two views; the characteristics card stays as the fallback for a game
  without a profile and on the NFL board), then the two courts (each with PropFinder's table, the stat tabs and the
  shuffle bar, every player's projections, **who is out under the court** — Vincent, the same night — and the Tonight
  table), and "Show the team columns and the tables" folds the columns and the five group tables. A player listed day-to-day
  is no longer greyed on the court or in the Tonight table (`p.out`, not any injury listing). Class names `ir-gf-*`:
  the start screen owns `ir-game` / `ir-games`.
- **An opened game's Stat and Position pills are frozen under the header** (Vincent, 2026-11-13: "the top row of threes,
  rebounds etc should be frozen so I can easily toggle whenever I'm in the middle of the page"): `.ir-gm-detail > .ir-gm-picks`
  is `position: sticky` at `top: var(--nhlx-header-h)`, the header's height measured by `useHeaderHeight` in `NbaGames.jsx`
  (69 px at 1440, 77 px at 390, where the header wraps); it sticks only while that game's tables are on screen. On a phone
  each pill row scrolls sideways instead of wrapping, so the bar stays two rows (~96 px) high.
- **On the Games tab since 2026-11-11** (Vincent: "I don't see a best plays tab" — the courts and the Best plays board
  are off the page since 2026-11-01, so the court verdict, the chips' Q1 badges and the Soft spots list built for them
  were drawn nowhere): the **Soft spots list**, plain (`NbaSoftSpots` with `plain`: no Edge column, no prices, no
  break-even — Vincent's rule of 2026-11-01 for the page, "Remove the edge, implies, juice"; ordered by the board's chance,
  then the projection), headed the Games tab for a day and is **on Big games since 2026-11-11** (Vincent: "Move the soft
  spots to the big games tab"): a third switch beside Big games and Outliers (`VIEWS` / `SoftSpotsView` in
  `NbaBigGames.jsx`), cut to the head's picked game. **The head's game dropdown shows on Games too** (Vincent, the same
  day: "on the games tab I should be able to select the games from a drop down"): one `gameId` for both tabs; a picked
  game is listed alone and opened (`NbaGames` / `GamesInner` `game`), "All games" lists every game closed. Each defense's **"in all" pill reads as the verdict** (`AllowsVerdict` in
  `NbaGames.jsx`: "LAL **gives up a lot of points** · 121.4 a game · #2 of 30 · league 114.6", off `side.against.stats`, the
  pill's tint by third as before), and the **Q1 badge** sits after each name in the players' ladders and the stat lists
  (`tierRows` carries `q1` = the side player's `q1[market]`; none for PRA). The court pieces below stay for when the
  courts return.
- **The court head's verdict and the chips' Q1 badge** (Vincent, 2026-11-10, after the NHL rink's: "build the court
  headline verdict plus a Q1 badge"). The head: "CHI **gives up a lot of points** · 121.4 a game · #2 of 30" for the stat
  the court shows (`AllowsLine` in `NbaCourt.jsx`, `.nhlx-rk-verdict` shared with the rink; `side.allows` from
  `sideAllows(defense, opp)` in `lib/nba/profile.js`, set on every side in `makeBoard` through `profile.sideAllows`:
  PropFinder's team row `totals[opp].against`, last season's standing in early, ranked over the pull, 1 = the most), tinted by
  third — green "a lot of", amber "an average number of", red "few". The chips: a **Q1** badge on the name line for points,
  rebounds, assists and threes (`Q1Badge`; none for steals and blocks), `p.q1[stat]` from `q1Read(q1Book(results, { through }),
  player, opp)` in `lib/nba/quarter.js`, put on the board by `boardFor` in `lib/nba/store.js` (`withQ1Reads` over the season's
  stored ESPN results before the slate, `seasonResults`; the book kept while the date and the results (id + `storedAt`) are the same, the decorated games per built `board.games`, so their identity holds): the opponent's 1st-quarter
  figure allowed a game ranked among teams with `Q1_MIN_TEAM_GAMES` = 3, plus the player's own 1st quarter a game ranked in
  his ESPN group (guards / forwards / centers) with `Q1_MIN_PLAYER_GAMES` = 5, each by third (+1 / 0 / -1), the sum green at
  +1 or more, amber at 0, red at -1 or less, the read on the hover (the NHL's `periodRead` rule). Results stored before the
  1st-quarter lines were parsed (2026-11-01) have `q1Pts` null and are skipped; `firstBasketFor`'s re-read now also takes
  those (the ones ESPN had no plays for last), and `nba-data.yml`'s `what: q1` walks it until none remain. The 2026-11-10
  look (150 games from ESPN): a team gives up 28.2 points, 11.4 rebounds, 6.9 assists and 3.4 threes in a 1st quarter;
  CHI the most points (35.7), BOS the fewest (24.1). Colour only; `__tests__/nba-q1-allows.test.jsx`.
- The courts (`components/nba/NbaCourt.jsx`, the rink's basketball twin, drawn by `GameFold` behind the opened
  game's switch, above the five tables): per team a half court (50 × 47 ft, the basket on
  top) with five zones — PF · C · SF under the basket, SG · PG on the perimeter (`ZONES`; G joins the
  guards, F the wings, `layoutCourt`; PropFinder's depth chart places a player by his slot when the pull
  carries one — `depthChart` in `lib/picks/propfinder.js` reads `team.depthChart.positions[SLOT].players`
  (the NHL team objects' shape) into `data.depth[team][SLOT]`, `sidesOf` puts `slot` / `depth` on each
  player and orders the side starters first, the chip's badge reads "PG1", `lineup: 'propfinder'` on the
  side; else the roster position — three chips a front zone, four a back one, the rest listed under it) — each tinted by what
  tonight's opponent gives up to that position for the stat picked in the tabs above each court (Points ·
  Rebounds · Assists · Threes · Steals · Blocks, `COURT_METRICS`, one setting for the slate as the rink's Shots / Goals
  switch; steals and blocks since 2026-10-30, `LADDER_MARKETS` in `lib/nba/picks.js` and `SHUFFLE_MARKETS` carry them,
  so every player has a range and a ladder for both). **The card's order since that night: PropFinder's table with its window tabs, the Players picker, the stat tabs
  (Points to start) with the shuffle bar under them, then the court** (Vincent: "put the shuffle bar right
  under the propfinder table so I can see the table, the bar (incl type) and the court in 1 view"). **The stat's shuffle bar** (`CourtBar`, Vincent,
  2026-10-30: "a shuffle bar that I can move … the % displayed next to the player on the court"): the Shuffle tab's
  heights for the stat (`SHUFFLE_MARKETS`), one height per stat for the slate (`CourtShuffleProvider` in `NbaCourt.jsx`,
  wrapping the board in `NbaBoard.jsx`: the bar heights and the night's shuffle payload per stat — `GET /api/nba/shuffle`,
  read once a stat when a court first asks for it, every court sharing it), every chip carrying his chance to clear the
  bar from his shuffle row (`readAt` in `lib/picks/shuffle.js`, so the court's figure is the Shuffle tab's; the book's price
  beside it when a book prices that exact line; "out" or "no logs" for a player the shuffle has no row for; once the game is
  final his figure against the bar's line), the bar's note counting the side's players at 50% or better. **At the book's
  main line the chip prints the board's figure for that line** (`mainAt` in `shuffle.js`: `pAt` / `readAt` return `main.p` on the
  blend read when the height's line is the player's main line, `play: true` on the read, the rung's edge on it too; the
  Shuffle tab's rows the same; Vincent, 2026-10-31, "conflict": the strip said Schröder o2.5 rebounds 72%, the chip 3+
  80% on the same line — two reads of one line, the play's `chanceOf` and the ladder's rung; one number now). **On the
  NBA board that figure is the ladder's main rung** (`mainOf` in `shuffle.js`, `main.from: 'ladder'`, since the best bets
  rank by edge and the strip and the list read the rung there, `board.bestBy` on the binding; the game table's hit-rate
  read rides beside it as `main.hitRate` for the hover): the same evening Holiday at POR read 51% at 14+ (the play's hit
  rates, shrunk toward -133) and 39% at 13+ (the ladder) — a lower bar can never be less likely — so the chip is the
  ladder at every height and its chances fall as the bar rises; a board ranked by chance (the NFL's) keeps the play's
  figure at the main line, the tables' and the strip's number there. **Every chip
  shows his four projections** (`CHIP_STATS`: PTS · REB · AST · 3PM as P · R · A · 3P, the picked stat appended when it is
  steals or blocks, the picked one marked; `ranges[stat].exp` through `boardRead`; Vincent: "by default I need to see per
  player the projected number for points / assists / threes / rebounds"), so the chips flow in a column per zone
  (`.ir-court-stack`, no two overlap; `ZONE_MAX` three a zone, the rest under the court). **A row of the PropFinder table
  above the court pressed rings that position's chips and fades the others** (`onPos` / `hiPos` on `AllowedTable`,
  `is-hi` / `is-dim`; press again to show everyone; the **Players** picker under the table — All · PG · SG · SF · PF · C,
  Vincent, 2026-10-31: "an 'all' option to select all players" — does the same, All bringing every player back)
  over the tab picked beside them (**this season's table as PropFinder publishes it**, the default and the table the
  board reads, labelled by its years, "'26-'27"; last season's in full, "'25-'26", `allowed.prior` from
  `defense.prior`, a comparison only; then L5 / L10 / L15 / L20 = PropFinder's `lastNGames` rows as published,
  `defenseAllowed` → `defense.windows[l5]` with their own ranks (**a team short of N games this season reads its season row
  there**, `short` on the row, the note "ATL has played 8 games this season, all 8 here"; 2026-11-02, Vincent: ATL's L10 tab
  read last season's last ten, "10 GP", labelled "of last season (no games this season yet)" — PropFinder publishes no
  last-N row until a team has N games; last season's last N stands in only for a team without a game this season, and a
  window PropFinder publishes for no team in either season is no tab) and `league` = the league's average per position
  and stat; `windowsOf` / `tableFor` / `windowLabel` in the court, `zoneTone` by rank third, rank 1 = the most
  permissive), the zone's foot carrying the rank; **above the table, who is out tonight** (`OutLines`: the side's
  team then the opponent, from `side.out` = the injury report (ESPN's league feed since 2026-11-08, PropFinder's before) through `absentByTeam`, name, position,
  status and detail; Vincent's ask, 2026-10-27);
  every chip his **projection for tonight**: **the board's figure** (`ranges[stat].exp` on the side's
  player, `boardRead` in the court: `lib/picks/projection.js`'s `ownRate` = his season blended with his last
  ten at 0.65 / 0.35, this season's games alone (the cocktail's `windows` and `scope`), × `envFactor` = 1 + 0.6 × (the opponent's allowed at his spot over
  the league's average − 1) **on the season table**, counted at gp / (gp + 40) of itself for the games behind
  the table (`matchupK`), × the side's factor; `rate` / `matchup` / `team` /
  `env` ride on the range so the hover spells it out; green over the line, red under). **A window moves
  no figure** (Vincent, 2026-10-27: the shuffle said #26 PF × 0.96 and 15.8 for Randle at BOS while the
  court on L10 said #10 and 17.3, the chip's projection then following the window): the L5 / L10 tabs
  tint the zones and fill the table, the chip, the Tonight table, the shuffle's Expected and the card
  all show the one board projection, and the chip's hover says what the picked window would have read
  (`windowRead`); the shuffle's Matchup hover names the season table it reads. The chip also carries the
  book's main line and the chance for the stat (`playFor`: the over or yes side), ✓ when
  the cheat sheet names him (the hover names the file), flame / snowflake / soft spot (and a green "SG #2" badge
  for a regular in a top-five spot, see Soft spots), his projection
  alone when he has no line; above the court the opponent-allowed table (per position, every stat
  PropFinder's table carries, value + rank chip, the `nhlx-pfd-*` styles, the picked stat's column
  marked, the league's average on hover) and under it "Props by player": each player's projection, line
  and chance per market (PTS · REB · AST · 3PM · PRA) — no: the one table under each court ("Tonight",
  `PlayersTable` / `RangeCell`) reads per player and market **what he is expected to get, his
  floor–ceiling and the book's line with his chance to clear it** (`ranges[market]` on the player: `exp`
  = the ladder's centre, `floor` / `ceiling` = the quartiles of his distribution, he lands between them
  half the nights, `line` / `p` / `odds` = the main rung), the whole ladder in the hover; a ladder table
  was tried (2026-10-20) and read as a wall of numbers; the card draws the picked market's ladder as rung
  buttons over the bars. The data is `sides` on every
  board game (`sidesOf` in `lib/picks/board.js`: per team its players with their plays, `own` = his
  { l5, l10, season } averages per stat from his logs, and `ladders` per market (`ladderOf`, the markets in
  `LADDER_MARKETS` of `lib/nba/picks.js`: the book's rungs when the prop carries `lines`, else rungs by the
  market's `step` around the main line, two under and four over; each rung with his realistic chance of
  clearing it tonight — 0.7 his own distribution's tail over the rung (a normal centred on `ownRate` ×
  the opponent's `envFactor` at his spot from the season table, his spread over his last 82 games floored
  at a quarter of the projection, × 1 + 0.2 · 5 / (n + 5) in his first games, `upperTail`), 0.3 how often he
  actually cleared it (L5 0.1 / L10 0.3 / season 0.6, the season rate this season's from his first game), that
  share handed to the tail in his first games at 6 / (n + 6) (the cocktail's `ladderModel` / `empK` / `spreadA` /
  `hitWeights`; half and half before 2026-10-28; `wModel` on the rung is the tail's share); no price in
  the number, the book's price beside its rung; `model`, `emp`, `proj`, `sd`, `env` on every rung). **A side's
  projections add up to the team's expected total tonight**: the pull keeps every team's own per-game row
  (type Team, All) and what it gives up in all (`defense.totals[ABBR].for / .against`, `leagueFor`, the
  same held / blend rule); `sidesOf` reads the team's expected figure per stat (its own × the opponent's
  all-positions environment, damped) as `teamProj`, **a ceiling on the side's projections, never a lift**: only
  when the active players' own rates (the lifts and the without splits in) add up to more than it does the side
  scale down to it, `scale[stat]` (0.5 at the least; the combos on their parts), on the side and on every player;
  `projectFor(own, allowed, pos, stat, scale)` multiplies it in and the ladder's `env` carries it, so a roster of
  last season's shares on other teams no longer adds up to 150 points. Until 2026-10-27 the factor also lifted:
  the total pro-rated to the priced players' minutes (`coverage` in `lib/nba/picks.js`, `share` / `minutes` still
  on the side for the hover) over their rates, capped at 1.5 — the pull is odds-only, the rates never add up to the
  team, and the factor put the same ×1.5 on a non-shooter's threes as on the shooters' (Castle at 3.6 threes
  against a +800 book; Vincent: realistic figures, and an out player's production to his teammates, which the
  lifts above do player by player),
  the PropFinder players without a play too, and
  `allowed` = the opponent's rows with ranks, `league`, and `windows`, every cell carrying the cheat
  sheet's tile for it as `sheet` when the sheet has one, with `sheetValue` (the tile's rank placed on
  PropFinder's spread for the position and stat: the value the defense of that rank allows, `sheetValueOf`
  in `sidesOf`, a 30-team rank mapped onto the teams the table has) and `rankBlend` (the two ranks' mean,
  the court's tint). **The matchup is the cheat sheet first, PropFinder next, blended** (`matchupOf` in
  `lib/picks/projection.js`; Vincent, 2026-10-28: the sheets say how the matchups look, PropFinder adds
  the player stats, everything combined into one figure a player): the sheet's read is its tile on
  PropFinder's spread (`envFactor` of `sheetValue`), or on the standard spread without a table
  (`sheetFactor`: rank 1 × 1.09, the last × 0.91, `SHEET_SPREAD` = 0.3 damped by `ENV_WEIGHT`), PropFinder's
  its value over the league; with both the factor is their mean, with one it stands alone, so the sheet
  alone now moves the number (a pull without a defense table read no matchup at all before). The
  factor rides as `matchup` on the range and the shuffle row with `matchupFrom` { pf, sheet, from:
  'blend' | 'propfinder' | 'sheet' }, the court's zones and table cells tint by `rankBlend`, the shuffle's
  Matchup cell shows it, and the hovers on a zone foot, a chip, a card and a shuffle row name both reads
  (`sheetCheck` still says whether the tile reads the same third). Until 2026-10-28 the sheet confirmed the
  environment on a hover and never changed a number; or the sheet's tiles with ranks only when the
  slate has no pull. A row standing in from last season reads "last season" in place of the GP count. PropFinder's NBA team rows are per-game figures already (`rowsPerGame: true` in
  `propfinder-nba.js`; 2026-10-20 the table read 0.3 points a game after a second division), and only
  regular-season rows (`seasonType` REG) make a season table. **A player's season window is this season's from his first game**
  (`SEASON_MIN` = 1 in `lib/picks/board.js` and in the card; Vincent, 2026-10-27: this season, never last
  season's; last season's games, his last 82, stand in only until he plays, when the card's season tile
  reads "'25-'26"), the ladders' rungs' season rate the same. **A team's season table is this season's** as PropFinder publishes it, from its
  first game (Vincent, 2026-10-27: the Season table reads this season for every sport, never last
  season's; the ten-game hold and the games / (games + 15) blend that stood in `defenseAllowed` are
  gone); last season's row stands in only for a team without a game yet (`held: true`), and the
  court's row reads "last season" until then. Last season's full table rides along as `defense.prior`, the second
  tab on the court and the card ("'25-'26"), a comparison only; the team totals carry the last ten this season as
  `totals[ABBR].l10` and last season as `.prior` (the characteristics card's trend line). A chip shows the book's main line (`playerProps` in `lib/picks/propfinder.js`: of the lines a
  book flags main the one nearest his own last-ten average — a book flags its alternate ladder main too,
  which put Drummond on o1.5 points on 2026-10-20 — else the line priced both ways with the most books;
  the whole ladder rides on the prop as `lines`; preseason rows, seasonType PRE, are left out of the logs
  and the anchor — they put LeBron on o14.5 points; markets the board does not settle whose names carry a
  market's word — "Player Made Two Pointers", "Player Fantasy Score", "… Attempted" — are skipped by
  `NOT_A_MARKET`, the live pull of 2026-10-20 filed them under points and threes; **the main line is the one the
  book prices nearest a coin flip** — `balance` in `playerProps`, the over's implied probability with the vig split
  against 0.5 — before the one priced both ways by the most books and the one nearest his average: on 2026-10-29 the
  books priced their whole alternate ladders both ways and "the most books" put Wiggins, Dort and Merrill on o4.5
  points at 100% and -10421, Okongwu on o3.5 rebounds at -772; **a window of minutes is no game line** — "Points in the
  First 3 Minutes", "first5MinPoints", "points3min" are skipped as the quarters are (`WINDOW`), and a line under 40% of his
  own last-ten average (4 a game and up) stays on the ladder and out of the pick: 2026-10-30 the list's top read Coward
  o0.5 and Boozer o1.5 points, projected 14.6 and 23.5), one stat line, three
  chips under the basket and four on the perimeter (`ZONE_MAX`). PropFinder's NBA depth chart arrives as a
  JSON string in `team.depthChart.data` (`depthChart` parses it; `starter` = `nba_com_starter`, `injury` =
  `espn_injury_status`); usage comes as `usagePct`, a fraction, read as a percentage. "Pull PropFinder" sits in the board head beside Reload (the same call as
  under Data sources: `POST /api/nba/refresh?only=propfinder&force=1`).
- The player card (`components/nba/NbaPlayerCard.jsx`, the NHL card's layout; `NbaPlayerCardProvider`
  wraps the board, `useNbaPlayerCard()` opens it from any chip or "Props by player" row with
  `{ key, player, team, opp, venue, market }`): the top bar (logo, position, tonight's game, PTS /
  REB / AST a game this season), market tabs with the hit rate for the pressed split, the Over +
  line block with the board's chance, price and sheet check for that line (the line menu lists the
  book's ladder with its prices, his plays' lines and ±3 around the one shown; its "main" is the pull's line, `pricedLines`,
  whatever a book flagged; the w/o sentence, `withoutText`, says the split is not in the projection and names the w/o
  edge flag; the "tonight" hover names the recipe's rate × minutes when the board reads one, `ownText`) and his projection for
  tonight — the board's (`board` in the `/api/nba/player` payload: his entry on the slate's board from
  `boardFor`, `envPos`, `scale`, `ranges`, `ladders`, `plays`, so the card shows the same figure, ladder
  rungs and lines whichever view opened it, the shuffle's rows included; `projectFor` on the season
  table only for a market without a ladder; the tabs on the right — this season's table, last season's
  (`prior` in the payload), the windows — fill the allowed table and the hover says what that tab would read), the per-game bars against the line (`Bars`: green over, red
  under, the average pill), **the attempts behind them** (`ATTEMPTS`: 3PA behind threes, FGA behind points, an outline
  with "made/attempted" over each bar and an "Attempts" switch, on by default; a chip with the split's attempts a game and
  the percentage made; Vincent, 2026-11-03: "I need attempts in this view as well"; rebound chances behind rebounds and potential assists behind assists since 2026-12-23, "show them on the player's card graphs like we do with shots for nhl", the switch reading "Potential"; a game PropFinder tracked under the box score, about one in twenty on assists, draws its bar alone; `__tests__/nba-card-attempts.test.js`), **the position he played that night under every bar, on every split** (Vincent, 2026-12-16: "can we do the same for basketball", after the NHL card's "C2"): "PF" when he started there, "PF·B" off the bench (`nightLabel`; the hover says it in full, `nightText`: "Started at SF (RotoWire’s five)", "Off the bench at SF (SF4 on PropFinder’s depth chart)"), from each night's stored file (`nba/<date>/positions.json`, `nightsOfGames` in `lib/nba/night-positions.js`: his key, else his normalised name; a night whose file has him against another opponent than the log's places nothing). The nights come as `nights` on the `part=vs` request (`gameNightsFor` in `lib/nba/store.js`, six at a time, kept like the rest of a past night), so the card's own payload waits on none; the graph keeps the label row (H 244) while they load, 10 px under a narrow bar (`is-tight`). This season's logs only (last season's nights have no file): on the stored pull of 2026-12-16, 7,346 of 7,373 logged games placed, the 27 others cameos of seconds the box score leaves out, none against the wrong opponent; `__tests__/nba-night-slots.test.jsx` (Sam Merrill's last ten from the store). **His record at tonight's position**
(Vincent, 2026-12-16: "I need to see directly if a certain player performed well on that position, like how we indicate the
edge in a green bar under a player if someone is out"): the card's **"at SF" tile** (after the season's; his games this season
at the position he plays tonight, `posTonight` = the board's `envPos`, else his slot, else his roster position; `splitGames`
'pos' off the nights, so it appears once the `part=vs` request lands, and the splits table carries the row) and the **"at SF
edge o8.5 · 78% vs 52%" tag** (`PosEdgeTag`, the w/o edge's green look, under the player in the Games tab's lists beside the
w/o tag, `tierRows` → `posEdge`, the stat's widest; on the card over the w/o note). The flag is `posEdge` on the board's play
(`lib/nba/position-edge.js` `withPositionEdges`, added in `boardFor` after the Q1 reads, `positionEdgesOf` in `store.js`: the
season's nights six at a time, his logs from the slate's pull, kept on the games like the Q1 step): his record over the line
at tonight's spot beats the price's chance by `POS_EDGE.gap` 10 pts over `POS_EDGE.n` 8 games or more **and** beats his record
at his other spots (`POS_EDGE.other` 3 games or more there: one spot all season is no position split, only his season, which
the chance reads). A flag, not in the chance: on the stored nights of 2026-11-10 to 12-15 (531 player-games where the spot's
record said 10+ points over his whole record, the night's own position, a stand-in for the line his median so far) the spot
said 57%, his whole record 41% (44% with the season's drift), they landed 51%: about half the gap held, PRA and rebounds the
most. The board of 2026-12-16 replayed: 90 of 3,108 plays flagged on 35 players (the w/o edge 175); only the plays carrying
one get `posEdge` (the board goes to the page). `__tests__/nba-position-edge.test.jsx`. A past night with nothing to place is
now kept too (`nightPosMemo`, until a write under its date). The split tiles (L5 · L10 · L20 · season · vs opp · home / away; press one
  to draw its games), the splits table (GP, MIN, PTS, REB, AST, 3PM, PRA, over %), and on the right
  the opponent's allowed table (Season / L5 / L10 … tabs, his position marked, the league's average at
  his spot under it), **what other players at his position did against the opponent** (`VsPosition` in the card,
  `vsPosition` on the payload from `lib/nba/store.js` `playerFor` → `lib/nba/vs-position.js`; Vincent, 2026-10-31: "on the
  individual player card, I need to see what other players in the same position did"): the opponent's stored games this
  season before the slate (`datesWithData` + `seasonResults`), every opposing player who played with his line (MIN · PTS ·
  REB · AST · 3PM · PRA · STL · BLK), position tabs PG … C opening on his spot (`myPos`), the card's market column read
  against the card's line (green over, red under), his own games against them tinted ("· him"), the head counting the
  player-games, the average a player, how many cleared the line and the position's total per game beside PropFinder's table
  figure for it. ESPN's box score places a player only as G / F / C, so the positions come from the stored PropFinder pulls
  of those nights (`positionBook`: the depth chart's slot first, else the roster position, G → SG and F → SF as `envPosFor`);
  a player no pull knows keeps ESPN's group and shows at both spots it covers (`atPosition`, `WIDE` in the client-safe
  `vs-position-pure.js`), marked "· G" / "· F". The block comes in **its own request** (`/api/nba/player?part=vs` → `vsPositionCard`), fetched beside the card's,
  so the card opens on its logs while the season is read ("Loading what other players did against …" until it lands;
  2026-11-05, "the load of the player card takes too long": the card waited ~9 s cold on some 150 reads one after the
  other). `seasonResults` reads six nights at a time and each night's games together; a past night whose games are all
  final and stored is kept six hours (`nightMemo`, `NIGHT_TTL_MS`) and each past night's pull is kept cut to its
  positions (`pullMemo`), both until a write under the date (`pathRevision` in `lib/nhl-store.js`: the first-basket
  backfill rewriting a result drops its night). The read is kept ten minutes per opponent and date (`vsMemo`, two cards
  opened together share the read under way); `__tests__/nba-card-load.test.js`. **The players like him are washed purple** (Vincent, 2026-10-31: "mark the players in purple when they are
  similar to the player on the player's card"; the NHL card's violet look-alikes, the `--like-*` tokens): every player's
  averages this season before tonight from the same stored box scores (`seasonProfiles` in `vs-position.js`: minutes,
  points, rebounds, assists, threes a game, any opponent), the card's own beside each opposing player's (`likeHim`,
  `similarLine` in `vs-position-pure.js`: every figure inside his band — minutes ±20% (4 at least), points ±25% (3),
  rebounds and assists ±35% (1.5), threes ±40% (0.8), `LIKE_BAND` — read off `LIKE_MIN_GAMES` = 3); `like` { profile,
  alike } on the payload, the rows `is-like` (the market cell keeps its green / red), a line over the tabs ("2 players at
  PF like him · his line: …"), the look-alike's line on the row's hover. `__tests__/nba-vs-position.test.js` (the builder on the MIA at ORL fixture, the table rendered, the look-alikes) and "His
  lines tonight" (every play the board has on him, click one to draw it).
- **Each night's positions, stored** (Vincent, 2026-12-14, on the card's "What PGs did against CHA": "are we storing the final
  lineup after each game to find out if those positions really held true?", then "store nightly positions then run the PG
  test"). Until then `positionBook` gave a player one position for the season, the best slot any stored pull ever showed, so
  a guard listed PG1 for one night counted as a PG in every game; on this season's nights to Dec 13 the night's position
  differs from that book on about a quarter of the player-games. `nightPositions` (`lib/nba/night-positions.js`, pure) places
  every player who played a night by that night's word: RotoWire's five for a starter it named (the box score's `starter`
  flag; RotoWire was the closer five on 25 of 29 graded differences), else the night's depth chart (his lowest depth), else
  the night's roster position (G → SG, F → SF), else ESPN's group; each team keeps who started and whether RotoWire's five
  was that five (`sameFive`, `missed`). Stored at `nba/<date>/positions.json` (`ensureNightPositions` in `lib/nba/store.js`)
  by the refresh route once every game of the night is final (the overnight and morning `only=schedule` reads of last
  night; `force` when new box scores landed), and `only=positions&from&to` (token or admin) backfills a range (a pull is
  ~20 MB: ten nights a call). The card's rows read the night's position first (`vsPositionRows`' `nights`, `nightPositionsFor`
  builds an unstored night in memory from its pull, lineups and box scores, writing nothing), the season book after (a
  night that fell back to ESPN's group yields to a pull that knows him); the hover names the source ("PG in RotoWire's
  starting five that night"). `__tests__/nba-night-positions.test.js`. The PG test it was built for
  (`docs/audits/2026-12-14-nba-position-share.md`): the PG weakness is real (CHA gives PGs 9.7 a game with nightly positions,
  37.9% of its assists, the league 33.7%) but adds nothing on top of the board's projection (assists at PG −0.36, z −1.4),
  the cell at his spot reads weaker than all positions, and the board as shipped beat every refit on Nov 24 – Dec 13: **the
  matchup stays on all positions** (with the position's last ten at ^0.18).
  **The green lane, checked and not taken** (Vincent, 2026-12-17: "Can you see if the green lane is applicable for nba?", after
  the NHL's shots lane shipped): a player whose opponent is top 10 of 30 at his night position (`positions.json`) on every cell of
  the stat in PropFinder's Defensive Matchups as stored before the night (`propfinder-defensive-matchups.json`, from Nov 8),
  against the scorecard's graded projections (`rows=1`), Nov 8 – Dec 16, 37 nights, 27,000 player-night markets. Over his own
  average the lane is real but small (points PTS · 3PM · 3PA · FTM +4.6% against +0.6% for the rest; rebounds +1.7% against
  −3.1%; the full lane PTS · REB · AST · 3PM · 3PA about +4%; assists and threes ~0) — the NHL's shots lane is +14% — and the
  board's matchup already carries most of it: over the board, assists, threes and PRA nothing; points +3% to +5% but bench
  players only (starters +0.1%, +1.1%); the full lane's rebounds +6.3% (z 1.7, both halves, starters too) on 231 nights, the one
  to recheck; ~60 checks, none holding at z 2 in both halves and among starters. Against the book the lanes' main overs lose as
  much as the rest (points −12% ROI against −9%, threes −18% against −13%; rebounds −9.5% against −14.5%). No term, no flag.
  **The rebounds lane against every book** (Vincent, same day: "Check the rebounds lane for nba against the book lines";
  `book-lines.json`, the latest snapshot before the first tip, Nov 24 – Dec 16, 21 nights, 1,819 player-nights): the
  consensus line's over at the best book lost in the lane too (rebounds cell top 10 −6.5%, the rest −12.1%; top 5 −15.5%; the
  full lane −7.7%), the halves disagree (−2% / −11%), and on the lines priced both ways the lane's over landed 44.6% against a
  fair 49.1% (the rest 43.4% / 49.0%); the plus-money ladder rungs lost in every band but one (+3% at +350 – +600, 108 rungs).
  Not a bet. Seen beside it: the **unders** of the lines priced both ways landed 56.2% at the consensus price, +9.1% on 378
  (+5.4% / +11.7% by half; lines 4.5+ +15.8% on 209, 0.5 – 3.5 +0.8%); lane or not alike. 21 nights; not acted on.
  Data: `GET /api/nba/player?key&date` → `playerFor` in `lib/picks/store.js` (the slate's PropFinder
  pull: his logs newest first, his props with their ladders, the game, the opponent's rows with ranks,
  `league` and `windows`); the plays ride in from the opener. The pull goes through RotoWire's lineup outs and the box
  scores as the board's does (a player the lineups rule out is Out on his card, his teammates' cards read without him), and
  the payload's `board` entry carries the side player's `woSplit`, `out`, `minutes`, `lineup` and `recipe` (until 2026-11-30 the
  with / without glance vanished as the payload landed). Hit rates and splits are
  computed in the card (`hitRate`, `splitGames`: season = this season's games from his first,
  else his last 82). Usage rate, rebound chances and potential assists (PropFinder's
  player-summary figures) are read per game row as optional `FIELDS` (`usg`, `rebCh`, `potAst`;
  `optional: true` reads null when the row lacks the key, so an unknown spelling shows as "—" on
  the card and in the pull's unread list, never as 0) and averaged per split in the top bar and
  the splits table.
- **Everything PropFinder sends is loaded** (2026-11-01, Vincent: "do the same for the NBA board", after the NFL's; the
  pull's markets printed in full by `nba-data.yml`): the items are filed by PropFinder's own category first
  (`CATEGORY_MARKETS` in `propfinder-nba.js`), the NBA's skip rule narrowed to the fantasy score and the first basket
  (`notAMarket`; `NOT_A_MARKET` had kept the shooting lines from being read as points or threes, now each is its own
  market), and **new markets** in two groups (`lib/nba/markets.js`): Shooting (field goals made / attempted, two-pointers
  made / attempted = the field goals less the threes, `derived` in `espn.js`, threes and free throws attempted) and
  1st quarter & first minutes (1st-quarter points, rebounds, assists, the points in the first 3 minutes: `q1_*`, `m3_pts`,
  the full game's matchup table; `periodOf`, now `lib/picks/periods.js` shared with the NFL, reads "1st 3 Minutes …",
  "… - First 3 Minutes", "first3MinPoints", "points3min" as `m3`, a window without a market — the first five — off).
  The game rows' new sparse fields: `q1Pts` / `q1Reb` / `q1Ast` / `q1Tpm` / `q1Min`, `pts3m`, the first-basket flags
  (`firstFg`, `firstPt`, `firstTeamFg`, `firstThree`: loaded, the First Basket tab's model still reads ESPN's openings),
  `starter`, `passes`, `contestedReb`, `deferredReb`, `techFouls`, `blockedAtt`. **ESPN grades the first quarter off its
  play-by-play** (`periodLines` in `lib/nba/espn.js`: the scorer first among a scoring play's participants, the assister
  second when the text names one, the rebounds off the rebound plays, the first three minutes the clock from 12:00 to
  9:00; on POR at UTA, 2026-10-31, every player's points, rebounds and assists summed over the four quarters equal his box
  score; a summary without plays leaves them null, ungraded). **The rest is kept as sent** (`keepExtra`, as the NFL's:
  `nba/<date>/propfinder-extra/<ABBR>.json` + `index.json`, `GET /api/nba/propfinder?date&player|team`), with **every
  rostered player the odds-only call leaves out** (`rosterExtra`: a second players call without `withOddsOnly`, two teams
  a call, each answer cut to the unpriced players; `offBoard: true` and his logs in the board's row shape) — kept with the
  extra and, **since 2026-11-02, on the board too** (`rosterOnBoard` in `propfinder-nba.js`; Vincent, of IND with ten players
  out: "why the hell do I only have 2 players listed for Indiana???" — the players taking the absentees' minutes had no
  lines yet, so the odds-only board had no row for them): every rostered player of the slate's teams is a side player with
  his logs and no lines (`props: []`, no play, off `best`), with ranges, ladders and a shuffle row, so the Games tab lists
  him with his projection; the minutes, the team scale and the vacated lifts now read the whole roster, as the audits'
  replays (every player of ESPN's logs) always did. The Games tab and the stat lists keep every active player with a
  projection, a mark or not (`tierBoard(…, { keepAll: true })`, "—" in a tier he does not reach; `ladderBoard(…, { keepAll:
  true })` the same on the book's rungs until the shuffle loads — that line, copied in without the option, threw
  `keepAll is not defined` and broke `/nba#reb` on a past night, 2026-11-07); the Boards tab still
  lists only players with a mark. The game rows' kept
  figures are everything but the board row's own keys (`ROW_KEYS`: the win, the margin, the division game are kept too,
  the NFL's as well). `__tests__/nba-propfinder-all.test.js` (every market name of that pull; the play-by-play of POR at
  UTA, `fixtures/espn-nba-summary-por-uta.json`), `nba-propfinder-pull.test.js` (the pull against a stand-in API).
- **First basket** (`#firstbasket`, `components/nba/NbaFirstBasket.jsx`, `GET /api/nba/firstbasket?date[&backfill=0]`,
  `firstBasketFor` in `lib/nba/store.js`, the model in `lib/nba/firstbasket.js`; Vincent's ask, 2026-10-27, after
  PropFinder's First Basket page): who scores the first field goal of each game (both views grade a finished game's rows;
  the score is held to 100). ESPN's summary carries the plays, so
  `parseOpening` in `lib/nba/espn.js` stores with every box score an `opening` — the tip (the two jumpers, who gained
  possession, by team), the first basket (scorer, team, 2 or 3), the first points (a free throw counts) and each team's
  first shot (`__tests__/fixtures/espn-nba-summary-plays.json` is DAL at MIA of 2026-10-26, trimmed); results stored
  before it lack it and the tab's load reads a dozen of them again from ESPN each time (`MAX_BACKFILL`, `missing` in
  the payload says how many remain; a summary without plays is marked `openingMissing`, once, and not rewritten on later loads). The tab's record is the
  nights before the slate (`r.date < slate.date`), so a finished night's list is never re-ranked with its own first basket;
  `countedGames` leaves out preseason games and games that will never be final (postponed, cancelled; `parseScoreboard`
  drops those events), and a stored night with nothing to grade is neither stored nor counted missing. The season's record
  (`firstBasketRecord` over the season's stored results, ten minutes a cache): per player (ESPN id, joined to the pull
  by `normName`) his starts, first baskets, first points, first shots and jump balls won / jumped; per team its tips,
  first baskets scored and conceded; and how often the team with first possession scored first. Each starter (the
  depth chart's: the nba.com starter flag, then depth 1 a slot; the five most-played pulled players without a chart,
  `startersOf`; the out left aside, the overrides in through `pfFor`) gets P(team first) × his share: P(first
  possession) is the starting centre's jump record ((won + 2) / (jumped + 4), `TIP_K`), the team's tip record standing
  in, half without either, × `FIRST_POSSESSION_EDGE` = 0.57 (the season's own share once 40 games are on record); his
  share is his field-goal attempts among the five starters × his finishing (`FINISH_WEIGHT`), moved toward his first-shot
  share this season at n / (n + `SHARE_K`), the five normalised; his own first baskets over starts blend in at starts /
  (starts + `OWN_K`). The chance carries its fair price and the book's first-basket price when the pull has one
  (`firstBasketOdds` in `lib/picks/propfinder.js`: the items naming a first basket / first field goal, not a team's or
  first points, the best price as `firstBasket` on the player, never a market), with the edge; the score is the chance
  × 4 on 0–100. Once stored, who scored first, the first points and the tip are on the game and the rows are graded.
- **The first-basket picks' season record** (the tab's "Record" view, `GET /api/nba/firstbasket/results[?backfill=0]`,
  `firstBasketResults` / `gradeFirstBasketNight` in `lib/nba/store.js`, the grading shared with the NHL's first goal
  and the NFL's first touchdown in `lib/picks/first-results.js`, drawn by `components/picks/FirstResults.jsx`; Vincent,
  2026-11-14: "the season track record for all three"): how often our top pick scored the first basket, the top three
  and five, what the list said such picks were worth and a pick at random, every name by the chance given (said against
  scored it), and the games one by one (the scorer, his place on our list, our top pick). **Each night is graded as a
  reader had it that morning**: the record (tips, first shots, first baskets, starts) from the season's results before
  the date, the starters and attempts from the date's own pull; graded once the night is whole (every game final with
  its opening read) and stored at `nba/<date>/first-basket-results.json` (`FIRST_RESULTS_VERSION`), `FIRST_RESULTS_BACKFILL`
  = 8 nights a load, the rest in `missing`. A pull taken after the night's first tip is marked `latePull` (its game
  logs may hold the night itself; counted on the payload), a night without a pull `noPull` (no list, nothing graded).
  `__tests__/nba-first-results.test.js`, `__tests__/first-results.test.js`.
- **Boards** (`#boards`, `NbaBoards` in `components/nba/NbaBoard.jsx` → `components/picks/Boards.jsx`, the pure builders in
  `lib/picks/boards.js`; Vincent, 2026-11-01, with his own NFL lists as the form — "Best Receiving Ladders · 1. Puka Nacua
  100+ / 110+ / 125+" —, then "I don't care about edge etc… I just want to know what I should bet on: 10+ points (strong),
  20+ points (lean), 30+ points (thin)" and "TD candidates we should list with chance%"; the NBA's built here, the NFL's
  elsewhere): per stat a numbered list across the slate (`NBA_BOARDS`: points, rebounds, assists, threes, PRA), each player
  with **the highest round mark he clears at each tier** — `TIERS`: strong 70%+, lean 55%+, thin 40%+ on the board's chance
  (`tierOf`), a mark shared by two tiers listed once at the stronger — "15+ strong · 20+ lean · 25+ thin", ranked by the
  strong mark, then the lean, then the thin. The marks are round (`step` per spec: points and PRA by 5, rebounds,
  assists and threes by 1 — rebounds and assists were by 2 until 2026-11-13, when Vincent asked "why is lean empty?":
  two assists apart the chance drops ~30 points, past the 15-point lean band, so lean was mostly blank; "switch assists
  and rebounds to steps of 1") and read off the shuffle's payload (`tierBoard`: `GET /api/nba/shuffle?date&market` per
  stat, fetched by the tab, every height read with `pAt`, the court's and the Shuffle tab's figure); until it arrives the
  board reads the book's ladder rungs (`ladderBoard`, `round: false`, the note says so). No price and no EV on the line
  (the price on a mark's hover). **Double-double candidates** (`candidateBoard`, the NBA's touchdown list) by his chance
  alone, coloured by tier. A player out is off the boards, a game-time decision reads "if he plays" and thin minutes
  "if role confirmed" (`caveatOf`); `PER_BOARD` = 10 then "Show all"; the head's game dropdown cuts every board to one
  game (`gameId`); a name opens the card. **Every line carries the matchup its projection reads** (`matchupOf` /
  `matchupText` in `boards.js`; Vincent, 2026-11-01: "I also need to know the matchup from propfinder / cheat sheet so I
  know where the projection is coming from"): his spot (`envPos`), PropFinder's rank there on the season table the
  projection reads ("PF #3", tinted by third, 1 = gives up the most), the last ten ("L10 #5") when PropFinder published
  it, the cheat sheet's tile ("✓ sheet #4" when it sits in PropFinder's third, "✗" when not) and the factor on his rate
  (`ranges[market].matchup`, "×1.06"); the hover names the figures, the league's average and whether the factor is the
  sheet and PropFinder blended or one alone; "no table" when the pull has none. `__tests__/picks-boards.test.js`.
- **The learned read** (Vincent, 2026-11-13: "put in some REAL effort to improve our accuracy";
  `docs/audits/2026-11-13-nba-model.md`): gradient-boosted trees per stat (points, rebounds, assists, threes) blended half
  and half into the board's projection. `lib/nba/model.js` (pure): `modelFeatures({ games, season, pos, starter, mates })` —
  110 figures: his production a minute at four memories, his minutes, his windows; tonight's role and his minutes in it; the
  teammates out (`out_*`) and back (`back_*`), each one's share of his last twenty games against whether he plays tonight ×
  what he produces — `predictTrees` / `modelRead` (the trees' sum is the log of the projection) and `modelFactor` (the blend
  as a factor on the board's figure, ×0.6–1.6). The binding passes the functions (`learned` on `makeBoard`, `lib/nba/picks.js`);
  the trees come as `model` on `buildBoard`'s arguments — `lib/nba/store.js` imports `lib/nba/model-trees.json` (0.9 MB, server
  side only: never import it from `picks.js`, which the pages load) — or as the cocktail's `model` in the replay. In `sidesOf`
  the ladder of each of the four stats is built, then built again on its environment × the factor, so the centre, the range,
  the rungs and the shuffle carry it; PRA moves by its parts; `ranges[market].model` = { factor, before, pred } (the card's
  hover). **The training file is the replay's** (`nba-audit.mjs --features` writes every player-night's features with this
  function; `tools/audit/nba_model_fit.py` fits and writes the trees and the parity fixture), so the site and the fit cannot
  drift. Replayed with trees trained on earlier seasons only: points 4.862 → 4.814 (2025-26) and 4.783 → 4.737 (this
  season), PRA 6.239 → 6.143 and 6.178 → 6.099, rebounds, assists, threes and the ladders' Brier all better. A file, not a
  job: refit monthly (README). `__tests__/nba-model.test.js` (LightGBM's own answers on eight player-nights, the features,
  the blend on the board).
- **PropFinder's data pulled and used** (Vincent, 2026-11-24: "fix the fact that we are actually pulling AND using the
  propfinder data for our predictions"; branch `claude/nba-propfinder-data`):
  - *Five books, both sides.* The players odds call sends `sportsbooks=` (the `BOOKS` list, `oddsBooks` option): it had sent
    none, and every stored rung (24,800 priced, Oct 20 – Nov 23) was one book, DraftKings Pick 6 (a pick'em product: overs only,
    median main over about −150, lines as low as 0.5 points). `priced()` prefers a sportsbook's line over a pick'em one
    (`isDfsBook`, `dfs: true` when only a pick'em priced it), shops the best over and under, and de-vigs each book's pair into
    `fair` / `hold` / `fairBooks` (the rungs' `noVig`). The pull reports `oddsBooksSent` and `oddsBooksSeen` (per book: items,
    unders, pick'em), logged by `nba-data.yml`. **Undone 2026-12-01** (Vincent: "make the NBA call match the NFL's"): named,
    the call came back with other books than the five and no unders from any (the Dec 1 pull), where the NFL's call, naming
    none, gets them; the NBA players call names no book now (`oddsBooks` off; the games payload and Defensive Matchups keep
    their lists). The pulls run from the server's scheduler, so the books report is in `/api/site/scheduler`'s `nba-*` runs
    (`oddsBooksSeen`), not the workflow's log.
  - *Line history.* `lastLines` is read (`row.last`, its shape logged in `fieldsSeen.sample.lastLines`); every prop keeps where
    it opened across the night's pulls and a started game keeps its pre-tip lines (`lib/picks/line-history.js`, the store's
    `lineHistory`); a pull at 6:40 PM ET (`nba-tip` job, `nba-data.yml` 23:40 UTC) gives the close. The scorecard's ladders
    carry `moves` (the main lines that moved, with the board or against it).
  - *Opportunity read* (`OPPORTUNITY_READ`, board.js `oppRatioOf`): usage for points, rebound chances for rebounds, potential
    assists for assists; his last 40 games' opportunity at his conversion pulled toward the slate's, as a ratio on the
    projection (0.8–1.25), combos on their parts (`ranges[market].opp`, predictor rows' `oppRatio` / `oppBase`). It moves the
    centre only by `calibration.opportunity[market].w`, learned by `fitOpportunity` (grid 0–0.6, 400+ player-games, must beat
    the projection's miss on both halves of the nights): 0, the projection unchanged, until the graded nights say so.
  - *Edges off the board's own number.* `edgeRows` reads the ladder before the line blend (`edgeLadders`) and the rung's own
    chance where the book anchor printed the price's (`own`: its calibration alone), both sides; a market's best bet needs
    `EDGE_MIN` (0.08 for every market for now; since 2026-12-14 the site's best bets read the market read's chance, floor 3
  points, below). The stored nights cannot set it per stat: their lines are pick'em lines (the
    "points edge 10+ paid 32%" of the Nov 13 audit came mostly from 0.5 to 7.5 point lines on bench players).
  - *Games payload.* The pull asks `/NBA/v2` once (`gamesPayload`) and reports its fields (`gamesSeen`): whether PropFinder
    carries a spread, a total or the starting fives. Injuries stay ESPN's (PropFinder's injury routes answer 404).
- **The book's line in the projection** (off since 2026-12-14: `lineBlend: null`, the market read below; the cocktails before it
  keep it) (Vincent, 2026-11-13: "check whether the odds from propfinder can help us find
  opportunities"; `docs/audits/2026-11-13-nba-odds.md`): `LINE_BLEND` = { pts: 0.5, pra: 0.5, band: [-160, 130] } on the
  cocktail (`lineBlend`): the points and PRA centre moves half way to the book's main line where its over is priced inside the
  band, after the learned read, the ladder built again (`ranges[market].lineRead` = { factor, before, line, odds }, the card's
  hover). On the site's 23 graded nights: points 4.926 → 4.850, PRA 6.347 → 6.186; the other stats' half-point lines are too
  coarse and are not blended. `buildBoard({ lineBlend: false })` is the board without it (the older arithmetic tests use it).
  The same audit: the stored odds are overs only from one book, blind overs lose 16%, the board's edge sorts them (−22% to
  +22%) and only an 8+ point edge paid (234 bets); no under price is stored, so the under side cannot be graded.
  `.github/workflows/nba-odds-export.yml` + `tools/audit/nba_odds.py` (the scorecard's `rows=1`: every rung with `odds`,
  `underOdds`, `books`, `proj`, `actual`).
- **Projected · Floor · Ceiling for every player** (Vincent, 2026-11-13: "I still don't see always, the projected, floor,
  and ceiling for all players"): the Games tab's and the stat lists' table (`TierTable` in `NbaGames.jsx`) reads Proj ·
  Floor · Ceiling · Strong · Lean · Thin — the floor and the ceiling were the projection's hover, which a phone does not
  have — and `withEveryone(board, rows, { market, gameId })` (`lib/picks/boards.js`, called by `tierRows`) adds every active
  player the shuffle has no row for: a player with no ladder for the stat (no made three in his logs: `ladderOf` returns
  nothing) reads 0 with a 0–0 range, one without a game in the pull "—" and "no games yet" (`noLogs`); the out and the idle
  stay off. `__tests__/picks-boards.test.js`.
- **The big players, measured** (Vincent, 2026-11-13: "still too conservative … big players in favorable matchups as well
  as injury impacts"; `docs/audits/2026-11-13-nba-stars.md`): the board's centre and its chances land for the stars, and run
  a point high in a soft third or with a teammate out; no setting to tune (the learned read above is what came of it). The thresholds behind a mark ("what it takes":
  3+ threes at 7.4+ attempts and 2.8+ made a game → 60%) are in the audit. Open, his call: the ceiling read off (the one
  measured gain), a ceiling that means one night in ten.
- **Only who plays is listed** (Vincent, 2026-11-10: "I see a lot of players that are not playing still listed … I only need
  the players listed that will be playing"): `idle` on a side player (board.js `idleOf`, the cocktail's `idleGate`): the team
  has 3+ games this season, he averaged under 5 minutes over its last five (a game he sat counts 0), no book prices him, he is
  not in RotoWire's five, and he is no regular back from an absence (20+ a game this season over 3+ games). The idle and the
  out are off the court's chips and Tonight table, the Games tab (`ladderBoard` / `tierBoard`), the boards and the shuffle;
  the out stay in the lines under the court. A flag only: the minutes, the ceiling and the out reads are as before.
  **Since 2026-11-13 also off the Outliers and Big games lists** (`nbaOutliers` / `nbaBigGames` in `lib/nba/big.js`) **and the
  cheat sheet's matchups** (`lib/nba/sheet-matchups.js`), which had skipped the out alone (Vincent: "these are all invalid
  statements. We really need to do a better job in looking at the expected lineups"): the Outliers' assists listed Kevin Porter
  Jr. (MIL, 27 min) and Elfrid Payton (SAC, 21 min), both free agents per ESPN with preseason games only this season, Kam Jones
  (preseason only) and Nikola Topic (no game), at last season's minutes.
  Box scores 2024-25 to now: the full roster 89.5k player-nights (half under 10 minutes), the gate 60.3k, hiding 4.9% of
  those who played 10+ before the five and the lines keep theirs. `__tests__/nba-star-out.test.js`.
- **A star out** (Vincent, 2026-11-09: "Reaves had 40+ points … Doncic was out … our model was still way too conservative";
  `docs/audits/2026-11-09-nba-star-out.md`): the board had Reaves at 19.4 because Doncic was not on ESPN's report, so nobody
  was lifted and the ceiling cut LAL 12% for his 40 a game. Now RotoWire's lineups sit who the report missed (`lineupOuts`),
  every out player of this season lifts each teammate by the share of his memory they shared (`outRule: 'overlap'`), and the
  ceiling sums the lifted rates (`ceilingOut`); the bullet in `picks-core.md`. 2025-26's out nights had run 0.73 points low;
  points 4.88 → 4.84, PRA 6.30 → 6.22. Measured and not shipped: the second option taking more than his share (the box
  scores say less: the lift is biggest for the small shares, through minutes), the opponent's absences.
- **Teammates out** (`#out`, `components/nba/NbaOutBoosts.jsx`, `lib/picks/out-boosts.js`; Vincent, 2026-11-23, with the
  card's "With and without each teammate" table showing Grimes at 26 → 37 minutes and 8.0 → 25.5 points in the 4 games
  Reaves sat: "I need to quickly see this", then "I don't see the badge. I need a separate view with all players that have
  an advantage bc another player is out"): `outBoostsOf` (called at the end of `buildBoard`, `board.outBoosts`) pairs every
  player out tonight (each side's `out`) with every active, non-idle teammate and reads the teammate's season with and
  without him off the pull's logs (`boostOf`: this season's REG games he played, split by `gamesPlayed` of the out player,
  3+ games together, 1+ without; min / pts / reb / ast / tpm / pra), the card's figures; each pair one row with tonight's
  `proj` (the board's `ranges` exp and line). **Every column sorts** (Vincent, 2026-11-24: "make sure I can sort";
  `sortBoosts`, the Outliers' `SortHead`): Player, Out, GP w/o, each stat and Tonight, a second click flips it, nulls last;
  a stat sorts by the gain or, with the "by avg without" pill, by his average without the teammate. Minutes by the gain,
  descending, on open. "Gains only" (on the sorted stat) and "2+ games without him" on by default, the head's game
  dropdown; under 640 px the Out and GP columns fold under the name. A row opens the card. The chip's
  badge ("w/o Reaves +11.3 min", `woBadge` in `lib/picks/without-glance.js`, beside the soft-spot badge) reads each side
  player's biggest `big` pair (`woSplit`: 2+ games without, 4+ minutes or points either way, `OUT_BOOST`) and the card
  opens with its line (`woLine`). The first version read the board's `withoutOf`, which the NBA's recipe never feeds
  (`withoutSplit: false`), so no badge showed; the pairs come from the logs directly since. **Not in the projection**
  (Vincent: "Test it yes"; `docs/audits/2026-11-23-nba-own-without.md`): his own average without the out players,
  blended into the board's read at n / (n + k), is best at k = 32 (noise-level) on points, rebounds and minutes and not at
  all on assists and threes over 2024-25 to now; splits of +8 points said 18-22 and landed about 15, the board said 16. The
  tab's legend and a big split's line say so. `__tests__/nba-without-glance.test.js`.
- **Without a player** (`#without`, `components/nba/NbaWithout.jsx`; Vincent, 2026-12-23: "For nba, I need to have a without
  player x tab"): Teammates out lists the players already ruled out; here any player of tonight's teams is picked (team, then
  player with the games he missed), and every teammate's season with him → without him is the table (`StatCells`, `sortBoosts`
  shared with Teammates out), with the team's games without him by date. `GET /api/nba/without?team&date` sends the whole team
  at once (`teamWithout` in `lib/picks/out-boosts.js`, `boostOf`'s pairs), so a change of player asks nothing. Opens on the first
  team with a player out and on that player, else the most minutes with a game missed. **One rule for every with / without
  figure** (Vincent, 2026-12-23, on a card with November 2024 bars under a "w/o Shamet + McBride + Clarkson" tile: "It needs to be
  consistent on the player card"): this season's regular-season games for this team (`seasonRows` over `teamRows`; `teamSeason`),
  here, on Teammates out and the chip's badge, and on the card's w/o tile, its teammate table and the w/o edge (the cocktail's
  `withoutSeason`, passed to `withoutOf`). The card's Home / Away tile counts the season tile's games too (it was every logged
  season: 30/102 beside 11/24), an away game being one without the home flag (PropFinder leaves it blank: the Away tile was always empty); L5 / L10 / L20 and "vs OPP" still cross seasons. The w/o edge keeps its 15 games, now of
  this season: Dec 23's board flags 20 lines on 6 players (92 on 30 before). No projection, ladder or chance moved (Dec 21–23 replayed). **A tile per teammate out**
  (Vincent, same day, of the card's green "Without Melton" line: "whenever that text comes, I need to have a separate tab"): beside the
  combined w/o tile, which needs a game without all of them at once, each one out tonight has his own "w/o Melton" tile and
  splits row (`outTiles`, `withoutEach` on the card's payload, span `wo:<key>`), the line's teammate first; pressed, his effect (with → without, every stat) is written under the tiles. The
  chip's badge is on the Games and stat lists' rows too ("If we have a badge in the list, we need a separate tab with the player
  out effect"): wherever the badge is, the card has the tile.
  **The group tile** (`outGroup`; Vincent, of da Silva with Wagner, Richardson and Bitadze out: "Why are we not combining them if
  they are all out?"): he had no game without all three, so no combined tile; when that is so, the largest group who sat the same 2+
  (`GROUP_MIN`) of his games has a tile, "w/o Wagner + Richardson", beside the single ones.
  **Each stat has its own badge** (`woBy`, `splitFor`; Vincent, of Karl-Anthony Towns: his card had the tile, the Rebounds list no
  badge, since minutes and points alone counted): the teammate whose absence moved that stat most, over 2+ games by `STAT_BIG`
  (pts 4, reb 2, ast 2, 3pm 1, pra 6: twice the card's tint), else the minutes / points one; the card's top line and first tile follow the market. The games before a player joined count as games without him. **Tonight** is the board as it
  stands: picking a player does not project the night again without him, and the legend says so. `__tests__/nba-without-player.test.js`.
- **Odds on the Big games tab** (Vincent, 2026-11-24, of the rebounds list: "can you add the odds here"): under each mark's
  chance its fair odds (`fairOdds` in `lib/nba/big.js`, the American price at which the chance breaks even, rounded to 5) and,
  where a line of the pull sits at the mark, the book's price with the board's edge in points (`odds[mark] = { fair, book }`
  on each row, read off the ladder's rung at mark − 0.5 as the Outliers do; `OddsLine` in `NbaBigGames.jsx`). PropFinder sends
  each book's main line, not its alternate ladder (every market of the 2026-11-20 / 22 / 24 pulls held one line), so the book's
  price shows only where the main line is at the mark (Jokic's o11.5 rebounds at −152 under 12+). `__tests__/nba-big.test.jsx`.
- **The matchup on every row of the stat lists** (Vincent, 2026-11-24: "add the matchup per player in each of the rebounds,
  assists, threes and points views"): a Matchup column after the player in `TierTable` (`NbaGames.jsx`; the Games tab's
  table too), the old Boards tab's chip (`Matchup`, now exported from `components/picks/Boards.jsx`) off `matchupOf`
  (`lib/picks/boards.js`, put on each row by `tierRows`): his spot, PropFinder's rank for the stat this season ("PF #3",
  green soft third, red tough third, 1 = gives up the most), the last ten's rank, the cheat sheet's tile ✓ / ✗ and the factor
  on his rate; the hover says it in words. **Threes read the makes and the attempts** (Vincent, 2026-11-24: "for threes i
  need to see the matchup for actual 3pm and 3pa"): `matchupOf` adds `att` (`ATTEMPTS` = { tpm: 'tpa' }, the 3PA the opponent
  gives up to his spot, season and last ten, off the same table), drawn as a second row (3PM, then 3PA). `__tests__/nba-games.test.jsx`.
- **The stat lists' top 10, graded** (Vincent, 2026-11-24: "reduce the number of misses in the top 10 … see if any patterns
  can be detected"; `docs/audits/2026-11-24-nba-top10.md`, `tools/audit/nba_top10.py`): the site's own boards rebuilt from a
  copy of the store (`nba-store-dump.mjs`, then `nba-store-top10.mjs --calibrate`, Oct 21 – Nov 23) and 2025-26 replayed
  (`nba-audit.mjs --marks-all`). The marks land at the chance they state or better (strong 79–84% on the site's boards); a
  night shows 7 (points) to 11 (assists) misses a stat, half of them from the thin column, half (in the replays) on nights
  he played under 90% of the minutes read. **The second night of a back-to-back** costs points, rebounds and assists 6–9
  points of hit rate on the site's boards (strong rebounds 70% against 81%, assists 74 / 80, points 80 / 85), threes nothing;
  2025-26 agrees on assists and rebounds. Shipped: a **B2B** tag on the lists' rows (`tierRows` → `b2b` from the board
  player, `B2B_NOTE` in `NbaGames.jsx` the measured rates on the hover); display only. **The board's `b2b` was wrong until
  2026-11-24**: PropFinder's `gameDate` is UTC and the pull kept its date, so an evening ET game carries the next day and the
  flag fired on the team that played two nights ago (2,438 of 2,652 flags). The pull now keeps the ET night as `day`
  (`etDayOf`, `lib/picks/propfinder.js`), the flag reads it (`playedLastNight`, `lib/picks/board.js`; an older pull: a log
  dated the slate itself, not tonight's opponent), and so does the scorecard's `asOf`, and the card's per-game bars. Open, his call: the assists chance
  × 0.82 odds on the second night (33 site nights: 369 → 358 misses, those rows 56% → 63%), points / rebounds likewise,
  hiding the thin column, a higher strong floor. `__tests__/nba-games.test.jsx`, `__tests__/played-last-night.test.js`.
- **The projections graded, and the big nights explained** (Vincent, 2026-11-24: "focus on getting the numbers right in
  the first place" and "when a player hit well over his projection, we need to know why"; `docs/audits/2026-11-24-nba-projections.md`,
  `tools/audit/nba_overs.py` on the store's boards with their parts, `nba-store-top10.mjs` → store-parts.csv). The board beats
  his own averages by 2–4%; the night's top ten ran 1.15 points low, mostly from **the line blend reading junk lines** (a
  window or alternate line stored as the main one on 175 of 2,136 blends: a 9.5 took Gilgeous-Alexander from 31.1 to 21.7 on
  Nov 6). **`LINE_BLEND.ratio` = [0.6, 1.6]**: a line outside it is not read; top-ten bias +1.15 → +0.42, MAE 6.48 → 6.28.
  The root cause is fixed in the pull: the NBA's `mainLine` bounds (picks-core.md, "The game line's bounds").
  Big nights (855 of 19,047: points +10 and 1.5×, rebounds / assists +4 and 1.5×, threes +3 and 2×) are rate, not minutes
  (+12.4 of a +14.3-point surplus): more shots and threes that went in, a rebound / assist surge, overtime twice as often.
  Before tip his recent ceiling and his usage raise the odds, and the board's chances already price both. Not changed: the
  learned model's weight (flat 0.5–0.75), the matchup factor (2025-26 only), no teammate out (the first week).
- **The points delta, every projection graded** (Vincent, 2026-12-01: "look at all projection of points per player and determine
  how much the delta was … find levers to reduce the delta"; `docs/audits/2026-12-01-nba-points-delta.md`,
  `tools/audit/nba-live-fetch.sh` + `tools/audit/nba_points_delta.py` on the site's own boards through the sync token's routes).
  5,831 points projections of Oct 21 – Nov 30 miss by 4.47 with no bias (−0.06; actual = −0.19 + 1.02 × projection); his
  season average in hindsight misses by 4.19, so ~0.3 points sit in the centre and the rest is the night. A player's own past
  miss predicts nothing (no per-player correction). Every factor re-weighted on the stored parts (the chain rebuilt within
  0.03): matchup, team ceiling, teammates out, the learned model, the opportunity weight, his windows and recent minutes are
  flat or flip between halves. **Shipped** (`COCKTAIL`; before: `COCKTAIL_BEFORE_POINTS_DELTA`): the points line read at any
  over price to −400 with its price (`LINE_BLEND_PRICED.by.pts`, board.js `lineCentre`: centre = line + 0.5 · z(p_over − 0.04)
  · sd, PropFinder's no-vig chance with no hold where both sides are priced), three quarters of the way, `lineRead.centre` on
  the card's hover; and **no ceiling read on points** (`reachBy: { pts: 0 }`, board.js ladderOf; the other stats keep 0.3).
  The shipped code on the same nights: 4.468 → 4.430, every ten-night window better, bias −0.25. PRA unchanged.
  **Plus-money plays** (Vincent, the same day: "The objective is to find plays with + odds"; `tools/audit/nba_plus_money.py`):
  every stored NBA price is an over, one book a line (the Dec 1 pull: 0 unders from every book, where the NFL pull gets
  them); plus-money overs priced 39% land 30%, and no edge, hit-rate, market or projection rule pays on both halves; the
  stored consensus `fairOver` is the over's vigged price where no under exists, so unders priced off it are fictions. The
  objective needs the NBA pull to return unders and several books per line first.
- **Rebounds, assists and threes calibrated** (Vincent, 2026-12-02: "now do a calibration on rebounds, assists and threes";
  `docs/audits/2026-12-02-nba-reb-ast-tpm-calibration.md`, `tools/audit/nba_count_shape.py` on the same live pull). The centres
  carry no bias (MAE 1.84 / 1.34 / 0.95, every size band within 0.08); the 114,290 graded rungs of Oct 21 – Dec 1 stated 2–4
  points under what landed from 30% to 80%, assists and threes high on the far rungs over the centre (the hit-rate half pulls
  every rung to the middle, his spread runs wide); the nightly refit moved Brier ≤ 0.0002. **Shipped** (`COCKTAIL`; before:
  `COCKTAIL_BEFORE_COUNT_SHAPE`; `COUNT_SHAPE`): `ladderModelBy` 1 (the count's tail alone, the hit rates beside it on the card),
  `rungShape` (the tail's spread × 0.9 below / × 1 above the centre for rebounds, × 0.9 / × 0.8 assists, × 0.8 threes;
  board.js ladderOf through projection.js `shapedSd`, the rung's `shape`, the shuffle's `tailOf`), and the ceiling read off
  (`reachBy` 0, as points). Brier on the later nights 0.1552 → 0.1543, 0.1315 → 0.1308, 0.1092 → 0.1084; every zone closer;
  the plus-money priced rungs 39.7 → 40.7% (landed 45.6), 37.0 → 38.9 (38.1), 30.7 → 32.7 (34.0). Over the centre the rebounds
  keep their spread: narrowed, the far rungs read under what landed. The range's floor / ceiling and the big / outlier marks keep
  his spread. The scorecard replays the graded nights with the current code, so the 2:11 AM relearn refits the calibration on the
  new chances.
- **The outlier nights** (Vincent, 2026-11-07: "we need to start calibrating the nba model … players were projected by us to
  get 4 or 5 rebounds but they actually got 10+"; `docs/audits/2026-11-07-nba-outliers.md`): the rebounds', assists', threes',
  steals' and blocks' rungs read a count's tail (the negative binomial with the ladder's centre and spread: a 4.5-rebound
  projection at 2.5 says 10+ 3.8%, the normal said 2.3%), and RotoWire's starting five predicts the minutes of a player whose
  role changed tonight (Vincent, same day: "can we predict player's minutes based on lineups?") — a bench player starting about
  4 more, a starter out of the five about 3 fewer — and his projection moves with them (the cocktail's `countTail` / `lineup`,
  `LINEUP_MINUTES`, the bullet "The outlier nights" in `picks-core.md`); the Games tab's Min column shows the lineup's minutes
  with ↑ / ↓ and both figures on the hover. The ladders, the ranges, the shuffle, the best bets, the boards and the Big games' unfitted
  marks all read it; the calibration was fitted on the old tails and relearns with the next grading (or the workflow's
  `what: calibration`). What did not see a spike coming: the opponent's misses and rebounds allowed, pace, his own past big
  nights, his best recent game; the start and the teammates out did. The cheat sheet (`#guide`) names the start.
- **PropFinder's starters against ours** (Vincent, 2026-11-08: "compare their starters against ours", after the Defensive
  Matchups route read 630 of 630 cells the same as `/teams`: its new part is the starter each defense faces per position,
  `starterSource: "lineup"`). `startersCheck` (`lib/nba/starters-check.js`, pure) against RotoWire's five (`board.lineups`) and
  the board's spot (`envPos`): per team the same five or not, who is in one five only with his board role and starts share
  (`theirPromotions`: in PropFinder's five alone, under half his last ten started — a promotion the board does not make;
  `theirDemotions` the other way), and per player in both PropFinder's slot, RotoWire's and the board's. `startersCheckFor`
  in `lib/nba/store.js` reads the stored answer again (a night pulled before the reader kept the starters' details compares
  too) and the board without refreshing; `GET /api/nba/propfinder?part=starters&date`; the data workflow prints its summary
  and every team that differs after each pull. Read only: nothing on the board follows PropFinder's five until a few nights
  say whose five is right more often. **Graded 2026-12-10** (Vincent: "run the starters comparison"; the stored answers of
  Nov 8 – Dec 8 through `?part=starters`, who started from the stored logs' `starter` through `?part=logs`): 402 team-nights
  compared, 370 the same five. Of the 29 that differ and could be graded, RotoWire's five was closer on 25, PropFinder's on
  2 (both Dec 2, RotoWire still "expected"), neither on 2; where RotoWire said "expected" 7 / 2 / 2. PropFinder's odd man
  did not play at all on 9 of them (a star listed while out), it lists four names for some teams, and it never named a
  promotion (0 `theirPromotions`, 5 `theirDemotions`). Stays read only: nothing follows PropFinder's five. The stored
  RotoWire five is the night's last fetch, at times after the PropFinder pull. `__tests__/nba-starters-check.test.js`.
- **Big games** (`#big`, `components/nba/NbaBigGames.jsx`, `lib/nba/big.js`; Vincent, 2026-11-01: "Do the same big games
  study for the NBA"; `docs/audits/2026-11-01-nba-big-games.md`, `tools/audit/nba_big.py`): per stat the night's likeliest
  30+ / 40+ points, 12+ / 15+ rebounds, 10+ / 12+ assists, 5+ / 7+ threes and 40+ / 50+ PRA (`NBA_BIG`, `nbaBigChance`: the
  board's normal tail at the mark off `ranges[market].exp` and the ladder's `sd` (`boardTail`), moved by σ(a + b · logit +
  w · context) where a context beat it on both checks — his share of his last 20 games at the mark (points, 12+ rebounds,
  10+ assists, PRA), his threes attempted over his last five (5+ threes); 15+ rebounds, 12+ assists and 7+ threes read the
  board's tail as it is; the matchup, pace, the line, home and back-to-backs added nothing). `nbaBigGames` runs in the
  binding's `buildBoard` (`board.big` = { rows, lists }, the logs off the pull, `BIG_MIN_GAMES` = 5, `NBA_BIG_LIST_MIN` = 5%),
  the reason beside each name ("30+ in 7 of his last 20"), the head's game dropdown cuts it, a name opens the card.
  **Outliers** beside it (a Big games / Outliers switch over the stat pills; Vincent, 2026-11-07: "build the outliers list on the
  big games tab", the 10-rebound nights from a 4–5 projection): per stat (rebounds, threes, assists, points; `NBA_OUTLIERS`) the
  night's likeliest to reach **double his projection** and at least + 4 rebounds / assists, + 2 threes, + 10 points
  (`outlierMark`), from `OUTLIER_MIN_MINUTES` = 12 minutes tonight and the stat's projection floor; the chance is the board's
  tail at the mark (a count's for the counts) through σ(a + b · logit) fitted on 2025-26's replayed board at that mark
  (`outlierChance`; threes as they are) **where his ladder has no rung at the mark; where it has one the chance is that rung's,
  his card's number for the line** (`from: 'ladder' | 'fit'`; Vincent, 2026-11-07: the list said 18% for McCollum's 4+ threes,
  his card's o3.5 16%), `OUTLIER_LIST_MIN` = 3%; the row carries the book's main line, the book's price at the mark when its
  ladder has the rung (`book` { line, odds, implied, edge, ev }), why (a start off the bench, the teammates out, **his games at
  the mark this season, then last season's to make 20** — `record` { season, last }, "4+ in 0 of 5 this season · 5 of 15 last
  season"; Vincent: "we should look at threes per game not across games", the note had read "4+ in 5 of his last 20" off
  last season alone —, his minutes: `outlierWhy`) and what he got. **The mark is a rung on his ladder** (the cocktail's `outlierRungs`,
  `OUTLIER_RUNGS` = each stat's `add`; Vincent, 2026-11-07, "Ok" to: the card shows the line the list reads), so every listed row
  is his card's number (`outlier: true` on the rung, kept from a 1% tail: no o51.5 points on a star's card).
  **The table reads Projected · Floor · Ceiling · Outlier · Chance · Book · Got** (Vincent, 2026-11-07: "why can't you keep
  things simple? Like projected, floor and ceiling": the range's floor and ceiling as on the court, "Outlier" for the mark, the
  Line column gone; on a phone "Proj", no note under the name, no rank).
  **The rebounds' high lines are fitted** (`HIGH_LINES` / `highLineFit`, the cocktail's `highLines`: from 1.5 × his centre,
  in full at 2 ×; Vincent, 2026-11-07, "fix the rebounds and assists chances too" — assists' high lines measured right, no fit). **Every column sorts** (`sortOutliers` / `OUT_SORTS`: a click
  sorts by the column, a second flips it, nulls last; Book by the edge, Why by his rate at the mark this season; Chance first). `nbaOutliers` runs in the binding's
  `buildBoard` (`board.big.outliers` = { rows, lists }); the replay's `--board` dump carries both lists.
  `__tests__/nba-big.test.jsx`.
- **Cheat sheet** (`#sheet`, `components/nba/NbaSheetMatchups.jsx`, the pure reader `lib/nba/sheet-matchups.js`; Vincent,
  2026-10-31: "create a new view with best cheat sheet matchups per game"): per game the cheat sheet's soft tiles — the
  cells of each side's `allowed` table carrying the sheet's rank (`sheet`, 1 = the opponent gives up the most of 30) for
  points, rebounds, assists or threes at a position, the top `SHEET_SOFT` = 10 — both sides ranked together, the sheet's
  rank first, then whether PropFinder's season table puts the cell in its soft third too (`agree`; null, as `pfRank`, on a
  night whose table is the sheet's own tiles, `allowed.from === 'sheet'`), then PropFinder's
  rank; each row with PropFinder's figure, rank and the league's, and the side's active players at that spot (`envPos`,
  the highest projection first, `PER_SPOT` = 3): his projection for the stat, the book's main line with the board's chance,
  the price and the edge, and "best bet" when the play is in `board.best`; a player opens his card. Six rows a game, then
  "Show all"; the head's game dropdown picks one game as on Best plays. Read off the board the page already holds, no
  request of its own; without a sheet for the date the tab says where to drop one. `__tests__/nba-sheet-matchups.test.js`.
- **Soft spots** (Best plays, between Top plays and the games; `components/nba/NbaSoftSpots.jsx`, the pure reader
  `lib/nba/soft-spots.js`; Vincent, 2026-11-10, of the NHL's new list on Best bets — the skaters facing one of the five worst
  defenses at their position — "We should do the same with nba"): `softSpots(board)` lists one row per regular and stat
  where tonight's opponent ranks 1st to `SOFT_TOP` = 5 at his spot (`spotPos` = the board's `envPos`) for points, rebounds,
  assists or threes (`SOFT_STATS`, the cheat sheet's four) on **the season table the board reads** (`topSpot` on the side's
  `allowed`: the cell's `rank`, PropFinder's season rank, rank 1 = gives up the most; the cheat sheet's rank on a night
  without a PropFinder table; the tile rides on the hover; not `rankBlend`, the court's tint). **A regular** (`isRegular`): not
  out, not `idle`, not `thin`, a projection for the stat, and projected `REGULAR_MIN` = 24 minutes or more tonight
  (`minutes.tonight`, the rotation's or the starting five's read); a player without a minutes read counts when he is the
  depth chart's starter (depth 1) or in tonight's five (`lineup.role` starter / promoted). Each row: the player, at / vs the
  opponent, "NY #2 · 2nd most PTS to SG · 24.1 a game", the board's projection (`ranges[stat].exp`, floor–ceiling), the
  book's main line and price, the board's chance of the over there (the ladder's main rung, as the chip and the Cheat sheet
  tab read it), the break-even price of that chance (`fairOdds`) and the edge, "best bet" when the play is in `board.best`;
  the projection alone without a line. Ordered: the priced lines by edge, the unpriced lines by chance, then the
  projections alone by rank. `SOFT_SHOWN` = 12 rows, then "Show all"; the head's game dropdown cuts it to the game; a row
  opens the card; once the game is final the row is graded over the line (`actual` off his play for the stat: is-hit /
  is-miss, DNP dimmed) and the head counts the hits. **The court's badge** (`playerTopSpot` in `Chip`): a regular in a
  top-five spot for the court's picked stat (all six court stats, on the season table whatever window the court shows)
  wears a green badge, "SG #2" (`.nhlx-rk-slot.is-soft.nhlx-rk-top`, the NHL rinks' shape), its hover saying why
  (`topSpotText`: "Soft spot: NY allows the 2nd most points to SG this season (24.1 a game, #2 of 30, the league 20.3)").
  It was the hot-streak flame from 2026-11-10 to 2026-11-12 (Vincent: the NHL's "same flame"; then one flame for two
  reads could not be told apart, "Sure"): the flame is a hot streak alone again; the soft-third mark (`play.spot.soft`) stays as it was. A list and a flag over figures the board already computes: no
  number moves. `__tests__/nba-soft-spots.test.jsx` (the pure reader, the list and the court's badge rendered).
- `tools/check-defensive-matchups.mjs <export.csv> <picks.json>` compares PropFinder's Defensive Matchups page export (what each team allows per position, with ranks) against the board's `sides[].allowed` table in a saved `GET /api/nba/picks?date` payload, cell by cell; the export itself is never ingested (its "OPPOSING PLAYER" header is no player column, the parser reads zero rows and the store rejects it).
- **Two experiments behind flags** (Vincent, 2026-12-05: "implement these three changes behind independent feature flags
  so we can compare them against the current model … run both versions in parallel for two weeks, logging predictions
  before games"; the audit's `deliverables/model-audit-2026-12-04/nba/experiments/REPORT.md`, 20 nights — not in the
  repo). `lib/model-flags.js`, each off | shadow | on, **shadow by default** (the variant computed beside the published
  figure, which stays the model's); `COCKTAIL.experiments` in `lib/nba/picks.js` reads them (`COCKTAIL_BEFORE_EXPERIMENTS`
  the cocktail without). (1) `NEXT_PUBLIC_NBA_VACATED_MINUTES_HALF`: the out players' minutes handed over at half
  (`minutesTonight`'s `vacatedScale` 0.5, board.js `minHalf`). It reads into the minutes shown and the thin gate only:
  the minutes factor and the pull keep the full map, and the recipe never read the minutes into a rate. Both reads on
  the side player's `minutes.x` ({ mode, model, half }: tonight, vacated, thin). (2) `NEXT_PUBLIC_NBA_PRA_FROM_PARTS`:
  PRA's centre = the final points + rebounds + assists centres (after the learned read, the opportunity read and the
  line blend each had), its ladder rebuilt by `ladderOf` at the environment that puts the centre there (two passes for
  the tenths), so PRA's own learned / opportunity / line steps drop out; `ranges.pra.x` = { mode, from, target, model,
  parts }, each read's centre, spread, main rung (`p`, `raw`, `own`, prices) and the edge pick it would make
  (`edgePickOf`, edgeRows' rule). On: PRA's ladder and range are the parts', no `edgeLadders.pra` (no line blend on it),
  `lineRead` / `model` dropped. PRA is not a best-bets market (`BEST_MARKETS`), so the picks that move are the edge
  picks a PRA line would give. Off reproduces the board byte for byte, shadow publishes the same board
  (`__tests__/model-experiments.test.js`). **The pre-game log**: `experiments/nba/<date>.json` (`logExperiments` in
  `lib/nba/store.js`, `mergeLog` in `lib/picks/experiments.js`): after every PropFinder pull (the refresh route, its answer's
  `experiments`) and at most every 10 minutes a night when a page builds today's board; a game takes the newest board's
  rows until its tip and is never written after (a game first read after its tip stays out). **Graded**:
  `GET /api/nba/experiments?from&to` (admin or the sync token; the last 14 nights by default; `gradeExperiments`): the
  minutes' MAE / bias each way (all rows and the rows the halving moved), the thin gate against the minutes played
  (flagged, flagged and short, short and missed, changed), PRA's MAE each way, the main rung's chance printed / stated /
  own (Brier, log loss, buckets), the edge picks each makes graded at their price, the picks that change, per night. A
  late scratch is graded by neither. No page shows it yet (the picks `Scorecard.jsx` is not mounted).
- **A bench player turned starter, checked and left as is** (Vincent, 2026-12-14: "look at the starter role projection, fix";
  Kris Murray projected 4.1 rebounds after 9 straight starts at 29.5 minutes and 5.0 a game, his season 22 games with the bench
  stint at 0.7–21 minutes). His read: `decRate` 0.1585 a minute (the 20-game memory) × `decMin` 25.9 (this season at the 3-game
  half-life, the bench games still in it), `lineup.role` 'starter' (share 1, factor 1), the team ceiling × 0.915 on MEM's
  rebounds. Two fixes measured, neither kept. (1) **His minutes in his role** (the decayed minutes of his starts alone, his flat
  average in them, the rate over his starts, `LINEUP_MINUTES` applied to starters too), on ESPN's box scores of 2025-26 (1,235
  games) and this season to Dec 13 (370), RotoWire's five stood in by who started: for a starter whose season mixes bench games
  and starts and who has started his last 5+ (139 player-games this season, 1,159 last) the board's minutes are 0.2 under and
  0.07 over what he played and its projection unbiased (rebounds +0.00 / +0.08); every role read is worse on points, rebounds and
  assists both seasons (rebounds MAE 1.989 → 2.005 and 2.035 → 2.050 on his starts alone; the model on starters 1.993 / 2.066);
  8+ straight starts after a season mostly off the bench, 2025-26's 289 player-games of 48 players: minutes 27.8 read, 27.7
  played. The 3-game half-life catches up within a handful of starts. (2) **The idle players out of the team ceiling's sum**
  (Adama Bal and Quinten Post, flagged idle, put MEM's rebounds over its 45.5): on the site's graded nights Dec 8–13 (the boards'
  `scale` / `teamProj`, each side's sum without its idle players, `ranges[stat].exp` × the new scale over the old) every stat
  reads worse — rebounds bias −0.05 → +0.23, MAE 1.849 → 1.872; points 4.514 → 4.608; assists 1.370 → 1.407; threes 0.978 →
  0.982 — the cut is right on average. His 5.0 in nine starts against 4.1 is inside a nine-game sample's swing (± 0.9).
  `nba-box-fetch.mjs` for the box scores; the study was a one-off script, not kept.
- **2026-12-10 accuracy pass** (`lib/nba/picks.js`, `lib/picks/board.js`, `lib/model-flags.js`; replayed over 2026–27 with `model-trees.json`, strictly OOS Nov 14 – Dec 8, `n = 2,790`/stat):
  (1) **`LINEUP_MINUTES_BENCH`** (`bench: true`): runs `lineupMinutes(games, false, null)` capped at `<= 1` when `!inFive && share < 0.5` (`role: 'bench'`), keeping Min-column arrows (`minutesOn`) restricted to `promoted`/`demoted` and adding bench copy in `lineupText`; bench points MAE `3.977 → 3.945` (bias `+0.69 → +0.47`) and PRA `5.296 → 5.188` (`+1.24 → +0.65`). (2) **`reach: 0`** globally (stops `reach: 0.3` from lifting PRA/steals/blocks after `reachBy` turned it off only for points/rebounds/assists/threes). (3) **`STAR_OUT_TRIMMED`** (0.75× `STAR_OUT`: `{ pts: 0.52, reb: 0.22, ast: 0.41, tpm: 0.3, pra: 0.46, default: 0.34 }`) to curb overlap with `model-trees.json`. (4) **`nbaVacatedMinutesHalf` and `nbaPraFromParts` defaulted to `'on'`** (`lib/model-flags.js`, NHL `nhlP1pCalibration` stays `'shadow'`). Combined OOS (`Nov 14 – Dec 8`): points MAE `4.653 → 4.635` (bias `+0.33 → +0.21`), rebounds `1.903 → 1.897`, assists `1.395 → 1.392`, threes `0.991 → 0.990`, PRA `5.960 → 5.886` (`+0.71 → +0.21`), steals `0.754 → 0.747`, blocks `0.524 → 0.520`, minutes `4.579 → 4.315` (`+1.76 → +0.90`). Previous preset preserved as `COCKTAIL_BEFORE_BENCH_FIX`.
- Routes: `GET /api/nba/picks?date`, `GET /api/nba/shuffle?date&market`, `GET /api/nba/scorecard?from&to`, `GET /api/nba/experiments?from&to`, `GET /api/nba/clv?from&to` (the closing-line log graded, token or admin), `GET|POST|DELETE /api/nba/sheets?date`,
  `POST /api/nba/refresh?date&only=schedule|propfinder`, `GET /api/nba/status?date`, `GET /api/nba/player?key&date`,
  `GET|POST /api/nba/injuries?date` (the admin's injury overrides); `POST /api/nba/refresh?only=calibration` (token or
  admin) grades the season again now and relearns the calibration and the reliable chances without waiting for new box
  scores — the workflow's `what: calibration` runs it with the site's token (Vincent, 2026-10-31: "open the shuffle tab
  to relearn the calibration", which this container cannot).
  `.github/workflows/nba-data.yml`: 9:47 ET and 5:23 PM ET (schedule + PropFinder), 2:11 AM ET
  (last night's box scores). UI: `components/nba/NbaApp.jsx` (date picker), `NbaBoard.jsx`,
  `NbaSources.jsx`. Tests: `__tests__/nba-board.test.js` (`fixtures/espn-nba-summary.json`).
- **The Mispriced tab is off the NBA page since 2026-12-16** (Vincent: "the mispriced view for nba is useless"; `NbaApp.jsx`:
  the tab, its section and its closing-line fetch out, an old `#mispriced` link opens Games; `mispricedRows`, the shared
  `Mispriced.jsx`, `/api/nba/clv` and the closing-line log stay). Why, on the board of Dec 16: 23 lines at the default +3 pts,
  13 of them 0.5 steals / blocks, the edges a single book off the consensus (Polymarket +203 on Brunson's 0.5 blocks: +7 edge
  with the board's own read at 26%); a list where the board's own read and the consensus both beat the price (21 main lines)
  would sell the model's full-trust edges, which lost on the audit (`docs/audits/2026-12-14-nba-beat-the-books.md`: rebounds
  −2%, threes −16%). The best bets stay the board's picks. What the tab was:
- **The Mispriced tab** (since 2026-12-14 on the market read with a Model column, below) (Vincent, 2026-12-13; the table in `docs/claude/site.md`): `mispricedRows(board, { labelOf })`
  (`lib/picks/mispriced.js`) off the night's board on the page, the same rows as the NFL's (`docs/claude/nfl.md`): each
  priced rung's over, the main rung's under where a price is stored, the plays the ladders lack. The chance is the one the
  board prints, through its book anchor where it holds (`playChance`), so the Mispriced edge is the printed one, not the
  best bets' `own`. The stored prices are mostly one book's overs (Dec 8: no under price), so Unders is often empty.
- **Every book's odds from PropFinder's odds route** (Vincent, 2026-12-13: "we are not using all propfinder data"): the
  players call (`hydrate=stats,odds,lastLines`) answers the NBA one book's overs — the Dec 13 board had 1 book a line and no
  under on all 556 priced main lines — while `/NBA/odds` carries every book both ways (the Dec 13 probe: 44 books, 202,238
  items). It filters by player alone (`playerIds`; `gameId`, `categoryMapping`, `isMain` change nothing), ~0.4–1.4 MB a
  player with its deep links. `oddsRoute: nbaOddsPath` on the NBA's `makePropfinder` → `readOddsRoute` in
  `lib/picks/propfinder.js`: the priced players ten a call, each item cut to the fields `playerProps` / `bookLines` read
  (`ODDS_KEEP`, ~213 bytes), a player the route prices taking its items in place of the players call's (a refused call keeps
  them); `oddsRoute` = { asked, priced, items, calls, failed } on the pull's meta, `oddsBooksSeen` saying what came back. On
  the probe's 91 players the main lines go from 1 book and no under to a median of 26 books on points (87 of 88 with an
  under), 28 on rebounds, 27 on assists, 30 on threes, 16 on PRA. What it moves: the main-line pick (the sportsbooks' pair
  nearest a coin flip, no longer one pick'em product's over), the no-vig chance the line blend reads (`lineCentre`: `noVig`
  where both sides are priced, the fit's `hold` stood in for it on the pick'em overs), the book anchor's price, unders on
  the best bets (`edgePickOf` reads both sides) and the Mispriced tab. `__tests__/prices.test.js`.
- **The market read: beat the books, not echo them** (Vincent, 2026-12-14: "our model is just copying whatever the books know
  because our projected are always around the -110 odds... We should be smarter and find ways to beat the books for NBA";
  `docs/audits/2026-12-14-nba-beat-the-books.md`). Why the page echoed the price: the printed chance was the book anchor's
  (wModel 0.44 on points, 0.07–0.09 on the rest) and the points centre moved ¾ of the way to the line. Against one book's
  overs (Nov 14 – Dec 13, 28 nights) the board's own read is worth a third to a half of its disagreement with the price, never
  all of it (logistic weight c past the price: pts 0.37–0.45, reb 0.41–0.54, ast 0.61, tpm 0.32–0.40, pra 0.34–0.51, fading in
  the second half); its full-trust edges lost (4+ pts: reb −2%, tpm −16%). And the anchor, fit on one book's −150 overs, printed
  rebounds' and threes' overs ~6 points under the 30 books' no-vig chance once the odds route came in (Dec 13): fake under
  edges, 64 of 77 best bets unders. **Shipped** (`COCKTAIL` = `COCKTAIL_BEFORE_MARKET_READ` + `lineBlend: null` + `marketRead:
  MARKET_READ`; `tools/audit/nba-audit.mjs` preset `beforeMarketRead`):
  (1) a rung priced both ways by 5+ books prints the books' no-vig chance moved toward the board's own by the trust (`MARKET_READ.
  trust`: pts 0.25, reb 0.2, ast 0.25, tpm 0.1, pra 0.25, stl / blk 0.2 — the scorecard's weights × 0.75, measured against one
  book, not the consensus), both sides; the play on the line takes it; the nightly relearn fits (a, trust) on the graded
  two-sided rungs and uses the fit once it clears the trust cap's rules (last bullet of this file);
  (2) best bets only on those lines: the read against the best price, 3+ points (`edgeMin`), the side 50%+ (tonight: 2, from 41);
  (3) no line blend: the projection is the board's own;
  (4) the best price only at a book a bet can be placed at from the US (`NO_BET_BOOK`, `docs/claude/picks-core.md`), Polymarket
  out of the consensus too;
  (5) the Mispriced tab on the market read with a Model column, the card's *Books · Model* chip and rung hover;
  (6) the closing-line log (`lib/picks/clv.js`; `logClv` after every PropFinder pull and every 10 minutes of page builds before
  the tips, `clv/nba/<date>.json`; `GET /api/nba/clv`): the best bets against the closing no-vig price, whether the market moved
  toward the board's own number, and every price by its edge (`floor`) — the read that sets the floor and the trust from here.
  Measured on Dec 14's two pulls: every single book's price −6.7% against the consensus; prices 2–4% over the morning consensus
  kept +2.0% at the evening's (73% beat it). The board's own chance runs low (under the books on 58–83% of main lines; on the
  graded nights 0.01–0.08 logit under the results): 0–0.5 point through the trust, the fit's `a` takes it. Tests:
  `__tests__/nba-market-read.test.js`; the older edge tests run on two-sided fixtures (`nba-best-edge`, `picks-value*`) or
  on `COCKTAIL_BEFORE_MARKET_READ` (`nba-board`'s anchor row, `nba-model`'s line blend).
- **The trust cap** (Vincent, 2026-12-23: "yes, build and test the trust cap"; `docs/audits/2026-12-23-nba-trust-cap.md`;
  `MARKET_MIN`, `TRUST_CAP`, `marketReadChecked`, `marketTrust` in `lib/picks/calibration.js`). On Dec 22 the relearn put
  rebounds' trust at 0.66 (from 0.20) and threes' at 0.50 (from 0.10) on a three-night Brier gain of about 0.001 or less, and 3
  games made 42 best bets, 32 of them rebounds unders. The fit learns from every rung, mostly alternates; the bets are on the
  main line, where the same nights give rebounds 0.28 ± 0.25 and threes 0.02 ± 0.31. Now a fit is used only from 14 graded
  nights, at most 0.15 over the audit's trust, and when its Brier gain on the main lines of the 7 newest nights (held out) is
  1.64 standard errors or more (`check.z`, a player's night one sample). Down is free, to 0. A fit stored without `check.z` is
  not read, so the audit's trusts are back from the first build. `free` in the stored fit is the trust before the cap. The
  scorecard's `rows=1` rungs carry `noVig` for the next look.
