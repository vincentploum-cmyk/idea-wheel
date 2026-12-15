#!/usr/bin/env bash
# This season's stored NBA nights for the position test (tools/audit/nba-position-share.mjs → nba_position_share.py;
# docs/audits/2026-12-14-nba-position-share.md), read-only through the site's store window and its own boards:
#   <out>/<date>/schedule.json, lineups.json (RotoWire's last read), results/<id>.json (the stored box scores)
#   <out>/<date>/pull.json        the night's PropFinder pull cut to the positions and the defense table (nba_night_cut.py pull)
#   <out>/<date>/games/<id>.json  /api/v1/picks/nba/<id>: both sides' players cut to their pts / reb / ast ranges (… game)
#
#   tools/audit/nba-night-fetch.sh 2026-10-20 2026-12-13 .nhl-data/audit/nba-nights
#
# Needs the sync token's access (in a cloud session the proxy carries it). Resumable: a file on disk is not fetched again.
# A pull is some 20 MB; run two or three ranges side by side.
set -u
FROM=$1; TO=$2; OUT=$3; SITE=${SITE:-https://ideareels.io}; S="$SITE/api/nhl/data/store"
HERE=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$OUT"
d=$FROM
while [[ "$d" < "$TO" || "$d" == "$TO" ]]; do
  N="$OUT/$d"; mkdir -p "$N/results" "$N/games"
  [ -s "$N/schedule.json" ] || curl -sS --max-time 120 -o "$N/schedule.json" "$S?path=nba/$d/schedule.json"
  [ -s "$N/lineups.json" ] || curl -sS --max-time 120 -o "$N/lineups.json" "$S?path=nba/$d/lineups.json"
  if [ ! -s "$N/pull.json" ]; then
    curl -sS --max-time 300 -o "$N/raw-pull.json" "$S?path=nba/$d/propfinder.json" && python3 -I "$HERE/nba_night_cut.py" pull "$N/raw-pull.json" "$N/pull.json"; rm -f "$N/raw-pull.json"
  fi
  for id in $(curl -sS --max-time 60 "$S?list=nba/$d/results" | python3 -I -c "import json,sys;print(' '.join(n[:-5] for n in json.load(sys.stdin).get('names',[]) if n.endswith('.json')))" 2>/dev/null); do
    [ -s "$N/results/$id.json" ] || curl -sS --max-time 60 -o "$N/results/$id.json" "$S?path=nba/$d/results/$id.json"
    if [ ! -s "$N/games/$id.json" ]; then
      for i in 1 2 3; do code=$(curl -sS --max-time 120 -o "$N/raw-$id.json" -w '%{http_code}' "$SITE/api/v1/picks/nba/$id?date=$d&refresh=0"); [ "$code" = 200 ] && break; sleep 3; done
      [ "$code" = 200 ] && python3 -I "$HERE/nba_night_cut.py" game "$N/raw-$id.json" "$N/games/$id.json"; rm -f "$N/raw-$id.json"
      echo "$d $id $code"
    fi
  done
  d=$(date -d "$d + 1 day" +%F)
done
echo done
