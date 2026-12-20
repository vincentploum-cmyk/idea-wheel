# NFL accuracy V2 — forward evaluation and challengers

## What is enabled

This PR does not change published NFL predictions, prices, selection thresholds, UI, or other sports. It adds an observer and separate candidate calculations so changes can be validated on the same players and games before replacing the production forecast.

- On each existing NFL lean-log capture and the authenticated ten-minute scheduler watch (08:00–23:59 ET, rebuilding only within 90 minutes of a scheduled kickoff), timestamped forecasts for future games are saved, excluding outcomes. All forecasted players, including backups (flagged separately), are stored with their realized yardage forecasts, model-only and no-page alternatives, prediction intervals, tier probabilities and anytime/first/first-half/2+ TD chances. Shared-board probabilities are stored separately.
- Each changed observation is a separate immutable object under `nfl/<season>/<week>/accuracy-v2/<ESPN game ID>/`. In-process hashing avoids duplicating unchanged reads. A concurrent write cannot clobber another observation. Grading selects the newest valid observation before both its recorded and the final schedule kickoff; missing and unmatched rows are counted. An eight-day pull age cap is an engineering guard, not a measured optimal window.
- Grade completed game box scores by recorded team and ESPN ID when present, with unique team/name fallback. DNP/unmatched actuals and pushes are not losses. The cohort cannot measure players absent from the board entirely.
- Admin/token-only `GET /api/nfl/accuracy?season=2026` reports MAE, bias, error bands, prediction interval coverage, position/backup breakdowns, Brier and reliability bins for each market. `&rows=1` adds detailed paired rows. All forecasts are measured, not only selected rows. The watch never forces a PropFinder pull; it uses the current stored pull with the normal ESPN schedule/injury refresh.
- PropFinder page-removal comparisons isolate each current +/-12% capped matchup factor. Compare model-only and deployed values, and the first-TD normalization candidate (starters/skill players only) when their mutually exclusive probabilities sum above 1. The normalization does not allocate a separate defensive/return TD probability.
- Walk-forward projection experiments train on earlier weeks only, evaluating median-residual yard corrections and monotone probability transforms. Game-cluster bootstrap intervals are descriptive, do not account for model selection or repeated players, and do not authorize promotion. Shared-board market anchoring is a separate experiment restricted to quoted over/yes no-vig readings with at least two reported books (the book count is not guaranteed to be the number of paired quotes).

## Backtest

Run from repo root:
```sh
npm ci
npm test -- --runInBand nfl-accuracy-v2
npm test -- --runInBand
npm run build
# Provide NHL_ACTIONS_TOKEN via your environment/secret manager, never in a command or committed file.
node tools/audit/nfl-v2-baseline.mjs 2026 15
python -m pip install pandas pyarrow scikit-learn
python tools/audit/nflverse-v2.py --seasons 2024 2025 2026 --test-season 2026
```

The historical scorecard replay is descriptive, not a pregame cohort: old pulls may contain postgame positional defense/roster/odds. The Python challenger uses historical PBP, snap counts, and PFR/GSIS joins to test lagged snap %, touches, attempts, red-zone and inside-five usage, air yards, YAC, neutral pass rate, pressure, team plays and offensive/defensive EPA. It compares direct estimates and opportunity times shrunk efficiency to a prior-five baseline on actual offensive-snap participants; that is **not** a pregame-availability or production-model comparison. Includes offensive TD only (no returns), excludes players without three history games, and may differ from official stats on lateral plays. Verify schema, ID coverage, and labels on real data. It does not write live inference or model weights.

## Next gates

- Confirm schedule and storage coverage after deployment and verify final grading against actual box scores; fresh snapshots cannot be created for historical games.
- Run through completed week 15 and later completed games. Download/join the challenger to frozen production rows using stable IDs; no estimated improvement is reported until that comparison exists.
- Add timestamped availability/roles, weather, true routes, end-zone targets and first-TD/half-TD candidates where verified data exist. Review WR/CB current-vs-next data and paging with exact game IDs; do not assume a next-week page matches today's matchup.
- Promote only when paired chronological tests improve over the existing model with stable subgroup and ladder results and no substantial coverage regression. Candidate outputs never auto-promote; retain production as rollback.

Local verification: isolated Node tests exercise freeze/rejection, outcome exclusion, identity, probability and yard grading, and earlier-week calibration; Python syntax and synthetic lag tests. Full repository build/test and real-data backtest must be verified separately.
