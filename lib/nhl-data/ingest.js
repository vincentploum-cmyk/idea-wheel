// Pulls finished games and projected lineups from the NHL API into Supabase
// Storage (bucket nhl-model, prefix data/).
import { fetchSchedule, fetchBoxscore, fetchPlayByPlay, fetchPreview, fetchShiftReports, isFinal } from './api';
import { evenStrength } from './shift-report';
import { buildGameRecord, stampFirstGoal, stampPeriodShots, stampPpShots } from './game';
import { lineupRows } from './lineups';
import { fetchTeamLines, latestTeamLines, parseLinesPage, parseLineTweet, linesToPlayers } from './gamedaytweets';
import { lineupImageLines } from './lineup-image';
import { TEAMS } from './teams';
import { addDays, todayET } from './util';
import { autoRunModel } from './autorun';
import { pullPropfinder, ensurePropfinderSlate, propfinderConfigured, refreshInjuries, PF_PULL_META } from './propfinder-api';
import { readJson, writeJson } from '../nhl-store';
import { updateRosters, loadPlayers } from './rosters';
import { ingestPreseason } from './preseason';
import { snapshotPositions, sidesFromRows, applyPositions, snapshotFromPreview, positionsPath, parseLineupRows } from './positions';
import { prevSlotsFromRows, pickRead } from './slot-fit';
import { refreshLeague } from './league';
import { syncMedia } from './media';
import { refreshMoneyPuck } from './moneypuck';
import { refreshShotpropz } from './shotpropz';
import { stampScores } from './scores-store';
import { ensureTagLogs, stampTags } from './tags-store';
import { writeGoalieRows } from './goalies';
import { refreshRotowire } from './rotowire';
import { refreshOfficials, refreshReferees } from './officials';
import { fetchDfLines, mergeDf, dfSummary } from './dailyfaceoff';

// Trailing columns (added last, so older rows still parse): posSrc 'lineup' = position from the
// lineup read for the game, 'box' = box-score roster code; boxPos = the box score's code; line =
// the line slot (forward line 1-4, defense pair 1-3; null when the position came from the box
// score), so a box score is logged per line: LW1, LW2, LW3 … rather than one LW bucket. Rows are
// rewritten whenever a later lineup read changes a game's positions (restampPositions).
// fg = 1 on the skater who scored the game's first goal (so a defense's first goals allowed
// can be read per position and line); undefined on rows stored before the column existed.
// ppSog = his power-play shots on goal (ppShotsOf in game.js; null before the column existed, 2026-11-12).
// ppG = his power-play goals (ppGoalsOf; null before the column existed, 2026-11-14).
// line = the line as played (linesAsPlayed, slot-fit.js); listed = the line the lineup read gave him (2026-12-29).
export const ROW_FIELDS = ['date', 'gameId', 'playerId', 'name', 'team', 'opp', 'venue', 'pos', 'toi', 'g', 'a', 'sog', 'hits', 'blk', 'icf', 'iff', 'isf', 'iscf', 'ihdcf', 'result', 'posSrc', 'boxPos', 'line', 'fg', 'sp1', 'sp2', 'sp3', 'ppSog', 'ppG', 'listed'];

export const gamesPath = (date) => `data/games/${date}.json`;
export const lineupsPath = (date) => `data/lineups/${date}.json`;
export const rowsPath = (season) => `data/rows/${season}.json`;
export const SEEN_PATH = 'data/reference/seen-players.json';

/**
 * Run `fn` once every earlier call on the same `path` has finished: the lineup read and the posted pages each re-read,
 * merge, write and snapshot `data/lineups/<date>.json` in one turn, so neither writes over what the other stored
 * meanwhile (Render runs one instance). The tail never rejects, so a failed turn does not block the next.
 */
const tails = new Map();
function exclusive(path, fn) {
  const run = (tails.get(path) || Promise.resolve()).then(fn);
  const tail = run.then(() => {}, () => {});
  tails.set(path, tail);
  tail.then(() => { if (tails.get(path) === tail) tails.delete(path); });
  return run;
}

export function toRow(game, s) {
  return [game.date, game.id, s.id, s.name, s.team, s.opp, s.venue, s.pos, s.toi, s.g, s.a, s.sog, s.hits, s.blk, s.icf, s.iff, s.isf, s.iscf, s.ihdcf, s.result, s.posSource || 'box', s.boxPos ?? s.pos, s.line ?? null, s.fg == null ? null : s.fg ? 1 : 0, s.sp ? s.sp[0] : null, s.sp ? s.sp[1] : null, s.sp ? s.sp[2] : null, s.ppSog ?? null, s.ppG ?? null, s.listed ?? null];
}

export function rowObj(r) {
  const o = {};
  ROW_FIELDS.forEach((k, i) => { o[k] = r[i]; });
  return o;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}

// Lines tweeted up to this long after puck drop (warm-ups, a late scratch) still describe that
// game; anything later is about the next one.
const GDT_AFTER_START_MS = 4 * 3600 * 1000;

/** Per team on `schedule`: the instant after which a lines tweet is about a later game (null without a start time). */
export function gdtCutoffs(schedule) {
  const out = {};
  for (const g of schedule || []) {
    const t = Date.parse(g.startTimeUTC || '');
    const until = Number.isFinite(t) ? new Date(t + GDT_AFTER_START_MS).toISOString() : null;
    for (const abbr of [g.away, g.home]) if (abbr) out[abbr] = until;
  }
  return out;
}

