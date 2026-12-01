#!/usr/bin/env bash
# The site's own NBA points projections with their parts, for nba_points_delta.py (docs/audits/2026-12-01-nba-points-delta.md).
#   tools/audit/nba-live-fetch.sh 2026-10-21 2026-11-30 .nhl-data/audit/live
# Needs the sync token's access (the scorecard and /api/v1/picks read it; in a cloud session the proxy carries it). Writes
#   <out>/sc-<from>.json        the scorecard's graded rungs three nights at a time (?rows=1; the whole season times out at Cloudflare)
#   <out>/slates/<date>.json    /api/v1/slate/nba: the night's games
#   <out>/games/<date>-<id>.json /api/v1/picks/nba/<id>: both sides' players with ranges (rate, matchup, team, out, model, opp, lineRead)
# Resumable: a file on disk is not fetched again. ESPN's box scores come from nba-fetch.mjs (--no-logs).
set -u
FROM=$1; TO=$2; OUT=${3:-.nhl-data/audit/live}; SITE=${SITE:-https://ideareels.io}
mkdir -p "$OUT/slates" "$OUT/games"
d=$FROM
while [[ "$d" < "$TO" || "$d" == "$TO" ]]; do
  t=$(date -d "$d + 2 day" +%F); [[ "$t" > "$TO" ]] && t=$TO
  [ -s "$OUT/sc-$d.json" ] || curl -sS --max-time 110 -o "$OUT/sc-$d.json" "$SITE/api/nba/scorecard?rows=1&from=$d&to=$t"
  d=$(date -d "$t + 1 day" +%F)
done
d=$FROM
while [[ "$d" < "$TO" || "$d" == "$TO" ]]; do
  [ -s "$OUT/slates/$d.json" ] || curl -sS --max-time 110 -o "$OUT/slates/$d.json" "$SITE/api/v1/slate/nba?date=$d"
  for id in $(python3 -I -c "import json,sys;print(' '.join(g['id'] for g in json.load(open(sys.argv[1])).get('games',[]) if g.get('final')))" "$OUT/slates/$d.json" 2>/dev/null); do
    f="$OUT/games/$d-$id.json"
    [ -s "$f" ] && python3 -I -c "import json,sys;json.load(open(sys.argv[1]))['sides']" "$f" 2>/dev/null && continue
    for i in 1 2 3; do code=$(curl -sS --max-time 110 -o "$f" -w '%{http_code}' "$SITE/api/v1/picks/nba/$id?date=$d&refresh=0"); [ "$code" = 200 ] && break; sleep 2; done
    echo "$d $id $code"
  done
  d=$(date -d "$d + 1 day" +%F)
done
