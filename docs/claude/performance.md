# Performance: what is computed once and kept

The data layer is CPU-bound, not I/O-bound: two seasons of stored skater-games (~50k rows a
season) are read into every NHL tab, and before 2026-10-27 the slate was rebuilt from them on
every API call (56 s cold on a synthetic two-season store, every tab paying it again:
`propfinderDefenseTabs` rolled the five PropFinder windows over a fresh filtered copy of the
rows per side, thirty-two times a night). Now (3 s cold, 0 ms after):

- `lib/memo.js` (pure, no store import, so the client bundles that share `lib/nhl-data` helpers
  stay clean): `memoByRows(rows, key, compute)` keeps a value per rows array (a WeakMap: it goes
  with the array; another array with the same content is a new computation); `inputsMemo` keeps
  a value per set of input objects (identity); `asyncMemo({ ttl, max, revision })` keeps an
  async build per key while the store's revision, the inputs' identities and the TTL hold, and
  shares a build in flight. A memoised value is shared between requests: **read-only**.
- `lib/nhl-store.js`: `dataRevision()` bumps on every write / invalidation (and on a run saved
  or deleted); `readJson` shares an in-flight download between requests that arrive together
  (`invalidate` drops it, so a read after a write never joins the one before it); the blob cache
  (logos, headshots, `readBlob(…, { cache: true })`) is an LRU within a byte budget
  (`BLOB_BUDGET_BYTES`, 32 MB) instead of 200 entries. `loadRows` (`build.js`) shares an
  in-flight load per `asOf` and hands back the same array while the season files are unchanged.
- Per rows array (`memoByRows`): `defense.js` builds one per-game aggregate per kind
  (`aggregate(rows, 'pos' | 'slot')`, one pass over the rows) and every table off it
  (`defenseByPosition` with `lastN` and the `games: 'regular'` filter, `defenseBySlot`,
  `blendedDefense` without filtering the rows), `pairRows` (defending team | attacking team →
  rows) behind `defenseVsTeam` and `verdict.js`'s `h2hTotals`, `firstGoalsAllowed`,
  `playerBaselines`; `propfinder.js`'s `storedWindowTables` (so `withStoredWindows` rolls each
  window once a store state, not once a side); `picks-pure.js`'s `seasonSplit(rows, season)`
  (this season's and last season's rows per player, the flat lists, each team's last game,
  `shotsAllowed`, `positionAllowed`: the slate, the picks and the first-goal board read the same
  split); `slate.js`'s `h2hByOpponent`; `firstgoal.js`'s `firstGoalRecord`; `defense-grade.js`'s
  `gradeDefenseReads` (the whole replay, when no `trace`).
- Per store state (`asyncMemo` with `revision: nhlRevision`, 15 min; `dataRevision` until 2026-12-29, below): `buildSlate(date)` (inputs:
  the rows, the positions snapshot, the lineups and games files, `latestModelRun`), `buildPicks`
  (board and `withSkaters`, inputs: the slate and the rows; `buildShuffle` reshapes it),
  `buildFirstGoalBoard`, and the Defense tab's payload in `app/api/nhl/data/defense/route.js`.
  `loadMoneyPuck` and `loadPlayers` are `memoizeByInputs` (the same object while the files are).
  A write through the store (a lineup read, a stored game, a pull, a run) drops them at once; a
  run saved through `/api/nhl/runs` (its own module copy) shows within `latestModelRun`'s minute.
- NFL / NBA (`lib/picks/store.js`): `boardFor` keeps the built board per slate files (the
  schedule, the pull, the sheets, the results: `inputsMemo`), `shuffleFor` the shuffle per board
  and market; a sheet whose OCR is done is read through the cache (fresh only while pending, or
  when the cached copy is still the pending one), the sheets index stays a fresh read.
- NBA player card (`lib/nba/store.js`): the card's payload reads only the slate's files; the vs-position block is a
  second request (`part=vs`) over the season's nights, read in parallel and kept per night (`nightMemo`, `pullMemo`,
  dropped by `pathRevision` on a write under the date). Cold: ~9 s → ~65 ms for the card, ~0.8 s for the block at
  60 ms a bucket read (2026-11-05).