/**
 * Rewrite the per-season row index for these games (one date's worth): their rows replace the stored ones. One writer at
 * a time per season file: on 2026-12-29 a re-store and the clock's own re-stamp each read, changed and wrote it, and
 * ten dates' rows stayed at or went back to the old ones. `ifBehind` writes only when the stored rows are not the games' own.
 * Returns whether anything was written.
 */
async function writeSeasonRows(games, { ifBehind = false } = {}) {
  const bySeason = {};
  for (const g of games) (bySeason[g.season] = bySeason[g.season] || []).push(g);
  let wrote = false;
  for (const [season, list] of Object.entries(bySeason)) {
    await exclusive(rowsPath(season), async () => {
      const file = (await readJson(rowsPath(season))) || { season: Number(season), fields: ROW_FIELDS, rows: [] };
      const ids = new Set(list.map((g) => g.id));
      const added = list.flatMap((g) => g.skaters.map((s) => toRow(g, s)));
      if (ifBehind) {
        const lines = (rows) => rows.map((r) => JSON.stringify(r)).sort().join('\n');
        if (lines(file.rows.filter((r) => ids.has(r[1]))) === lines(added)) return;
      }
      const kept = file.rows.filter((r) => !ids.has(r[1]));
      const rows = [...kept, ...added].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]));
      await writeJson(rowsPath(season), { season: Number(season), fields: ROW_FIELDS, updatedAt: new Date().toISOString(), rows });
      wrote = true;
    });
  }
  return wrote;
}

/** Each winger's games on either side this season before `date` (positions.js `usualSides`); null when the rows do not read. */
async function sidesBefore(schedule, date) {
  const season = schedule.find((g) => g.season)?.season;
  const file = season ? await readJson(rowsPath(season)).catch(() => null) : null;
  return file ? sidesFromRows(file, date) : null;
}

/** Each team's previous game's slots in the season rows (slot-fit.js), for the games' seasons; {} without rows. */
export async function prevSlotsBefore(games, date) {
  const seasons = [...new Set(games.map((g) => g.season).filter(Boolean))];
  const out = {};
  for (const season of seasons) Object.assign(out, prevSlotsFromRows(await readJson(rowsPath(season)).catch(() => null), date));
  return out;
}

/**
 * The snapshot with each team's tweet read again by today's reader where that read places more of the dressed skaters
 * as written (`pickRead`): the parser's fixes since the night (joined initials, hyphenated first names, "Mølgaard") reach
 * the stored games when they are stamped again. Only a tweet whose own text carried the lines (not a graphic, a "same
 * lineup" or a line-change tweet), and only the one the snapshot stands on; the roster is the team's plus who dressed.
 * The snapshot itself is not rewritten (copy on write): `reread` on a team says so in the stamp's result.
 */
export async function rereadSnapshot(games, snap, date, prev) {
  if (!snap?.games) return { snap, reread: [] };
  const lineups = await readJson(lineupsPath(date)).catch(() => null);
  if (!lineups?.gdt) return { snap, reread: [] };
  const ref = await loadPlayers().catch(() => null);
  let out = snap;
  const reread = [];
  for (const g of games) {
    const sg = snap.games[g.id];
    if (!sg?.teams) continue;
    for (const abbr of new Set(g.skaters.map((s) => s.team))) {
      const t = sg.teams[abbr];
      const gdt = lineups.gdt[abbr];
      const m = t?.meta || {};
      if (t?.source !== 'gamedaytweets' || !gdt?.meta?.text || !gdt.meta.at || gdt.meta.at !== m.gdtAt || m.gdtImage || m.gdtConfirmed || m.gdtChanged) continue;
      const dressed = g.skaters.filter((s) => s.team === abbr);
      const byId = new Map();
      for (const p of Object.values(ref?.players || {})) if (p.team === abbr && !p.excluded) byId.set(p.id, p);
      for (const s of dressed) if (!byId.has(s.id)) byId.set(s.id, { name: s.name, id: s.id, pos: s.boxPos ?? s.pos });
      const parsed = parseLineTweet(gdt.meta.text, [...byId.values()]);
      if (!parsed) continue;
      const players = pickRead(dressed, t.players, linesToPlayers(parsed), prev?.[abbr] || null);
      if (!players) continue;
      if (out === snap) out = { ...snap, games: { ...snap.games } };
      out.games[g.id] = { ...out.games[g.id], teams: { ...out.games[g.id].teams, [abbr]: { ...t, players } } };
      reread.push(`${g.id}:${abbr}`);
    }
  }
  return { snap: out, reread };
}

/** What the stamp left: skaters with no line slot, and the slots the box score settled by kind (`slotFix`). */
function slotSummary(games) {
  const fixes = {};
  let noLine = 0;
  for (const g of games) for (const s of g.skaters) { if (s.line == null) noLine += 1; if (s.slotFix) fixes[s.slotFix] = (fixes[s.slotFix] || 0) + 1; }
  return { noLine, fixes };
}

/**
 * Re-stamp the stored box scores for `date` from the current position snapshot: a
 * lineup read that arrives after the game (a warm-up tweet, the preview's last update)
 * corrects the positions and line slots of games already logged. Rewrites the day's
 * game file and the season rows only when something changed (or the rows fell behind the games). Null without stored games.
 */
