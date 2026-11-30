#!/bin/bash
# ideareels folder sync: uploads new PropFinder files — matchup workbooks
# (NHL-Goal-Matchups-*.xlsx) and the skater / team stats exports
# (nhl-skater-stats-*.csv, nhl-team-stats-*.csv) — saved anywhere in ~/Desktop/NHL
# (including the "Match days" subfolders) to ideareels.io, the NFL cheat sheets (any .csv /
# .xlsx saved in ~/Desktop/NFL) to the NFL board, the NBA cheat sheets (~/Desktop/NBA) to the NBA
# board, and fetches the beat
# writers' lines pages from gamedaytweets.com for the site (which cloud servers cannot
# reach): once an hour, every 15 minutes from an hour before a game until ten minutes after, and
# again 3 h 30 to 4 h after puck drop (the post-game read).
# Installed by install.command; launchd runs it when a folder changes and every 5 minutes.
set -u
CONF="$HOME/.config/nhl-model"
WATCH_DIR="${NHL_SYNC_DIR:-$HOME/Desktop/NHL}"
URL="${NHL_SYNC_URL:-https://ideareels.io/api/nhl/data/matchups}"
NFL_DIR="${NFL_SYNC_DIR:-$HOME/Desktop/NFL}"
NFL_URL="${NFL_SYNC_URL:-https://ideareels.io/api/nfl/sheets}"
NBA_DIR="${NBA_SYNC_DIR:-$HOME/Desktop/NBA}"
NBA_URL="${NBA_SYNC_URL:-https://ideareels.io/api/nba/sheets}"
TOKEN_FILE="$CONF/sync-token"
STATE="$CONF/synced.txt"
LOG="$HOME/Library/Logs/nhl-sync.log"
mkdir -p "$CONF" "$(dirname "$LOG")"
touch "$STATE"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"; }

if [ ! -s "$TOKEN_FILE" ]; then
  log "no sync token at $TOKEN_FILE"
  exit 0
fi
TOKEN="$(tr -d '[:space:]' < "$TOKEN_FILE")"

if ! ls "$WATCH_DIR" >/dev/null 2>&1 && ! ls "$NFL_DIR" >/dev/null 2>&1 && ! ls "$NBA_DIR" >/dev/null 2>&1; then
  log "cannot read $WATCH_DIR, $NFL_DIR or $NBA_DIR (allow Desktop access for bash in System Settings > Privacy & Security > Files and Folders)"
  exit 0
fi

# ── Beat writers' lines ───────────────────────────────────────────────────────
# gamedaytweets.com refuses cloud servers (Cloudflare challenge) but answers a home
# connection, so this Mac fetches the slate teams' pages once an hour and posts them
# to the site, which parses them and runs the model. Independent of the folder.
LINES_URL="${NHL_LINES_URL:-https://ideareels.io/api/nhl/data/lineups/gdt}"
LINES_STAMP="$CONF/lines-fetched-at"
LINES_GAP="${NHL_LINES_GAP_SEC:-3600}"          # between reads on a quiet afternoon
LINES_GAP_PREGAME="${NHL_LINES_GAP_PREGAME_SEC:-840}"  # inside a warm-up window: every 15 minutes (launchd ticks every 5)
LINES_LATE_STAMP="$CONF/lines-late-fetched-at"   # the post-game read of last night's late games, on its own clock
now=$(date +%s)
last=$(cat "$LINES_STAMP" 2>/dev/null || echo 0)
late_last=$(cat "$LINES_LATE_STAMP" 2>/dev/null || echo 0)
TODAY=$(TZ=America/New_York date +%F)
YDAY=$(TZ=America/New_York date -v-1d +%F 2>/dev/null || TZ=America/New_York date -d yesterday +%F)
# The week from yesterday: one answer holds both days.
sched=$(curl -sS --max-time 30 "https://api-web.nhle.com/v1/schedule/$YDAY" 2>/dev/null)
# A day's block of the week: between "date":"<day>" and the next day's "date".
block_of() { printf '%s' "$sched" | tr -d '\n' | sed -e "s/.*\"date\":\"$1\"//" -e 's/"date":"20[0-9-]*".*//'; }
starts_of() { printf '%s' "$1" | grep -oE '"startTimeUTC":"[0-9T:Z-]+"' | cut -d'"' -f4; }
epoch_of() { date -j -u -f '%Y-%m-%dT%H:%M:%SZ' "$1" +%s 2>/dev/null || date -u -d "$1" +%s 2>/dev/null || echo 0; }
today_block=$(block_of "$TODAY")
yday_block=$(block_of "$YDAY")
# The beat writers post warm-up lines 15 to 30 minutes before puck drop: from 60 minutes
# before any game's start until 10 minutes after it, read every 15 minutes, not hourly. And once
# after the game, 3 h 30 to 4 h after puck drop (about an hour after the final; the site counts a
# tweet up to 4 h after the start for that game), so the lines the writers posted at or during the
# game re-stamp the stored box score.
gap="$LINES_GAP"
for t in $(starts_of "$today_block"); do
  start=$(epoch_of "$t")
  [ "$start" -gt 0 ] || continue
  if [ $((start - now)) -le 3600 ] && [ $((now - start)) -le 600 ]; then gap="$LINES_GAP_PREGAME"; break; fi
  if [ $((now - start)) -ge 12600 ] && [ $((now - start)) -le 14400 ]; then gap="$LINES_GAP_PREGAME"; break; fi
done
# A game that started at 8:30 PM ET or later has its post-game window after midnight, when it is
# yesterday's game: its teams' pages go up under yesterday's date (until 2026-11-30 only today's
# games were looked at, so those games never had this read).
late=0
for t in $(starts_of "$yday_block"); do
  start=$(epoch_of "$t")
  [ "$start" -gt 0 ] || continue
  if [ $((now - start)) -ge 12600 ] && [ $((now - start)) -le 14400 ]; then late=1; break; fi
