# The data jobs' clock

- The daily refreshes run on the server's own clock (`lib/scheduler.js`, started once per process by
  `instrumentation.js` through `experimental.instrumentationHook`; production server only, never in `next dev`
  or `next build`, off with `SCHEDULER=off`). Vincent, 2026-10-29: "fix the timing so the pulls run on
  schedule" — GitHub fires scheduled workflows hours late on busy days (that day the NBA 9:47 AM pull ran at
  3:12 PM, the NFL 9:33 AM one at 3:10 PM, the NHL 9:17 AM run at 2:57 PM; the 5:23 PM NBA pre-game pull of the
  28th at 9:01 PM, after tip-off). The Render service is the 2 GB Standard instance, which never sleeps
  (`render.yaml` still says `plan: free`; the dashboard decides).
- `lib/schedule-jobs.js` (pure) is the table, Eastern time: `nhl-morning` 09:17 (PropFinder, then the daily
  refresh), `nhl-late` 00:41 (the previous day), `nfl-morning` 09:33 (schedule, PropFinder), `nfl-late` 00:41
  Mon / Tue / Fri (the previous day's finals), `nba-morning` 09:47 (last night settled, tonight's schedule,
  PropFinder), `nba-pregame` 17:23, `nba-overnight` 02:11 (last night's box scores) — the workflows' own calls.
  Every minute `tick` runs each due job (`dueOf`: its latest slot once, within its `catchUp` — 4 h for the
  mornings, 6 h overnight, 1 h for the pre-game pull so it never lands after tip-off; a failed run tried again
  after 15 minutes, twice a slot) by POSTing the site's own refresh routes on `127.0.0.1:$PORT` with
  `NHL_ACTIONS_TOKEN`, so a refresh takes the one path it always took; one job at a time (a pull and a model
  run each need most of the memory), `gc()` between calls. Each run is recorded in `meta/scheduler.json` (slot,
  attempts, the calls with status, time and the reply's start), read past the cache and written only when a job
  runs (a write bumps the store's revision). **What the process wrote is its truth** (`local`, merged with the
  stored copy job by job, the newer record kept, `mergeStates`): Supabase Storage hands back the copy from before a
  write for a while, even read past the cache. On 2026-10-30, its first morning, that made the scheduler step aside
  from its own claim (re-read two seconds after writing it: four jobs ran on the 15-minute retry, 16 minutes late)
  and let the NFL late run's write wipe the NHL late run's record, so the backstop ran that job again at 7 AM; the
  claim's re-read is gone (one instance on Render; a slot run twice in a deploy's overlap is one extra refresh).
  `GET /api/site/scheduler` (admin or token) lists each job's last and next slot and its last run. A run is judged by
  its calls and by its pull (2026-11-30): the refresh routes answer 200 whatever PropFinder did, so each call keeps the
  reply's `pull` ({ ok, error, skipped }) and the run fails when the last pull reported carries an error (a skipped pull,
  or one the NHL daily refresh made good, is a run done). A record that cannot be stored no longer costs the slot its run,
  and a state that cannot be read (readJson throws after its retries) skips the minute and writes nothing.
- **Watches** (`WATCHES` / `watchDue` in `lib/schedule-jobs.js`, 2026-12-06): a light call repeated through a window of the
  Eastern day, run by `tick` after the jobs (so never beside one), its last look kept in the process alone (`watchesState`,
  `watches` on `GET /api/site/scheduler`; nothing written to `meta/scheduler.json`, no workflow behind it: the next look makes
  up a missed one; a failure is logged once, when it starts). `nba-lineups`: `/api/nba/refresh?date=<today>&only=lineups`
  every 5 minutes, 10:30 to 23:59 ET; the route reads nothing when no game is to start and stores only a read that changed
  (`docs/claude/picks-core.md`, "The lineups watch"). `nhl-odds` (2026-12-22): `/api/nhl/data/refresh?date=<today>&only=odds`
  every 10 minutes, 09:30 to 23:59 ET, for the price-gap tracker; the route decides (`pullDecision`): nothing without a game
  to start, once an hour until 90 minutes before one, then every look, 30 minutes' rest after a failed pull
  (`docs/claude/nhl.md`, "The price-gap tracker").