export async function restampPositions(date) {
  const file = await readJson(gamesPath(date));
  if (!file?.games?.length) return null;
  const snap = await readJson(positionsPath(date));
  const covered = file.games.filter((g) => snap?.games?.[g.id]);
  const prev = await prevSlotsBefore(covered, date);
  const { snap: read, reread } = await rereadSnapshot(covered, snap, date, prev);
  const { applied, changed } = applyPositions(covered, read, 'lineup', prev);
  for (const g of file.games) for (const s of g.skaters) { if (!s.posSource) s.posSource = 'box'; if (s.line === undefined) s.line = null; }
  const out = { date, games: file.games.length, covered: covered.length, applied, changed, ...slotSummary(file.games), reread };
  // The games already read right: the season rows follow them if they fell behind.
  if (!changed) return (await writeSeasonRows(file.games, { ifBehind: true })) ? { ...out, rowsRepaired: true } : out;
  await writeJson(gamesPath(date), { ...file, restampedAt: new Date().toISOString() });
  await writeSeasonRows(file.games);
  return out;
}

/**
 * Stored games on `date` logged before the first goal, the shots by period or the power-play shots were
 * captured get them now, from the play-by-play alone (no box score re-fetch): `firstGoal` on the game, `fg`
 * on the scorer's row, `sp` (shots per period), `ppSog` and `ppG` on every skater, then the season rows. Null without
 * stored games; `stamped` = games done.
 */
export async function stampFirstGoals(date) {
  const file = await readJson(gamesPath(date));
  if (!file?.games?.length) return null;
  const todo = file.games.filter((g) => g.firstGoal === undefined || g.skaters.some((s) => s.sp === undefined || s.ppSog === undefined || s.ppG === undefined));
  if (!todo.length) return { date, games: file.games.length, stamped: 0 };
  const plays = await mapLimit(todo, 4, (g) => fetchPlayByPlay(g.id).then((pbp) => pbp?.plays || null).catch(() => null));
  let stamped = 0;
  todo.forEach((g, i) => { if (plays[i]) { stampFirstGoal(g, plays[i]); stampPeriodShots(g, plays[i]); stampPpShots(g, plays[i]); stamped += 1; } });
  if (!stamped) return { date, games: file.games.length, stamped: 0, failed: todo.length };
  await writeJson(gamesPath(date), { ...file, firstGoalsAt: new Date().toISOString() });
  await writeSeasonRows(file.games);
  return { date, games: file.games.length, stamped, failed: todo.length - stamped };
}

/** The game's five-on-five time off its shift reports (`ev`), when both are posted and read whole. Returns whether it was. */
async function stampEv(game) {
  const { away, home } = await fetchShiftReports(game.id, game.season);
  const ev = away && home ? evenStrength(game, away, home) : null;
  if (ev) game.ev = ev;
  return !!ev;
}

/** Stored games on `date` without their shift reports get them now, then their lines and rows follow. Null without stored games. */
export async function stampShifts(date) {
  const file = await readJson(gamesPath(date));
  if (!file?.games?.length) return null;
  const todo = file.games.filter((g) => !g.ev);
  const done = (await mapLimit(todo, 3, (g) => stampEv(g))).filter(Boolean).length;
  if (done) await writeJson(gamesPath(date), { ...file, shiftsAt: new Date().toISOString() });
  return { date, games: file.games.length, stamped: done, missing: todo.length - done, restamp: done ? await restampPositions(date) : null };
}