done
# Fetches the pages of the teams in a day's block and posts them to the site under that date.
post_lines() {
  local day="$1" teams tmp t code resp got=0
  # Team codes of the day's games, without jq: the abbrevs appear as "abbrev":"XXX" inside the day's block.
  teams=$(printf '%s' "$2" | grep -oE '"abbrev":"[A-Z]{3}"' | cut -d'"' -f4 | sort -u)
  [ -n "$teams" ] || return 0
  tmp=$(mktemp -d)
  local args=(-F "date=$day")
  for t in $teams; do
    code=$(curl -sS -o "$tmp/$t.html" -w '%{http_code}' --max-time 30 "https://www.gamedaytweets.com/lines?team=$t" 2>/dev/null || echo 000)
    if [ "$code" = "200" ]; then args+=(-F "$t=@$tmp/$t.html;type=text/html"); got=$((got + 1)); else log "lines: gamedaytweets answered $code for $t"; fi
    sleep 1
  done
  if [ "$got" -gt 0 ]; then
    resp="$(curl -sS --max-time 290 -w $'\n%{http_code}' -H "Authorization: Bearer $TOKEN" "${args[@]}" "$LINES_URL" 2>&1)"
    log "lines: posted $got pages for $day -> ${resp##*$'\n'} $(printf '%s' "${resp%$'\n'*}" | head -c 600)"
  else
    log "lines: no pages fetched for $day"
  fi
  rm -rf "$tmp"
}
if [ "$late" = 1 ] && [ $((now - late_last)) -ge "$LINES_GAP_PREGAME" ]; then
  echo "$now" > "$LINES_LATE_STAMP"
  post_lines "$YDAY" "$yday_block"
fi
if [ $((now - last)) -ge "$gap" ]; then
  echo "$now" > "$LINES_STAMP"
  post_lines "$TODAY" "$today_block"
fi

find "$WATCH_DIR" -maxdepth 3 -type f \( -name 'NHL-Goal-Matchups-*.xlsx' -o -name 'nhl-skater-stats-*.csv' -o -name 'nhl-team-stats-*.csv' \) -not -name '~$*' -not -path '*/.*' -mtime -3 -print0 2>/dev/null |
while IFS= read -r -d '' f; do
  name="$(basename "$f")"
  key="$name|$(stat -f %m "$f")|$(stat -f %z "$f")"
  grep -Fxq "$key" "$STATE" && continue
  # Let a download that's still being written settle.
  s1=$(stat -f %z "$f"); sleep 2; s2=$(stat -f %z "$f")
  [ "$s1" = "$s2" ] || continue
  resp="$(curl -sS --max-time 60 -w $'\n%{http_code}' -H "Authorization: Bearer $TOKEN" -F "file=@$f" "$URL" 2>&1)"
  code="${resp##*$'\n'}"
  body="${resp%$'\n'*}"
  if [ "$code" = "200" ]; then
    echo "$key" >> "$STATE"
    log "synced $name -> $body"
    osascript -e "display notification \"$name uploaded to the NHL model\" with title \"NHL Model\"" >/dev/null 2>&1 || true
  else
    log "FAILED ($code) $name -> $body"
  fi
done

# ── NFL and NBA cheat sheets ──────────────────────────────────────────────────
# Any CSV / TSV / Excel / PDF file saved in ~/Desktop/NFL or ~/Desktop/NBA (or a subfolder) in the last
# three days is posted to that sport's board; the site reads the slate from the file name (NFL:
# wk7, week-7, a date; NBA: a date) or takes the current one, and a file with a stored name replaces it.
sync_sheets() {
  local dir="$1" url="$2" tag="$3"
  find "$dir" -maxdepth 3 -type f \( -iname '*.csv' -o -iname '*.tsv' -o -iname '*.xlsx' -o -iname '*.xlsm' -o -iname '*.pdf' \) -not -name '~$*' -not -path '*/.*' -mtime -3 -print0 2>/dev/null |
  while IFS= read -r -d '' f; do
    name="$(basename "$f")"
    key="$tag|$name|$(stat -f %m "$f")|$(stat -f %z "$f")"
    grep -Fxq "$key" "$STATE" && continue
    s1=$(stat -f %z "$f"); sleep 2; s2=$(stat -f %z "$f")
    [ "$s1" = "$s2" ] || continue
    resp="$(curl -sS --max-time 90 -w $'\n%{http_code}' -H "Authorization: Bearer $TOKEN" -F "file=@$f" "$url" 2>&1)"
    code="${resp##*$'\n'}"
    body="${resp%$'\n'*}"
    if [ "$code" = "200" ]; then
      echo "$key" >> "$STATE"
      log "$tag: synced $name -> $(printf '%s' "$body" | head -c 400)"
      osascript -e "display notification \"$name uploaded to the $(printf '%s' "$tag" | tr a-z A-Z) board\" with title \"ideareels\"" >/dev/null 2>&1 || true
    elif [ "$code" = "422" ]; then
      # The site read the file and found no prop rows: it is not posted again until it changes.
      echo "$key" >> "$STATE"
      log "$tag: REJECTED $name (no prop rows read; edit or replace the file to retry) -> $(printf '%s' "$body" | head -c 400)"
      osascript -e "display notification \"$name: no prop rows could be read\" with title \"ideareels\"" >/dev/null 2>&1 || true
    else
      log "$tag: FAILED ($code) $name -> $(printf '%s' "$body" | head -c 400)"
    fi
  done
}
sync_sheets "$NFL_DIR" "$NFL_URL" nfl
sync_sheets "$NBA_DIR" "$NBA_URL" nba
exit 0