- The Patterns refit is GitHub's alone (`nhl-patterns-refit.yml`, Mondays 09:37 UTC; Vincent, 2026-11-12): it re-mines
  the Patterns rules and refits the 3+ SOG model on the public box scores and commits the JSON to main, so a late
  fire costs nothing (`docs/claude/nhl.md`, Patterns). The Refit step runs with `shell: bash` (pipefail): until
  2026-11-30 the pipe to grep hid the script's exit, so a failed refit ran green. Expect red runs early in a season
  until the model's frozen check has 50 calls (the script's own `::error::`). The shipped-row gate counts this season's
  rules only, the off-season (no regular-season game yet) stops clean, and the trees' infinite thresholds are written
  as 1e300 (JSON has no Infinity).
- The GitHub workflows (`nba-data.yml`, `nfl-data.yml`, `nhl-data.yml`) stay as the backstop: a scheduled run
  names its job from the cron that fired it (`github.event.schedule`, no longer the UTC hour it happened to run
  in: the 2:11 AM NBA slot fired at 8:53 AM and was read as a morning run) and passes `job=<id>`; the refresh
  routes answer `skipped` when the server ran that slot well or is running it now (`scheduledSlotDone` → `slotDoneIn`; a
  `running` claim counts for 20 minutes, `RUNNING_FOR_MS`). The crons are UTC and the slots Eastern, so each job has three
  crons an hour apart and each `case` arm names the hours after the slot it lands on in EDT and in EST (`-` = the other
  offset's cron: the run stops at once): year-round one look on the slot, which usually finds the server's run and steps
  aside, and one an hour later, which runs the job when that run and its retry failed (`nba-tip` has the slot's look only).
  `__tests__/scheduler.test.js` holds the crons to the job table: a slot moved in `schedule-jobs.js` must move in the
  workflow. (Until 2026-11-30 there was one cron a job, written in EDT: in EST it fired an hour early, asked about
  yesterday's slot and was skipped, and the late runs refreshed the day before their own.) A manual run always runs. The
  NHL workflow's beat writers' pages step runs on the slot's look and manual runs: gamedaytweets.com refuses the server.
  Daily results: a sport that cannot be reached no longer stops the step. `nhl-backfill.yml`: `from` after `to` fails at
  once. The Mac sync's post-game read covers a game that started at 8:30 PM ET or later (its window is after midnight:
  yesterday's teams under yesterday's date). `nhl-lineups.yml`'s hand-on waits only for an older run that hands on.

- **Daily results** (`.github/workflows/daily-results.yml`, Vincent, 2026-11-16: "see how our model performed across all
  3 sports yesterday"): ~10:37 ET, after the morning jobs, it reads the three scorecards for yesterday's ET date with
  the sync token (`/api/nhl/data/scorecard?from=to=`, `/api/nba/scorecard?from=to=`, `/api/nfl/scorecard?date=`, each
  `rows=1`) and `tools/audit/yesterday.mjs` prints how the model did into the job log and the run's summary page
  (per market said / hit / Brier, the board's plays with their result, the NHL best bets and predicted scores); the
  JSON is an artifact for 14 days. A session reads the result from the run's log, no sign-in needed. `workflow_dispatch`
  takes `date`. Read-only: a one-day range stores no calibration. All three scorecard routes take the token since.
- The clock also builds the boards before anyone opens them (`warm`, `WARM_PATHS`; 2026-12-29): 5 s after the start and after each look that
  ran a job or a watch, one GET at a time with the token, never beside a job (docs/claude/performance.md).