/** Ingest every finished game on `date`. Re-running is safe (idempotent). */
export async function ingestGames(date, { force = false } = {}) {
  const schedule = await fetchSchedule(date);
  const existing = (await readJson(gamesPath(date))) || { date, games: [] };
  const have = new Set(existing.games.map((g) => g.id));
  const todo = schedule.filter((g) => isFinal(g.state) && (force || !have.has(g.id)));
  const pending = schedule.filter((g) => !isFinal(g.state)).map((g) => g.id);

  const fetched = await mapLimit(todo, 4, async (g) => {
    const [box, pbp] = await Promise.all([fetchBoxscore(g.id), fetchPlayByPlay(g.id)]);
    const game = buildGameRecord(box, pbp);
    if (game) await stampEv(game).catch(() => false);   // not posted yet: the next run picks it up (stampShifts)
    return game;
  });
  const fresh = fetched.filter(Boolean);
  // Skaters take the position and line the lineup read for the game holds (re-stamped
  // later if a newer read changes it). Games the snapshot never covered get their
  // projected lineup from the NHL.com preview.
  let positions = { lineup: 0, preview: 0, box: 0 };
  if (fresh.length) {
    const snap = await readJson(positionsPath(date));
    const prev = await prevSlotsBefore(fresh, date);
    const covered = fresh.filter((g) => snap?.games?.[g.id]);
    positions.lineup = applyPositions(covered, (await rereadSnapshot(covered, snap, date, prev)).snap, 'lineup', prev).applied;
    const uncovered = fresh.filter((g) => !snap?.games?.[g.id]);
    const previews = await mapLimit(uncovered, 4, (g) => snapshotFromPreview(g));
    uncovered.forEach((g, i) => { if (previews[i]) positions.preview += applyPositions([g], previews[i], 'lineup', prev).applied; });
    positions.box = fresh.reduce((n, g) => n + g.skaters.filter((s) => (s.posSource || 'box') === 'box').length, 0);
    positions.slotted = fresh.reduce((n, g) => n + g.skaters.filter((s) => s.line).length, 0);
    for (const g of fresh) for (const s of g.skaters) { if (!s.posSource) s.posSource = 'box'; if (s.line === undefined) s.line = null; }
  }
  if (!fresh.length && !force) {
    // Nothing new to fetch: the stored games still follow the latest lineup read, and games
    // logged before first goals were captured get theirs (so a backfill walk fills them in).
    const firstGoals = await stampFirstGoals(date).catch((err) => ({ error: String(err?.message || err) }));
    const shifts = await stampShifts(date).catch((err) => ({ error: String(err?.message || err) }));
    const restamp = await restampPositions(date);
    return { date, scheduled: schedule.length, ingested: 0, shifts, total: existing.games.length, pending, firstGoals, restamp };
  }

  const byId = new Map(existing.games.map((g) => [g.id, g]));
  for (const g of fresh) byId.set(g.id, g);
  const games = [...byId.values()].sort((a, b) => a.id - b.id);
  await writeJson(gamesPath(date), { date, fetchedAt: new Date().toISOString(), games });

  // Update the per-season row index used by the aggregate workbooks, and the goalies' (the Saves reads).
  await writeSeasonRows(games);
  await writeGoalieRows(fresh);

  // Every skater who has played gets a row in the player database, even if
  // they're no longer on a current roster.
  const seen = (await readJson(SEEN_PATH)) || { players: {} };
  for (const g of fresh) {
    for (const sk of [...g.skaters, ...g.goalies.map((x) => ({ ...x, pos: 'G' }))]) {
      const prev = seen.players[sk.id];
      if (!prev || prev.lastGame <= g.date) seen.players[sk.id] = { id: sk.id, name: sk.name, team: sk.team, pos: sk.pos, lastGame: g.date };
    }
  }
  seen.updatedAt = new Date().toISOString();
  await writeJson(SEEN_PATH, seen);

  return { date, scheduled: schedule.length, ingested: fresh.length, total: games.length, pending, positions };
}

/** Games that start within the next `withinMin` minutes (and have not started). */
export function dueGames(schedule, withinMin, now = Date.now()) {
  return (schedule || []).filter((g) => {
    const t = Date.parse(g.startTimeUTC || '');
    return Number.isFinite(t) && t > now && t - now <= withinMin * 60 * 1000;
  });
}

/**
 * Pull NHL.com projected lineups and the beat writers' lines for the games on
 * `date`. With `dueWithinMin`, only games starting within that many minutes are
 * re-read (the hourly pre-game run); the other games keep what the stored file has.
 * With `settle` (a date whose games are played), the previews are re-read for their
 * last update, the stored tweets kept, the snapshot re-captured and the stored box
 * scores re-stamped; no PropFinder pull or model run.
 */
