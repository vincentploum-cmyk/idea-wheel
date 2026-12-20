# Model audit tools

Replays the boards' reads over the season from public data and lays one slate out game by
game, graded, with the site's own functions. Nothing here reaches the store: the NHL games come
from the NHL API through `tools/predictors/fetch.mjs`, the NBA box scores from ESPN. The first
audit (2026-10-27) is in `docs/audits/2026-10-27-model-audit.md`.

The scripts import the site's modules, whose relative imports carry no extension (Next's
resolution), through a loader hook: `register.mjs` → `resolve-ext.mjs`.

## NHL: the plain-rate read (`lib/nhl-data/picks-pure.js`)

```bash
# the seasons' games (resumable), the centres relabelled from the faceoffs
node tools/predictors/fetch.mjs 2025-10-07 2026-04-16 .nhl-data/predictors/2025/games
node tools/predictors/fetch.mjs 2026-10-01 $(date -u +%F) .nhl-data/predictors/2026/games
for y in 2025 2026; do node tools/predictors/faceoffs.mjs .nhl-data/predictors/$y/games .nhl-data/predictors/$y/faceoffs.json && python3 -I tools/predictors/relabel.py .nhl-data/predictors/$y/games .nhl-data/predictors/$y/faceoffs.json .nhl-data/predictors/$y/games-pos; done
npm run audit:nhl -- --date 2026-10-27
```

Writes `.nhl-data/audit/out/nhl-<date>.md` (every market season to date, calibration by band,
the variants beside the shipped read — the study's blends, the goal-rate shrink at other
strengths, last season's table, the table blended, shrunk toward the league, or absent —, the
windows of his own results, the cuts where the read runs high or low, the Best bets rule
replayed, the slate's tables with the box score, the biggest misses) and `nhl-<date>-rows.csv`
(every rated skater-game with every variant's figures). The model run's shots λ is not here: it
needs the History tab's export (`/api/nhl/data/scorecard?rows=1&from=<date>`, signed in) and
`tools/predictors/grade_blend.py`.

## NBA: the board (`lib/nba/picks.js` through `lib/picks/board.js`)

```bash
# ESPN: the season's scoreboards and box scores, every player's last-season game log, last season's box scores (the prior table)
#   .nhl-data/audit/nba/days/<YYYYMMDD>.json, games/<eventId>.json, gamelogs/<espnId>.json, prior/games/<eventId>.json
node tools/audit/nba-fetch.mjs --from 2026-10-20 --to 2026-10-30 --raw .nhl-data/audit/nba --season 2026
node tools/audit/nba-fetch.mjs --from 2025-10-21 --to 2026-04-12 --raw .nhl-data/audit/nba/prior --season 2025 --no-logs
npm run audit:nba -- --date 2026-10-27 --prior .nhl-data/audit/nba/prior/games
```

`nba-fetch.mjs` is resumable (a file on disk is not fetched again); `--season` is ESPN's label for the game logs (2026 =
2025-26). This season through Oct 30 is 71 games, 455 players, 260 MB; last season's box scores 1,235 games.

The pull is built from the logs the way PropFinder's would be read (`asOf` cuts each player's
logs before his game), the opponent's per-position table through `defenseAllowed`, the injury
report from the block ESPN attaches to each game; the book's lines are not public, so a pseudo
line stands in (his last-ten average floored plus a half, the rung the board itself falls back
to) and the chance is graded at it without a price. `--top` is the pull's population a team (10,
PropFinder's odds-only count), `--from` the first slate graded. Writes `nba-<date>.md`,
`nba-<date>-summary.json` (the site's `summarize` output) and `nba-<date>-rows.csv` (every
projection with its parts: rate, matchup, team scale, lift, minutes factor, the figure).

## NBA: the cocktail (`nba_cocktail.py`, the board's `--cocktail`, `nba_ab.py`)

Which mix of reads predicts a player's night best: his windows (per game and per minute), the
matchup at every weight and damping, the book's game total and spread (ESPN's pickcenter), home,
rest, teammates out, then the chance at the rungs (the tail's share, the hit-rate weights, the
spread). Tuned on 2025-26 with 2024-25 behind it, checked unchanged on this season. Needs numpy,
pandas and scipy; the rows are cached beside the report (`--rebuild` reads the feeds again).

```bash
# last season's scoreboards and box scores, 2024-25 game logs: prior/days, prior/games, prior/gamelogs under --raw
python3 -I tools/audit/nba_cocktail.py --raw .nhl-data/audit/nba --date 2026-10-27 --out .nhl-data/audit/out/nba-cocktail.md
# the site's board with the shipped cocktail against the board as it was, this season and last
for ck in old site; do node --import ./tools/audit/register.mjs tools/audit/nba-audit.mjs --date 2026-10-27 --from 2026-10-20 --raw .nhl-data/audit/nba --out .nhl-data/audit/ab --prior .nhl-data/audit/nba/prior/games --cocktail $ck --tag -$ck; done
for ck in old site; do node --import ./tools/audit/register.mjs tools/audit/nba-audit.mjs --season 2025 --date 2026-04-12 --from 2025-10-21 --raw .nhl-data/audit/nba --days .nhl-data/audit/nba/prior/days --games .nhl-data/audit/nba/prior/games --gamelogs .nhl-data/audit/nba/prior/gamelogs --out .nhl-data/audit/ab --cocktail $ck --tag -$ck; done
python3 -I tools/audit/nba_ab.py .nhl-data/audit/ab/nba-2026-10-27-old-summary.json .nhl-data/audit/ab/nba-2026-10-27-site-summary.json "2026-27"
```