- **Memory: a big file is cut and let go** (2026-12-21: Zion Williamson's card said "The string did not match the expected
  pattern", Safari's word for an HTML error page read as JSON: the server had just restarted, and the `nba-pregame` job of
  17:23 never finished, its process gone). A night's NBA pull is 22-35 MB of JSON; a card's vs-position block read the opponent's every past
  night at once (some 28 by December) and `readJson` kept each ten minutes: 531 MB of heap after one card, of the server's 1.5 GB
  (28 nights of real pulls, measured); 61 MB now, the same rows, the same 5 s. Now a past
  night's pull is read two at a time, cut to its positions and not cached (`positionsOfNight`, `readJson(…, { keep: false })`),
  a finished slate's pull is not kept by the grading (`gradeSlate`), and `jsonCache` holds at most 300 MB of JSON text
  (`JSON_BUDGET` in `lib/nhl-store.js`) beside its 1000 entries. Read any file of megabytes in a loop with `keep: false`.
- **A gzipped write clears the cache before and after the upload** (2026-12-27: Vincent's manual NBA pull "not working"): `writeJson`
  cleared it only before, so a page reading during the upload put the old pull back and the board showed it for up to ten
  minutes. `__tests__/nhl-store-cache.test.js`.
- **The page's NBA PropFinder pull runs in the background** (2026-12-27): `POST /api/nba/refresh?only=propfinder&background=1`
  answers at once, `only=pull-status` says how it stands (`lib/picks/pull-job.js`, one job a night in memory, a second press
  joins it), and both buttons ask every 4 s (`lib/picks/pull-client.js`): 8 games took 63-68 s and the gateway cuts a request
  at 100 s. The scheduler's and the workflow's calls still wait for the pull. The NFL's route does not read `background`
  and answers with the finished pull (89 s on 2026-12-26). `__tests__/nba-background-pull.test.js`.
- `lib/fetch-json.js` (`fetchJson`): a page's read that tries again for about half a minute when the answer is not JSON or the
  connection drops (a restart), then says so in plain words; the site's own JSON errors come back at once. The NBA player
  card uses it.
- `middleware.js` skips `/api/nhl/data/media` (hundreds of image requests a page, the route checks
  the session itself); the media route's CDN fallback redirect is cacheable for a day.
- Tests: `__tests__/memo.test.js` (the helpers, the tables off one aggregate),
  `__tests__/nhl-slate-memo.test.js` (the builders through the bucket mock, the blob budget, the NBA
  board). When adding a builder a page waits on, wrap it the same way and name its inputs.
- `fetchSchedule`'s 10-minute memo answers `quick` readers only; a full read always goes upstream (ingestGames decides from
  the game states). `gradeRange`'s memo drops expired and old-revision ranges on every write and holds at most four. Run
  manifests have their own cache in `lib/nhl-store.js` (`manifestCache`), so a season's scorecard reading them by the
  hundred keeps the data files in the JSON cache. (Review fixes, 2026-11-30.)
- **Opening the site twice does not load it twice** (2026-12-29, Vincent: "Why does the website keep loading again and again when I
  open it?"). Every open downloaded the whole board (NBA 21 MB of JSON, 2 MB on the wire; NFL 33 MB, 2.5 MB; NHL slate 3.6 MB) and the
  start screen took 14-19 s after a deploy. Now:
  - `lib/site/saved-board.js` (`boardLoader(name)`) keeps the last board of the day in the browser's Cache Storage, one a page (start,
    NBA, NFL, the NHL Matchups / Best bets / Defense / First goal / Shuffle / Patterns). An open draws it at once, says so ("Saved copy
    from 5:12 PM, checking for changes…", `components/site/SavedNote.jsx`) and asks the server whether it changed. Drawn only on the
    Eastern day it was saved and by the same build (`NEXT_PUBLIC_COMMIT_SHA`); signing out or a 401 / 403 drops them all.
  - `lib/site/tagged-json.js` (`taggedJson(request, payload)`) tags a board's answer with a hash of its content and answers an empty 304
    to a page that holds it already. A board route's payload must therefore carry no "now" (a `builtAt` would change it every time).
  - `nhlRevision()` (`lib/nhl-store.js`) is `dataRevision()` without the NBA, NFL and scheduler files (`NOT_NHL`): an NBA lineup read used
    to throw the NHL slate, picks and defense tables away. An NHL builder that starts reading one of those must go back to `dataRevision`.
  - `warm()` (`lib/scheduler.js`) reads the opening routes 5 s after the server starts and after every job or watch. The NBA page's route is among them for its
    injury and lineup reads; those stamp the board (`lineups.at`, `injuriesFetchedAt`), so an NBA board read again minutes later is often
    sent whole, behind the saved copy.
  - `__tests__/saved-board.test.js`, `nhl-store-cache.test.js`, `scheduler.test.js`.