export async function ingestLineups(date, { dueWithinMin = null, settle = false, eve = false } = {}) {
  // `eve`: the hourly look at tomorrow's slate (the nhl-tomorrow watch), the lines alone: no pull, no model run, no scores.
  const ahead = date > todayET();
  const schedule = await fetchSchedule(date);
  // Always merged into the stored file. A full read (no window) once started from nothing: the server's own
  // GameDayTweets reads answer 403 (Cloudflare), so the tweets the workflow had posted a minute before were
  // replaced by errors and the rink fell back to PropFinder's depth chart (EDM @ NYI, 2026-10-31: Joseph at RW1
  // before the game, the posted tweet's Draisaitl once a later page post restored it). This copy only keeps
  // the previews already read: the merge re-reads the file once every fetch is done (`exclusive`).
  const prev = await readJson(lineupsPath(date));
  const targets = dueWithinMin ? dueGames(schedule, dueWithinMin) : schedule;
  const fetchedAt = new Date().toISOString();
  const fresh = await mapLimit(targets, 4, async (g) => {
    try {
      const p = await fetchPreview(g.id);
      const rows = p ? lineupRows(p.markdown) : [];
      // A club site's own preview (the first story standing in, fetchPreview) names no team: no lineup read.
      return { gameId: g.id, away: g.away, home: g.home, slug: p?.slug || null, updated: p?.updated || null, fetchedAt, rows: Object.keys(parseLineupRows(rows)).length ? rows : [] };
    } catch (err) {
      return { gameId: g.id, away: g.away, home: g.home, error: String(err.message || err), fetchedAt, rows: [] };
    }
  });
  // Merge into a stored file: re-read games replace their entry, the rest stay.
  const gamesOf = (file) => {
    const byId = Object.fromEntries((file?.games || []).map((g) => [g.gameId, g]));
    for (const g of fresh) byId[g.gameId] = keepPreview(byId[g.gameId], g);
    return schedule.map((g) => byId[g.id] || { gameId: g.id, away: g.away, home: g.home, rows: [] });
  };
  // Settling a played date keeps the tweets already stored (the pages are posted, with the
  // previous day's games settled from them, by the GameDayTweets route).
  const gdtFresh = settle || eve ? {} : await fetchGdtLines(date, targets, fetchedAt, gdtCutoffs(schedule));
  // Daily Faceoff's line combinations (dailyfaceoff.js): every team the day before the game, when its lines are the lineup
  // (snapshotPositions); on the game day, before the game, the fallback, asked only for the teams with neither a
  // game-day tweet nor an NHL.com lineup naming them; after it every team, for the lines as played. One page each. Never fails
  // the read; a failed read keeps what was stored.
  const gdtNow = mergeGdt(prev?.gdt, gdtFresh);
  const namedBy = Object.fromEntries(gamesOf(prev).map((g) => [g.gameId, parseLineupRows(g.rows)]));
  const needDf = [...new Set(targets.flatMap((g) => [g.away, g.home].filter((abbr) => settle || ahead || !namedBy[g.id]?.[abbr])))].filter((abbr) => settle || ahead || !(gdtNow[abbr]?.players && gdtNow[abbr].meta?.date === date));
  const dfFresh = needDf.length ? await fetchDfLines(needDf, fetchedAt).catch((err) => Object.fromEntries(needDf.map((a) => [a, { error: String(err?.message || err), fetchedAt }]))) : {};
  // The stored file is re-read and written in one turn with the posted pages' (ingestGdtPages): a page post that
  // landed while this read was fetching keeps its tweets, and this read's previews survive a post under way.
  // The snapshot re-captures every game from the newest lineup dated at or before it.
  const injuries = !settle && schedule.length && date === todayET() ? await refreshInjuries(date) : null;
  const { lineups, positions } = await exclusive(lineupsPath(date), async () => {
    const cur = await readJson(lineupsPath(date));
    const lineups = { date, fetchedAt, games: gamesOf(cur), gdt: mergeGdt(cur?.gdt, gdtFresh), df: mergeDf(cur?.df, dfFresh, date) };
    if (!schedule.length) return { lineups, positions: null };
    await writeJson(lineupsPath(date), lineups);
    return { lineups, positions: await snapshotPositions(date, schedule, lineups, await sidesBefore(schedule, date)) };
  });
  const { games, gdt } = lineups;
  const found = games.filter((g) => Object.keys(parseLineupRows(g.rows)).length).length;
  if (eve) return { date, eve: true, scheduled: schedule.length, withLineups: found, dailyfaceoff: dfSummary(dfFresh), positions };
  // RotoWire's power-play units (the rink's PP badge, lib/nhl-data/pp-units.js): its page serves today alone, so only a
  // read of today's slate stores it (data/rotowire/<date>.json). Never throws.
  const rotowire = !settle && schedule.length && date === todayET() ? await refreshRotowire(date) : null;
  // … and tomorrow's page beside it (`?date=tomorrow`), so tomorrow's slate has its power-play units before the day turns.
  if (rotowire) rotowire.tomorrow = await refreshRotowire(addDays(date, 1));
  // The referees of today's games once the NHL names them (the PP mark, lib/nhl-data/officials.js). Never fails the read.
  const referees = !settle && schedule.length && date === todayET() ? await refreshReferees(date, schedule).catch((err) => ({ error: String(err?.message || err) })) : null;
  // Games already logged for the date follow the new snapshot.
  const restamp = schedule.length ? await restampPositions(date).catch((err) => ({ error: String(err?.message || err) })) : null;
  if (settle) {
    return { date, settled: true, scheduled: schedule.length, refreshed: targets.length, withLineups: found, gamedaytweets: Object.values(gdt).filter((v) => v?.players).length, gdt: gdtSummary(gdt), gdtAt: gdtTimes(gdt), positions, restamp };
  }
  // The slate's PropFinder files, pulled from its API when they are still missing (credentials in the env).
  const propfinder = schedule.length ? await ensurePropfinderSlate(date).catch((err) => ({ ok: false, error: String(err?.message || err) })) : null;
  if (propfinder) collect();
  // … and its full per-game logs behind the watch tags (tags-store.js). Never fails the read.
  const tagLogs = schedule.length ? await ensureTagLogs(date, { schedule }).catch((err) => { console.error('[nhl-data] tag logs failed:', err); return { error: String(err?.message || err) }; }) : null;
  if (tagLogs) collect();
  // Then the model, when the slate's PropFinder files are in and the lines changed.
  const model = schedule.length ? await autoRunModel(date).catch((err) => ({ ran: false, error: String(err?.message || err) })) : null;
  // And the predicted scores of the games still to start, stored for the scorecard (the last one before puck drop stays).
  const scores = schedule.length ? await stampProjectedScores(date) : null;
  return {
    date, scheduled: schedule.length, refreshed: targets.length, due: dueWithinMin ? targets.map((g) => `${g.away}@${g.home}`) : null,
    withLineups: found, gamedaytweets: Object.values(gdt).filter((v) => v?.players).length, gdt: gdtSummary(gdt), gdtAt: gdtTimes(gdt), dailyfaceoff: needDf.length ? dfSummary(dfFresh) : null, positions, restamp, rotowire, referees, injuries, propfinder, tagLogs, model, scores,
  };
}

/**
 * The board's predicted score for every game on `date` that has not started, stored at data/scores/<date>.json
 * (lib/nhl-data/scores-store.js). The picks builder is loaded here, not at the top: it reads the slate, which reads
 * this module's paths. Never throws: the lineup read must not fail on it.
 */