`--cocktail` takes `site` (`COCKTAIL` in `lib/nba/picks.js`), `old` (`COCKTAIL_DEFAULTS`, the board
before it) or a JSON object (`'{"factorMax":1.15}'` on top of the defaults, so pass the whole
cocktail to vary one setting; `"scope": "all" | "regular" | "season"` sets the games his windows
read); `--season` / `--days` / `--games` / `--gamelogs` point the replay at another season, `--tag`
names its files, `--from` the first night graded (the season's opening night grades it too), `--board` also writes
the `--date` slate's board and its shuffle payloads as `nba-<date><tag>-board.json` (the pages' data: serve it in
place of `/api/nba/picks` and `/api/nba/shuffle` to look at the views on a replayed night). The last season's replay takes about five minutes. The
first run is written up in `docs/audits/2026-10-28-nba-cocktail.md`.

## NBA: the projections stat by stat (`nba_stats.py`)

The replay's game rows carry each player's usage, computed from the box score the standard way
(100 × (FGA + 0.44 FTA + TOV) × team minutes / 5 / (minutes × the team's)), so the board's role read
off usage runs as on the site; ESPN carries no rebound chances or potential assists.

`report <rows.csv> [label]` reads a replay's rows (`nba-audit.mjs` writes them with each player's
games this season, his own windows, the minutes read and the matchup undamped): how far off each stat
is in its own units, how much of the miss is his minutes, by the size of the projection and his games
this season, each ingredient taken out. `pull <fit rows> <test rows>` fits the pull toward his role a
stat at a time on rows built without it (`--cocktail` with `"pull": null`). Written up in
`docs/audits/2026-10-29-nba-projections.md`.

```bash
python3 -I tools/audit/nba_stats.py report .nhl-data/audit/ab3/nba-2026-10-27-pull-rows.csv "This season"
```

## NBA: the ceiling read

`nba-audit.mjs` carries on every projection row the stated centre before the ceiling read (`base`), his upside and downside
(the top and bottom quarter of his nights over his mean, `up` / `down`), the opponent's rank at his spot and `reachAdd`,
and on every rung `base`, `up`, `down`, `where`, `gp`; its "The ceiling read" section asks whether a player beats his centre
in a soft matchup, then grids the cocktail's `reach` / `reachK` / `reachDown` over the projections and the rungs. Run the
two replays above (`--cocktail site`, or a JSON cocktail with `"reach": 0` for the board without it). Written up in
`docs/audits/2026-10-31-nba-ceiling.md` (shipped at 0.3, K 10, no pull toward the floor).

## NBA: a star out (`nba_star_out.py`)

Who takes an out teammate's production, on the same box scores as below: the board's last-five rule against every out
player of this season by his share of each teammate's decayed memory, a lift by the player's own share, the opponent's
absences. Poisson with his read as the offset, fitted on 2024-25. Written up in `docs/audits/2026-11-09-nba-star-out.md`.

```bash
python3 -I tools/audit/nba_star_out.py --box .nhl-data/audit/nba-box --out docs/audits/2026-11-09-nba-star-out-tables.md
```

## NBA: the stat lists' top 10 (`nba_top10.py`)

The Points / Rebounds / Assists / Threes tabs' ten highest projections a night, every strong / lean / thin mark they show,
graded; one read at a time over the stated chance, and the back-to-back as a shift on the odds fitted on the first
`--prefix` and read on the last. `--marks-all` on the replay writes the chance at every height the lists read. Written up
in `docs/audits/2026-11-24-nba-top10.md`.

```bash
P=.nhl-data/audit/nba/prior
npm run audit:nba -- --date 2026-11-23 --from 2026-10-24 --prior $P/games --marks-all --model lib/nba/model-trees.json --tag -model
node --import ./tools/audit/register.mjs tools/audit/nba-audit.mjs --season 2025 --date 2026-04-12 --from 2025-10-26 --raw .nhl-data/audit/nba \
  --days $P/days --games $P/games --gamelogs $P/gamelogs --out .nhl-data/audit/top10 --marks-all --tag -ls-nomodel
python3 -I tools/audit/nba_top10.py --prefix .nhl-data/audit/top10/nba-2026-04-12-ls-nomodel --label 2025-26 --games $P/games \
  --prefix .nhl-data/audit/out/nba-2026-11-23-model --label 2026-27 --games .nhl-data/audit/nba/games --out docs/audits/2026-11-24-nba-top10-tables.md
```

The site's own boards, from a copy of the store (read-only; Supabase keys from `.env.local`), go in as `--prefix store:…`:

```bash
node --env-file=.env.local tools/audit/nba-store-dump.mjs --from 2026-10-21 --to 2026-11-23 --out nba-store
ln -sfn "$PWD/nba-store/nba" .nhl-data/nba    # the fs driver reads .nhl-data/ (NODE_ENV=development)
NODE_ENV=development NHL_STORE_DRIVER=fs node --import ./tools/audit/register.mjs tools/audit/nba-store-top10.mjs \
  --from 2026-10-21 --to 2026-11-23 --out .nhl-data/audit/store --calibrate
python3 -I tools/audit/nba_top10.py ... --prefix store:.nhl-data/audit/store/store-cal --label site --games none --out ...
```

`--calibrate` grades the nights before each one with `scorecardFor` and puts that calibration in place first (it writes
`.nhl-data/nba/meta/calibration.json`, i.e. into the copy). The loader (`register.mjs`) gives a bare `.json` import its
`type: 'json'` attribute, as Next does, so the store's modules load outside Next.

The 2025-26 replay needs that season's logs: `nba-fetch.mjs --from 2025-10-21 --to 2026-04-12 --raw $P --season 2025`
(without `--no-logs`).

## NBA: the points delta on the site's own boards (`nba-live-fetch.sh`, `nba_points_delta.py`)

Every graded points projection the site made (the scorecard's rungs, three nights a call: the whole season times out at
Cloudflare), each game's board with the projection's parts (`/api/v1/picks/nba/<game>`: rate, matchup, team, out, lineup, model,
opportunity, line read, ceiling read; both routes take the sync token), and ESPN's box scores for minutes and overtime. The
analysis rebuilds the site's chain from the parts (within 0.03 points), re-weights each factor on a grid fitted before Nov 11 and
read after, tests the line with its price, splits the miss by segment and prints the before / after. Written up in
`docs/audits/2026-12-01-nba-points-delta.md`.

```bash
tools/audit/nba-live-fetch.sh 2026-10-21 2026-11-30 .nhl-data/audit/live
node tools/audit/nba-fetch.mjs --from 2026-10-20 --to 2026-11-30 --raw .nhl-data/audit/nba --season 2027 --no-logs
python3 -I tools/audit/nba_points_delta.py --live .nhl-data/audit/live --games .nhl-data/audit/nba/games --work .nhl-data/audit/points
```

`nba_plus_money.py` (same inputs, `--live` / `--work`): every priced rung by price band, the plus-money overs by edge and by
rule on both halves of the nights, the site's plays by edge, and the board against the books' consensus line (`vsBookRows`).

## NBA: rebounds, assists and threes rungs (`nba_count_shape.py`)

The scorecard's graded rungs for the three markets and each board's ladder (its spread and the tail's weight) from the same
live pull: rebuilds the stated chance, grids the tail's share and the spread × below / × above the centre on the nights before
Nov 11 and scores the rest (Brier, log loss, landed / stated / new by the line's distance from the centre, the plus-money priced
rungs). Written up in `docs/audits/2026-12-02-nba-reb-ast-tpm-calibration.md`.

```bash
tools/audit/nba-live-fetch.sh 2026-10-21 2026-12-01 .nhl-data/audit/live
python3 -I tools/audit/nba_count_shape.py --live .nhl-data/audit/live
```

## NFL: the game's expected score (`nfl_game_points.py`)

ESPN's 2026 scoreboards and each played game's closing DraftKings total and spread (`--fetch N` downloads weeks 1..N):
a season-form points model (for and against, shrunk to the league) fitted on weeks 3–8 and read on 9 on, each team's points,
the total and the margin against the line's, and the model's side and total against the line. Written up in
`docs/audits/2026-12-06-nfl-game-points.md`.

```bash
python3 -I tools/audit/nfl_game_points.py --dir .nhl-data/audit/nfl-espn --fetch 13
```

## NBA: why players beat their projection (`nba_overs.py`)

On the site's boards from the store (`nba-store-top10.mjs` writes `store-parts.csv`, each projection's factors): every big night
(points +10 and 1.5×, rebounds / assists +4 and 1.5×, threes +3 and 2×) split into what happened in the box score against
his usual and the board's minutes, and every pre-game read by fifth. Written up in `docs/audits/2026-11-24-nba-projections.md`.

```bash
python3 -I tools/audit/nba_overs.py --parts .nhl-data/audit/store/store --store .nhl-data/nba --out docs/audits/2026-11-24-nba-overs-tables.md
```

## NBA: the big players, and what it takes (`nba_stars.py`, `nba_what_it_takes.py`)

Vincent, 2026-11-13: is the board too conservative with the big players in a soft matchup or with a teammate out, and which
thresholds predict a mark (3+ threes). `nba-audit.mjs --marks` also writes `<tag>-marks.csv`: the site's chance at round
marks for every player-night (the shuffle's read); its rows carry the teammates-out factor (`outM`, `outFrom`), the
opponent's all-positions rank (`teamRank`) and the side's players out. `nba_stars.py` reads them: the projection and the
chance at the marks against what landed, by the opponent's third, the teammates out and the ceiling's cut, each part on top
of the projection, and `--variants` (other cocktails' rows on the same player-games). `nba_what_it_takes.py` reads the box
scores alone (cached as `what-it-takes-rows.pkl`): per mark the hit rate by his own numbers, the opponent's ranks and
tonight's context, and the widest thresholds that land 50 / 60 / 70% on `--fit`, read unchanged on the later seasons.

```bash
node --max-old-space-size=6000 --import ./tools/audit/register.mjs tools/audit/nba-audit.mjs --date 2026-11-12 --from 2026-10-20 --raw .nhl-data/audit/nba --prior .nhl-data/audit/nba/prior/games --out .nhl-data/audit/run --cocktail site --tag -site --marks
# a variant: --cocktail 'site+{"reach":0}' --tag -reach0 (also {"ceilingFloor":0.9}, {"ceilingPower":0.5}, {"teamCeiling":false})
python3 -I tools/audit/nba_stars.py --run .nhl-data/audit/run --seasons 2025-26:2026-04-12 2026-27:2026-11-12 --box .nhl-data/audit/nba-box --variants reach0 floor9 pow5 noceil ast5 out6 --out docs/audits/2026-11-13-nba-stars-tables.md
python3 -I tools/audit/nba_what_it_takes.py --box .nhl-data/audit/nba-box --out docs/audits/2026-11-13-nba-what-it-takes-tables.md
```

Written up in `docs/audits/2026-11-13-nba-stars.md`.

## NBA: the learned read (`nba_model.py`, `nba_model_fit.py`, lib/nba/model.js)

`nba_model.py` asks how much accuracy the box scores still hold: boosted trees on ~130 pre-game figures against the board's
rows, `--ablate` drops each group of features in turn. The site's trees are fitted on the replay's own features
(`nba-audit.mjs --features` → `<tag>-features.csv`, computed by `lib/nba/model.js`), one season a file; `--model <file>` replays
the board with a set of trees blended in. **To refit** (monthly; a season's replay needs that season's days / games and the
season before's game logs, `nba-fetch.mjs`):

```bash
R=.nhl-data/audit/run; A="node --max-old-space-size=6000 --import ./tools/audit/register.mjs tools/audit/nba-audit.mjs --out $R --cocktail site --tag -feat --features"
$A --date $(date -u +%F) --from 2026-10-20 --raw .nhl-data/audit/nba --prior .nhl-data/audit/nba/prior/games
$A --season 2025 --date 2026-04-12 --from 2025-10-21 --raw .nhl-data/audit/nba --days .nhl-data/audit/nba/prior/days --games .nhl-data/audit/nba/prior/games --gamelogs .nhl-data/audit/nba/prior/gamelogs
# 2024-25 and 2023-24 the same way from prior2 / prior3 (--season 2024 --date 2025-04-13 --from 2024-10-22; --season 2023 --date 2024-04-14 --from 2023-10-24)
F="2024:$R/nba-2024-04-14-feat-features.csv 2025:$R/nba-2025-04-13-feat-features.csv 2026:$R/nba-2026-04-12-feat-features.csv 2027:$R/nba-<today>-feat-features.csv"
# the check: trees from the seasons before --test, scored beside the board's rows, then replayed (--model)
python3 -I tools/audit/nba_model_fit.py --features $F --rows 2027:$R/nba-<today>-site-rows.csv --test 2027 --out $R/model-2027.json
# the site's file and the parity fixture
python3 -I tools/audit/nba_model_fit.py --features $F --out lib/nba/model-trees.json --fixture __tests__/fixtures/nba-model-rows.json
```

A plain `--cocktail site` replay is the board without the trees (the site's file has seen those seasons: replaying with it would
flatter it). Written up in `docs/audits/2026-11-13-nba-model.md`.

## NBA: the board against the book's prices (`nba_odds.py`)

The site's graded nights with the prices the pull carried: run the `nba-odds-export` workflow (Actions, by hand; read-only), unzip
its artifact, then:

```bash
python3 -I tools/audit/nba_odds.py --rows .nhl-data/audit/odds/nba-odds-rows.json.gz --out docs/audits/2026-11-13-nba-odds-tables.md
```

Is the price honest, the board against the price on one line, the return by the board's edge (halves of the nights, a 90% range
resampling nights), the unders when the pull carries their price. Written up in `docs/audits/2026-11-13-nba-odds.md`.

## NBA: what predicts each stat (`nba-box-fetch.mjs`, `nba_stat_drivers.py`)

Points, rebounds, assists and threes one at a time, from the box scores rather than the board: his own record at every
window and half-life (per game, and his rate a minute × his minutes), then the opponent (at his position and in all, season
and last ten), pace, the misses on offer, the opponent's threes allowed, teammates out, home, rest, his venue split and his
head to head, each as a Poisson read on top of his own, fitted on one season and scored unchanged on the next; the head to
head against a control (his games against other teams at the same dates). `--board` joins `nba-audit.mjs`'s rows to compare
with the site's whole board on the same player-games. The rows are cached as `stat-drivers-rows.pkl` beside the box scores
(`--rebuild` reads them again, about four minutes).

```bash
# trimmed box scores (header, boxscore, pickcenter), 25 MB a season; the first season is history only
node tools/audit/nba-box-fetch.mjs --from 2023-10-24 --to 2024-04-14 --out .nhl-data/audit/nba-box
node tools/audit/nba-box-fetch.mjs --from 2024-10-22 --to 2025-04-13 --out .nhl-data/audit/nba-box
node tools/audit/nba-box-fetch.mjs --from 2025-10-21 --to 2026-04-12 --out .nhl-data/audit/nba-box
node tools/audit/nba-box-fetch.mjs --from 2026-10-20 --to $(date -u +%F) --out .nhl-data/audit/nba-box
# the site's board on both check seasons (last season's needs --max-old-space-size=12000: it ran out of heap at the default)
python3 -I tools/audit/nba_stat_drivers.py --box .nhl-data/audit/nba-box --out docs/audits/2026-11-03-nba-stat-drivers-tables.md \
  --board .nhl-data/audit/cmp/nba-2026-04-12-site-rows.csv .nhl-data/audit/cmp/nba-2026-11-02-site-rows.csv
```

Written up in `docs/audits/2026-11-03-nba-stat-drivers.md`.

The recipe built from it is the site's cocktail since that day; the replay A / B (`--cocktail before` = the board until then,
`recipe` = that with the recipe, `site+{json}` / `before+{json}` = either with one setting varied), compared on the same
player-games:

```bash
for ck in before site; do node --import ./tools/audit/register.mjs tools/audit/nba-audit.mjs --date 2026-11-02 --from 2026-10-20 --raw .nhl-data/audit/nba --out .nhl-data/audit/ab4 --prior .nhl-data/audit/nba/prior/games --cocktail $ck --tag -$ck; done
python3 -I tools/audit/nba_ab_rows.py .nhl-data/audit/ab4/nba-2026-11-02 before site --label "This season"
# last season (about 17 minutes a run; two at a time fit in 15 GB at --max-old-space-size=6500)
node --max-old-space-size=6500 --import ./tools/audit/register.mjs tools/audit/nba-audit.mjs --season 2025 --date 2026-04-12 --from 2025-10-21 --raw .nhl-data/audit/nba --days .nhl-data/audit/nba/prior/days --games .nhl-data/audit/nba/prior/games --gamelogs .nhl-data/audit/nba/prior/gamelogs --out .nhl-data/audit/ab4 --cocktail site --tag -site
```

## NBA: the outlier nights (`nba_spikes.py`)

Vincent, 2026-11-07: the 10-rebound nights from a 4–5 projection. Reads the board's replayed rows (`exp`, `sd`, what he got),
joins them to the box scores for what each player did before the night, and asks: does the board's tail (the normal, the
board's whole chance with his hit rates) say what lands at his centre + 2, + 3 … and at double his projection; does a count's
tail with the same centre and spread (the negative binomial) do better; and what, on top of it, sees a spike coming (his
start tonight off the bench, teammates out, the opponent's misses and rebounds allowed, pace, his own spike record …),
fitted on the first season of `--rows`, scored on the others. The box scores' history is cached as `spikes-hist.pkl` beside
them (about a minute); `stat-drivers-rows.pkl` must exist (`nba_stat_drivers.py` once). The replay reads tonight's five off
each box score (the starters, as the confirmed lineup) and the start flag on this season's rows (`--cocktail outliersOff`
for the board before the read).

```bash
python3 -I tools/audit/nba_spikes.py --box .nhl-data/audit/nba-box \
  --rows 2026:.nhl-data/audit/sp/nba-2026-04-12-site-rows.csv 2027:.nhl-data/audit/sp/nba-2026-11-06-site-rows.csv \
  --out docs/audits/2026-11-07-nba-outliers-tables.md
```

Written up in `docs/audits/2026-11-07-nba-outliers.md`.

## NBA: his minutes from the lineup (`nba_lineup_minutes.py`)

The minutes model behind `LINEUP_MINUTES` (lib/nba/picks.js): his recent minutes, his average in tonight's role, the start,
promoted / demoted against his last ten, the teammates out's minutes; least squares with and without the five, fitted on
`--fit`, scored on the later seasons. Needs `stat-drivers-rows.pkl` (`nba_stat_drivers.py` once). The board replayed with it:
`nba-audit.mjs --cocktail site` (the flat factor: `site+{"lineup":{"up":0.1,"down":0.1,"games":10,"min":5}}`).

```bash
python3 -I tools/audit/nba_lineup_minutes.py --box .nhl-data/audit/nba-box --fit 2026
```

## NBA: the minutes read (`nba_minutes.py`)

The replay's rows say what the projection would miss had the board known his minutes; this script tries to get there:
each player's minutes history from the box scores and his last-season log, a dozen predictors (season, last 3 / 5,
EWMA, last season behind the season) against the minutes he played, each stat re-projected as his per-minute read ×
the prediction, and a straight shrink of the projection's spread — chosen on the fit slates, scored on the held-out ones.

```bash
python3 -I tools/audit/nba_minutes.py --rows .nhl-data/audit/out/nba-2026-10-30-site-rows.csv --raw .nhl-data/audit/nba --test-from 2026-10-27
```

Written up in `docs/audits/2026-10-31-nba-accuracy.md` (nothing changed: the minutes are the game's own swing).

## NHL: the game script (`nhl_game_script.py`)

The team layer and the split tested on two seasons: what sets a team's shots and goals tonight
(its own volume and the opponent's, season / venue / last ten, rest, home; a Poisson model fitted
on the fit season and applied unchanged to the test season), the model's own Stage 1 rebuilt
beside it, whether an opponent's weakness by position persists from one half of a season to the
other, and the skaters' reads with the team's projected volume divided among them, graded against
the shipped read on the same skater-games. Needs pandas, scipy and statsmodels.

```bash
npm run audit:nhl -- --date 2026-10-27
node --import ./tools/audit/register.mjs tools/audit/nhl-audit.mjs --date 2026-04-16 --cur .nhl-data/predictors/2025/games-pos --prev .nhl-data/predictors/empty --out .nhl-data/audit/out25
python3 -I tools/audit/nhl_game_script.py --fit-games .nhl-data/predictors/2025/games-pos --fit-rows .nhl-data/audit/out25/nhl-2026-04-16-rows.csv --test-games .nhl-data/predictors/2026/games-pos --test-rows .nhl-data/audit/out/nhl-2026-10-27-rows.csv --date 2026-10-27 --out .nhl-data/audit/out/nhl-game-script-2026-10-27.md
```

The first run is written up in `docs/audits/2026-10-28-game-script.md`.

## NHL: special teams and the predicted score (`nhl_special_teams.py`)

Vincent, 2026-10-31: whether the power plays a team draws and gives (ShotPropz's boards) move the shots and goals
read, and a predicted score to grade the goals reads against. The team power-play counts come from the NHL API's
right-rail (`gamecenter/<id>/right-rail`: SOG, power plays as goals/opportunities, PIM, the score), one file a game;
the skater rows from `tools/predictors/fetch.mjs`. Report: `docs/audits/2026-10-31-nhl-special-teams-and-score.md`.

```bash
# the right-rail stats per game id (resumable; a 404 ends a season's run)  →  .nhl-data/pp/<season>/<gameId>.json
node tools/audit/nhl-pp-fetch.mjs 2025 1 1312 .nhl-data/pp/2025
node tools/audit/nhl-pp-fetch.mjs 2026 1 400 .nhl-data/pp/2026
python3 -I tools/audit/nhl_special_teams.py --pp .nhl-data/pp --games .nhl-data/predictors --out .nhl-data/audit/out/nhl-special-teams.md
```

Four sections: what a power play is worth inside a game (OLS of a team's shots and goals on the power plays it got
and killed); whether tonight's count can be foreseen (a Poisson fit of a team's power plays on its drawn rate and the
opponent's given rate, shrunk at K, with the odd / even persistence of every rate); whether the opponent's discipline
moves a team's shots and goals beyond its own volume and the opponent's allowed table, with the mechanical factor
(the forecast's extra power plays × a power play's worth) tested the same way; and the predicted score (the league,
own goals × allowed, the fitted team layer, Σ of the skaters' study λ goals, the blends), per team and per game,
fitted on 2025-26 and scored unchanged on 2026-27. The JSON at the end is what `lib/nhl-data/special-teams.js`
(`ST`) and `lib/nhl-data/score.js` (`SCORE`) carry. Needs numpy, pandas and statsmodels.


## NHL: projected minutes, the line and the power plays (`nhl_toi.py`)

Vincent, 2026-11-07: whether a skater's minutes can be projected from his line and the power plays the matchup should
bring. The NHL stats API's game-by-game reports (`skater/timeonice`: each skater-game's minutes split even strength /
power play / short-handed; `team/powerplay`, `team/penaltykill`: each team-game's power plays and kills), fetched with
curl in two-week windows. Report: `docs/audits/2026-11-07-nhl-toi.md`.

```bash
tools/audit/nhl-toi-fetch.sh .nhl-data/toi "20252026 2025-10-01 2026-04-30" "20262027 2026-10-01 $(date -u -d tomorrow +%F)"
# the posted lines (section F): one GameDayTweets page and one NHL schedule a team, one request at a time
mkdir -p .nhl-data/toi/gdt .nhl-data/toi/sched
for t in ANA BOS BUF CAR CBJ CGY CHI COL DAL DET EDM FLA LAK MIN MTL NJD NSH NYI NYR OTT PHI PIT SEA SJS STL TBL TOR UTA VAN VGK WPG WSH; do
  curl -sSf "https://www.gamedaytweets.com/lines?team=$t" -o .nhl-data/toi/gdt/$t.html; sleep 1.5
  curl -sSf "https://api-web.nhle.com/v1/club-schedule-season/$t/20262027" -o .nhl-data/toi/sched/$t.json
done
node --import ./tools/audit/register.mjs tools/audit/nhl-toi-lines.mjs --raw .nhl-data/toi --season 20262027 --gdt .nhl-data/toi/gdt --sched .nhl-data/toi/sched --out .nhl-data/toi/lines-20262027.json
python3 -I tools/audit/nhl_toi.py --raw .nhl-data/toi --lines .nhl-data/toi/lines-20262027.json --out .nhl-data/audit/out/nhl-toi.md
```

Section F (with `--lines`) refits the model's `projectedToiFromLineup` on the posted lines, with what the model is given
(his last 5 and season minutes), fitted before `--split` and scored from it, then on all of them (`TOI_FIT`), and lays the
model's minute gates out under the old rule and the refit. It also writes `<out>-fit.json`.

Six sections: minutes by line (as played and as projected from his recent even-strength minutes) and by power-play role;
what one more power play or kill does to a skater's minutes, in hindsight; how well the matchup's power plays are
foreseen (`specialTeamsRead`'s shape); the projections scored (his last 10 / 5, the model's `projectedToiFromLineup`, a
split read, fits with the line and the power-play role); the skaters who played a different line than their minutes said.
## NHL: the by-line read (`nhl_lines.py`)

Vincent, 2026-10-31: do the slot badges on the rink (the opponent's rank against the LW1, the C2, the D1 …) help —
was the LW1 the top shooter? Every skater-game replayed against the opponent's by-slot table as it stood that
morning (this season's games alone, a cell from three skater-games, ranked 1 = allows the most, the softest
slot the best rank) and graded; the slot is the ice-time rank inside the position that night (the public box
score carries no lines), the positions the relabelled ones. Report: `docs/audits/2026-10-31-nhl-lines.md`.

```bash
python3 -I tools/audit/nhl_lines.py --games .nhl-data/predictors --dir games-pos --out .nhl-data/audit/out/nhl-lines.md
```

Four sections: the softest slot against the top shooter (and the slot's base rate, and the highest own rate as the
yardstick); the lift by third of the slot table beside the position table; the slot cell on top of his own rate and
the position cell (a Poisson fit, 2025-26 fitted, 2026-27 scored); the odd / even persistence of the cells.

## NFL: the projections (`lib/nfl/projections.js` on `lib/nfl/picks.js`)

```bash
# ESPN: every week's scoreboard and finished games (box score, scoring plays, the line), the rosters' positions
node tools/audit/nfl-fetch.mjs --season 2025 --weeks 1-18 --raw .nhl-data/audit/nfl
node tools/audit/nfl-fetch.mjs --season 2026 --weeks 1-9 --raw .nhl-data/audit/nfl
node --max-old-space-size=6144 --import ./tools/audit/register.mjs tools/audit/nfl-audit.mjs --out .nhl-data/audit/out
```

Every week rebuilt from the games before it (each player's logs, each defense's table by position, the game's line) and
run through the site's own board and projections, then graded on the week's box scores. The board's cocktail, the game
script, the floor and ceiling and the touchdown read are searched on 2025's weeks 4–18 and checked unchanged on 2026's
finished weeks; `nfl-backtest.json` carries every table. ESPN takes the season as `dates=<year>` (`year` is ignored);
a past game's line is in the summary's pickcenter or ESPN's core odds. First run: `docs/audits/2026-11-01-nfl-backtest.md`.

On PropFinder's own data: run the `NFL PropFinder export (audit)` workflow (GitHub → Actions; it calls
`GET /api/nfl/propfinder?export=1` with the site token for every stored week), unzip its artifact into
`.nhl-data/audit/nfl-pf`, then (with the ESPN files above for the schedule and the lines):

```bash
node --max-old-space-size=8192 --import ./tools/audit/register.mjs tools/audit/nfl-pf-audit.mjs --pf .nhl-data/audit/nfl-pf --raw .nhl-data/audit/nfl
```

The same replay on the pulls' PropFinder logs (zeros in) with the defense tables rebuilt from them, the rebuilt tables
against PropFinder's published ones, the week whose pre-game pull survived on PropFinder's own tables and against the
books' lines of that day, and the constants searched again; `nfl-pf-backtest.json`. First run:
`docs/audits/2026-11-01-nfl-propfinder-backtest.md`.

The big games (`docs/audits/2026-11-01-nfl-big-games.md`): `nfl-pf-audit.mjs --dump` writes the board's read for every
player-game of 2024 (with `nfl-fetch.mjs --season 2024`), 2025 and 2026, `python3 tools/audit/nfl_big.py` (scikit-learn,
pandas) builds the morning's features from the PropFinder export and fits / checks the models and the rules,
`nfl-pf-audit.mjs --big` grades the site's own `BIG` read on the replay.

## NFL: PropFinder's cheat-sheet pages (`nfl_sources.py`)

Each page the pull keeps (`lib/nfl/propfinder-nfl.js` `pages`) rebuilt week by week from the PropFinder game rows behind it
(Team Share's target / carry / red-zone shares, TD / Rushing / Role Matchups' tables by position), fitted on top of the board's
figure (the dump) and scored on 2026 against it case by case. `--split pooled` fits on 2024 and 2025 (the shipped fit), the
default on 2025, `--split 2024` fits 2024 and scores 2025. Written up in `docs/audits/2026-11-08-nfl-sources.md`.

```bash
node --import ./tools/audit/register.mjs tools/audit/nfl-pf-audit.mjs --pf .nhl-data/audit/nfl-pf --raw .nhl-data/audit/nfl --dump --check-to 8
python3 -I tools/audit/nfl_sources.py --split pooled --json .nhl-data/audit/out/nfl-sources.json
```

## NFL: the matchup pages' factors (`--pages-prior`)

`nfl-pf-audit.mjs --pages-prior <an export week, e.g. .nhl-data/audit/nfl-pf/w09.json.gz>` digests that week's last-season
pages (`coverageTeamsPrior`, `coverageReceiverSplitsPrior`, `rushingSlateBoardPrior`) with `lib/nfl/matchups.js` and attaches
them to every 2026 week, so `--dump` with and without it grades the hand-set factors leak-free
(`docs/audits/2026-11-08-nfl-matchup-pages.md`).

## NFL: the pick rules (`nfl_picks.py`)

Every rung of the PropFinder replay (the dump; `nfl_sources.py`'s builder for the features) by list, position and each week's
top K: said against landed, what reads a hit beyond the said chance, each group on a curve of its own (fitted 2024–25, scored
2026), the week's plays picked by a key. Written up in `docs/audits/2026-11-08-nfl-picks.md`.

```bash
python3 -I tools/audit/nfl_picks.py --json .nhl-data/audit/out/nfl-picks.json
```

## NFL: the outlier games (`nfl_outliers.py`)

`nfl-audit.mjs --yards <file>` writes every graded yards row of the tuning and the check weeks as shipped (`--check-to` the
last check week) and exits; `nfl_outliers.py` reads it: double the projection by the projection's size, the week's top ten
by the board's chance, by the chance on the spread usual for the projection, and half and half. Written up in
`docs/audits/2026-11-08-nfl-outliers.md`.

```bash
node --import ./tools/audit/register.mjs tools/audit/nfl-audit.mjs --raw .nhl-data/audit/nfl --yards .nhl-data/audit/nfl-yards.json --check-to 9
python3 -I tools/audit/nfl_outliers.py .nhl-data/audit/nfl-yards.json
```

On the PropFinder replay's dump (the target share in): `python3 -I tools/audit/nfl_outliers.py .nhl-data/audit/out/nfl-board-rows.json
--fit 2025 --pos WR,TE,RB --active --only receptions` (`--fit` the season the usual spread is fitted on, `--active` the games he
played).

## NFL: the learned read (`nfl_model.py`, `nfl_model_fit.py`)

`lib/nfl/model.js`'s trees (`docs/audits/2026-11-15-nfl-model.md`). The training file is the replay's: every player-game's
features as the site computes them, the board's reads and what he got. Needs the export and the ESPN files above (2024 too),
numpy, pandas and lightgbm.

```
node --max-old-space-size=8192 --import ./tools/audit/register.mjs tools/audit/nfl-pf-audit.mjs --pf .nhl-data/audit/nfl-pf --raw .nhl-data/audit/nfl --check-to 10 --features .nhl-data/audit/out/nfl-features.csv
python3 -I tools/audit/nfl_model.py .nhl-data/audit/out/nfl-features.csv            # the walk-forward tables; --groups, --mates, --lines <export folder>
python3 -I tools/audit/nfl_model_fit.py .nhl-data/audit/out/nfl-features.csv --test 2026 --out .nhl-data/audit/out/nfl-model-2026.json
node --max-old-space-size=8192 --import ./tools/audit/register.mjs tools/audit/nfl-pf-audit.mjs --pf .nhl-data/audit/nfl-pf --raw .nhl-data/audit/nfl --check-to 9 --dump --out .nhl-data/audit/out/model --model 2026:.nhl-data/audit/out/nfl-model-2026.json
# the site's file, every season (refit when more weeks are exported; `--check-to` the last finished week):
python3 -I tools/audit/nfl_model_fit.py .nhl-data/audit/out/nfl-features.csv --out lib/nfl/model-trees.json --fixture __tests__/fixtures/nfl-model.json
```

## NFL: the matchup pages on last season (`nfl_coverage.py`)

The audit export (GitHub → Actions → NFL PropFinder export) unzipped into `.nhl-data/audit/nfl-pf`; its latest week holds the
kept pages, last season's among them. 2025's coverage profiles × the opponents' 2025 coverage mix, and 2025's run direction
× the opponents' gaps, graded on this season's games in PropFinder's logs. Written up in `docs/audits/2026-11-08-nfl-coverage.md`.

```bash
python3 -I tools/audit/nfl_coverage.py .nhl-data/audit/nfl-pf/w09.json.gz
```

## NBA: the big games (`nba_big.py`)

`nba-audit.mjs`'s rows (with `espnId` and `venue` since 2026-11-01) for 2025-26 and 2026-27, joined in Python to ESPN's box
scores and lines (`--raw`'s `games/` and `prior/games/`), fit and check the big-game models; `--big` on either replay grades
the site's own `lib/nba/big.js` read. Written up in `docs/audits/2026-11-01-nba-big-games.md` (commands there).

## Both leagues: the back-to-back (`tools/audit/b2b/`, `docs/audits/2026-12-20-b2b.md`)

Reads the site's store only, through `/api/nhl/data/store` (the sync token in `NHL_SYNC_TOKEN`), never the scorecard
route's whole season.

```bash
NHL_SYNC_TOKEN=... python3 -I tools/audit/b2b/pull.py .nhl-data/b2b        # rows, goalie rows, the runs, the NBA nights
node --import ./tools/audit/register.mjs tools/audit/b2b/nhl_replay.mjs .nhl-data/b2b   # the study read, with / without its B2B term
node --import ./tools/audit/register.mjs tools/audit/b2b/nhl_runs.mjs .nhl-data/b2b     # each slate's run joined to the box scores
python3 -I tools/audit/b2b/nhl.py .nhl-data/b2b          # each skater against himself; the study read; team level
python3 -I tools/audit/b2b/nhl_board.py .nhl-data/b2b    # the runs' reads on second nights; facing one; goalies
python3 -I tools/audit/b2b/nhl_points.py .nhl-data/b2b   # a second-night factor on 1+ / 2+ points and 1+ goal, out of sample
node --import ./tools/audit/register.mjs tools/audit/b2b/nhl_saves.mjs .nhl-data/b2b   # the saves read on second nights, with SAVES_B2B
python3 -I tools/audit/b2b/nhl_players.py .nhl-data/b2b   # skater by skater: whose shots drop on second nights beyond chance
python3 -I tools/audit/b2b/nba_build.py .nhl-data/b2b && python3 -I tools/audit/b2b/nba.py .nhl-data/b2b
```

## NHL: the opponent's rank at the slot (`tools/audit/slot-rank/`, `docs/audits/2026-12-20-nhl-slot-rank.md`)

On the rows `tools/audit/b2b/pull.py` copies. The replay rebuilds each slate's slot table, position table and the
skater's reads (his own rate, the board's) from the stored rows before the date; the grader bands the opponent's rank at
the slot, fits the cell over each read, checks the rink head's two skaters and the cells' reliability.

```bash
node --import ./tools/audit/register.mjs tools/audit/slot-rank/nhl_slot_rank.mjs .nhl-data/b2b   # -> nhl/slot-rank.csv
python3 -I tools/audit/slot-rank/nhl_slot_rank.py .nhl-data/b2b
```