export async function stampProjectedScores(date) {
  try {
    const { buildPicks } = await import('./picks');
    const board = await buildPicks(date, { withSkaters: true });
    const scores = await stampScores(date, board, { today: todayET() });
    // Every skater's watch tags and read beside them (tags-store.js), graded on the History tab.
    const tags = await stampTags(date, board, { today: todayET() }).catch((err) => ({ error: String(err?.message || err) }));
    return { ...scores, tags };
  } catch (err) {
    return { date, error: String(err?.message || err) };
  }
}

/**
 * GameDayTweets lines for every team on the slate. Fetched even when NHL.com has
 * a projected lineup: a game-day tweet (morning skate, warm-ups) is newer than
 * the preview and wins in the position snapshot. `cutoffs` (team → instant) keeps
 * tweets posted after the team's game out, so a read after the game still answers
 * for that game.
 */
async function fetchGdtLines(date, schedule, fetchedAt = new Date().toISOString(), cutoffs = {}) {
  const teams = [...new Set(schedule.flatMap((g) => [g.away, g.home]))];
  if (!teams.length) return {};
  const ref = await loadPlayers();
  const since = addDays(date, -1); // practice lines from the day before still count
  const out = {};
  // One team at a time with a gap: parallel reads get the server refused (403).
  for (const abbr of teams) {
    if (Object.keys(out).length) await new Promise((r) => setTimeout(r, 700));
    const roster = Object.values(ref.players).filter((p) => p.team === abbr && !p.excluded);
    try {
      const lines = await fetchTeamLines(abbr, roster, { since, until: cutoffs[abbr] || null });
      // A team without a usable tweet is recorded too, so the read can say why it has no lines.
      out[abbr] = lines ? { ...lines, meta: { ...lines.meta, fetchedAt } } : { none: true, since, roster: roster.length, fetchedAt };
    } catch (err) {
      out[abbr] = { error: String(err.message || err), fetchedAt };
    }
  }
  return out;
}

/**
 * A re-read preview replaces the stored entry; one that found no lineup (an error, a story gone, a page that has
 * moved on to the recap) keeps the lines read earlier, with what the re-read said beside them.
 */
export function keepPreview(prev, fresh) {
  if (fresh?.rows?.length) return withLinesTimes(prev, fresh);
  if (!prev?.rows?.length) return fresh;
  return { ...prev, reread: { fetchedAt: fresh?.fetchedAt || null, error: fresh?.error || null, slug: fresh?.slug || null, rows: 0 } };
}

/** One team's preview lines as a comparable string: who is where, nothing of the prose around them. */
const linesSignature = (players) => Object.entries(players || {}).map(([k, p]) => `${k}:${p.pos || ''}:${p.line ?? ''}`).sort().join('|');

/**
 * When each team's lines on the preview were first seen as they stand (`linesAt`) and when NHL.com last revised
 * them (`revisedAt`, null until a re-read finds them changed): the page's own "updated" stamp moves on every refresh
 * while its lineup stands still, so it says nothing about the lines. A game-day tweet loses only to a revision made
 * after it (snapshotPositions).
 */
export function withLinesTimes(prev, fresh) {
  const now = fresh.updated || fresh.fetchedAt || null;
  const before = prev?.rows?.length ? parseLineupRows(prev.rows) : {};
  const after = parseLineupRows(fresh.rows);
  const linesAt = {};
  const revisedAt = {};
  for (const [abbr, players] of Object.entries(after)) {
    const sig = linesSignature(players);
    const had = before[abbr] ? linesSignature(before[abbr]) : null;
    if (had === sig) {
      linesAt[abbr] = prev?.linesAt?.[abbr] || prev?.updated || prev?.fetchedAt || now;
      revisedAt[abbr] = prev?.revisedAt?.[abbr] || null;
    } else {
      linesAt[abbr] = now;
      revisedAt[abbr] = had ? now : null;
    }
  }
  return { ...fresh, linesAt, revisedAt };
}

/** Re-read teams replace their entry; a read that found no tweet never erases lines found earlier. */
export function mergeGdt(prev, fresh) {
  const gdt = { ...(prev || {}) };
  for (const [abbr, v] of Object.entries(fresh || {})) if (v?.players || !gdt[abbr]?.players) gdt[abbr] = v;
  return gdt;
}

/**
 * GameDayTweets pages fetched elsewhere (the GitHub Actions runner; the site refuses
 * this server), posted as { ABBR: html }. Parsed here against the stored rosters
 * exactly like a direct read, merged into the day's lineups, then the position
 * snapshot and the model run. The same pages also settle the previous day's games
 * (a team's page still shows yesterday's warm-up lines): see settleGdtPages.
 */
export async function ingestGdtPages(date, pages, { fetchedAt = new Date().toISOString(), via = 'github', photos = null } = {}) {
  const [schedule, ref] = await Promise.all([fetchSchedule(date), loadPlayers()]);
  const slate = new Set(schedule.flatMap((g) => [g.away, g.home]));
  const since = addDays(date, -1);
  const cutoffs = gdtCutoffs(schedule);
  const fresh = {};
  const pictures = await gdtPictures(pages, ref, { since, cutoffs, photos });
  for (const [abbr, html] of Object.entries(pages || {})) {
    if (!TEAMS[abbr] || typeof html !== 'string') continue;
    const roster = Object.values(ref.players).filter((p) => p.team === abbr && !p.excluded);
    try {
      const lines = latestTeamLines(html, roster, { since, until: cutoffs[abbr] || null, images: pictures.images[abbr] || null });
      if (lines) fresh[abbr] = { ...lines, meta: { ...lines.meta, fetchedAt, via } };
      else {
        // Say what the page held, so a page that renders differently from a plain request shows up.
        const tweets = parseLinesPage(html);
        fresh[abbr] = { none: true, since, roster: roster.length, fetchedAt, via, tweets: tweets.length, newest: tweets[0] ? `${tweets[0].date} @${tweets[0].handle}` : null, bytes: html.length };
      }
    } catch (err) {
      fresh[abbr] = { error: String(err.message || err), fetchedAt, via };
    }
  }
  // Re-read, merged and written in one turn with a lineup read (ingestLineups), the graphics read first.
  const injuries = schedule.length && date === todayET() ? await refreshInjuries(date) : null;
  const { gdt, positions } = await exclusive(lineupsPath(date), async () => {
    const prev = await readJson(lineupsPath(date));
    const gdt = mergeGdt(prev?.gdt, fresh);
    const games = prev?.games?.length ? prev.games : schedule.map((g) => ({ gameId: g.id, away: g.away, home: g.home, rows: [] }));
    const lineups = { date, fetchedAt: prev?.fetchedAt || fetchedAt, games, gdt, df: prev?.df || {} };
    if (!schedule.length) return { gdt, positions: null };
    await writeJson(lineupsPath(date), lineups);
    return { gdt, positions: await snapshotPositions(date, schedule, lineups, await sidesBefore(schedule, date)) };
  });
  const restamp = schedule.length ? await restampPositions(date).catch((err) => ({ error: String(err?.message || err) })) : null;
  const model = schedule.length ? await autoRunModel(date).catch((err) => ({ ran: false, error: String(err?.message || err) })) : null;
  const scores = schedule.length ? await stampProjectedScores(date) : null;
  // Yesterday's games, from the same pages: the lines posted up to and during those games.
  const settled = await settleGdtPages(addDays(date, -1), pages, ref, { fetchedAt, via, photos }).catch((err) => ({ error: String(err?.message || err) }));
  return {
    date, scheduled: schedule.length, pages: Object.keys(fresh).length, offSlate: Object.keys(fresh).filter((a) => !slate.has(a)),
    gamedaytweets: Object.values(gdt).filter((v) => v?.players).length, gdt: gdtSummary(gdt), gdtAt: gdtTimes(gdt), pictures: pictures.log,
    // Tweets whose photos the runner looks up and posts back (tools/gdt-pages.sh).
    photosWanted: [...new Set([...(pictures.wanted || []), ...(settled?.photosWanted || [])])].slice(0, 12),
    injuries, positions, restamp, model, scores, settled,
  };
}

/**
 * The lineup graphics on the posted pages (lineup-image.js): the tweets newer than a team's newest text lines whose
 * pictures read as lines. A failure here never stops the text read: it answers with no pictures and says why.
 */
async function gdtPictures(pages, ref, { since, cutoffs, photos = null }) {
  const teams = {};
  for (const [abbr, html] of Object.entries(pages || {})) {
    if (!TEAMS[abbr] || typeof html !== 'string' || cutoffs[abbr] === undefined) continue;
    teams[abbr] = { html, roster: Object.values(ref.players).filter((p) => p.team === abbr && !p.excluded) };
  }
  if (!Object.keys(teams).length) return { images: {}, log: [] };
  return lineupImageLines(teams, { since, cutoffs, photos }).catch((err) => ({ images: {}, log: [`error: ${String(err?.message || err)}`] }));
}

/**
 * The previous day's games from today's posted pages: for each team that played on
 * `date`, the newest lines tweet posted no later than its game (plus the warm-up
 * window), merged into that day's stored lineups when it finds one, then the
 * snapshot and the re-stamp of that day's box scores. Null when no team on the
 * pages played that day.
 */
export async function settleGdtPages(date, pages, ref, { fetchedAt = new Date().toISOString(), via = 'github', photos = null } = {}) {
  const schedule = await fetchSchedule(date);
  if (!schedule.length) return null;
  const cutoffs = gdtCutoffs(schedule);
  const teams = Object.keys(pages || {}).filter((abbr) => cutoffs[abbr] !== undefined && TEAMS[abbr] && typeof pages[abbr] === 'string');
  if (!teams.length) return null;
  const since = addDays(date, -1);
  const fresh = {};
  const pictures = await gdtPictures(Object.fromEntries(teams.map((a) => [a, pages[a]])), ref, { since, cutoffs, photos });
  for (const abbr of teams) {
    const roster = Object.values(ref.players).filter((p) => p.team === abbr && !p.excluded);
    try {
      const lines = latestTeamLines(pages[abbr], roster, { since, until: cutoffs[abbr] || null, images: pictures.images[abbr] || null });
      if (lines) fresh[abbr] = { ...lines, meta: { ...lines.meta, fetchedAt, via, settled: true } };
    } catch (err) {
      fresh[abbr] = { error: String(err.message || err), fetchedAt, via };
    }
  }
  const { gdt, positions } = await exclusive(lineupsPath(date), async () => {
    const prev = await readJson(lineupsPath(date));
    const gdt = mergeGdt(prev?.gdt, fresh);
    const games = prev?.games?.length ? prev.games : schedule.map((g) => ({ gameId: g.id, away: g.away, home: g.home, rows: [] }));
    await writeJson(lineupsPath(date), { date, fetchedAt: prev?.fetchedAt || fetchedAt, games, gdt, df: prev?.df || {} });
    return { gdt, positions: await snapshotPositions(date, schedule, { date, games, gdt, df: prev?.df || {} }, await sidesBefore(schedule, date)) };
  });
  const restamp = await restampPositions(date);
  return { date, teams: teams.length, photosWanted: pictures.wanted || [], gamedaytweets: Object.keys(fresh).filter((a) => fresh[a].players).length, gdt: gdtSummary(Object.fromEntries(teams.map((a) => [a, gdt[a]]))), positions, restamp };
}

/** Team → when its newest lines tweet was posted (ISO), for the runner's warm-up chain (tools/lines-chain.mjs). */
export function gdtTimes(gdt) {
  return Object.fromEntries(Object.entries(gdt || {}).filter(([, v]) => v?.players).map(([abbr, v]) => [abbr, v.meta?.at || null]));
}

/** One line per slate team on what the GameDayTweets read found, for the refresh response and logs. */
export function gdtSummary(gdt) {
  return Object.fromEntries(Object.entries(gdt || {}).map(([abbr, v]) => [abbr,
    v?.players ? `${v.matched} matched · ${v.forwards}F/${v.pairs}D · ${v.meta?.date} @${v.meta?.handle}${v.meta?.image || v.meta?.linesFrom?.image ? ' · from the lineup graphic' : ''}`
      : v?.error ? `error: ${v.error}`
        : v?.none ? `no lines tweet since ${v.since} (roster ${v.roster}${v.tweets != null ? `; page: ${v.tweets} tweets, newest ${v.newest || 'none'}, ${v.bytes} bytes` : ''})`
          : 'no read']));
}

/** Between heavy phases: hand the previous phase's garbage back before the next one allocates (512 MB instance). */
const collect = () => { if (typeof globalThis.gc === 'function') globalThis.gc(); };

/** Everything the daily job does: yesterday's results + today's lineups. */
export async function dailyRefresh(today) {
  const y = new Date(`${today}T12:00:00Z`);
  y.setUTCDate(y.getUTCDate() - 1);
  const yesterday = y.toISOString().slice(0, 10);
  // Yesterday's lineups one last time (the previews' final update), so the results are
  // logged at the lines the teams actually dressed; then the games themselves.
  let settled = null;
  try { settled = await ingestLineups(yesterday, { settle: true }); } catch (err) { settled = { error: err.message }; }
  // Sequential on purpose: both calls rewrite the same season index file.
  const games = await ingestGames(yesterday);
  const gamesToday = await ingestGames(today);
  collect();
  // PropFinder's tables and today's matchup workbooks, fresh after last night's games
  // (only for today or a coming slate, and only when the account is configured).
  let propfinder = null;
  if (propfinderConfigured() && today >= todayET()) {
    // Skipped when a pull for this date finished in the last 30 minutes (the schedule pulls first, as its own request).
    const last = await readJson(PF_PULL_META);
    if (last?.ok && last.date === today && Date.now() - Date.parse(last.at) < 30 * 60 * 1000) propfinder = { ok: true, skipped: `pulled ${last.at}` };
    else {
      try { propfinder = await pullPropfinder(today); } catch (err) { propfinder = { ok: false, error: err.message }; }
      collect();
    }
  }
  const lineups = await ingestLineups(today);
  collect();
  // Preseason games (September/early October) show who is actually dressing.
  let preseason = null;
  try { preseason = [await ingestPreseason(yesterday), await ingestPreseason(today)]; } catch (err) { preseason = { error: err.message }; }
  // Rosters change slowly: refresh them at most once every 20 hours.
  let rosters = null;
  const lastRoster = await readJson('data/meta/last-roster-update.json');
  if (!lastRoster?.at || Date.now() - Date.parse(lastRoster.at) > 20 * 3600 * 1000) {
    try { rosters = await updateRosters(); } catch (err) { rosters = { error: err.message }; }
  }
  // League tables and any logos / headshots still missing.
  let league = null;
  try { league = await refreshLeague(); } catch (err) { league = { error: err.message }; }
  let media = null;
  try { media = await syncMedia({ limit: 200 }); } catch (err) { media = { error: err.message }; }
  // MoneyPuck: the season summary every day, the 32 game logs (home/away splits) once a week.
  let moneypuck = null;
  try { moneypuck = await refreshMoneyPuck({ games: new Date().getUTCDay() === 0 }); } catch (err) { moneypuck = { error: err.message }; }
  // ShotPropz: the team offense / defense boards (all, home, away × season, last ten) for the matchup profile.
  let shotpropz = null;
  try { shotpropz = await refreshShotpropz(); } catch (err) { shotpropz = { error: err.message }; }
  // The power plays called last night and by whom (officials.js), for the PP mark.
  let officials = null;
  try { officials = await refreshOfficials(today); } catch (err) { officials = { error: err.message }; }
  const summary = { ranAt: new Date().toISOString(), today, yesterday: games, yesterdayLineups: settled, todayGames: gamesToday, propfinder, lineups, preseason, rosters, league, media, moneypuck, shotpropz, officials };
  await writeJson('data/meta/last-refresh.json', summary);
  return summary;
}
